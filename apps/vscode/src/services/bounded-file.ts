/**
 * Race-free bounded file reads for Blueprint artifacts and inspected sources.
 * The file is opened once; type and size are checked on that handle and the
 * bytes are read from it, so the path cannot be swapped between check and read.
 *
 * @see docs/specs/231-app-vscode-blueprint/spec.md [FR-5] [FR-15]
 * @see docs/specs/231-app-vscode-blueprint/design.md [DES-SEC]
 */
import { constants } from "node:fs";
import { lstat, open } from "node:fs/promises";

export type BoundedFileProblem = "symlink" | "not-file" | "too-large";

export class BoundedFileError extends Error {
  constructor(
    readonly problem: BoundedFileProblem,
    message: string,
  ) {
    super(message);
    this.name = "BoundedFileError";
  }
}

export interface BoundedReadOptions {
  maxBytes: number;
  /** Refuse symbolic links instead of following them. */
  rejectSymlink?: boolean;
  /** Error message per problem; defaults describe the problem generically. */
  messages?: Partial<Record<BoundedFileProblem, string>>;
}

const DEFAULT_MESSAGES: Record<BoundedFileProblem, string> = {
  symlink: "File must be a regular file, not a symlink.",
  "not-file": "Path is not a regular file.",
  "too-large": "File exceeds its size limit.",
};

/** Reads a regular file of at most `maxBytes` through one open handle. */
export async function readBoundedFile(file: string, options: BoundedReadOptions): Promise<Buffer> {
  const fail = (problem: BoundedFileProblem): never => {
    throw new BoundedFileError(problem, options.messages?.[problem] ?? DEFAULT_MESSAGES[problem]);
  };
  const noFollow = options.rejectSymlink ? (constants.O_NOFOLLOW ?? 0) : 0;
  // Platforms without O_NOFOLLOW (Windows) fall back to a best-effort pre-check.
  if (options.rejectSymlink && noFollow === 0 && (await lstat(file)).isSymbolicLink())
    fail("symlink");
  let handle;
  try {
    handle = await open(file, constants.O_RDONLY | noFollow);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ELOOP") fail("symlink");
    throw error;
  }
  try {
    const info = await handle.stat();
    if (!info.isFile()) fail("not-file");
    if (info.size > options.maxBytes) fail("too-large");
    const chunks: Buffer[] = [];
    let total = 0;
    const chunk = Buffer.alloc(Math.min(Math.max(info.size, 1), options.maxBytes) + 1);
    for (;;) {
      const { bytesRead } = await handle.read(chunk, 0, chunk.length, null);
      if (bytesRead === 0) break;
      total += bytesRead;
      if (total > options.maxBytes) fail("too-large");
      chunks.push(Buffer.from(chunk.subarray(0, bytesRead)));
    }
    return Buffer.concat(chunks, total);
  } finally {
    await handle.close();
  }
}
