#!/usr/bin/env node
import fs from "node:fs"
import os from "node:os"
import path from "node:path"
import { fileURLToPath } from "node:url"
import {
  defaultAntigravityConfigDir,
  installAntigravity,
} from "./antigravity.mjs"
import { COPILOT_ADAPTER_VERSION, defaultCopilotConfigDir, generateCopilot } from "./copilot.mjs"
import { CODEX_ADAPTER_VERSION, defaultCodexConfigDir, generateCodex } from "./codex.mjs"
import {
  ADAPTER_VERSION,
  DEFAULT_SOURCE,
  INTENTIONAL_OVERRIDE_SKILLS,
  defaultConfigDir,
  generateOpenCode,
  sha256,
} from "./generate.mjs"

const MANIFEST_REL = "pstack/manifest.json"
const MANAGED_HARNESSES = new Map([
  ["opencode", { name: "OpenCode", version: ADAPTER_VERSION, configDir: defaultConfigDir, generate: generateOpenCode }],
  ["copilot", { name: "Copilot CLI", version: COPILOT_ADAPTER_VERSION, configDir: defaultCopilotConfigDir, generate: generateCopilot }],
  ["codex", { name: "Codex", version: CODEX_ADAPTER_VERSION, configDir: defaultCodexConfigDir, generate: generateCodex }],
])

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

function containsSymlink(root, rel) {
  let current = root
  for (const part of rel.split("/")) {
    current = path.join(current, part)
    try {
      if (fs.lstatSync(current).isSymbolicLink()) return true
    } catch (error) {
      if (error.code === "ENOENT") return false
      throw error
    }
  }
  return false
}

function isValidManifest(manifest, adapter) {
  if (manifest?.schema !== 1 || manifest?.adapter !== adapter) return false
  if (!manifest.files || typeof manifest.files !== "object" || Array.isArray(manifest.files)) return false
  for (const [rel, hash] of Object.entries(manifest.files)) {
    if (!isSafeRelativePath(rel)) return false
    if (typeof hash !== "string" || !/^[0-9a-f]{64}$/.test(hash)) return false
  }
  return true
}

function readOldManifest(configDir, adapter) {
  const manifestPath = path.join(configDir, MANIFEST_REL)
  if (!fs.existsSync(manifestPath)) return { manifest: undefined, invalid: false }
  try {
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"))
    if (!isValidManifest(manifest, adapter)) {
      return { manifest: undefined, invalid: true }
    }
    return { manifest, invalid: false }
  } catch {
    return { manifest: undefined, invalid: true }
  }
}

