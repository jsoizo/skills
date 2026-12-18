export const BUDGET_EFFORT = {
  large: "xhigh",
  medium: "high",
  small: "medium",
}

export const EFFORT_LADDER = ["low", "medium", "high", "xhigh"]
const EFFORT_RANK = new Map(EFFORT_LADDER.map((effort, index) => [effort, index]))

export const ALIASES = new Set(["inherit-parent", "auto"])

export const ROLE_SPECS = [
  {
    label: "feature, refactoring",
    key: "feature-refactoring",
    kind: "poteto",
    defaults: [["claude-opus-5-5", "xhigh"]],
  },
  {
    label: "bug-fix",
    key: "bug-fix",
    kind: "poteto",
    defaults: [["claude-opus-5-5", "xhigh"]],
  },
  {
    label: "perf-issue",
    key: "perf-issue",
    kind: "poteto",
    defaults: [["claude-opus-5-5", "xhigh"]],
  },
  {
    label: "hillclimb",
    key: "hillclimb",
    kind: "poteto",
    defaults: [["claude-opus-5-5", "xhigh"]],
  },
  {
    label: "judgment and prose",
    key: "judgment-and-prose",
    kind: "poteto",
    defaults: [["claude-opus-5-5", "xhigh"]],
  },
  {
    label: "arena runners",
    key: "arena-runners",
    kind: "general",
    defaults: [
      ["claude-fable-5-2", "high"],
      ["claude-opus-5-5", "high"],
      ["gemini-4-neon", "xhigh"],
    ],
  },
  {
    label: "arena cross-judge pool",
    key: "arena-cross-judge-pool",
    kind: "general",
    readonly: true,
    defaults: [
      ["claude-opus-5-5", "high"],
      ["gemini-4-neon", "xhigh"],
    ],
  },
  {
    label: "swarm workers",
    key: "swarm-workers",
    kind: "general",
    defaults: [["claude-opus-5-5", "high"]],
  },
  {
    label: "interrogate reviewers",
    key: "interrogate-reviewers",
    kind: "general",
    defaults: [
      ["claude-fable-5-2", "high"],
      ["claude-opus-5-5", "high"],
      ["gemini-4-neon", "xhigh"],
    ],
  },
]

const ROLE_BY_LABEL = new Map(ROLE_SPECS.map((spec) => [spec.label, spec]))
const ALIAS_NORMALIZED = new Map([
  ["inherit-parent", "inherit-parent"],
  ["inherited-parent", "inherit-parent"],
  ["auto", "auto"],
])

export function shiftEffort(effort, budget) {
  const delta = { large: 0, medium: -1, small: -2 }[budget]
  if (delta === undefined) throw new Error(`Unknown budget: ${budget}`)
  const index = EFFORT_RANK.get(effort)
  if (index === undefined) throw new Error(`Unknown effort: ${effort}`)
  return EFFORT_LADDER[Math.max(0, index + delta)]
}

function meansModelRef(value) {
  return typeof value === "string" && value.includes("/") && !/\s/.test(value)
}

export function parseModelRef(ref) {
  const trimmed = ref.trim()
  const hash = trimmed.lastIndexOf("#")
  let base = trimmed
  let variant
  if (hash !== -1) {
    base = trimmed.slice(0, hash)
    variant = trimmed.slice(hash + 1)
  }
  const slash = base.indexOf("/")
  if (slash <= 0 || slash === base.length - 1 || !meansModelRef(trimmed)) return undefined
  if (variant !== undefined && !/^[A-Za-z0-9._-]+$/.test(variant)) return undefined
  return { ref: trimmed, providerID: base.slice(0, slash), modelSlash: base.slice(slash + 1), modelID: base.slice(slash + 1), base, variant }
}

export function normalizeValue(value) {
  if (typeof value !== "string") throw new Error("Role values must be strings")
  const trimmed = value.trim()
  const alias = ALIAS_NORMALIZED.get(trimmed)
  if (alias) return alias
  const parsed = parseModelRef(trimmed)
  if (!parsed) throw new Error(`Invalid OpenCode model reference: ${value}`)
  return trimmed
}

