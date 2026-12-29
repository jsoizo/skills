#!/usr/bin/env node
import { createHash } from "node:crypto"
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import { buildRoleArtifacts, validateModelsConfig } from "./models.mjs"

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(PACKAGE_DIR, "../..")
export const DEFAULT_SOURCE = path.join(REPO_ROOT, "vendor/pstack")
export const DEFAULT_OUT = path.join(REPO_ROOT, "dist/opencode")
export const ADAPTER_VERSION = "2"
export const INTENTIONAL_OVERRIDE_SKILLS = new Set(["deslop"])

export function defaultConfigDir() {
  const base = process.env.XDG_CONFIG_HOME || path.join(os.homedir(), ".config")
  return path.join(base, "opencode")
}

export function sha256(content) {
  return createHash("sha256").update(content).digest("hex")
}

function toPosix(value) {
  return value.split(path.sep).join("/")
}

export function readLock() {
  return JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, "upstream.json"), "utf8"))
}

export function walkFiles(root, prefix = "") {
  const result = []
  const entries = fs.readdirSync(path.join(root, prefix), { withFileTypes: true })
  entries.sort((a, b) => a.name.localeCompare(b.name))
  for (const entry of entries) {
    if (entry.name === ".DS_Store") continue
    const rel = prefix ? path.join(prefix, entry.name) : entry.name
    const full = path.join(root, rel)
    if (entry.isDirectory()) {
      result.push(...walkFiles(root, rel))
    } else if (entry.isFile()) {
      result.push(rel)
    } else {
      throw new Error(`Unsupported non-file entry in upstream tree: ${full}`)
    }
  }
  return result
}

export function splitFrontmatter(text, label = "file") {
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/)
  if (!match) throw new Error(`Missing YAML frontmatter in ${label}`)
  return {
    raw: match[0],
    yaml: match[1],
    body: text.slice(match[0].length),
  }
}

function parseScalar(value) {
  const trimmed = value.trim()
  if (trimmed.startsWith('"')) return JSON.parse(trimmed)
  if (trimmed.startsWith("'") && trimmed.endsWith("'")) {
    return trimmed.slice(1, -1).replaceAll("''", "'")
  }
  return trimmed
}

export function getField(yaml, key) {
  const line = yaml.split(/\r?\n/).find((entry) => entry.startsWith(`${key}:`))
  if (!line) return undefined
  return parseScalar(line.slice(key.length + 1))
}

export function removeFields(yaml, keys) {
  const remove = new Set(keys)
  return yaml
    .split(/\r?\n/)
    .filter((line) => {
      const match = line.match(/^([A-Za-z0-9_-]+):/)
      return !match || !remove.has(match[1])
    })
    .join("\n")
}

export function insertAfterFrontmatter(text, block, label) {
  const parts = splitFrontmatter(text, label)
  return `${parts.raw}\n${block}\n\n${parts.body}`
}

function adapterBlock(adapterPath, extra = "") {
  const suffix = extra ? ` ${extra}` : ""
  return `> OpenCode adapter: read \`${adapterPath}\` before following any Cursor-specific tool, subagent, slash-command, model, or path instruction.${suffix}`
}

export function adaptExternalLinks(text) {
  return text
    .replaceAll("](../../README.md)", "](../../pstack/upstream/README.md)")
    .replaceAll("](../../docs/", "](../../pstack/upstream/docs/")
}

function renderTemplate(template, configDir) {
  const pstackDir = path.join(configDir, "pstack")
  const skillsDir = path.join(configDir, "skills")
  const upstreamDir = path.join(pstackDir, "upstream")
  return template
    .replaceAll("{{CONFIG_DIR}}", configDir)
    .replaceAll("{{PSTACK_DIR}}", pstackDir)
    .replaceAll("{{SKILLS_DIR}}", skillsDir)
    .replaceAll("{{UPSTREAM_DIR}}", upstreamDir)
}

