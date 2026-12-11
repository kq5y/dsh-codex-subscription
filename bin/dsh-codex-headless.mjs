#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { constants as fsConstants, accessSync, existsSync, realpathSync, statSync } from 'node:fs'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { constants as osConstants, tmpdir } from 'node:os'
import { delimiter, isAbsolute, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HELP = 'Usage: dsh-codex-headless -m <model-id> [--patch <file>] [Headless options] [task...]\n'
  + '       DSH_CODEX_MODEL=<model-id> dsh-codex-headless [Headless options] [task...]\n\n'
  + 'Select a Codex model for this DSH Headless run without saving a profile default.\n'
  + 'Place -m/--model and optional --patch arguments before the native Headless options.\n'
  + 'Use DSH_CODEX_DAYBREAK=blue|red|off|default to select an authorized Daybreak program.\n'
  + 'The remaining arguments and stdin/stdout/stderr go directly to DSH.\n'
  + 'Set DSH_CODEX_DSH_ENTRY to an absolute DSH executable or lib/bin.js if needed.\n'

function normalizeModel(raw) {
  const model = typeof raw === 'string' && raw.startsWith('openai-codex/') ? raw.slice('openai-codex/'.length) : raw
  if (typeof model !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9._:-]{0,127}$/u.test(model)) {
    throw new Error('Specify a valid Codex model ID with -m/--model or DSH_CODEX_MODEL')
  }
  return model
}

/** Wrapper arguments are leading only; task text and native flags are never reinterpreted. */
export function parseHeadlessArgs(argv, env = process.env) {
  if (argv[0] === '--help' || argv[0] === '-h') return { help: true }
  let model
  const patches = []
  let index = 0
  while (index < argv.length) {
    const arg = argv[index]
    if (arg === '-m' || arg === '--model' || arg.startsWith('--model=')) {
      if (model !== undefined) throw new Error('Specify --model only once')
      const value = arg.startsWith('--model=') ? arg.slice('--model='.length) : argv[++index]
      if (value === undefined || value.startsWith('-')) throw new Error('Missing value for --model')
      model = normalizeModel(value)
    } else if (arg === '--patch' || arg.startsWith('--patch=')) {
      const value = arg.startsWith('--patch=') ? arg.slice('--patch='.length) : argv[++index]
      if (!value || value.startsWith('-')) throw new Error('Missing value for --patch')
      patches.push(value)
    } else break
    index++
  }
  return { model: model ?? normalizeModel(env.DSH_CODEX_MODEL), patches, args: argv.slice(index) }
}

const isFile = path => { try { return statSync(path).isFile() } catch { return false } }
const runnable = path => { try { accessSync(path, fsConstants.X_OK); return isFile(path) } catch { return false } }

function entryNear(directory) {
  // npm global shims and pnpm's .bin layout put the CLI in one of these
  // locations. Do not execute a Windows batch file with a user's prompt.
  const candidates = [
    join(directory, 'node_modules', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    join(directory, '..', '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
    join(directory, '@deepseek-ai', 'dsh', 'lib', 'bin.js'),
  ]
  return candidates.find(isFile)
}

export function resolveDshCommand(env = process.env, platform = process.platform) {
  const commandFor = entry => /\.(?:mjs|cjs|js)$/iu.test(entry)
    ? { command: process.execPath, prefix: [entry] }
    : { command: entry, prefix: [] }
  const explicit = env.DSH_CODEX_DSH_ENTRY
  if (explicit !== undefined) {
    if (!isAbsolute(explicit) || !isFile(explicit) || /\.(?:cmd|bat)$/iu.test(explicit)) {
      throw new Error('DSH_CODEX_DSH_ENTRY must be an absolute path to the DSH executable or JavaScript entry, not a batch shim')
    }
    return commandFor(explicit)
  }
  const path = Object.entries(env).find(([key]) => /^path$/iu.test(key))?.[1] ?? ''
  for (const directory of path.split(delimiter).filter(Boolean)) {
    if (platform !== 'win32') {
      const executable = join(directory, 'dsh')
      if (runnable(executable)) return commandFor(resolve(executable))
      continue
    }
    const executable = join(directory, 'dsh.exe')
    if (isFile(executable)) return commandFor(resolve(executable))
    if (existsSync(join(directory, 'dsh.cmd')) || existsSync(join(directory, 'dsh.ps1'))) {
      const entry = entryNear(resolve(directory))
      if (entry) return commandFor(resolve(entry))
    }
  }
  throw new Error('Could not find the DSH CLI on PATH. Set DSH_CODEX_DSH_ENTRY to the official DSH executable or lib/bin.js.')
}

/** DSH owns actual routing; the requested provider/model are not fabricated by the adapter. */
export function modelPatch(model) {
  return [{ id: 'agent-default-model', config: { provider: 'openai-codex', model: normalizeModel(model) } }]
}

export async function runHeadless(argv, env = process.env) {
  const options = parseHeadlessArgs(argv, env)
  if (options.help) { process.stdout.write(HELP); return 0 }
  const runner = resolveDshCommand(env)
  const directory = await mkdtemp(join(tmpdir(), 'dsh-codex-headless-'))
  const patch = join(directory, 'model.patch.json')
  try {
    await writeFile(patch, JSON.stringify(modelPatch(options.model)) + '\n', { mode: 0o600, flag: 'wx' })
    const args = [...runner.prefix, '--profile', 'headless', ...options.patches.flatMap(path => ['--patch', path]), '--patch', patch, ...options.args]
    const child = spawn(runner.command, args, { env, stdio: 'inherit', shell: false, windowsHide: true })
    const handlers = new Map()
    for (const signal of ['SIGINT', 'SIGTERM']) {
      const handler = () => { if (child.exitCode === null && child.signalCode === null) child.kill(signal) }
      handlers.set(signal, handler)
      process.on(signal, handler)
    }
    try {
      return await new Promise((done, reject) => {
        child.once('error', reject)
        child.once('close', (code, signal) => done(code ?? (128 + (osConstants.signals[signal] ?? 1))))
      })
    } finally {
      for (const [signal, handler] of handlers) process.removeListener(signal, handler)
    }
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

if (process.argv[1] && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url))) {
  try {
    process.exitCode = await runHeadless(process.argv.slice(2))
  } catch (error) {
    process.stderr.write('dsh-codex-headless: ' + (error instanceof Error ? error.message : String(error)) + '\n')
    process.exitCode = 1
  }
}