export function validateModelsConfig(config, available) {
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    throw new Error("models.json must be a JSON object")
  }
  if (config.schema !== 1) throw new Error("models.json schema must be 1")
  if (config.adapter !== "opencode") throw new Error('models.json adapter must be "opencode"')
  if (!(config.budget in BUDGET_EFFORT)) {
    throw new Error(`models.json budget must be one of: ${Object.keys(BUDGET_EFFORT).join(", ")}`)
  }
  if (config.defaults !== undefined && config.defaults !== 3) {
    throw new Error("models.json defaults must be 3 when present")
  }
  if (!config.roles || typeof config.roles !== "object" || Array.isArray(config.roles)) {
    throw new Error("models.json roles must be an object")
  }
  const roles = {}
  for (const [label, values] of Object.entries(config.roles)) {
    const spec = ROLE_BY_LABEL.get(label)
    if (!spec) throw new Error(`Unknown or retired role: ${label}`)
    if (!Array.isArray(values) || values.length === 0) {
      throw new Error(`Role "${label}" must have a non-empty list of model values`)
    }
    const normalized = values.map((value) => normalizeValue(value))
    for (const value of normalized) {
      if (ALIASES.has(value)) continue
      const parsed = parseModelRef(value)
      if (parsed.variant === "max") {
        throw new Error(`Variant "max" for "${label}" (${value}) is above the xhigh cap`)
      }
    }
    if (available && Array.isArray(available)) {
      for (const value of normalized) {
        if (ALIASES.has(value)) continue
        const parsed = parseModelRef(value)
        if (!parsed) throw new Error(`Invalid OpenCode model reference for "${label}": ${value}`)
        const model = available.find(
          (entry) => entry.providerID === parsed.providerID && entry.modelID === parsed.modelID,
        )
        if (!model) {
          throw new Error(`Model is not available in OpenCode for "${label}": ${parsed.base}`)
        }
        if (parsed.variant !== undefined && Array.isArray(model.variants) && !model.variants.includes(parsed.variant)) {
          throw new Error(
            `Variant "${parsed.variant}" is not available for ${parsed.base} (available: ${model.variants.join(", ") || "none"})`,
          )
        }
      }
    }
    roles[label] = normalized
  }
  return {
    schema: 1,
    adapter: "opencode",
    budget: config.budget,
    budgetEffort: config.budgetEffort || BUDGET_EFFORT[config.budget],
    defaults: 3,
    roles,
  }
}

export function providerRank(providerID) {
  if (providerID === "opencode") return 0
  if (providerID === "opencode-go") return 1
  return 2
}

export function resolveDefaultModel(available, baseModel, effort) {
  const candidates = available
    .filter((entry) => entry.modelID === baseModel || entry.modelID.endsWith(`/${baseModel}`))
    .sort((a, b) => providerRank(a.providerID) - providerRank(b.providerID) || a.providerID.localeCompare(b.providerID))
  const targetRank = EFFORT_RANK.get(effort)
  if (targetRank === undefined) return undefined
  for (const candidate of candidates) {
    const base = `${candidate.providerID}/${candidate.modelID}`
    if (!Array.isArray(candidate.variants)) {
      return `${base}#${effort}`
    }
    if (candidate.variants.length === 0) return base
    if (candidate.variants.includes(effort)) return `${base}#${effort}`
    const atOrBelow = candidate.variants
      .filter((variant) => EFFORT_RANK.has(variant) && EFFORT_RANK.get(variant) <= targetRank)
      .sort((a, b) => EFFORT_RANK.get(b) - EFFORT_RANK.get(a))
    if (atOrBelow.length > 0) return `${base}#${atOrBelow[0]}`
  }
  return undefined
}

export function buildDefaults(budget, available, currentConfig) {
  if (!(budget in BUDGET_EFFORT)) throw new Error(`Unknown budget: ${budget}`)
  const warnings = []
  const roles = {}
  const currentRoles =
    currentConfig?.roles && typeof currentConfig.roles === "object" && !Array.isArray(currentConfig.roles)
      ? currentConfig.roles
      : undefined
  const oldDefaultRoles =
    currentConfig && currentConfig.budget in BUDGET_EFFORT
      ? buildDefaults(currentConfig.budget, available).config.roles
      : undefined
  for (const spec of ROLE_SPECS) {
    if (currentRoles && Array.isArray(currentRoles[spec.label])) {
      const currentValues = currentRoles[spec.label].map((value) => normalizeValue(value))
      const oldDefaults = oldDefaultRoles?.[spec.label]
      const unchanged =
        oldDefaults &&
        currentValues.length === oldDefaults.length &&
        currentValues.every((value, index) => value === oldDefaults[index])
      if (!unchanged) {
        roles[spec.label] = currentValues
        continue
      }
    }
    const values = []
    for (const [baseModel, defaultEffort] of spec.defaults) {
      const effort = shiftEffort(defaultEffort, budget)
      const resolved = resolveDefaultModel(available, baseModel, effort)
      if (resolved) {
        values.push(resolved)
      } else {
        const fallback = "inherit-parent"
        values.push(fallback)
        warnings.push(
          `No available OpenCode model matched ${baseModel}@${effort} for "${spec.label}"; using ${fallback}. Choose a model for this role.`,
        )
      }
    }
    roles[spec.label] = values
  }
  return {
    config: {
      schema: 1,
      adapter: "opencode",
      budget,
      budgetEffort: BUDGET_EFFORT[budget],
      defaults: 3,
      roles,
    },
    warnings,
  }
}

export function roleAgentEntries(config) {
  const entries = []
  for (const spec of ROLE_SPECS) {
    const values = config.roles[spec.label]
    if (!values) continue
    const multiple = values.length > 1
    values.forEach((value, index) => {
      entries.push({
        spec,
        index,
        total: values.length,
        value,
        agentId: `pstack-role-${spec.key}${multiple ? `-${index + 1}` : ""}`,
      })
    })
  }
  return entries
}

