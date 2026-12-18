#!/usr/bin/env node
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { createHash } from "node:crypto"
import { fileURLToPath } from "node:url"
import {
  buildDefaults,
  buildRoleArtifacts,
  defaultFamilySummary,
  modelListOutput,
  validateModelsConfig,
} from "./models.mjs"

const MODULE_DIR = path.dirname(fileURLToPath(import.meta.url))

function sha256(content) {
  return createHash("sha256").update(content).digest("hex")
}

function resolveConfigDir(explicit) {
  if (explicit) return path.resolve(explicit)
  if (process.env.PSTACK_OPENCODE_CONFIG_DIR) return path.resolve(process.env.PSTACK_OPENCODE_CONFIG_DIR)
  // Installed layout: <configDir>/pstack/tool/apply-models.mjs
  const candidate = path.resolve(MODULE_DIR, "../..")
  if (fs.existsSync(path.join(candidate, "pstack/manifest.json"))) return candidate
  const base = process.env.XDG_CONFIG_HOME || path.join(process.env.HOME || "", ".config")
  return path.join(base, "opencode")
}

export function loadAvailableModels() {
  const api = spawnSync("opencode", ["api", "get", "/api/model"], {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  })
  if (!api.error && api.status === 0) {
    try {
      const payload = JSON.parse(api.stdout)
      const entries = (payload.data || [])
        .filter((model) => model.enabled !== false && (model.type === undefined || model.type === "chat"))
        .map((model) => ({
          providerID: model.providerID,
          modelID: model.modelID || model.id,
          variants: Array.isArray(model.variants) ? model.variants.map((variant) => variant.id) : [],
        }))
      if (entries.length > 0) return entries
    } catch {
      // Fall through to the CLI list.
    }
  }
  const cli = spawnSync("opencode", ["models"], { encoding: "utf8", maxBuffer: 16 * 1024 * 1024 })
  if (cli.error || cli.status !== 0) {
    throw new Error("Could not list OpenCode models. Run `opencode models` or check the OpenCode service.")
  }
  const entries = []
  for (const line of cli.stdout.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith("DESCRIPTION") || trimmed.includes(" ")) continue
    const slash = trimmed.indexOf("/")
    if (slash <= 0) continue
    entries.push({
      providerID: trimmed.slice(0, slash),
      modelID: trimmed.slice(slash + 1),
      variants: null,
    })
  }
  if (entries.length === 0) throw new Error("No OpenCode models were detected")
  return entries
}

function readManifest(configDir) {
  const manifestPath = path.join(configDir, "pstack/manifest.json")
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`pstack manifest not found at ${manifestPath}. Install pstack for OpenCode first.`)
  }
  return { manifestPath, manifest: JSON.parse(fs.readFileSync(manifestPath, "utf8")) }
}

function readCurrentModelsConfig(configDir) {
  const configPath = path.join(configDir, "pstack/models.json")
  if (!fs.existsSync(configPath)) return undefined
  return JSON.parse(fs.readFileSync(configPath, "utf8"))
}

