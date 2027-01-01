# pstack adapters

This package makes the official [pstack](https://github.com/cursor/plugins/tree/main/pstack) available in coding agents.

The official pstack source is vendored under `vendor/pstack` as a git subtree, pinned by
`packages/pstack/upstream.json`. Cursor and Claude Code use the official plugin.
Codex, OpenCode, Antigravity, and Copilot CLI use the generated adapters in this package.
The official
`cursor-team-kit` `deslop` skill (also from `cursor/plugins` at the same pinned commit) is vendored under
`packages/pstack/vendor/cursor-team-kit/` so `/deslop` resolves to the official skill.

## Harness support

| Harness | How it is supported |
| --- | --- |
| Cursor | Official pstack plugin. Nothing to do here. |
| Claude Code | Official `cursor/plugins` marketplace plugin (`pstack@cursor-plugins`). |
| Codex | Generated skills and agents from `vendor/pstack`, with Cursor-to-Codex mapping. |
| OpenCode | Generated adapter from `vendor/pstack` (skills, subagents, commands, and Cursor-to-OpenCode mapping). |
| Antigravity | Generated native plugin from `vendor/pstack` (`plugin.json`, skills, subagents, and Cursor-to-Antigravity mapping). |
| Copilot CLI | Generated skills and agents from `vendor/pstack`, with Cursor-to-Copilot mapping. |

### Copilot CLI

Install the adapted skills and agents into `~/.copilot` (or `$COPILOT_HOME`):

```sh
node packages/pstack/install.mjs --harness copilot --dry-run
node packages/pstack/install.mjs --harness copilot
```

Start a new Copilot CLI session, then invoke `/poteto-mode`, `/how`, `/why`,
or another pstack skill. Re-run the installer after updating the vendored
source. It refuses to overwrite unmanaged or locally modified files and checks
`~/.agents/skills` for duplicate skill names. `--config-dir <dir>` selects
another Copilot home; `--force` permits overwriting conflicts.
The installer never writes through symlinks inside the Copilot home, even with
`--force`.

The adapter installs pstack's skills and its `poteto-agent` and read-only
`comment-sicko` agents without replacing the existing `deslop` skill.
`/setup-pstack` points to Copilot's `/model` and `/subagents` controls rather
than configuring Cursor model names. Cursor cloud agents, Automations, and
other Cursor-only features are unavailable; model panels and transcript-based
skills may have reduced coverage. See `~/.copilot/pstack/copilot-tools.md`
for the mapping and limitations.

### Codex

From the repository root:

```sh
node packages/pstack/install.mjs --harness codex --dry-run
node packages/pstack/install.mjs --harness codex
```

The installer writes to `~/.codex` (or `$CODEX_HOME`), with skills in
`skills/`, custom agents in `agents/`, and `pstack/codex-tools.md` loaded
by each pstack skill. Re-run the installer to update. It tracks installed
files in `pstack/manifest.json` and checks for file conflicts and duplicate
skills in `~/.agents/skills`.

If you already have a pstack plugin installed in Codex, uninstall it to avoid
duplicate skills.
Open a new Codex session and invoke `$poteto-mode`, `$how`, or `$setup-pstack`.

`$setup-pstack` writes the optional `pstack-models.md` in the Codex home.
To carry over settings that Codex used from a Cursor `.mdc` file, copy the
role and `# budget` lines into the new file. Leave out the Cursor frontmatter
and use model IDs available in Codex. Reinstalls preserve this file.

### Claude Code

Install the official plugin:

```sh
claude plugin marketplace add cursor/plugins
claude plugin install pstack@cursor-plugins
```

### Official plugin checks

Check official plugin versions against the subtree lock, or refresh their marketplaces:

```sh
node packages/pstack/official.mjs
node packages/pstack/official.mjs --update
```

The check script reports other enabled Codex pstack installs alongside the official plugin.

### Antigravity

Generate and install pstack as a native Antigravity plugin under `~/.gemini/config/plugins/pstack`:

```sh
node packages/pstack/install.mjs --harness antigravity --dry-run
node packages/pstack/install.mjs --harness antigravity
agy plugin validate ~/.gemini/config/plugins/pstack --strict
```

Useful options:

```sh
node packages/pstack/install.mjs --harness antigravity --config-dir /path/to/gemini/config
node packages/pstack/install.mjs --harness antigravity --force
node packages/pstack/antigravity.mjs --out dist/antigravity/pstack
```

The installer writes only its managed plugin directory:

```text
~/.gemini/config/plugins/pstack/
├── plugin.json                     # native Antigravity manifest (no Agent Plugins $schema)
├── assets/logo.png                 # plugin logo
├── skills/<pstack-skill>/...       # 60 official pstack skills, full directories
├── agents/poteto-agent.md          # Cursor model/is_background removed
├── agents/comment-sicko.md         # read-only review instruction
└── pstack/
    ├── antigravity-tools.md        # Cursor-to-Antigravity mapping
    ├── FEATURE-MATRIX.md
    ├── LICENSE
    ├── manifest.json               # source commit, version, file hashes
    └── upstream/                   # README, plugin.json, docs
```

- `cursor-team-kit`'s `deslop` is not bundled so it does not shadow a global `~/.agents/skills/deslop` installation.
- Optional per-role model choices live at `~/.gemini/config/pstack-models.md`, outside the managed plugin directory so reinstalls preserve them.
- Start a new Antigravity session after installing so the plugin is discovered.

### OpenCode

Generate and install pstack into `~/.config/opencode`:

```sh
node packages/pstack/install.mjs --harness opencode --dry-run
node packages/pstack/install.mjs --harness opencode
```

Useful options:

```sh
node packages/pstack/install.mjs --config-dir /path/to/opencode
node packages/pstack/install.mjs --force
node packages/pstack/generate.mjs --out dist/opencode --config-dir ~/.config/opencode
```

The installer writes only its managed files:

```text
~/.config/opencode/
├── skills/<pstack-skill>/...       # 60 official pstack skills, full directories
├── skills/deslop/SKILL.md          # official cursor-team-kit deslop (overrides other global deslop)
├── agents/poteto-agent.md
├── agents/comment-sicko.md
├── agents/pstack-role-*.md         # generated after /setup-pstack
├── commands/<user-skill>.md        # 37 entry-point commands
└── pstack/
    ├── opencode-tools.md           # Cursor-to-OpenCode mapping
    ├── FEATURE-MATRIX.md
    ├── models.json                 # written by /setup-pstack
    ├── pstack-models.md            # role -> generated subagent map
    ├── tool/apply-models.mjs       # setup-pstack helper
    ├── tool/models.mjs
    ├── LICENSE
    ├── LICENSES/cursor-team-kit-LICENSE
    ├── manifest.json               # source commit, version, file hashes
    └── upstream/                   # README, plugin.json, docs
```

It does not edit `opencode.jsonc` or `AGENTS.md`. Existing unmanaged or locally modified target
files abort the install unless `--force` is passed. The installer also checks global Claude Code and
shared agent skill directories for duplicate skill IDs. Re-running the installer is idempotent and
removes only unchanged files listed in the previous manifest.

In OpenCode:

- Use `/poteto-mode`, `/how`, `/why`, and the other generated commands as user entry points.
- `poteto-agent` and `comment-sicko` are installed as subagents; `comment-sicko` has edits denied.
- Skills retain their official `disable-model-invocation` frontmatter. Commands and skill instructions
  load them by reading their `SKILL.md` files.
- Run `/setup-pstack` to choose a budget and configure OpenCode model references
  (`provider/model#variant`) per role. It writes `~/.config/opencode/pstack/models.json`,
  generates `pstack-role-*` subagents whose frontmatter pins each role/seat model, and writes
  `pstack/pstack-models.md` for the skills to route role work to those agents. Before setup, or for
  roles set to `inherit-parent` / `auto`, subagents inherit the parent session model.
- The helper also supports direct inspection and application from a shell:

  ```sh
  node ~/.config/opencode/pstack/tool/apply-models.mjs detect
  node ~/.config/opencode/pstack/tool/apply-models.mjs defaults --budget large
  node ~/.config/opencode/pstack/tool/apply-models.mjs apply --budget large
  ```

- Cursor model slugs are never sent to OpenCode. Multi-model `arena` / `interrogate` panels use one
  generated seat subagent per configured role entry; if every seat resolves to the same model/vendor,
  the adapter reports the reduced coverage instead of pretending they differ. See
  `adapters/FEATURE-MATRIX.md` for the full capability matrix.

## Update installed adapters on pull

After the initial installation, enable this repository's hooks once per clone:

```sh
git config --local core.hooksPath packages/pstack/hooks
```

If the clone already uses Git hooks, add `node packages/pstack/sync-installed.mjs`
to its `post-merge` and rebase `post-rewrite` hooks. The hooks check for an
installed manifest in each adapter's standard configuration directory, including
supported home overrides such as `CODEX_HOME`, and update the installations
they find. For a custom `--config-dir`, use that adapter's install command
with the same directory.

The hooks run after a pull updates the checked-out branch. They keep local edits
when the generated file has not changed and report conflicts when the same file
changed on both sides. Run `node packages/pstack/sync-installed.mjs` to sync
on demand or retry after resolving a conflict. Open a new session to pick up
updated skills. Cursor and Claude Code manage their official plugins separately.

## Upstream subtree updates

`vendor/pstack` contains only the official `pstack/` directory, imported through a filtered split
branch so the rest of the `cursor/plugins` monorepo is not vendored.

Update on a clean working tree:

```sh
packages/pstack/scripts/update-upstream.sh
# or pin a specific upstream ref
packages/pstack/scripts/update-upstream.sh <ref-or-commit>
```

The script creates a filtered split branch from `cursor/plugins`, pulls it into `vendor/pstack` with
`git subtree pull --squash`, and updates `packages/pstack/upstream.json` with the upstream commit,
split commit, and version. Never edit files under `vendor/pstack` directly; adapter changes belong in
`packages/pstack/`.

## Tests

```sh
node --test packages/pstack/test/pstack.test.mjs
```

The tests cover the generated tree, frontmatter preservation, executable bits, adapter links,
deterministic output, manifest hashes, install idempotency, conflict handling, dry-run, cleanup,
budgeted role defaults, model/variant validation, role subagent generation, and installer
compatibility after `/setup-pstack` applies a model configuration.
