# Langfuse OpenCode Plugin

OpenCode plugin that sends OpenCode session telemetry to Langfuse. It traces user turns, assistant generations, tool calls, retries, reasoning output, compaction output, and failed generation steps.

## Quick Start

For OpenCode 2, enable the plugin in your configuration:

```json
{
  "plugins": ["@langfuse/opencode-observability-plugin@latest"]
}
```

For OpenCode 1, use the same package in your `opencode.json` or `opencode.jsonc`:

```json
{
  "plugin": ["@langfuse/opencode-observability-plugin@latest"]
}
```

Restart OpenCode after changing the config.

## Supported Versions

Requires Node.js 22 or newer and Langfuse Cloud or self-hosted Langfuse 4.59.0
or newer.

The default package entrypoint supports both OpenCode 1 and OpenCode 2. OpenCode
1 calls the plugin's `server()` implementation, while OpenCode 2 calls its
`setup()` implementation. The `/v1` and `/v2` entrypoints remain available for
direct imports.

Validated versions and entrypoints:

- OpenCode `2.0.4` and newer: `@langfuse/opencode-observability-plugin`
- OpenCode `1.18.29` and newer: `@langfuse/opencode-observability-plugin`

## Langfuse Credentials

Create `~/.config/opencode/opencode-langfuse.json` with your Langfuse credentials.

```json
{
  "publicKey": "pk-lf-...",
  "secretKey": "sk-lf-...",
  "baseUrl": "https://cloud.langfuse.com",
  "environment": "development",
  "userId": "your-user-id",
  "tags": ["app:my-app"]
}
```

Only `publicKey` and `secretKey` are required. If `baseUrl` is not set, the plugin uses `https://cloud.langfuse.com`. If `environment` is not set, it uses `development`.

`tags` sets Langfuse trace tags on every trace. It accepts an array of non-empty strings and can also be provided as a plugin option in the OpenCode config, which takes precedence over the config file:

```json
{
  "plugins": [
    {
      "package": "@langfuse/opencode-observability-plugin",
      "options": {
        "tags": ["app:my-app"]
      }
    }
  ]
}
```

For OpenCode 1, use the same option under `plugin`:

```json
{
  "plugin": [
    ["@langfuse/opencode-observability-plugin", { "tags": ["app:my-app"] }]
  ]
}
```

You can also set credentials with environment variables:

```bash
export LANGFUSE_PUBLIC_KEY="pk-lf-..."
export LANGFUSE_SECRET_KEY="sk-lf-..."
export LANGFUSE_BASE_URL="https://cloud.langfuse.com"
export LANGFUSE_ENVIRONMENT="development"
export LANGFUSE_USER_ID="your-user-id"
```

If both `LANGFUSE_PUBLIC_KEY` and `LANGFUSE_SECRET_KEY` are non-empty, the plugin uses environment variables instead of reading the config file, so config-file `tags` are ignored too. To set tags when using environment credentials, provide `tags` as a plugin option in the OpenCode config. There is no environment variable for tags.

## Workspace Context

Every trace records where the session was working, so traces can be filtered by repository, branch or worktree. The plugin combines what OpenCode knows about the session with a few read-only `git` queries, re-read on every prompt so branch switches are picked up. Each value is a flat trace metadata key (also set as observation metadata on the `opencode.turn` span):

| Key                                    | Source                    | Example                                         |
| -------------------------------------- | ------------------------- | ----------------------------------------------- |
| `directory`                            | OpenCode session location | `/home/me/src/widgets-feature-x`                |
| `subpath`                              | OpenCode session          | `packages/api`                                  |
| `projectID`                            | OpenCode session          | `prj_...`                                       |
| `workspaceID`                          | OpenCode location         | `wrk_...`                                       |
| `projectDirectory`, `projectCanonical` | OpenCode project          | `/home/me/src/widgets`                          |
| `vcsProvider`                          | OpenCode VCS              | `git`                                           |
| `gitBranch`                            | git, else OpenCode VCS    | `feature/x`                                     |
| `gitDefaultBranch`                     | OpenCode VCS              | `main`                                          |
| `gitBaseBranch`, `gitBaseRef`          | OpenCode VCS base         | `main`, `a1b2c3...`                             |
| `gitDetached`                          | git                       | `false`                                         |
| `gitCommit`                            | git                       | `a1b2c3d4...` (full SHA of `HEAD`)              |
| `gitUpstream`                          | git                       | `origin/feature/x`                              |
| `gitRemote`, `gitRemoteUrl`            | git                       | `origin`, `https://github.com/acme/widgets.git` |
| `gitRepo`                              | git remote, else root dir | `acme/widgets`                                  |
| `gitRoot`                              | git                       | `/home/me/src/widgets-feature-x`                |
| `gitWorktree`, `gitMainWorktree`       | git                       | `true`, `/home/me/src/widgets`                  |
| `gitDirtyFiles`                        | git                       | `3`                                             |

git is authoritative for the session directory: it wins whenever both sources answer, and OpenCode's VCS view is only used for sessions in the plugin instance's own directory. Credentials, query strings and fragments are stripped from remote URLs before they are sent. Keys that cannot be resolved (for example outside a repository) are omitted, and a failing or slow `git` call (2 s timeout) never blocks tracing.

The plugin also adds `repo:<gitRepo>` and `branch:<gitBranch>` trace tags, merged with any configured `tags`. Both behaviors can be turned off with plugin options:

```json
{
  "plugins": [
    {
      "package": "@langfuse/opencode-observability-plugin",
      "options": {
        "workspaceContext": true,
        "workspaceTags": false
      }
    }
  ]
}
```

`workspaceContext: false` disables the metadata and the tags; `workspaceTags: false` keeps the metadata but skips the tags.

## Contributing

See the [contributing guide](./CONTRIBUTING.md).

## License

[MIT](./LICENSE)
