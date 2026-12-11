import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { modelPatch, parseHeadlessArgs, resolveDshCommand } from '../bin/dsh-codex-headless.mjs'

test('Codex headless accepts model IDs, -m, --model, and an environment fallback', () => {
  assert.deepEqual(parseHeadlessArgs(['-m', 'gpt-5.6-sol', '--json', '-'], { DSH_CODEX_MODEL: 'gpt-6-luna' }),
    { model: 'gpt-5.6-sol', patches: [], args: ['--json', '-'] })
  assert.deepEqual(parseHeadlessArgs(['--patch', 'auth.json', '--model=openai-codex/gpt-6-sol', '--session-id', 'session-1', 'continue'], {}),
    { model: 'gpt-6-sol', patches: ['auth.json'], args: ['--session-id', 'session-1', 'continue'] })
  assert.deepEqual(parseHeadlessArgs(['Review this'], { DSH_CODEX_MODEL: 'gpt-6-luna' }),
    { model: 'gpt-6-luna', patches: [], args: ['Review this'] })
  assert.deepEqual(modelPatch('gpt-6-sol'), [{ id: 'agent-default-model', config: { provider: 'openai-codex', model: 'gpt-6-sol' } }])
  assert.deepEqual(parseHeadlessArgs(['--help'], {}), { help: true })
})

test('invalid or duplicate model flags fail before launching a process', () => {
  for (const args of [[], ['-m'], ['--model='], ['-m', '--json'], ['-m', 'deepseek/deepseek-chat'], ['-m', 'foo;bar'], ['-m', 'a', '--model', 'b']]) {
    assert.throws(() => parseHeadlessArgs(args, {}))
  }
  assert.throws(() => parseHeadlessArgs(['--patch'], { DSH_CODEX_MODEL: 'gpt-6-sol' }), /patch/)
  assert.throws(() => resolveDshCommand({ DSH_CODEX_DSH_ENTRY: './bad.cmd' }), /absolute path/)
})

test('launcher passes real model overlay, unmodified prompt/flags, Daybreak environment, stdin, and exit code', () => {
  const directory = mkdtempSync(join(tmpdir(), 'dsh-codex-launch-test-'))
  try {
    const entry = join(directory, 'fake-dsh.mjs')
    writeFileSync(entry, "import {readFileSync} from 'node:fs';\n"
      + "const args = process.argv.slice(2); const last = args.lastIndexOf('--patch');\n"
      + "const patch = args[last+1]; console.log(JSON.stringify({args, patch, model: JSON.parse(readFileSync(patch,'utf8')), daybreak:process.env.DSH_CODEX_DAYBREAK, stdin:readFileSync(0,'utf8')})); process.exitCode=23;\n")
    const bin = fileURLToPath(new URL('../bin/dsh-codex-headless.mjs', import.meta.url))
    const env = { ...process.env, DSH_CODEX_DSH_ENTRY: entry, DSH_CODEX_DAYBREAK: 'blue' }
    const result = spawnSync(process.execPath, [bin, '--model', 'gpt-5.6-sol', '--patch', 'auth.json', '--json', '--session-id', 'session-1', '-'], {
      env, input: 'prompt with shell metacharacters: & | ; $() %PATH%\n', encoding: 'utf8',
    })
    assert.equal(result.status, 23, result.stderr)
    const value = JSON.parse(result.stdout)
    assert.deepEqual(value.args, ['--profile', 'headless', '--patch', 'auth.json', '--patch', value.patch, '--json', '--session-id', 'session-1', '-'])
    assert.deepEqual(value.model, modelPatch('gpt-5.6-sol'))
    assert.equal(value.daybreak, 'blue')
    assert.equal(value.stdin, 'prompt with shell metacharacters: & | ; $() %PATH%\n')
    assert.equal(existsSync(value.patch), false, 'the ephemeral overlay is removed after the process exits')
  } finally { rmSync(directory, { recursive: true, force: true }) }
})

test('the launcher and its documentation are part of the installed package', () => {
  const manifest = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
  assert.equal(manifest.bin['dsh-codex-headless'], './bin/dsh-codex-headless.mjs')
  assert.ok(manifest.files.includes('bin/dsh-codex-headless.mjs'))
  assert.ok(manifest.files.includes('docs/daybreak.md'))
})
