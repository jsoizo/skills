# pstack adapters

This package makes the official [pstack](https://github.com/cursor/plugins/tree/main/pstack) available in coding agents.

The official pstack source is vendored under `vendor/pstack` as a git subtree, pinned by
`packages/pstack/upstream.json`. Cursor, Claude Code, and Codex use the official plugin or its official
Claude Code-compatible harness tree. OpenCode uses the generated adapter in this package. The official
`cursor-team-kit` `deslop` skill (also from `cursor/plugins` at the same pinned commit) is vendored under
`packages/pstack/vendor/cursor-team-kit/` so `/deslop` resolves to the official skill.

## Harness support

| Harness | How it is supported |
| --- | --- |
| Cursor | Official pstack plugin. Nothing to do here. |
| Claude Code | Official `cursor/plugins` marketplace plugin (`pstack@cursor-plugins`). |
| Codex | Official `cursor/plugins` marketplace plugin (its Claude Code-compatible harness tree). |
| OpenCode | Generated adapter from `vendor/pstack` (skills, subagents, commands, and Cursor-to-OpenCode mapping). |

### Official harnesses (Claude Code / Codex)

Install the official plugin with each harness's own marketplace commands:

```sh
# Claude Code
claude plugin marketplace add cursor/plugins
claude plugin install pstack@cursor-plugins

# Codex
codex plugin marketplace add cursor/plugins
codex plugin add pstack@cursor-plugins
```

Check versions against the subtree lock, and refresh official marketplaces:

```sh
node packages/pstack/official.mjs
node packages/pstack/official.mjs --update
```

The check script warns when another enabled plugin named `pstack` exists in Codex. Disable or remove
non-official copies if their skills collide.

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
