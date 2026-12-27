// One attempt per destination. A timed-out submission requires reconciliation.
// @see docs/specs/520-ci-publish/spec.md [FR-3]
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";

import { digest, file, manifest, verify } from "./package.mjs";
import { git } from "./plan.mjs";

export function command(store, path) {
  if (store === "open-vsx") return ["ovsx", "publish", path, "--trusted-publishing"];
  assert.equal(store, "visual-studio-marketplace");
  return ["vsce", "publish", "--oidc", "--packagePath", path];
}

export async function deliver({ probe, submit, wait, live }) {
  const status = await probe();
  if (status === "verified") return "already verified";
  assert(["missing", "processing"].includes(status));
  if (!live) return status === "missing" ? "would publish" : "processing";
  if (status === "missing") await submit();
  for (let i = 0; i < 26; i++) {
    await wait(Math.min(60, 5 * (i + 1)) * 1000);
    const observed = await probe();
    if (observed === "verified") return "verified";
    assert(["missing", "processing"].includes(observed));
  }
  throw Error("Processing or unknown. Check the publisher dashboard before retrying.");
}

export async function check(store, previous, sha256, fetch = globalThis.fetch) {
  const open = store === "open-vsx";
  const base = "https://open-vsx.org/api/agenticflowx/agenticflowx/";
  const ms = "https://marketplace.visualstudio.com/";
  const get = async (url, allowMissing = false) => {
    const r = await fetch(url, { signal: globalThis.AbortSignal.timeout(60000) });
    if (allowMissing && r.status === 404) return null;
    assert(r.ok, "Registry response " + r.status);
    return r;
  };
  let version;
  if (open) {
    const item = await (await get(base + "latest")).json();
    assert.equal(item.namespace + "." + item.name, "agenticflowx.agenticflowx");
    version = item.version;
  } else {
    const html = await (await get(ms + "items?itemName=AgenticFlowX.agenticflowx")).text();
    version = html.match(/"VersionValue":"([^"]+)"/)?.[1];
  }
  const listed = version === manifest.version;
  assert(listed || version === previous, "Conflicting or unreadable listing");
  // A versioned download can be available minutes before the latest listing changes.
  const url = open
    ? base + manifest.version + "/file/agenticflowx." + file
    : ms +
      "_apis/public/gallery/publishers/agenticflowx/vsextensions/agenticflowx/" +
      manifest.version +
      "/vspackage";
  const response = await get(url, true);
  if (!response) return listed ? "processing" : "missing";
  const bytes = Buffer.from(await response.arrayBuffer());
  assert.equal(
    digest(bytes[0] === 31 && bytes[1] === 139 ? gunzipSync(bytes) : bytes),
    sha256,
    "Store checksum mismatch",
  );
  return listed ? "verified" : "processing";
}
async function run() {
  const { sha256 } = verify();
  const store = process.argv[2];
  const args = command(store, resolve("bin", file));
  const previous = JSON.parse(git("show", "HEAD^1:apps/vscode/package.json")).version;
  console.log(
    store,
    sha256,
    await deliver({
      probe: () => check(store, previous, sha256),
      wait: delay,
      live: process.argv[3] === "live",
      submit: () => {
        assert(
          process.env.ACTIONS_ID_TOKEN_REQUEST_URL && process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN,
          "OIDC required",
        );
        execFileSync("pnpm", ["--dir", "apps/vscode", "exec", ...args], {
          stdio: "inherit",
          timeout: 240000,
        });
      },
    }),
  );
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await run();
