#!/usr/bin/env node
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  DEFAULT_SOURCE,
  adaptExternalLinks,
  getField,
  insertAfterFrontmatter,
  readLock,
  removeFields,
  sha256,
  splitFrontmatter,
  walkFiles,
} from "./generate.mjs"

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
const REPO_ROOT = path.resolve(PACKAGE_DIR, "../..")
const MANIFEST_REL = "pstack/manifest.json"
export const ANTIGRAVITY_ADAPTER_VERSION = "1"
export const DEFAULT_ANTIGRAVITY_OUT = path.join(REPO_ROOT, "dist/antigravity/pstack")

export function defaultAntigravityConfigDir(homeDir = os.homedir()) {
  return path.join(homeDir, ".gemini/config")
}

export function defaultAntigravityPluginDir(configDir = defaultAntigravityConfigDir()) {
  return path.join(configDir, "plugins/pstack")
}

function toPosix(value) {
  return value.split(path.sep).join("/")
}

function hashFile(file) {
  return sha256(fs.readFileSync(file))
}

function isSafeRelativePath(rel) {
  if (typeof rel !== "string" || rel.length === 0 || rel.includes("\0") || rel.includes("\\")) return false
  if (path.posix.isAbsolute(rel)) return false
  const normalized = path.posix.normalize(rel)
  return normalized === rel && normalized !== "." && normalized !== ".." && !normalized.startsWith("../")
}

function resolveInside(root, rel) {
  if (!isSafeRelativePath(rel)) return undefined
  return path.resolve(root, ...rel.split("/"))
}

function adapterBlock(adapterPath, extra = "") {
  const suffix = extra ? ` ${extra}` : ""
  return `> Antigravity adapter: read \`${adapterPath}\` before following any Cursor-specific tool, subagent, slash-command, model, or path instruction.${suffix}`
}

function renderTemplate(template, { configDir, pluginDir }) {
  const pstackDir = path.join(pluginDir, "pstack")
  const skillsDir = path.join(pluginDir, "skills")
  const upstreamDir = path.join(pstackDir, "upstream")
  const modelsFile = path.join(configDir, "pstack-models.md")
  return template
    .replaceAll("{{CONFIG_DIR}}", configDir)
    .replaceAll("{{PLUGIN_DIR}}", pluginDir)
    .replaceAll("{{PSTACK_DIR}}", pstackDir)
    .replaceAll("{{SKILLS_DIR}}", skillsDir)
    .replaceAll("{{UPSTREAM_DIR}}", upstreamDir)
    .replaceAll("{{MODELS_FILE}}", modelsFile)
}

function isValidManifest(manifest) {
  if (manifest?.schema !== 1 || manifest?.adapter !== "antigravity") return false
  if (!manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) return false
  for (const [rel, hash] of Object.entries(manifest.files)) {
    if (!isSafeRelativePath(rel)) return false
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return false
  }
  return true
}

function readOldManifest(pluginDir) {
  const manifestPath = path.join(pluginDir, MANIFEST_REL)
  if (!fs.existsSync(manifestPath)) return { manifest: undefined, invalid: false }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    if (!isValidManifest(manifest)) {
      return { manifest: undefined, invalid: true }
    }
    return { manifest, invalid: false }
  } catch {
    return { manifest: undefined, invalid: true }
  }
}

