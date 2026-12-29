# pstack on Antigravity: feature matrix

This matrix describes the Antigravity plugin adapter generated from the official
pstack tree in `vendor/pstack`.

| Area | Status | Notes |
| --- | --- | --- |
| Skills, playbooks, references, scripts | Supported | All 60 official pstack skills are installed under `{{SKILLS_DIR}}/`. Skills keep their original frontmatter plus an Antigravity adapter note. |
| Native plugin manifest | Supported | Root `plugin.json` without the Agent Plugins `$schema` (so it loads natively regardless of feature flag) and bundled `assets/logo.png`. |
| `poteto-mode` in the current chat | Supported | Run it in the current session, never as a `poteto-agent` runner. |
| Code delegate `poteto-agent` | Supported | Installed under `agents/poteto-agent.md` without Cursor `model` / `is_background` fields. Inherits parent model unless configured. |
| Read-only `comment-sicko` | Supported | Installed under `agents/comment-sicko.md` with read-only instruction; verify `git status` after running. |
| Background subagents | Supported | `invoke_subagent` runs in the background and notifies the parent automatically. |
| Subagent continuation | Supported | Use `send_message` with the subagent's `conversationId`. |
| Role-specific models and reasoning effort | Degraded / configurable | `/setup-pstack` writes `{{MODELS_FILE}}` using Antigravity model values from `agy models` / `invoke_subagent`. Default is `inherit`. Cursor model slugs are never sent. |
| Multi-model `arena` / `interrogate` panels | Degraded when single-vendor | Reports reduced coverage when available models share one vendor or resolve to the same model. |
| `AskQuestion` | Supported | Maps to Antigravity's `ask_question`. |
| Todolists | Supported | Maps to Antigravity's `update_steps`. |
| Transcript mining (`recall`, `automate-me`, `correct`) | Degraded | Cursor transcript paths are unavailable; use current session context or ask the user. |
| Cursor cloud agents | Degraded / skipped | `Workspace: "branch"` / `"share"` provides local isolation only; skip steps requiring Cursor's cloud service. |
| Cursor Automations and Bugbot-specific steps | Unsupported / skipped | Use `Skipped in Antigravity: <step>. <reason>.`. |
| `cursor-team-kit` `deslop` | External | Not bundled to avoid colliding with global `~/.agents/skills/deslop`. Uses an installed `deslop` skill if present, else skips. |
| `cursor-team-kit` `control-ui` / `control-cli` | Not bundled | Skip those steps with the documented skip line and report them. |
| PR creation and triage | Supported | Use forge commands such as `gh` in place of Cursor's built-in PR tool. |
