#!/usr/bin/env node
import fs from "node:fs"
import path from "node:path"
import { spawnSync } from "node:child_process"
import { fileURLToPath } from "node:url"

const PACKAGE_DIR = path.dirname(fileURLToPath(import.meta.url))
const lock = JSON.parse(fs.readFileSync(path.join(PACKAGE_DIR, "upstream.json"), "utf8"))

function run(command, args, options = {}) {
  return spawnSync(command, args, { encoding: "utf8", ...options })
}

function compareVersions(a, b) {
  const parse = (value) => String(value || "").split(/[.-]/).map((part) => Number.parseInt(part, 10) || 0)
  const left = parse(a)
  const right = parse(b)
  const length = Math.max(left.length, right.length)
  for (let index = 0; index < length; index += 1) {
    const diff = (left[index] || 0) - (right[index] || 0)
    if (diff !== 0) return diff
  }
  return 0
}

function parseJson(text, label) {
  try {
    return JSON.parse(text)
  } catch {
    throw new Error(`Could not parse ${label} JSON output`)
  }
}

export function checkClaudeCode() {
  const probe = run("claude", ["--version"])
  if (probe.error || probe.status !== 0) return { available: false, harness: "claude-code" }
  const listed = run("claude", ["plugin", "list", "--json"])
  if (listed.error || listed.status !== 0) {
    return { available: true, harness: "claude-code", error: listed.stderr.trim() || "plugin list failed" }
  }
  const plugins = parseJson(listed.stdout, "claude plugin list")
  const matches = plugins.filter((plugin) => plugin.id === "pstack@cursor-plugins")
  const plugin = matches[0]
  if (!plugin) {
    return {
      available: true,
      harness: "claude-code",
      installed: false,
      version: undefined,
      upToDate: false,
      message: "pstack@cursor-plugins is not installed",
    }
  }
  const upToDate = compareVersions(plugin.version, lock.version) >= 0
  return {
    available: true,
    harness: "claude-code",
    installed: true,
    enabled: Boolean(plugin.enabled),
    version: plugin.version,
    lockVersion: lock.version,
    upToDate,
    action: upToDate ? "ok" : `update available: ${plugin.version} -> ${lock.version}`,
  }
}

export function checkCodex() {
  const probe = run("codex", ["--version"])
  if (probe.error || probe.status !== 0) return { available: false, harness: "codex" }
  const listed = run("codex", ["plugin", "list", "--json"])
  if (listed.error || listed.status !== 0) {
    return { available: true, harness: "codex", error: listed.stderr.trim() || "plugin list failed" }
  }
  const payload = parseJson(listed.stdout, "codex plugin list")
  const installed = payload.installed || []
  const allPstack = installed.filter((plugin) => plugin.name === "pstack")
  const plugin = allPstack.find((entry) => entry.marketplaceName === "cursor-plugins")
  const duplicates = allPstack
    .filter((entry) => entry.pluginId !== "pstack@cursor-plugins")
    .map((entry) => ({ pluginId: entry.pluginId, enabled: Boolean(entry.enabled), version: entry.version }))
  if (!plugin) {
    return {
      available: true,
      harness: "codex",
      installed: false,
      version: undefined,
      upToDate: false,
      duplicates,
      message: "pstack@cursor-plugins is not installed",
    }
  }
  const upToDate = compareVersions(plugin.version, lock.version) >= 0
  return {
    available: true,
    harness: "codex",
    installed: true,
    enabled: Boolean(plugin.enabled),
    version: plugin.version,
    lockVersion: lock.version,
    upToDate,
    duplicates,
    action: upToDate ? "ok" : `update available: ${plugin.version} -> ${lock.version}`,
  }
}

export function updateOfficialHarnesses() {
  const results = []
  const claudeMarketplace = run("claude", ["plugin", "marketplace", "update", "cursor-plugins"])
  if (!claudeMarketplace.error) {
    results.push({ harness: "claude-code", step: "marketplace update", status: claudeMarketplace.status })
    if (claudeMarketplace.status === 0) {
      const updated = run("claude", ["plugin", "update", "pstack@cursor-plugins", "--yes"])
      results.push({
        harness: "claude-code",
        step: "plugin update",
        status: updated.status,
        output: `${updated.stdout}${updated.stderr}`.trim(),
      })
    } else {
      results.push({
        harness: "claude-code",
        step: "marketplace update",
        output: `${claudeMarketplace.stdout}${claudeMarketplace.stderr}`.trim(),
      })
    }
  }
  const codexUpgrade = run("codex", ["plugin", "marketplace", "upgrade", "cursor-plugins"])
  if (!codexUpgrade.error) {
    results.push({
      harness: "codex",
      step: "marketplace upgrade",
      status: codexUpgrade.status,
      output: `${codexUpgrade.stdout}${codexUpgrade.stderr}`.trim(),
    })
  }
  return results
}

function printDuplicates(duplicates) {
  for (const duplicate of duplicates || []) {
    if (duplicate.enabled) {
      console.warn(
        `  warning: another enabled pstack plugin exists in Codex: ${duplicate.pluginId} ${duplicate.version}. Disable it if skills collide.`,
      )
    }
  }
}

function printResult(result) {
  if (!result.available) {
    console.log(`${result.harness}: command not found, skipped`)
    return
  }
  if (result.error) {
    console.log(`${result.harness}: error: ${result.error}`)
    return
  }
  if (!result.installed) {
    console.log(`${result.harness}: not installed (${result.message})`)
    printDuplicates(result.duplicates)
    return
  }
  const state = result.enabled ? "enabled" : "disabled"
  console.log(
    `${result.harness}: pstack@cursor-plugins ${result.version} (${state}), upstream lock ${result.lockVersion}: ${result.action}`,
  )
  printDuplicates(result.duplicates)
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2)
  if (args.includes("--help") || args.includes("-h")) {
    console.log("Usage: node official.mjs [--update]")
    console.log("Checks official pstack plugins in Claude Code and Codex. --update refreshes their marketplaces.")
    process.exit(0)
  }
  if (args.includes("--update")) {
    for (const result of updateOfficialHarnesses()) {
      console.log(`${result.harness} ${result.step}: status=${result.status ?? "n/a"} ${result.output || ""}`.trim())
    }
  }
  printResult(checkClaudeCode())
  printResult(checkCodex())
}