function splitFrontmatter(text, label = "document") {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!match) throw new Error(`Missing YAML frontmatter in ${label}`)
  return { raw: match[0], yaml: match[1], body: text.slice(match[0].length) }
}

function quoted(value) {
  return JSON.stringify(value)
}

function generalRoleBody(adapterPath, spec, readonly) {
  const lines = [
    `> OpenCode adapter: read \`${adapterPath}\` before following any Cursor-specific tool, subagent, slash-command, model, or path instruction.`,
    "",
    `You are a pstack \`${spec.label}\` worker running in OpenCode. Follow the parent's kickoff brief and the pstack adapter.`,
    "This agent exists so the role's model can be configured in OpenCode. Do not run `/poteto-mode` itself.",
  ]
  if (readonly) {
    lines.push("This seat is a read-only judge: never edit or write project files; return findings only.")
  }
  return `${lines.join("\n")}\n`
}

export function renderRoleAgent(entry, { potetoAgentContent, adapterPath }) {
  const { spec, agentId, value } = entry
  const modelLine = ALIASES.has(value) ? null : `model: ${value}`
  const description = `pstack ${spec.label} role delegate${entry.total > 1 ? ` (seat ${entry.index + 1} of ${entry.total})` : ""} using ${value}.`
  const frontmatter = [
    "---",
    `name: ${agentId}`,
    `description: ${quoted(description)}`,
    "mode: subagent",
    ...(modelLine ? [modelLine] : []),
    ...(spec.readonly && spec.kind !== "poteto"
      ? ["permissions:", "  - action: edit", '    resource: "*"', "    effect: deny"]
      : []),
    "---",
    "",
  ].join("\n")
  let body
  if (spec.kind === "poteto") {
    body = splitFrontmatter(potetoAgentContent, "poteto-agent.md").body
  } else {
    body = generalRoleBody(adapterPath, spec, Boolean(spec.readonly))
  }
  return `${frontmatter}${body}${body.endsWith("\n") ? "" : "\n"}`
}

export function buildRoleArtifacts(config, { potetoAgentContent, adapterPath }) {
  const artifacts = new Map()
  const entries = roleAgentEntries(config)
  for (const entry of entries) {
    const content = renderRoleAgent(entry, { potetoAgentContent, adapterPath })
    artifacts.set(`agents/${entry.agentId}.md`, content)
  }
  const summaryLines = [
    "# pstack OpenCode model configuration",
    "# Role lines map to generated OpenCode subagents. Use the agent ID with the `subagent` tool; do not pass a per-call model.",
    `# defaults: 3`,
    `# budget: ${config.budget} (${config.budgetEffort || BUDGET_EFFORT[config.budget]})`,
    "",
  ]
  for (const spec of ROLE_SPECS) {
    const values = config.roles[spec.label]
    if (!values) continue
    const entriesForRole = entries.filter((entry) => entry.spec.label === spec.label)
    summaryLines.push(`${spec.label}: ${entriesForRole.map((entry) => `${entry.agentId} (${entry.value})`).join(", ")}`)
  }
  artifacts.set("pstack/pstack-models.md", `${summaryLines.join("\n")}\n`)
  return { artifacts, entries }
}

export function modelListOutput(available, search) {
  const needle = search?.toLowerCase()
  const lines = []
  for (const model of available) {
    const base = `${model.providerID}/${model.modelID}`
    if (needle && !base.toLowerCase().includes(needle) && !(model.variants || []).some((variant) => variant.toLowerCase().includes(needle))) {
      continue
    }
    const variants = Array.isArray(model.variants) && model.variants.length > 0 ? ` [${model.variants.join(", ")}]` : ""
    lines.push(`${base}${variants}`)
  }
  return lines.join("\n")
}

export function defaultFamilySummary(available) {
  const families = [
    ["claude-opus-5-5", "claude-opus-5-5"],
    ["claude-fable-5-2", "claude-fable-5-2"],
    ["gemini-4-neon", "gemini-4-neon"],
  ]
  const lines = [`OpenCode models: ${available.length} available across ${new Set(available.map((m) => m.providerID)).size} provider(s)`]
  for (const [label, base] of families) {
    const matches = available
      .filter((entry) => entry.modelID === base || entry.modelID.endsWith(`/${base}`))
      .sort((a, b) => providerRank(a.providerID) - providerRank(b.providerID) || a.providerID.localeCompare(b.providerID))
    if (matches.length === 0) {
      lines.push(`- ${label}: not available`)
    } else {
      const best = matches[0]
      const variants = Array.isArray(best.variants) && best.variants.length > 0 ? ` (variants: ${best.variants.join(", ")})` : ""
      lines.push(`- ${label}: ${best.providerID}/${best.modelID}${variants}`)
    }
  }
  return lines.join("\n")
}