function installManaged({
  adapter,
  configDir,
  sourceDir = DEFAULT_SOURCE,
  homeDir = os.homedir(),
  force = false,
  dryRun = false,
  preserveLocalChanges = false,
}) {
  const harness = MANAGED_HARNESSES.get(adapter)
  const resolvedConfig = path.resolve(configDir ?? harness.configDir())
  const staging = fs.mkdtempSync(path.join(os.tmpdir(), `pstack-${adapter}-`))
  try {
    const generated = harness.generate({
      sourceDir,
      outDir: staging,
      configDir: resolvedConfig,
    })
    const newManifest = generated.manifest
    const oldState = readOldManifest(resolvedConfig, adapter)
    const oldManifest = oldState.manifest
    const oldFiles = oldManifest?.files ?? {}
    const newFiles = newManifest.files

    const conflicts = []
    const warnings = []
    const preserved = new Set()
    if (oldState.invalid) {
      conflicts.push({
        path: MANIFEST_REL,
        reason: `existing manifest is not a valid pstack ${harness.name} manifest`,
      })
    }

    const planned = [...Object.keys(newFiles), MANIFEST_REL].sort()
    for (const rel of planned) {
      const target = resolveInside(resolvedConfig, rel)
      if (!target) {
        conflicts.push({ path: rel, reason: "generated file path escapes the config directory" })
        continue
      }
      if (adapter !== "opencode" && containsSymlink(resolvedConfig, rel)) {
        throw new Error(`Refusing to install through a symlink: ${target}`)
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

    const agentsDir = path.join(resolvedConfig, "agents")
    if (adapter === "opencode" && fs.existsSync(agentsDir)) {
      for (const entry of fs.readdirSync(agentsDir, { withFileTypes: true })) {
        if (!entry.isFile() || !/^pstack-role-.*\.md$/.test(entry.name)) continue
        const rel = `agents/${entry.name}`
        if (newFiles[rel] || oldFiles[rel]) continue
        conflicts.push({ path: rel, reason: "unmanaged pstack role agent file" })
      }
    }

    const skillIds = Object.keys(newFiles)
      .map((rel) => rel.match(/^skills\/([^/]+)\/SKILL\.md$/)?.[1])
      .filter(Boolean)
      .sort()
    const roots = [path.join(homeDir, ".agents", "skills")]
    if (adapter === "opencode") roots.unshift(path.join(homeDir, ".claude", "skills"))
    for (const id of skillIds) {
      for (const root of roots) {
        const otherPath = path.join(root, id)
        if (fs.existsSync(otherPath)) {
          if (adapter === "opencode" && INTENTIONAL_OVERRIDE_SKILLS.has(id)) {
            warnings.push(
              `Using official ${id} in ${path.join(resolvedConfig, "skills", id)}, which overrides existing ${otherPath} in OpenCode.`,
            )
            continue
          }
          conflicts.push({
            path: toPosix(otherPath),
            reason: "another global skill source already defines this skill ID (possible double installation)",
          })
        }
      }
    }

    const obsolete = Object.keys(oldFiles)
      .filter((rel) => !Object.prototype.hasOwnProperty.call(newFiles, rel))
      .sort()
    const removableObsolete = []
    for (const rel of obsolete) {
      const target = resolveInside(resolvedConfig, rel)
      if (!target) continue
      if (adapter !== "opencode" && containsSymlink(resolvedConfig, rel)) {
        throw new Error(`Refusing to remove through a symlink: ${target}`)
      }
      if (!fs.existsSync(target)) continue
      if (hashFile(target) === oldFiles[rel]) {
        removableObsolete.push(rel)
      } else if (/^agents\/pstack-role-.*\.md$/.test(rel)) {
        conflicts.push({ path: rel, reason: "managed obsolete role agent was modified locally" })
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
      counts: generated.counts,
      adapterVersion: harness.version,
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
      const target = resolveInside(resolvedConfig, rel)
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
      const target = resolveInside(resolvedConfig, rel)
      if (!target) throw new Error(`Refusing to write unsafe path: ${rel}`)
      fs.mkdirSync(path.dirname(target), { recursive: true })
      fs.copyFileSync(sourceFile, target)
      const mode = fs.statSync(sourceFile).mode & 0o777
      fs.chmodSync(target, mode)
    }
    for (const rel of removableObsolete) {
      const target = resolveInside(resolvedConfig, rel)
      if (target) fs.rmSync(target, { force: true })
    }
    if (!preserveLocalChanges || changed.has(MANIFEST_REL)) {
      const manifestSource = path.join(staging, MANIFEST_REL)
      const manifestTarget = path.join(resolvedConfig, MANIFEST_REL)
      fs.mkdirSync(path.dirname(manifestTarget), { recursive: true })
      fs.copyFileSync(manifestSource, manifestTarget)
      fs.chmodSync(manifestTarget, 0o644)
    }

    return summary
  } finally {
    fs.rmSync(staging, { recursive: true, force: true })
  }
}

export function installOpenCode(options = {}) {
  return installManaged({ ...options, adapter: "opencode" })
}

export function installCopilot(options = {}) {
  return installManaged({ ...options, adapter: "copilot" })
}

export function installCodex(options = {}) {
  return installManaged({ ...options, adapter: "codex" })
}

function parseArgs(argv) {
  const args = { harness: "opencode", configDir: undefined, force: false, dryRun: false }
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]
    if (arg === "--harness") args.harness = argv[++index]
    else if (arg === "--config-dir") args.configDir = path.resolve(argv[++index])
    else if (arg === "--force") args.force = true
    else if (arg === "--dry-run") args.dryRun = true
    else if (arg === "--help" || arg === "-h") args.help = true
    else throw new Error(`Unknown argument: ${arg}`)
  }
  return args
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    console.log(
      "Usage: node install.mjs [--harness opencode|antigravity|copilot|codex] [--config-dir <dir>] [--dry-run] [--force]",
    )
    process.exit(0)
  }
  if (args.harness === "antigravity") {
    try {
      const result = installAntigravity({ ...args, configDir: args.configDir ?? defaultAntigravityConfigDir() })
      const action = result.dryRun ? "Would install" : "Installed"
      console.log(
        `${action} pstack ${result.sourceVersion} for Antigravity in ${result.pluginDir}: ${result.counts.skills} skills, ${result.counts.agents} agents (${result.added} added, ${result.updated} updated, ${result.removed} removed).`,
      )
      for (const warning of result.warnings) console.warn(`Warning: ${warning}`)
    } catch (error) {
      console.error(error.message)
      process.exit(1)
    }
    process.exit(0)
  }
  const harness = MANAGED_HARNESSES.get(args.harness)
  if (!harness) {
    console.error(
      `Harness '${args.harness}' uses the official pstack plugin, not this installer. See packages/pstack/README.md.`,
    )
    process.exit(2)
  }
  try {
    const result = installManaged({ ...args, adapter: args.harness })
    const action = result.dryRun ? "Would install" : "Installed"
    const counts = `${result.counts.skills} skills, ${result.counts.agents} agents` +
      (args.harness === "opencode" ? `, ${result.counts.commands} commands` : "")
    console.log(
      `${action} pstack ${result.sourceVersion} for ${harness.name} in ${result.configDir}: ${counts} (${result.added} added, ${result.updated} updated, ${result.removed} removed).`,
    )
    for (const warning of result.warnings) console.warn(`Warning: ${warning}`)
  } catch (error) {
    console.error(error.message)
    process.exit(1)
  }
}
