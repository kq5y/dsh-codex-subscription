import assert from 'node:assert/strict'
import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { fromAppServerCyberProgram, parseCyberAccessPrograms, parseCyberAccessEnvironment, resolveCyberAccessPreference, toAppServerCyberProgram, withCyberAccessProgram } from '../src/cyber-access-program.js'
import { parseOfficialModelCatalog, createOfficialModelCatalog } from '../src/model-catalog.js'
import { createSessionPreferences } from '../src/session-preferences.js'
import { createSessionPreferenceController } from '../src/client-session-preferences.js'
import { openaiCodexProvider, openaiCodexSubscriptionProvider } from '../src/pi-ai-runtime.js'

const slug = 'test-model'
const available = ['standard', 'daybreak_blue', 'daybreak_red']
const raw = { models: [{ slug, visibility: 'list', available_access_programs: { cyber: available } }] }
const standard = { speedMode: 'standard', outputVerbosity: 'default' }

test('headless environment overrides explicit session and live profile without fabricating access', () => {
  assert.equal(parseCyberAccessEnvironment(undefined), undefined)
  for (const [input, expected] of [['blue', 'daybreak_blue'], ['RED', 'daybreak_red'], ['off', 'standard'], ['default', 'default'], ['daybreak_blue', 'daybreak_blue']]) {
    assert.equal(parseCyberAccessEnvironment(input), expected)
  }
  for (const invalid of ['', 'typo', 'true', 'constructor']) assert.throws(() => parseCyberAccessEnvironment(invalid), /Invalid DSH_CODEX_DAYBREAK/)
  assert.equal(resolveCyberAccessPreference(undefined, 'daybreak_blue'), 'daybreak_blue')
  assert.equal(resolveCyberAccessPreference('default', 'daybreak_blue'), 'daybreak_blue')
  assert.equal(resolveCyberAccessPreference('standard', 'daybreak_blue'), 'standard')
  assert.equal(resolveCyberAccessPreference('daybreak_red', 'daybreak_blue', parseCyberAccessEnvironment('off')), 'standard')
  assert.equal(resolveCyberAccessPreference('daybreak_red', 'daybreak_blue', parseCyberAccessEnvironment('default')), 'default')
  const selected = resolveCyberAccessPreference(undefined, undefined, parseCyberAccessEnvironment('blue'))
  assert.throws(() => withCyberAccessProgram({ model: slug }, selected, ['standard'], slug), /unavailable/)
})

test('new and restored sessions follow live profile defaults without persisting them as session overrides', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'codex-cyber-profile-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const profile = { ...standard, cyberAccessProgram: 'daybreak_blue' }
  const session = { id: 'profile-default', header: { createdAt: 11 } }
  const boot = () => createSessionPreferences({ directory, defaults: () => profile, now: () => 10 })
  let store = boot()
  store.created(session)
  assert.equal(store.current(session).cyberAccessProgram, undefined)
  assert.equal(resolveCyberAccessPreference(store.forRequest(session).cyberAccessProgram, profile.cyberAccessProgram), 'daybreak_blue')
  await store.update(session, { cyberAccessProgram: 'standard' })
  store = boot()
  store.created(session)
  assert.equal(resolveCyberAccessPreference(store.forRequest(session).cyberAccessProgram, profile.cyberAccessProgram), 'standard')
  await store.update(session, { cyberAccessProgram: 'default' })
  profile.cyberAccessProgram = 'daybreak_red'
  assert.equal(resolveCyberAccessPreference(store.forRequest(session).cyberAccessProgram, profile.cyberAccessProgram), 'daybreak_red')
})

test('catalog accepts known wire values only, never inferring Daybreak from a model name', () => {
  assert.equal(parseCyberAccessPrograms(undefined), undefined)
  assert.deepEqual(parseCyberAccessPrograms({ cyber: ['unrecognized', 'daybreakBlue'] }), [])
  assert.deepEqual(parseCyberAccessPrograms({ cyber: ['daybreak_blue', 'standard', 'standard'] }), ['standard', 'daybreak_blue'])
  assert.deepEqual(parseCyberAccessPrograms({ cyber: available, daybreak_availability: 'enrollment_required' }), ['standard'])
  assert.deepEqual(parseOfficialModelCatalog(raw)[0].cyberAccessPrograms, available)
  assert.equal(parseOfficialModelCatalog({ models: [{ slug: 'daybreak-test', visibility: 'list' }] })[0].cyberAccessPrograms, undefined)
})

test('explicit selection preserves the model ID and unrelated request attributes', () => {
  const request = { model: slug, access_programs: { other: 'unchanged' }, service_tier: 'priority' }
  assert.equal(withCyberAccessProgram(request, 'default', undefined, slug), request)
  assert.deepEqual(withCyberAccessProgram(request, 'daybreak_blue', available, slug), {
    ...request, access_programs: { other: 'unchanged', cyber: 'daybreak_blue' },
  })
  assert.deepEqual(withCyberAccessProgram(request, 'standard', available, slug).access_programs, { other: 'unchanged', cyber: 'standard' })
  assert.throws(() => withCyberAccessProgram(request, 'daybreak_red', ['standard'], slug), /unavailable/)
  assert.throws(() => withCyberAccessProgram(request, 'daybreak_blue', undefined, slug), /unavailable/)
  assert.throws(() => withCyberAccessProgram(request, 'daybreak_blue', available, 'other-model'), /unavailable/)
  for (const value of available) assert.equal(fromAppServerCyberProgram(toAppServerCyberProgram(value)), value)
  assert.equal(fromAppServerCyberProgram('daybreak_blue'), undefined)
})