export function applyModels({ configDir, config, available, writeConfigFile = true } = {}) {
  const resolvedConfigDir = path.resolve(configDir)
  const validated = validateModelsConfig(config, available)
  const potetoAgentPath = path.join(resolvedConfigDir, "agents/poteto-agent.md")
  if (!fs.existsSync(potetoAgentPath)) {
    throw new Error(`Installed base agent not found: ${potetoAgentPath}`)
  }
  const adapterPath = path.join(resolvedConfigDir, "pstack/opencode-tools.md")
  const { manifestPath, manifest } = readManifest(resolvedConfigDir)
  const { artifacts, entries } = buildRoleArtifacts(validated, {
    potetoAgentContent: fs.readFileSync(potetoAgentPath, "utf8"),
    adapterPath,
  })

  const warnings = []
  const conflicts = []
  for (const [rel, content] of artifacts.entries()) {
    const target = path.join(resolvedConfigDir, rel)
    if (!fs.existsSync(target)) continue
    const oldHash = manifest.files?.[rel]
    if (oldHash && sha256(fs.readFileSync(target)) === oldHash) continue
    if (oldHash && sha256(Buffer.from(content)) === oldHash) continue
    conflicts.push(rel)
  }
  if (conflicts.length > 0) {
    throw new Error(
      `Refusing to write generated role agents because unmanaged or locally modified files exist: ${conflicts.join(", ")}`,
    )
  }
  const oldRolePaths = Object.keys(manifest.files || {}).filter(
    (rel) => /^agents\/pstack-role-[^/\\]*\.md$/.test(rel) || rel === "pstack/pstack-models.md",
  )
  const removableRolePaths = []
  const obsoleteConflicts = []
  for (const rel of oldRolePaths) {
    if (artifacts.has(rel)) continue
    const target = path.join(resolvedConfigDir, rel)
    if (fs.existsSync(target)) {
      const currentHash = sha256(fs.readFileSync(target))
      if (currentHash === manifest.files[rel]) {
        removableRolePaths.push(rel)
      } else {
        obsoleteConflicts.push(rel)
      }
    } else {
      removableRolePaths.push(rel)
    }
  }
  if (obsoleteConflicts.length > 0) {
    throw new Error(
      `Refusing to apply pstack model configuration because obsolete role files were modified locally: ${obsoleteConflicts.join(", ")}. Restore or remove them before retrying.`,
    )
  }
  for (const rel of removableRolePaths) {
    const target = path.join(resolvedConfigDir, rel)
    fs.rmSync(target, { force: true })
    delete manifest.files[rel]
  }

  if (writeConfigFile) {
    const configPath = path.join(resolvedConfigDir, "pstack/models.json")
    fs.mkdirSync(path.dirname(configPath), { recursive: true })
    fs.writeFileSync(configPath, `${JSON.stringify(validated, null, 2)}\n`)
    fs.chmodSync(configPath, 0o644)
  }

  for (const [rel, content] of [...artifacts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
    const target = path.join(resolvedConfigDir, rel)
    fs.mkdirSync(path.dirname(target), { recursive: true })
    fs.writeFileSync(target, content)
    fs.chmodSync(target, 0o644)
    manifest.files[rel] = sha256(content)
  }
  manifest.files = Object.fromEntries(Object.entries(manifest.files).sort(([a], [b]) => a.localeCompare(b)))
  fs.writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`)

  return {
    config: validated,
    entries,
    warnings,
    files: [...artifacts.keys()].sort(),
  }
}

function parseArgs(argv) {
  const args = { command: argv[0], configDir: undefined, budget: undefined, file: undefined, search: undefined }
  for (let index = 1; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--config-dir") args.configDir = argv[++index]
    else if (arg === "--budget") args.budget = argv[++index]
    else if (arg === "--file") args.file = argv[++index]
    else if (arg === "--search") args.search = argv[++index]
    else if (arg === "--help" || arg === "-h") args.help = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return args
}

function printHelp() {
  console.log(`Usage:
  node apply-models.mjs detect [--config-dir DIR]
  node apply-models.mjs list [--search TEXT]
  node apply-models.mjs defaults --budget large|medium|small
  node apply-models.mjs apply [--config-dir DIR] [--budget large|medium|small | --file FILE]

The default config directory is resolved from this installed script location, or PSTACK_OPENCODE_CONFIG_DIR / XDG_CONFIG_HOME.`)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const args = parseArgs(process.argv.slice(2))
    if (args.help || !args.command) {
      printHelp()
      process.exit(args.help ? 0 : 2)
    }
    if (args.command === "detect") {
      const available = loadAvailableModels()
      console.log(defaultFamilySummary(available))
      console.log(
        "Run `defaults --budget <large|medium|small>` to propose role models, or `list --search <text>` to inspect available models and variants.",
      )
    } else if (args.command === "list") {
      const available = loadAvailableModels()
      console.log(modelListOutput(available, args.search))
    } else if (args.command === "defaults") {
      if (!args.budget) throw new Error("defaults requires --budget large|medium|small")
      const available = loadAvailableModels()
      const configDir = resolveConfigDir(args.configDir)
      const current = readCurrentModelsConfig(configDir)
      const currentValidated = current ? validateModelsConfig(current) : undefined
      const { config, warnings } = buildDefaults(args.budget, available, currentValidated)
      for (const warning of warnings) console.error(`Warning: ${warning}`)
      console.log(JSON.stringify(config, null, 2))
    } else if (args.command === "apply") {
      const configDir = resolveConfigDir(args.configDir)
      const available = loadAvailableModels()
      let config
      if (args.budget) {
        const current = readCurrentModelsConfig(configDir)
        const currentValidated = current ? validateModelsConfig(current) : undefined
        const built = buildDefaults(args.budget, available, currentValidated)
        config = built.config
        for (const warning of built.warnings) console.error(`Warning: ${warning}`)
      } else {
        const configPath = args.file ? path.resolve(args.file) : path.join(configDir, "pstack/models.json")
        if (!fs.existsSync(configPath)) throw new Error(`Model config not found: ${configPath}`)
        config = JSON.parse(fs.readFileSync(configPath, "utf8"))
      }
      const result = applyModels({ configDir, config, available })
      console.log(
        `Applied pstack model configuration in ${configDir}: budget ${result.config.budget} (${result.config.budgetEffort}), ${result.entries.length} role agents, ${result.files.length} files updated.`,
      )
      for (const entry of result.entries) {
        console.log(`  ${entry.spec.label}: ${entry.agentId} -> ${entry.value}`)
      }
      for (const warning of result.warnings) console.warn(`Warning: ${warning}`)
    } else {
      throw new Error(`Unknown command: ${args.command}`)
    }
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
