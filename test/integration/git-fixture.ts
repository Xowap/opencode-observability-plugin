import { execFileSync } from "node:child_process";
import { mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { onTestFinished } from "vitest";

const run = (cwd: string, ...args: string[]) =>
  execFileSync(
    "git",
    [
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "-c",
      "commit.gpgsign=false",
      ...args,
    ],
    { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  ).trim();

/**
 * A main checkout plus a linked worktree on `feature/x` tracking
 * `origin/main`, whose remote URL embeds credentials, with one untracked file.
 */
export function createGitFixture() {
  const root = realpathSync(mkdtempSync(join(tmpdir(), "langfuse-git-")));
  onTestFinished(() => {
    rmSync(root, { recursive: true, force: true });
  });
  const main = join(root, "main");
  const worktree = join(root, "worktree");
  const outside = join(root, "outside");
  execFileSync("mkdir", ["-p", main, outside]);
  run(main, "init", "--quiet", "-b", "main");
  run(main, "commit", "--quiet", "--allow-empty", "-m", "init");
  run(
    main,
    "remote",
    "add",
    "origin",
    "https://user:s3cret-token@github.com/acme/widgets.git",
  );
  run(main, "update-ref", "refs/remotes/origin/main", "HEAD");
  run(main, "worktree", "add", "--quiet", "-b", "feature/x", worktree);
  run(worktree, "branch", "--quiet", "--set-upstream-to=origin/main");
  writeFileSync(join(worktree, "notes.txt"), "dirty\n");
  return {
    main,
    worktree,
    outside,
    commit: run(main, "rev-parse", "HEAD"),
    detach: () => run(main, "checkout", "--quiet", "--detach"),
  };
}