test('catalog request authorization is scoped to the actual active OAuth credential', async () => {
  let credential = { type: 'oauth', access: 'account-a-token', accountId: 'a' }
  const catalog = createOfficialModelCatalog({
    getAuth: async () => ({ auth: { apiKey: credential.access } }),
    readCredential: async () => credential,
    baseModels: () => [{ id: slug, name: slug }],
    fetch: async () => Response.json(raw),
  })
  await catalog.refresh()
  assert.deepEqual(await catalog.requestCyberAccessPrograms(slug, credential.access), available)
  assert.equal(await catalog.requestCyberAccessPrograms(slug, 'other-token'), undefined)
  credential = { type: 'oauth', access: 'account-b-token', accountId: 'b' }
  assert.equal(await catalog.requestCyberAccessPrograms(slug, credential.access), undefined)
  catalog.clear()
  assert.equal(await catalog.requestCyberAccessPrograms(slug, credential.access), undefined)
})

test('session preferences persist explicit programs, preserve legacy defaults and release phone overrides', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'codex-cyber-preferences-'))
  t.after(() => rm(directory, { recursive: true, force: true }))
  const a = { id: 'a', header: { createdAt: 11 } }, b = { id: 'b', header: { createdAt: 11 } }
  const boot = () => createSessionPreferences({ directory, defaults: () => standard, now: () => 10 })
  let store = boot()
  store.created(a); store.created(b)
  assert.deepEqual(store.current(a), standard)
  await store.update(a, { cyberAccessProgram: 'daybreak_blue' })
  assert.equal(store.forRequest(b).cyberAccessProgram, undefined)
  const release = store.temporaryCyber('daybreak_red', a)
  assert.equal(store.forRequest(a).cyberAccessProgram, 'daybreak_red')
  assert.equal(store.current(a).cyberAccessProgram, 'daybreak_blue')
  release()
  assert.equal(store.forRequest(a).cyberAccessProgram, 'daybreak_blue')
  store = boot()
  store.created(a)
  assert.equal(store.current(a).cyberAccessProgram, 'daybreak_blue')
  await store.update(a, { cyberAccessProgram: 'default' })
  assert.deepEqual(store.current(a), standard)
})

test('client preference controller supports the optional field without changing legacy response shape', async () => {
  const calls = []
  const client = createSessionPreferenceController({ call: async (_channel, _endpoint, payload) => {
    calls.push(payload)
    return { ok: true, value: { ...standard, writable: true, ...(payload.cyberAccessProgram ? { cyberAccessProgram: payload.cyberAccessProgram } : {}) } }
  } })
  const unsubscribe = client.subscribe('a', () => {})
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(client.getSnapshot('a').status, 'ready')
  assert.equal(client.getSnapshot('a').cyberAccessProgram, undefined)
  assert.equal(await client.set('a', { cyberAccessProgram: 'daybreak_blue' }), true)
  assert.equal(client.getSnapshot('a').cyberAccessProgram, 'daybreak_blue')
  assert.equal(await client.set('a', { cyberAccessProgram: 'unrecognized' }), undefined)
  assert.equal(calls.length, 2)
  unsubscribe(); client.dispose()
})

test('foreground provider requests forward only an advertised program and keep explicit selections off WebSocket continuation', async () => {
  let selected = 'daybreak_blue', allowed = available, sent = 0
  const native = openaiCodexProvider()
  const transportOptions = [], prepared = [], routedAccounts = []
  const provider = openaiCodexSubscriptionProvider({
    resolveAccountForToken: async token => {
      assert.equal(token, 'test-token')
      return 'account-a'
    },
    connection: { async prepare(options, { allowWebSocket }) {
      prepared.push({ accountId: options.accountId, allowWebSocket })
      return { options }
    } },
    runNetwork: async (_area, operation, network) => {
      routedAccounts.push(network.accountId)
      return operation()
    },
    resolveConversationPreferences: () => ({ ...standard, cyberAccessProgram: selected }),
    catalog: { metadata: () => ({}), requestCyberAccessPrograms: async (model, token) => {
      assert.equal(model, slug)
      assert.equal(token, 'test-token')
      return allowed
    } },
    providerFactory: () => ({ ...native, streamSimple(model, _context, options) {
      transportOptions.push(options.transport)
      return {
        async *[Symbol.asyncIterator]() {
          const wire = await options.onPayload({ model: model.id, input: [] }, model)
          sent++
          yield { type: 'done', wire }
        },
        result: async () => ({ stopReason: 'stop' }),
      }
    } }),
  })
  const request = async purpose => {
    for await (const event of provider.streamSimple({ id: slug }, { messages: [] }, {
      apiKey: 'test-token', sessionId: 'a', transport: 'websocket-cached', ...(purpose ? { purpose } : {}),
    })) return event.wire
  }
  assert.deepEqual((await request()).access_programs, { cyber: 'daybreak_blue' })
  assert.equal(transportOptions[0], 'sse')
  selected = 'standard'
  assert.deepEqual((await request()).access_programs, { cyber: 'standard' })
  selected = 'default'
  assert.equal((await request()).access_programs, undefined)
  selected = 'daybreak_red'
  allowed = ['standard']
  await assert.rejects(request(), /unavailable/)
  assert.equal(sent, 3)
  assert.equal((await request('title')).access_programs, undefined)
  assert.deepEqual(prepared, [false, false, true, false, true].map(allowWebSocket => ({ accountId: 'account-a', allowWebSocket })))
  assert.ok(routedAccounts.length > 0)
  assert.ok(routedAccounts.every(accountId => accountId === 'account-a'), 'explicit program routing must keep the resolved account isolation')
})