export function generateAntigravity({
  sourceDir = DEFAULT_SOURCE,
  outDir = DEFAULT_ANTIGRAVITY_OUT,
  configDir = defaultAntigravityConfigDir(),
  pluginDir = defaultAntigravityPluginDir(configDir),
} = {}) {
  const resolvedSource = path.resolve(sourceDir)
  const resolvedOut = path.resolve(outDir)
  const resolvedConfig = path.resolve(configDir)
  const resolvedPlugin = path.resolve(pluginDir)
  const lock = readLock()
  const templateDir = path.join(PACKAGE_DIR, "adapters")
  const adapterPath = path.join(resolvedPlugin, "pstack/antigravity-tools.md")
  const skillsDir = path.join(resolvedPlugin, "skills")

  const sourcePluginJson = JSON.parse(fs.readFileSync(path.join(resolvedSource, "plugin.json"), "utf8"))
  if (sourcePluginJson.version !== lock.version) {
    throw new Error(
      `Upstream lock version ${lock.version} does not match vendor/pstack version ${sourcePluginJson.version}. Update packages/pstack/upstream.json.`,
    )
  }

  const forbiddenOuts = new Set([
    path.parse(resolvedOut).root,
    path.resolve(REPO_ROOT),
    path.resolve(os.homedir()),
    path.resolve(os.homedir(), ".gemini"),
    path.resolve(os.homedir(), ".gemini/config"),
    path.resolve(os.homedir(), ".gemini/config/plugins"),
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

  // Native Antigravity plugin manifest (no Agent Plugins $schema so it loads natively).
  const logoSource = path.join(resolvedSource, "assets/logo.png")
  const hasLogo = fs.existsSync(logoSource)
  const manifestData = {
    name: sourcePluginJson.name,
    version: sourcePluginJson.version,
    description: sourcePluginJson.description,
    author: sourcePluginJson.author,
    homepage: sourcePluginJson.homepage,
    repository: sourcePluginJson.repository,
    license: sourcePluginJson.license,
    keywords: sourcePluginJson.keywords,
    ...(hasLogo ? { logo: "assets/logo.png" } : {}),
  }
  addFile("plugin.json", `${JSON.stringify(manifestData, null, 2)}\n`, 0o644)
  if (hasLogo) copyFile(logoSource, "assets/logo.png")

  // Adapter docs and upstream reference material.
  const vars = { configDir: resolvedConfig, pluginDir: resolvedPlugin }
  const adapterTools = renderTemplate(
    fs.readFileSync(path.join(templateDir, "antigravity-tools.md"), "utf8"),
    vars,
  )
  addFile("pstack/antigravity-tools.md", adapterTools, 0o644)
  const featureMatrix = renderTemplate(
    fs.readFileSync(path.join(templateDir, "antigravity-feature-matrix.md"), "utf8"),
    vars,
  )
  addFile("pstack/FEATURE-MATRIX.md", featureMatrix, 0o644)
  copyFile(path.join(resolvedSource, "LICENSE"), "pstack/LICENSE")
  copyFile(path.join(resolvedSource, "README.md"), "pstack/upstream/README.md")
  copyFile(path.join(resolvedSource, "plugin.json"), "pstack/upstream/plugin.json")
  copyTree(path.join(resolvedSource, "docs"), "pstack/upstream/docs")

  // Official pstack skills only (do not bundle cursor-team-kit deslop to avoid shadowing ~/.agents/skills/deslop).
  const upstreamSkillsDir = path.join(resolvedSource, "skills")
  const skillIds = fs
    .readdirSync(upstreamSkillsDir, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name)
    .sort()
  if (skillIds.length === 0) throw new Error("No skills found in upstream tree")

  for (const id of skillIds) {
    const sourceSkillDir = path.join(upstreamSkillsDir, id)
    const skillFile = path.join(sourceSkillDir, "SKILL.md")
    const original = fs.readFileSync(skillFile, "utf8")
    const parts = splitFrontmatter(original, skillFile)
    if (!getField(parts.yaml, "description")) throw new Error(`Skill ${id} has no description`)

    let adapted
    if (id === "setup-pstack") {
      const template = renderTemplate(
        fs.readFileSync(path.join(templateDir, "setup-pstack-antigravity.md"), "utf8"),
        vars,
      )
      adapted = `${parts.raw}\n${adapterBlock(adapterPath)}\n\n${template}`
    } else {
      adapted = adaptExternalLinks(insertAfterFrontmatter(original, adapterBlock(adapterPath), skillFile))
    }
    copyTree(sourceSkillDir, path.join("skills", id), (rel, sourceFile) => {
      if (rel === "SKILL.md") return adapted
      if (rel.endsWith(".md")) return adaptExternalLinks(fs.readFileSync(sourceFile, "utf8"))
      return undefined
    })
  }

  // Agents: strip Cursor-only model/is_background fields so Antigravity loads both agents cleanly.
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
  const newPathRule = `Use the absolute path your parent gave you. With no path, read \`${potetoModePath}\` in full before any other work. Before following that skill or any pstack skill, read \`${adapterPath}\` and apply its Cursor-to-Antigravity mapping. Load pstack skills by reading their \`SKILL.md\` paths directly. If the file does not exist, stop and tell your parent. Navigate to a leaf \`principle-*\` skill at \`${principlePath}\` whenever you apply that principle.`
  const potetoBody = potetoParts.body.replace(oldPathRule, newPathRule)
  const potetoAgent = `---\n${potetoYaml}\n---\n\n${adapterBlock(adapterPath)}\n\n${potetoBody}`
  addFile("agents/poteto-agent.md", potetoAgent, 0o644)

  const sickoOriginalPath = path.join(sourceAgents, "comment-sicko.md")
  const sickoParts = splitFrontmatter(fs.readFileSync(sickoOriginalPath, "utf8"), sickoOriginalPath)
  const sickoYaml = removeFields(sickoParts.yaml, ["mode", "permissions", "is_background", "model"]).trimEnd()
  const sickoAgent = [
    "---",
    sickoYaml,
    "---",
    "",
    adapterBlock(
      adapterPath,
      "This subagent is read-only in Antigravity: never edit or write files; report findings only.",
    ),
    "",
    sickoParts.body,
  ].join("\n")
  addFile("agents/comment-sicko.md", sickoAgent, 0o644)

  const sortedFiles = Object.fromEntries(Object.entries(files).sort(([a], [b]) => a.localeCompare(b)))
  const manifest = {
    schema: 1,
    adapter: "antigravity",
    adapterVersion: ANTIGRAVITY_ADAPTER_VERSION,
    source: {
      repository: lock.repository,
      path: lock.path,
      ref: lock.ref,
      commit: lock.commit,
      splitCommit: lock.splitCommit,
      version: sourcePluginJson.version,
    },
    files: sortedFiles,
  }
  addFile(MANIFEST_REL, `${JSON.stringify(manifest, null, 2)}\n`, 0o644)

  return {
    outDir: resolvedOut,
    configDir: resolvedConfig,
    pluginDir: resolvedPlugin,
    manifest,
    counts: {
      skills: skillIds.length,
      agents: 2,
      files: Object.keys(sortedFiles).length,
    },
  }
}

export function installAntigravity({
  configDir = defaultAntigravityConfigDir(),
  pluginDir,
  sourceDir = DEFAULT_SOURCE,
  homeDir = os.homedir(),
  force = false,
  dryRun = false,
  preserveLocalChanges = false,
} = {}) {
  const resolvedConfig = path.resolve(configDir)
  const resolvedPlugin = path.resolve(pluginDir || defaultAntigravityPluginDir(resolvedConfig))
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), "pstack-antigravity-"))
  try {
    const generated = generateAntigravity({
      sourceDir,
      outDir: staging,
      configDir: resolvedConfig,
      pluginDir: resolvedPlugin,
    })
    const newManifest = generated.manifest
    const oldState = readOldManifest(resolvedPlugin)
    const oldManifest = oldState.manifest
    const oldFiles = oldManifest?.files ?? {}
    const newFiles = newManifest.files

    const conflicts = []
    const warnings = []
    const preserved = new Set()
    if (oldState.invalid) {
      conflicts.push({
        path: MANIFEST_REL,
        reason: "existing manifest is not a valid pstack Antigravity manifest",
      })
    }

    const planned = [...Object.keys(newFiles), MANIFEST_REL].sort()
    for (const rel of planned) {
      const target = resolveInside(resolvedPlugin, rel)
      if (!target) {
        conflicts.push({ path: rel, reason: "generated file path escapes the plugin directory" })
        continue
      }
      if (!fs.existsSync(target)) continue
      if (rel === MANIFEST_REL) {
        if (!oldManifest) {
          conflicts.push({ path: rel, reason: "unmanaged existing file" })
        }
        continue
      }
      const oldHash = oldFiles[rel]
      const currentHash = oldHash && hashFile(target)
      if (oldHash && (currentHash === oldHash || (preserveLocalChanges && currentHash === newFiles[rel]))) continue
      if (preserveLocalChanges && oldHash === newFiles[rel]) {
        preserved.add(rel)
        continue
      }
      conflicts.push({
        path: rel,
        reason: oldHash ? "managed file was modified locally" : "unmanaged existing file",
      })
    }

    const skillIds = Object.keys(newFiles)
      .map((rel) => rel.match(/^skills\/([^/]+)\/SKILL\.md$/)?.[1])
      .filter(Boolean)
      .sort()
    const otherSkillRoots = [
      path.join(resolvedConfig, "skills"),
      path.join(homeDir, ".agents", "skills"),
    ]
    for (const id of skillIds) {
      for (const root of otherSkillRoots) {
        const otherPath = path.join(root, id)
        if (fs.existsSync(otherPath)) {
          conflicts.push({
            path: toPosix(otherPath),
            reason: "another Antigravity skill source already defines this skill ID (possible double installation)",
          })
        }
      }
    }

    const obsolete = Object.keys(oldFiles)
      .filter((rel) => !Object.prototype.hasOwnProperty.call(newFiles, rel))
      .sort()
    const removableObsolete = []
    for (const rel of obsolete) {
      const target = resolveInside(resolvedPlugin, rel)
      if (!target || !fs.existsSync(target)) continue
      if (hashFile(target) === oldFiles[rel]) {
        removableObsolete.push(rel)
      } else {
        warnings.push(`Leaving modified obsolete file in place: ${rel}`)
      }
    }

    if (conflicts.length > 0 && !force) {
      const message = conflicts.map((conflict) => `  ${conflict.path}: ${conflict.reason}`).join("\n")
      throw new Error(
        `Refusing to install because of conflicts. Fix them or rerun with --force to overwrite managed target files only:\n${message}`,
      )
    }

    const summary = {
      configDir: resolvedConfig,
      pluginDir: resolvedPlugin,
      counts: generated.counts,
      adapterVersion: ANTIGRAVITY_ADAPTER_VERSION,
      sourceVersion: newManifest.source.version,
      sourceCommit: newManifest.source.commit,
      added: 0,
      updated: 0,
      removed: removableObsolete.length,
      warnings,
      dryRun,
    }
    const changed = new Set()
    for (const rel of planned) {
      if (preserved.has(rel)) continue
      const sourceFile = path.join(staging, rel)
      const target = resolveInside(resolvedPlugin, rel)
      if (!target) continue
      if (!fs.existsSync(target)) {
        summary.added += 1
        changed.add(rel)
      } else if (hashFile(target) !== hashFile(sourceFile)
        || (preserveLocalChanges && (fs.statSync(target).mode & 0o777) !== (fs.statSync(sourceFile).mode & 0o777))) {
        summary.updated += 1
        changed.add(rel)
      }
    }
    if (dryRun) return summary

    for (const rel of Object.keys(newFiles).sort()) {
      if (preserveLocalChanges && !changed.has(rel)) continue
      const sourceFile = path.join(staging, rel)
      const target = resolveInside(resolvedPlugin, rel)
      if (!target) throw new Error(`Refusing to write unsafe path: ${rel}`)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(sourceFile, target)
      const mode = fs.statSync(sourceFile).mode & 0o777
      fs.chmodSync(target, mode)
    }
    for (const rel of removableObsolete) {
      const target = resolveInside(resolvedPlugin, rel)
      if (target) fs.rmSync(target, { force: true })
    }
    if (!preserveLocalChanges || changed.has(MANIFEST_REL)) {
      const manifestSource = path.join(staging, MANIFEST_REL)
      const manifestTarget = path.join(resolvedPlugin, MANIFEST_REL)
      fs.mkdirSync(path.dirname(manifestTarget), { recursive: true })
      fs.copyFileSync(manifestSource, manifestTarget)
      fs.chmodSync(manifestTarget, 0o644)
    }

    return summary
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

function parseArgs(argv) {
  const args = {
    outDir: DEFAULT_ANTIGRAVITY_OUT,
    configDir: defaultAntigravityConfigDir(),
    sourceDir: DEFAULT_SOURCE,
  }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--out") args.outDir = path.resolve(argv[++index])
    else if (arg === "--config-dir") args.configDir = path.resolve(argv[++index])
    else if (arg === "--plugin-dir") args.pluginDir = path.resolve(argv[++index])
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
      "Usage: node antigravity.mjs [--out dist/antigravity/pstack] [--config-dir ~/.gemini/config] [--plugin-dir ~/.gemini/config/plugins/pstack] [--source vendor/pstack]",
    )
    process.exit(0)
  }
  const result = generateAntigravity(args)
  console.log(
    `Generated Antigravity pstack plugin in ${result.outDir}: ${result.counts.skills} skills, ${result.counts.agents} agents, ${result.counts.files} files.`,
  )
}
