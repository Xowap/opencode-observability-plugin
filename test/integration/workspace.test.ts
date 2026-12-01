import { describe, expect, test } from "vitest";

import {
  collectWorkspaceContext,
  repoSlugFromRemote,
  sanitizeRemoteUrl,
} from "../../src/workspace.js";
import { createGitFixture } from "./git-fixture.js";

describe("sanitizeRemoteUrl", () => {
  test.each([
    [
      "https://user:token@github.com/acme/widgets.git",
      "https://github.com/acme/widgets.git",
    ],
    [
      "https://oauth2:glpat-x@gitlab.com/g/sub/repo.git?ref=1#frag",
      "https://gitlab.com/g/sub/repo.git",
    ],
    [
      "ssh://git@host:2222/acme/widgets.git",
      "ssh://host:2222/acme/widgets.git",
    ],
    ["git@github.com:acme/widgets.git", "git@github.com:acme/widgets.git"],
    ["/srv/git/widgets.git", "/srv/git/widgets.git"],
  ])("%s", (remote, expected) => {
    expect(sanitizeRemoteUrl(remote)).toBe(expected);
  });
});

describe("repoSlugFromRemote", () => {
  test.each([
    ["https://github.com/acme/widgets.git", "acme/widgets"],
    ["https://github.com/acme/widgets", "acme/widgets"],
    ["git@github.com:acme/widgets.git", "acme/widgets"],
    ["ssh://git@host:2222/acme/widgets.git/", "acme/widgets"],
    ["https://gitlab.com/group/sub/repo.git", "sub/repo"],
    ["/srv/git/widgets.git", "git/widgets"],
  ])("%s", (remote, expected) => {
    expect(repoSlugFromRemote(remote)).toBe(expected);
  });
});

describe("collectWorkspaceContext", () => {
  test("describes a linked worktree without leaking remote credentials", async () => {
    const fixture = createGitFixture();

    const workspace = await collectWorkspaceContext({
      directory: fixture.worktree,
    });

    expect(workspace).toEqual({
      directory: fixture.worktree,
      gitRoot: fixture.worktree,
      gitBranch: "feature/x",
      gitDetached: false,
      gitCommit: fixture.commit,
      gitUpstream: "origin/main",
      gitRemote: "origin",
      gitRemoteUrl: "https://github.com/acme/widgets.git",
      gitRepo: "acme/widgets",
      gitWorktree: true,
      gitMainWorktree: fixture.main,
      gitDirtyFiles: 1,
    });
    expect(JSON.stringify(workspace)).not.toContain("s3cret");
  });

  test("describes a detached main checkout", async () => {
    const fixture = createGitFixture();
    fixture.detach();

    const workspace = await collectWorkspaceContext({
      directory: fixture.main,
    });

    expect(workspace).toMatchObject({
      gitRoot: fixture.main,
      gitBranch: undefined,
      gitDetached: true,
      gitCommit: fixture.commit,
      gitWorktree: false,
      gitMainWorktree: fixture.main,
      gitDirtyFiles: 0,
    });
  });

  test("keeps only the directory outside a repository", async () => {
    const fixture = createGitFixture();

    expect(
      await collectWorkspaceContext({ directory: fixture.outside }),
    ).toEqual({ directory: fixture.outside });
  });

  test("lets git win over host values and survives a failing host lookup", async () => {
    const fixture = createGitFixture();
    const native = () =>
      Promise.resolve({
        gitBranch: "unrelated-branch",
        gitDefaultBranch: "main",
        vcsProvider: "git",
        projectID: "project-1",
        subpath: undefined,
      });

    expect(
      await collectWorkspaceContext({ directory: fixture.worktree, native }),
    ).toMatchObject({
      gitBranch: "feature/x",
      gitDefaultBranch: "main",
      vcsProvider: "git",
      projectID: "project-1",
      gitRepo: "acme/widgets",
    });

    fixture.detach();
    expect(
      await collectWorkspaceContext({ directory: fixture.main, native }),
    ).toMatchObject({ gitBranch: undefined, gitDetached: true });

    expect(
      await collectWorkspaceContext({ directory: fixture.outside, native }),
    ).toEqual({ directory: fixture.outside, projectID: "project-1" });

    expect(
      await collectWorkspaceContext({
        directory: fixture.worktree,
        native: () => {
          throw new Error("host unavailable");
        },
      }),
    ).toMatchObject({ gitBranch: "feature/x", gitRepo: "acme/widgets" });
  });
});
