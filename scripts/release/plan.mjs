// Read-only preview for the workflow catalog and the extension, independent of the root package.
// @see docs/specs/510-ci-release/spec.md [FR-1]
import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { pathToFileURL } from "node:url";

export const stable = /^v(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/;
export const git = (...args) => execFileSync("git", args, { encoding: "utf8" }).trim();

export function plan(previous, recorded, commits) {
  if (!stable.test(previous) || previous !== "v" + recorded)
    throw Error("Conflicting release baseline");
  const changes = [],
    ignored = [];
  let bump = 0;
  for (const message of commits) {
    const title = message.replace(/^Merge pull request #\d+ from [^\n]+\n\n/, "").split("\n")[0];
    const header = /^(\w+)(?:\([^)]+\))?(!)?: (.+)$/.exec(title);
    if (!header || /^chore\(release\): v/.test(title)) {
      ignored.push(title);
      continue;
    }
    const breaking = header[2] || /^BREAKING[ -]CHANGE: \S/m.test(message);
    const level = breaking
      ? 3
      : header[1] === "feat"
        ? 2
        : ["fix", "perf"].includes(header[1])
          ? 1
          : 0;
    if (!level && header[1] !== "revert") {
      ignored.push(title);
      continue;
    }
    bump = Math.max(bump, level);
    changes.push({
      title,
      group: breaking
        ? "Changed"
        : { feat: "Added", fix: "Fixed", perf: "Performance", revert: "Reverted" }[header[1]],
      level,
    });
  }
  const parts = recorded.split(".").map(Number);
  if (bump) {
    parts[3 - bump]++;
    parts.fill(0, 4 - bump);
  }
  return {
    previous,
    next: bump ? "v" + parts.join(".") : null,
    reason: changes.find((c) => c.level === bump && bump)?.title,
    changes,
    ignored,
  };
}

export function preview(ref = "HEAD") {
  const sha = git("rev-parse", "--verify", ref + "^{commit}");
  const path = existsSync("skills.json") ? "skills.json" : "apps/vscode/package.json";
  const previous = git("tag", "--merged", sha, "--sort=-version:refname")
    .split("\n")
    .find((t) => stable.test(t));
  if (!previous) throw Error("No reachable stable release");
  const metadata = (rev) => JSON.parse(git("show", rev + ":" + path));
  const recorded = metadata(sha).version;
  if (metadata(previous).version !== recorded) throw Error("Version changed outside release");
  const log = git("log", "--first-parent", "--format=%B%x00", previous + ".." + sha);
  return {
    sha,
    path,
    ...plan(
      previous,
      recorded,
      log
        .split("\0")
        .map((s) => s.trim())
        .filter(Boolean),
    ),
  };
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(JSON.stringify(preview(), null, 2));

// A first release in a new minor series starts at patch zero even if core has a hotfix.
export function extensionVersion({ previous, next }, pin) {
  if (!pin) return next;
  if (!stable.test(pin) || !stable.test(previous)) throw Error("Invalid pin history");
  const [major, minor, patch] = previous.slice(1).split(".").map(Number);
  const [pinMajor, pinMinor] = pin.slice(1).split(".").map(Number);
  if (pinMajor !== major || pinMinor < minor)
    throw Error("Review incompatible core update separately");
  const patchVersion = "v" + major + "." + minor + "." + (patch + 1);
  // A maintenance fix must not downgrade an explicitly reviewed minor core upgrade.
  if (pinMinor > minor && (!next || next === patchVersion))
    return "v" + major + "." + pinMinor + ".0";
  return next ?? patchVersion;
}
