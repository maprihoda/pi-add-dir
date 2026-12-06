# pi-add-dir

Bring another repository or a shared skills directory into your [Pi](https://pi.dev/) session without changing its working directory. Pi can use the added directory’s instructions and skills, suggest its files in `@` autocomplete, and search it by filename or glob. Use absolute paths to read or edit files there.

## Install

Requires Pi 1.8.x and Node.js 22.19.0 or later. Project scope requires Git.

```sh
pi install npm:@maprihoda/pi-add-dir
```

Start a new Pi session or run `/reload` in an existing one. To try the extension without installing it persistently, run `pi -e npm:@maprihoda/pi-add-dir`.

## Usage

Run these commands inside Pi:

| Command | What it does |
| --- | --- |
| `/dir-add ../shared-library` | Add a directory to the current session branch. The addition is restored when you resume that branch. |
| `/dir-add --project ../shared-library` | Remember the directory for this Git repository and its worktrees. The absolute path is stored in local Git config (`pi-add-dir.directory`), not committed. |
| `/dir-add --global ~/shared-pi-context` | Remember the directory across workspaces. Paths are stored in the `directories` array in `~/.pi/agent/config/pi-add-dir/config.json` (under your Pi agent directory if customized). |
| `/dir-ls` | List directories and their scopes, including inactive entries. Select an entry to remove it. |
| `/dir-reload` | Reload resources, for example after adding or removing a skill on disk. |

`/dir-add` accepts absolute paths, paths relative to the session’s working directory, and `~/` paths. Omit the path to enter it interactively. To browse files from added directories, type `@` followed by part of a filename. You can also ask Pi to find files like `**/*.test.ts`; it uses `search_external_files` to search the active directories and returns absolute paths. The search matches names and paths, not file contents.

## What gets loaded

- **Instructions:** `AGENTS.md` and `CLAUDE.md` at the directory root and under `.pi/` are included in the system prompt. A readable root `AGENTS.override.md` replaces both root instruction files, but leaves the `.pi/` files in place.
- **Skills:** The extension looks for `<skill>/SKILL.md` under `.pi/skills`, `.agents/skills`, and `.claude/skills`, in that order. The first matching skill directory name wins. An `.agents/skills/.ignore` file applies to discovery under that skill root only.

**Only add directories you trust.** Their instructions become part of the model’s context, and their skills can direct it to run commands. Adding a directory does not sandbox Pi or change where shell commands run.

## Develop from a checkout

From the checkout root:

```sh
npm install
npm test
npm run pack:check
pi -e "$PWD"
```

## License

MIT. See `LICENSE` for copyright and attribution notices.
