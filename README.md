# skills

Agent skills that follow the [Agent Skills](https://agentskills.io) format. They work with any compatible agent, including Claude Code and Codex.

## Skills

| Skill | Description |
| --- | --- |
| [deslop](skills/deslop/SKILL.md) | Review current code changes after implementation and remove needless comments and complexity while preserving behavior and contracts. |
| [japanese-engineering-editor](skills/japanese-engineering-editor/SKILL.md) | Translate English engineering content into natural Japanese, or rewrite stiff, literal Japanese, while preserving technical meaning. |
| [kotlin-code-review](skills/kotlin-code-review/SKILL.md) | Review Kotlin changes for design under Functional Core, Imperative Shell: pure decisions, states in types, failures, boundaries and library APIs. Reports findings without editing code. |
| [visual-compare](skills/visual-compare/SKILL.md) | Compare two sets of same-framed screenshots (before/after, Figma vs implementation) and build an HTML page with side-by-side, slider, overlay, blink and pixel-diff views. Requires Bun. |
| [talkback](skills/talkback/SKILL.md) | Read a Claude Code or Codex session's replies aloud with macOS `say`, toggled per session. Code blocks and tables are summarized and English is read in katakana. Requires Bun. |

## Layout

```text
skills/
└── <skill-name>/
    ├── SKILL.md        # required: frontmatter (name, description) + instructions
    ├── scripts/        # optional: executable helpers the instructions call
    ├── assets/         # optional: templates and other files used in output
    ├── references/     # optional: docs loaded on demand
    └── agents/         # optional: agent-specific metadata (e.g. openai.yaml for Codex)
```

## Other packages

- [pstack](packages/pstack/README.md): adapters for Codex, OpenCode, Antigravity, and Copilot CLI, and
  checks for official plugin installs. The upstream pstack tree is vendored under `vendor/pstack`.

## Installation

With the [skills CLI](https://github.com/vercel-labs/skills):

```sh
npx skills add jsoizo/skills
```

Or clone the repository and symlink a skill into your agent's skills directory:

```sh
git clone https://github.com/jsoizo/skills.git
mkdir -p ~/.agents/skills ~/.claude/skills
ln -s "$PWD/skills/skills/japanese-engineering-editor" ~/.agents/skills/japanese-engineering-editor
ln -s ../../.agents/skills/japanese-engineering-editor ~/.claude/skills/japanese-engineering-editor
```
