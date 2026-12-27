// Main-only coordination. Keep the workflow and extension copies in sync.
// @see docs/releasing.md
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";

import { git, stable } from "./plan.mjs";

export const gh = (...args) => execFileSync("gh", args, { encoding: "utf8" }).trim();
export const api = (repo, path, ...args) =>
  JSON.parse(gh("api", "repos/" + repo + "/" + path, ...args));
export const output = (name, value) => {
  assert(!/[\r\n]/.test(value));
  appendFileSync(process.env.GITHUB_OUTPUT, name + "=" + value + "\n");
};
export function context(repo) {
  const env = process.env;
  assert.equal(env.GITHUB_REPOSITORY, repo);
  assert.equal(env.GITHUB_REF, "refs/heads/main");
  assert(["push", "schedule", "workflow_dispatch"].includes(env.GITHUB_EVENT_NAME));
  assert.match(env.GITHUB_SHA, /^[a-f0-9]{40}$/);
  assert(!env.AFX_REF);
  return env.GITHUB_SHA;
}
export function current(repo) {
  const base = context(repo);
  assert.equal(api(repo, "commits/main").sha, base, "Main advanced. Replan from the new head.");
  return base;
}
export function scope(repo, previous) {
  const base = current(repo);
  assert.equal(git("rev-parse", "HEAD"), base);
  assert(stable.test(previous));
  assert.equal(
    api(repo, "releases/latest").tag_name,
    previous,
    "Resolve the outstanding release first",
  );
  // A downstream pin-only update may start at the last published metadata commit.
  if (git("rev-parse", previous + "^{commit}") === base) return;
  const merges = api(repo, "commits/" + base + "/pulls").filter(
    (p) => p.merge_commit_sha === base && p.base.ref === "main" && p.base.repo.full_name === repo,
  );
  assert.equal(merges.length, 1, "Expected one merged source PR on main");
  const pr = api(repo, "pulls/" + merges[0].number);
  assert(pr.merged && pr.merge_commit_sha === base);
  const role = api(repo, "collaborators/" + pr.merged_by.login + "/permission").role_name;
  assert(["admin", "maintain"].includes(role), "Maintainer merge required");
}
export function validatePaths(paths, required, allowed) {
  for (const path of required) assert(paths.includes(path), "Missing " + path);
  for (const path of paths)
    assert(required.includes(path) || allowed(path), "Unexpected path " + path);
}
function bot() {
  git("config", "user.name", "github-actions[bot]");
  git("config", "user.email", "41898282+github-actions[bot]@users.noreply.github.com");
}
export function stage(repo, tag, required, allowed, validate = () => {}) {
  assert(stable.test(tag));
  const base = current(repo);
  assert.equal(git("rev-parse", "HEAD"), base);
  assert(!git("ls-remote", "origin", "refs/tags/" + tag), "Existing tag");
  git("add", "-A");
  validatePaths(git("diff", "--cached", "--name-only", base).split("\n"), required, allowed);
  assert(!/^:(?:\d+) (?:120000|160000) /m.test(git("diff", "--cached", "--raw", base)));
  validate();
  bot();
  git("commit", "-m", "chore(release): " + tag);
  const sha = git("rev-parse", "HEAD");
  const branch =
    "automation/release-" + process.env.GITHUB_RUN_ID + "-" + process.env.GITHUB_RUN_ATTEMPT;
  assert.match(branch, /^automation\/release-\d+-\d+$/);
  git("push", "origin", "HEAD:refs/heads/" + branch);
  output("source", sha);
  output("branch", branch);
}
export function checked(run, repo, name, sha, branch) {
  assert.equal(run.head_repository.full_name, repo);
  assert.equal(run.path, ".github/workflows/" + name + ".yml");
  assert.equal(run.head_branch, branch);
  assert.equal(run.head_sha, sha);
  assert.equal(run.event, "workflow_dispatch");
  assert.equal(run.conclusion, "success", name + " did not pass");
}
export async function qualify(repo, workflows) {
  current(repo);
  const { SOURCE: sha, BRANCH: branch } = process.env;
  assert.match(sha, /^[0-9a-f]{40}$/);
  assert(branch === "main" ? sha === context(repo) : /^automation\/release-\d+-\d+$/.test(branch));
  assert.equal(api(repo, "commits/" + branch).sha, sha);
  const checks = [];
  for (const [name, required] of Object.entries(workflows)) {
    const result = api(
      repo,
      "actions/workflows/" + name + ".yml/dispatches",
      "-H",
      "X-GitHub-Api-Version: 2026-03-10",
      "-f",
      "ref=" + branch,
    );
    assert(Number.isSafeInteger(result.workflow_run_id));
    const path = "actions/runs/" + result.workflow_run_id;
    console.log("Waiting for", result.html_url);
    const until = Date.now() + 25 * 60 * 1000;
    let run;
    do {
      await delay(15000);
      run = api(repo, path);
    } while (run.status !== "completed" && Date.now() < until);
    checked(run, repo, name, sha, branch);
    const jobs = api(repo, path + "/jobs?per_page=100").jobs;
    for (const job of required)
      assert(
        jobs.some((j) => j.name === job && j.conclusion === "success"),
        job,
      );
    checks.push(run.html_url);
  }
  current(repo);
  output("checks", checks.join(","));
}
export function advance(repo, tag) {
  assert(stable.test(tag));
  const base = current(repo);
  const sha = git("rev-parse", "HEAD");
  assert.equal(sha, process.env.SOURCE);
  assert.equal(git("show", "-s", "--format=%P", sha), base);
  assert.equal(git("show", "-s", "--format=%s", sha), "chore(release): " + tag);
  assert(!git("ls-remote", "origin", "refs/tags/" + tag));
  bot();
  git("tag", "-a", tag, sha, "-m", tag);
  current(repo);
  git("push", "--atomic", "origin", "HEAD:refs/heads/main", "refs/tags/" + tag);
}
