# Setup pstack in Copilot CLI

pstack is already installed. Copilot CLI controls the session model with
`/model` and subagent preferences with `/subagents`. Tell the user to use
those controls if they want to change the defaults. Do not write
`~/.cursor/rules/pstack-models.mdc` or invent per-role settings.

Subagents follow the current Copilot runtime and session instructions.
Multi-model panels may have reduced coverage; report that when applicable.
