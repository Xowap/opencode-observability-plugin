import { execFile } from "node:child_process";
import { basename, dirname } from "node:path";

/**
 * Flat description of where a session is working: what OpenCode itself knows
 * (directory, project, VCS branch) plus details only git can answer (remote,
 * commit, linked worktree). Every field is optional because sessions can run
 * outside a repository, and every lookup is allowed to fail independently.
 */
export type WorkspaceContext = {
  directory?: string | undefined;
  subpath?: string | undefined;
  workspaceID?: string | undefined;
  projectID?: string | undefined;
  projectDirectory?: string | undefined;
  projectCanonical?: string | undefined;
  vcsProvider?: string | undefined;
  gitBranch?: string | undefined;
  gitDefaultBranch?: string | undefined;
  gitBaseBranch?: string | undefined;
  gitBaseRef?: string | undefined;
  gitDetached?: boolean | undefined;
  gitCommit?: string | undefined;
  gitUpstream?: string | undefined;
  gitRemote?: string | undefined;
  gitRemoteUrl?: string | undefined;
  gitRepo?: string | undefined;
  gitRoot?: string | undefined;
  gitWorktree?: boolean | undefined;
  gitMainWorktree?: string | undefined;
  gitDirtyFiles?: number | undefined;
};

const GIT_TIMEOUT_MS = 2000;

const git = (cwd: string, args: string[]) =>
  new Promise<string | undefined>((resolve) => {
    execFile(
      "git",
      ["-C", cwd, ...args],
      {
        timeout: GIT_TIMEOUT_MS,
        windowsHide: true,
        // Never block on credential helpers or pagers from a tracing hook.
        env: { ...process.env, GIT_TERMINAL_PROMPT: "0", GIT_PAGER: "cat" },
      },
      (error, stdout) => {
        const output = error ? "" : stdout.trim();
        resolve(output === "" ? undefined : output);
      },
    );
  });

/**
 * @internal Exported for tests.
 *
 * Drops credentials and query strings from a remote URL so tokens embedded in
 * `https://user:token@host/...` remotes never leave the machine. scp-like
 * remotes (`git@host:owner/repo.git`) carry no secret and are kept as is.
 */
export const sanitizeRemoteUrl = (remote: string) => {
  try {
    const url = new URL(remote);
    url.username = "";
    url.password = "";
    url.search = "";
    url.hash = "";
    return url.toString();
  } catch {
    return remote;
  }
};

/**
 * @internal Exported for tests.
 *
 * Derives `owner/name` from a remote URL, falling back to its last segment.
 */
export const repoSlugFromRemote = (remote: string) => {
  let path: string;
  try {
    path = new URL(remote).pathname;
  } catch {
    // scp-like syntax: [user@]host:path
    const separator = remote.indexOf(":");
    path = separator >= 0 ? remote.slice(separator + 1) : remote;
  }
  const segments = path
    .replace(/\.git\/?$/, "")
    .split("/")
    .filter((segment) => segment !== "");
  return segments.length > 0 ? segments.slice(-2).join("/") : undefined;
};

/**
 * Asks git what OpenCode does not expose: repository root, linked-worktree
 * status, HEAD, upstream and remote. Returns an empty object outside a repo.
 */
const collectGitContext = async (directory: string) => {
  const paths = await git(directory, [
    "rev-parse",
    "--path-format=absolute",
    "--show-toplevel",
    "--git-dir",
    "--git-common-dir",
  ]);
  if (paths === undefined) {
    return {} satisfies WorkspaceContext;
  }

  const lines = paths.split("\n");
  const root = lines.at(0);
  const gitDir = lines.at(1);
  const commonDir = lines.at(2);
  const [branch, commit, upstream, remotes, status] = await Promise.all([
    git(directory, ["symbolic-ref", "--quiet", "--short", "HEAD"]),
    git(directory, ["rev-parse", "--verify", "--quiet", "HEAD"]),
    git(directory, [
      "rev-parse",
      "--abbrev-ref",
      "--symbolic-full-name",
      "@{upstream}",
    ]),
    git(directory, ["remote"]),
    git(directory, ["status", "--porcelain=v1", "--untracked-files=normal"]),
  ]);

  const remoteNames = remotes?.split("\n") ?? [];
  const upstreamRemote = remoteNames.find(
    (name) => upstream?.startsWith(`${name}/`) === true,
  );
  const remote =
    upstreamRemote ??
    (remoteNames.includes("origin") ? "origin" : remoteNames.at(0));
  const remoteUrl =
    remote !== undefined
      ? await git(directory, ["remote", "get-url", remote])
      : undefined;

  const linkedWorktree =
    gitDir !== undefined && commonDir !== undefined && gitDir !== commonDir;

  return {
    gitRoot: root,
    gitBranch: branch,
    gitDetached: branch === undefined && commit !== undefined,
    gitCommit: commit,
    gitUpstream: upstream,
    gitRemote: remote,
    gitRemoteUrl:
      remoteUrl !== undefined ? sanitizeRemoteUrl(remoteUrl) : undefined,
    gitRepo:
      (remoteUrl !== undefined ? repoSlugFromRemote(remoteUrl) : undefined) ??
      (root !== undefined ? basename(root) : undefined),
    gitWorktree: linkedWorktree,
    // The common dir of a non-bare repository is `<main worktree>/.git`.
    gitMainWorktree:
      linkedWorktree && basename(commonDir) === ".git"
        ? dirname(commonDir)
        : root,
    gitDirtyFiles: status?.split("\n").length ?? 0,
  } satisfies WorkspaceContext;
};

/** Runs a lookup, turning synchronous throws and rejections into `undefined`. */
export const attempt = async <T>(lookup: () => Promise<T> | T) => {
  try {
    return await lookup();
  } catch {
    return undefined;
  }
};

/**
 * Builds the workspace context for a directory. `native` resolves what the
 * host application already knows (OpenCode's session location, project and
 * VCS view) and fills the gaps git leaves. git is authoritative for the
 * directory itself: it wins on overlapping fields (a detached HEAD stays
 * branchless), and outside a repository host VCS fields are dropped, since
 * the host may describe a different checkout than the session's.
 */
export const collectWorkspaceContext = async (input: {
  directory: string | undefined;
  native?: () => Promise<WorkspaceContext>;
}) => {
  const { directory } = input;
  const [native, gitContext] = await Promise.all([
    input.native ? attempt(input.native) : undefined,
    directory !== undefined
      ? attempt(() => collectGitContext(directory))
      : undefined,
  ]);
  const inRepository = gitContext?.gitRoot !== undefined;
  const merged: WorkspaceContext = { directory };
  for (const [key, value] of Object.entries<unknown>(native ?? {})) {
    const vcsField = key.startsWith("git") || key === "vcsProvider";
    if (value !== undefined && (inRepository || !vcsField)) {
      Object.assign(merged, { [key]: value });
    }
  }
  return { ...merged, ...gitContext } satisfies WorkspaceContext;
};

/** Trace tags derived from the context, for one-click filtering in Langfuse. */
export const workspaceTags = (workspace: WorkspaceContext) => [
  ...(workspace.gitRepo !== undefined ? [`repo:${workspace.gitRepo}`] : []),
  ...(workspace.gitBranch !== undefined
    ? [`branch:${workspace.gitBranch}`]
    : []),
];