export function generateOpenCode({
  sourceDir = DEFAULT_SOURCE,
  outDir = DEFAULT_OUT,
  configDir = defaultConfigDir(),
} = {}) {
  const resolvedSource = path.resolve(sourceDir)
  const resolvedOut = path.resolve(outDir)
  const resolvedConfig = path.resolve(configDir)
  const lock = readLock()
  const templateDir = path.join(PACKAGE_DIR, "adapters")
  const adapterPath = path.join(resolvedConfig, "pstack/opencode-tools.md")
  const skillsDir = path.join(resolvedConfig, "skills")

  const pluginJson = JSON.parse(fs.readFileSync(path.join(resolvedSource, "plugin.json"), "utf8"))
  if (pluginJson.version !== lock.version) {
    throw new Error(
      `Upstream lock version ${lock.version} does not match vendor/pstack version ${pluginJson.version}. Update packages/pstack/upstream.json.`,
    )
  }

  const forbiddenOuts = new Set([
    path.parse(resolvedOut).root,
    path.resolve(REPO_ROOT),
    path.resolve(os.homedir()),
    path.resolve(os.homedir(), ".config"),
    path.resolve(os.homedir(), ".config/opencode"),
    path.resolve(DEFAULT_SOURCE),
  ])
  if (forbiddenOuts.has(resolvedOut)) {
    throw new Error(`Refusing to generate into protected directory: ${resolvedOut}`)
  }
  fs.rmSync(resolvedOut, { recursive: true, force: true })
  fs.mkdirSync(resolvedOut, { recursive: true })

  const files = {}
  const addFile = (rel, content, mode) => {
    const normalized = toPosix(rel)
    const dest = path.join(resolvedOut, normalized)
    fs.mkdirSync(path.dirname(dest), { recursive: true })
    fs.writeFileSync(dest, content)
    if (mode !== undefined) fs.chmodSync(dest, mode)
    files[normalized] = sha256(content)
  }

  const copyFile = (sourceFile, rel) => {
    const stat = fs.statSync(sourceFile)
    addFile(rel, fs.readFileSync(sourceFile), stat.mode & 0o777)
  }

  const copyTree = (sourceRoot, destPrefix, transform) => {
    for (const rel of walkFiles(sourceRoot)) {
      const sourceFile = path.join(sourceRoot, rel)
      const posixRel = toPosix(rel)
      const transformed = transform?.(posixRel, sourceFile)
      const destRel = path.join(destPrefix, rel)
      if (transformed !== undefined) {
        addFile(destRel, transformed, fs.statSync(sourceFile).mode & 0o777)
      } else {
        copyFile(sourceFile, destRel)
      }
    }
  }

  // Adapter docs and upstream reference material.
  const opencodeTools = renderTemplate(
    fs.readFileSync(path.join(templateDir, "opencode-tools.md"), "utf8"),
    resolvedConfig,
  )
  addFile("pstack/opencode-tools.md", opencodeTools, 0o644)
  const featureMatrix = renderTemplate(
    fs.readFileSync(path.join(templateDir, "FEATURE-MATRIX.md"), "utf8"),
    resolvedConfig,
  )
  addFile("pstack/FEATURE-MATRIX.md", featureMatrix, 0o644)
  copyFile(path.join(resolvedSource, "LICENSE"), "pstack/LICENSE")
  copyFile(path.join(resolvedSource, "README.md"), "pstack/upstream/README.md")
  copyFile(path.join(resolvedSource, "plugin.json"), "pstack/upstream/plugin.json")
  copyTree(path.join(resolvedSource, "docs"), "pstack/upstream/docs")
  copyFile(path.join(PACKAGE_DIR, "apply-models.mjs"), "pstack/tool/apply-models.mjs")
  copyFile(path.join(PACKAGE_DIR, "models.mjs"), "pstack/tool/models.mjs")

  // Skills. Extra skills from cursor-team-kit intentionally override same-ID skills from other sources.
  const skillSources = new Map()
  const upstreamSkillsDir = path.join(resolvedSource, "skills")
  for (const entry of fs.readdirSync(upstreamSkillsDir, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      skillSources.set(entry.name, { dir: path.join(upstreamSkillsDir, entry.name), origin: "pstack" })
    }
  }
  const teamKit = lock.cursorTeamKit
  if (teamKit) {
    const teamKitRoot = path.join(PACKAGE_DIR, "vendor/cursor-team-kit")
    copyFile(path.join(teamKitRoot, "LICENSE"), "pstack/LICENSES/cursor-team-kit-LICENSE")
    for (const id of teamKit.skills) {
      const dir = path.join(teamKitRoot, id)
      if (!fs.existsSync(path.join(dir, "SKILL.md"))) {
        throw new Error(`Vendored cursor-team-kit skill is missing: ${dir}`)
      }
      skillSources.set(id, { dir, origin: "cursor-team-kit" })
    }
  }
  const skillIds = [...skillSources.keys()].sort()
  if (skillIds.length === 0) throw new Error("No skills found in upstream tree")

  const skillDescriptions = new Map()
  for (const id of skillIds) {
    const source = skillSources.get(id)
    const sourceSkillDir = source.dir
    const skillFile = path.join(sourceSkillDir, "SKILL.md")
    const original = fs.readFileSync(skillFile, "utf8")
    const parts = splitFrontmatter(original, skillFile)
    const description = getField(parts.yaml, "description")
    if (!description) throw new Error(`Skill ${id} has no description`)
    skillDescriptions.set(id, description)
    let adapted
    if (source.origin === "cursor-team-kit") {
      adapted = original
    } else if (id === "setup-pstack") {
      const template = renderTemplate(
        fs.readFileSync(path.join(templateDir, "setup-pstack-opencode.md"), "utf8"),
        resolvedConfig,
      )
      adapted = `${parts.raw}\n${adapterBlock(adapterPath)}\n\n${template}`
    } else {
      adapted = adaptExternalLinks(insertAfterFrontmatter(original, adapterBlock(adapterPath), skillFile))
    }
    copyTree(sourceSkillDir, path.join("skills", id), (rel, sourceFile) => {
      if (rel === "SKILL.md") return adapted
      if (source.origin === "cursor-team-kit") return undefined
      if (rel.endsWith(".md")) return adaptExternalLinks(fs.readFileSync(sourceFile, "utf8"))
      return undefined
    })
  }

  // Agents.
  const sourceAgents = path.join(resolvedSource, "agents")
  const potetoOriginalPath = path.join(sourceAgents, "poteto-agent.md")
  const potetoParts = splitFrontmatter(fs.readFileSync(potetoOriginalPath, "utf8"), potetoOriginalPath)
  const potetoYaml = removeFields(potetoParts.yaml, ["is_background", "model", "mode"]).trimEnd()
  const potetoModePath = path.join(skillsDir, "poteto-mode/SKILL.md")
  const principlePath = path.join(skillsDir, "principle-<name>/SKILL.md")
  const oldPathRule =
    /Use the absolute path your parent gave you\. With no path, before any other work, search `~\/\.cursor\/plugins\/`[\s\S]*?whenever you apply that principle\./
  if (!oldPathRule.test(potetoParts.body)) {
    throw new Error("poteto-agent.md no longer contains the expected Cursor plugin search rule")
  }
  const newPathRule = `Use the absolute path your parent gave you. With no path, read \`${potetoModePath}\` in full before any other work. Before following that skill or any pstack skill, read \`${adapterPath}\` and apply its Cursor-to-OpenCode mapping. Your skill catalog hides pstack skills, so load them by reading their \`SKILL.md\` paths directly. If the file does not exist, stop and tell your parent. Navigate to a leaf \`principle-*\` skill at \`${principlePath}\` whenever you apply that principle.`
  const potetoBody = potetoParts.body.replace(oldPathRule, newPathRule)
  const potetoAgent = `---\n${potetoYaml}\nmode: subagent\n---\n\n${adapterBlock(adapterPath)}\n\n${potetoBody}`
  addFile("agents/poteto-agent.md", potetoAgent, 0o644)

  const sickoOriginalPath = path.join(sourceAgents, "comment-sicko.md")
  const sickoParts = splitFrontmatter(fs.readFileSync(sickoOriginalPath, "utf8"), sickoOriginalPath)
  const sickoYaml = removeFields(sickoParts.yaml, ["mode", "permissions", "is_background", "model"]).trimEnd()
  const sickoAgent = [
    "---",
    sickoYaml,
    "mode: subagent",
    "permissions:",
    '  - action: edit',
    '    resource: "*"',
    "    effect: deny",
    "---",
    "",
    adapterBlock(
      adapterPath,
      "This subagent is read-only in OpenCode: never edit or write files; report findings only.",
    ),
    "",
    sickoParts.body,
  ].join("\n")
  addFile("agents/comment-sicko.md", sickoAgent, 0o644)

  const modelsConfigPath = path.join(resolvedConfig, "pstack/models.json")
  let modelsConfig
  let roleEntries = []
  if (fs.existsSync(modelsConfigPath)) {
    modelsConfig = validateModelsConfig(JSON.parse(fs.readFileSync(modelsConfigPath, "utf8")))
    const built = buildRoleArtifacts(modelsConfig, {
      potetoAgentContent: potetoAgent,
      adapterPath,
    })
    roleEntries = built.entries
    for (const [rel, content] of [...built.artifacts.entries()].sort(([a], [b]) => a.localeCompare(b))) {
      addFile(rel, content, 0o644)
    }
  }

  // Commands for user-facing skills (everything except the internal principle leaves).
  const commandIds = skillIds.filter((id) => !id.startsWith("principle-"))
  for (const id of commandIds) {
    const description = skillDescriptions.get(id)
    const skillPath = path.join(skillsDir, id, "SKILL.md")
    const origin = skillSources.get(id).origin
    const originLabel = origin === "cursor-team-kit" ? "official cursor-team-kit" : "official pstack"
    const lines = [
      "---",
      `description: ${JSON.stringify(description)}`,
      "---",
      "",
      `You are invoking the ${originLabel} skill \`${id}\` through its OpenCode adapter.`,
      "",
      `1. Read \`${adapterPath}\` and follow its Cursor-to-OpenCode mapping for tools, subagents, slash-command references, models, and paths.`,
      `2. Read \`${skillPath}\` in full, then follow that skill for the user's request. Supporting files are relative to that skill directory.`,
      `3. When the skill references another pstack skill as \`/name\`, read \`${skillsDir}/<name>/SKILL.md\` in full instead of treating it as an OpenCode slash command.`,
    ]
    if (id === "poteto-mode") {
      lines.push(
        "4. Run this playbook in the current session. Do not spawn `poteto-agent` to run `poteto-mode` itself.",
      )
    }
    lines.push("", "User request:", "$ARGUMENTS", "")
    addFile(`commands/${id}.md`, lines.join("\n"), 0o644)
  }

  const sortedFiles = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
  const manifest = {
    schema: 1,
    adapter: "opencode",
    adapterVersion: ADAPTER_VERSION,
    source: {
      repository: lock.repository,
      path: lock.path,
      ref: lock.ref,
      commit: lock.commit,
      splitCommit: lock.splitCommit,
      version: pluginJson.version,
      cursorTeamKit: lock.cursorTeamKit
        ? {
            repository: lock.cursorTeamKit.repository,
            path: lock.cursorTeamKit.path,
            commit: lock.cursorTeamKit.commit,
            version: lock.cursorTeamKit.version,
            skills: lock.cursorTeamKit.skills,
          }
        : undefined,
    },
    files: sortedFiles,
  }
  addFile("pstack/manifest.json", `${JSON.stringify(manifest, null, 2)}\n`, 0o644)

  return {
    outDir: resolvedOut,
    configDir: resolvedConfig,
    manifest,
    counts: {
      skills: skillIds.length,
      agents: 2,
      roleAgents: roleEntries.length,
      commands: commandIds.length,
      files: Object.keys(sortedFiles).length,
    },
    modelsConfigured: Boolean(modelsConfig),
  }
}

function parseArgs(argv) {
  const args = { outDir: DEFAULT_OUT, configDir: defaultConfigDir(), sourceDir: DEFAULT_SOURCE }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--out") args.outDir = path.resolve(argv[++index])
    else if (arg === "--config-dir") args.configDir = path.resolve(argv[++index])
    else if (arg === "--source") args.sourceDir = path.resolve(argv[++index])
    else if (arg === "--help" || arg === "-h") args.help = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return args
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(
      "Usage: node generate.mjs [--out dist/opencode] [--config-dir ~/.config/opencode] [--source vendor/pstack]",
    )
    process.exit(0)
  }
  const result = generateOpenCode(args)
  console.log(
    `Generated OpenCode pstack files in ${result.outDir}: ${result.counts.skills} skills, ${result.counts.agents} agents, ${result.counts.commands} commands, ${result.counts.files} files.`,
  )
}
