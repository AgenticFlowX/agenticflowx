// @see docs/specs/520-ci-publish/spec.md [FR-1]
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

import { readZipEntries } from "../legal/third-party-notices.mjs";
import { hostDir, metadata, provenance } from "./blueprint.mjs";
import { git, stable } from "./plan.mjs";

export const manifest = JSON.parse(readFileSync("apps/vscode/package.json"));
export const tag = "v" + manifest.version;
export const file = "agenticflowx-" + manifest.version + ".vsix";
export const digest = (bytes) => createHash("sha256").update(bytes).digest("hex");
export const names = [file, "SHA256SUMS", "release.json"].sort();
export function inspect(entries) {
  assert(stable.test(tag) && stable.test(manifest.afxSkillsPin) && !process.env.AFX_REF);
  const pkg = JSON.parse(entries.get("extension/package.json"));
  for (const key of ["name", "publisher", "version", "engines", "afxSkillsPin", "main"])
    assert.deepEqual(pkg[key], manifest[key], key);
  assert.equal(pkg.publisher + "." + pkg.name, "agenticflowx.agenticflowx");
  const identity =
    entries
      .get("extension.vsixmanifest")
      .toString()
      .match(/<Identity [^>]+>/)?.[0] ?? "";
  for (const [k, v] of Object.entries({
    Id: pkg.name,
    Version: pkg.version,
    Publisher: pkg.publisher,
  }))
    assert(identity.includes(" " + k + '="' + v + '"'));
  for (const path of [
    "readme.md",
    "changelog.md",
    "LICENSE.txt",
    "NOTICE",
    "THIRD_PARTY_NOTICES.md",
    pkg.main.replace(/^\.\//, ""),
  ])
    assert(entries.get("extension/" + path)?.length, path);
  assert(
    entries
      .get("extension/changelog.md")
      .toString()
      .includes("[" + pkg.version + "]"),
  );
  const dir = "resources/skills/agenticflowx/";
  const record = JSON.parse(entries.get("extension/" + hostDir + "source.json"));
  assert.deepEqual(record, JSON.parse(readFileSync(metadata)));
  assert.deepEqual(
    record,
    provenance(
      record,
      entries.get("extension/" + hostDir + "SKILL.md"),
      entries.get("extension/" + dir + "afx-blueprint/SKILL.md"),
      pkg.afxSkillsPin,
    ),
  );
  const skills = git("ls-files", "apps/vscode/" + dir)
    .split("\n")
    .map((f) => f.slice("apps/vscode/".length));
  assert.equal(skills.filter((f) => f.endsWith("/SKILL.md")).length, 19);
  assert.deepEqual(
    [...entries.keys()].filter((f) => f.startsWith("extension/resources/skills/")).sort(),
    skills.map((f) => "extension/" + f).sort(),
  );
  for (const f of skills)
    assert(entries.get("extension/" + f).equals(readFileSync("apps/vscode/" + f)), f);
  for (const path of entries.keys())
    assert(!/(^|\/)(\.\.|\.git|\.env|\.npmrc)(\/|$)|\.pem$|\.vsix$|^\/|\\/.test(path), path);
}
export function verifyInventory(dir, create) {
  const files = readdirSync(dir).filter((name) => {
    const stat = lstatSync(dir + "/" + name);
    assert(stat.isFile(), name);
    return name !== ".gitkeep" || stat.size !== 0;
  });
  assert.deepEqual(files.sort(), create ? [file] : names);
}
export function verify(dir = "bin", create = false) {
  verifyInventory(dir, create);
  const bytes = readFileSync(dir + "/" + file);
  const sha256 = digest(bytes);
  inspect(readZipEntries(bytes));
  const checksum = sha256 + "  " + file + "\n";
  const data = {
    tag,
    file,
    sha256,
    bytes: bytes.length,
    source: git("rev-parse", "HEAD"),
    pin: manifest.afxSkillsPin,
  };
  const receiptPath = dir + "/release.json";
  if (create) {
    const upstream = git(
      "ls-remote",
      "https://github.com/AgenticFlowX/afx.git",
      "refs/tags/" + data.pin,
      "refs/tags/" + data.pin + "^{}",
    )
      .split("\n")
      .at(-1)
      .split("\t")[0];
    assert.match(upstream, /^[a-f0-9]{40}$/);
    writeFileSync(
      receiptPath,
      JSON.stringify(
        {
          ...data,
          upstream,
          run: process.env.GITHUB_RUN_ID,
          node: process.version,
          checks: process.env.CHECKS,
        },
        null,
        2,
      ) + "\n",
    );
    writeFileSync(dir + "/SHA256SUMS", checksum);
  }
  assert.equal(readFileSync(dir + "/SHA256SUMS", "utf8"), checksum);
  const receipt = JSON.parse(readFileSync(receiptPath));
  for (const key of Object.keys(data)) assert.equal(receipt[key], data[key], key);
  return receipt;
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  console.log(verify("bin", process.argv[2] === "create"));
