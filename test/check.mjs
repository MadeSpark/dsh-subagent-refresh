/**
 * Offline checks for dsh-subagent-refresh.
 *
 * Runs the real Host module against a fake Cordis surface: the global tools,
 * dynamic route enum, authenticated status route and activation call are all
 * exercised without a DSH process. Node built-ins only.
 */
import assert from 'node:assert/strict'
import {
  childOptionsOf,
  createLiveListTool,
  createLiveTool,
  describe,
  diffRoutes,
  listLiveRoutes,
  normalizeRoutes,
  parentOptionsOf,
  readSessionRequest,
  splitRoute,
  STATUS_ROUTE,
  TOOL_NAME,
  LIST_TOOL_NAME,
} from '../lib/index.js'

const SESSION = 'session-test'

const lockedRoutes = [
  { provider: 'tx', model: 'glm-5.3' },
  { provider: 'yapi-gpt-default', model: 'grok-4.7' },
]

let currentRoutes = [
  { provider: 'tx', model: 'glm-5.3' },
  { provider: 'yapi-gpt-default', model: 'grok-4.7' },
  { provider: 'yapi-neight-claude', model: 'claude-opus-5-5' },
]

function harness() {
  const routes = new Map()
  const registered = []
  const sections = []
  const effects = []
  const activations = []
  let selectionEnabled = true

  const settings = {
    current() {
      return {
        enabled: selectionEnabled,
        allowedModels: currentRoutes.map((route) => ({ ...route })),
      }
    },
  }

  const registeredTool = (name) => registered.find((definition) => definition.name === name)
  const subagents = {
    resolveMaxDepth: (value) => (value === undefined ? 2 : value),
    async startActivation(request) {
      activations.push(request)
      return { childId: 'child-1' }
    },
  }

  const ctx = {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') effects.push(cleanup)
      return () => undefined
    },
    get(name) {
      if (name === 'subagentModelSelection') return settings
      if (name === 'agentPresets') return { composedPreset: () => 'ptc' }
      if (name === 'subagents') return subagents
      if (name === 'llm') return { async resolveCallConfig() {} }
      return undefined
    },
    subagents,
    agents: { get: (id) => (id === SESSION ? agent : undefined) },
    sessionProjections: {
      stateOf: (_session, key) => (key === 'subagentModelSelectionPolicy' ? lockedRoutes : undefined),
    },
    tools: {
      register(definition) {
        registered.push(definition)
        return () => {
          const index = registered.indexOf(definition)
          if (index >= 0) registered.splice(index, 1)
        }
      },
      get(name) {
        return registeredTool(name)
      },
    },
    systemPrompt: {
      section(definition) {
        sections.push(definition)
        return () => {
          const index = sections.indexOf(definition)
          if (index >= 0) sections.splice(index, 1)
        }
      },
      getSectionOrder(name) {
        assert.equal(name, 'TOOL_SUBAGENT')
        return 10
      },
    },
    connection: {
      fetch: {
        register(route) {
          routes.set(route.path, route)
        },
      },
    },
  }

  const agent = {
    id: SESSION,
    status: 'idle',
    options: { provider: 'tx', model: 'deepseek-v4.1-flash', maxTokens: 8192 },
    session: {
      requestHeader() {
        return { config: { provider: 'tx', model: 'deepseek-v4.1-flash', reasoningEffort: 'high' } }
      },
    },
  }

  return {
    ctx,
    routes,
    registered,
    sections,
    effects,
    activations,
    agent,
    setSelectionEnabled(value) {
      selectionEnabled = value
    },
  }
}

async function call(route, body) {
  const request = new Request('http://host' + route.path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  const response = await route.fetch(request)
  return { status: response.status, body: await response.json() }
}

// ── pure helpers ───────────────────────────────────────────────────────────
assert.deepEqual(normalizeRoutes([{ provider: 'a', model: 'b' }, { provider: 'a' }, null, { provider: 'a', model: 'b' }]), [{ provider: 'a', model: 'b' }])
assert.deepEqual(splitRoute('tx/glm-5.3'), { provider: 'tx', model: 'glm-5.3' })
assert.deepEqual(splitRoute('tx'), undefined)
assert.deepEqual(splitRoute('/x'), undefined)
assert.deepEqual(splitRoute('tx/'), undefined)

const diff = diffRoutes(lockedRoutes, currentRoutes)
assert.equal(diff.added.length, 1)
assert.equal(diff.added[0].model, 'claude-opus-5-5')
assert.equal(diff.removed.length, 0)
assert.equal(diff.kept.length, 2)
assert.equal(diff.changed, true)
assert.equal(diffRoutes(currentRoutes, currentRoutes).changed, false)

const parent = { session: { requestHeader: () => ({ config: { provider: 'tx', model: 'a', reasoningEffort: 'high' } }) }, options: { maxTokens: 4096 } }
assert.deepEqual(parentOptionsOf(parent), { provider: 'tx', model: 'a', reasoningEffort: 'high', maxTokens: 4096 })
assert.deepEqual(childOptionsOf(parent, { provider: 'b', model: 'c' }), { provider: 'b', model: 'c', maxTokens: 4096 })
assert.deepEqual(childOptionsOf(parent, { provider: 'b', model: 'c' }, 'low'), { provider: 'b', model: 'c', maxTokens: 4096, reasoningEffort: 'low' })
assert.deepEqual(childOptionsOf(parent, { provider: 'tx', model: 'a' }), { provider: 'tx', model: 'a', reasoningEffort: 'high', maxTokens: 4096 })

await assert.rejects(() => readSessionRequest(new Request('http://host', { method: 'POST', body: '{}' })), /content-type/)
await assert.rejects(() => readSessionRequest(new Request('http://host', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"sessionId":""}' })), /sessionId/)
assert.deepEqual(await readSessionRequest(new Request('http://host', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ sessionId: SESSION }) })), { sessionId: SESSION })

// ── global registration and status ─────────────────────────────────────────
const h = harness()
const { apply } = await import('../lib/index.js')
apply(h.ctx)

assert.deepEqual([...h.routes.keys()], [STATUS_ROUTE], 'only the read-only status route is exposed')
assert.equal(h.registered.length, 2, 'delegation + discovery tools registered once')
const delegation = h.registered.find((tool) => tool.name === TOOL_NAME)
const discovery = h.registered.find((tool) => tool.name === LIST_TOOL_NAME)
assert.ok(delegation !== undefined && discovery !== undefined)
assert.equal(h.registered[0].name, TOOL_NAME)
assert.equal(h.sections.length, 1, 'model guidance section registered once')

const status = await call(h.routes.get(STATUS_ROUTE), { sessionId: SESSION })
assert.equal(status.status, 200)
assert.equal(status.body.ok, true)
assert.equal(status.body.value.locked.recorded, true)
assert.equal(status.body.value.locked.routes.length, 2)
assert.equal(status.body.value.live.routes.length, 3)
assert.equal(status.body.value.diff.added.length, 1)
assert.equal(status.body.value.tool.name, TOOL_NAME)
assert.equal(status.body.value.tool.global, true)
assert.equal(status.body.value.tool.routes.length, 3)
assert.equal(status.body.value.preset, 'ptc')
assert.equal(status.body.value.maxDepth, 2)

assert.deepEqual(delegation.parameters.properties.route.enum, [
  'tx/glm-5.3',
  'yapi-gpt-default/grok-4.7',
  'yapi-neight-claude/claude-opus-5-5',
])

// ── execute a live route the session never locked ──────────────────────────
const value = await delegation.execute(
  { description: 'Review plan', prompt: 'Review the plan', route: 'yapi-neight-claude/claude-opus-5-5' },
  { agent: h.agent },
)
assert.deepEqual(value, { kind: 'activation', subagentId: 'child-1' })
assert.equal(h.activations.length, 1)
assert.equal(h.activations[0].provider, 'spawn')
assert.equal(h.activations[0].label, 'Review plan')
assert.equal(h.activations[0].delivery, 'parent')
assert.deepEqual(h.activations[0].request.agentOptions, {
  provider: 'yapi-neight-claude',
  model: 'claude-opus-5-5',
  maxTokens: 8192,
})
assert.deepEqual(h.activations[0].request.prompt, [{ type: 'text', text: 'Review the plan' }])

await assert.rejects(
  () => delegation.execute({ description: 'x', prompt: 'y', route: 'tx/nope' }, { agent: h.agent }),
  /not enabled by the current subagent model selection/,
)
await assert.rejects(
  () => delegation.execute({ description: 'x', prompt: 'y', route: 'tx/glm-5.3' }, {}),
  /active calling agent/,
)
assert.equal(h.activations.length, 1)

// ── dynamic enum and empty settings ────────────────────────────────────────
currentRoutes.push({ provider: 'yapi-default-claude', model: 'claude-sonnet-5-5' })
assert.equal(delegation.parameters.properties.route.enum.length, 4)
assert.ok(delegation.parameters.properties.route.enum.includes('yapi-default-claude/claude-sonnet-5-5'))
assert.equal(h.registered.length, 2, 'no re-registration happened')

currentRoutes = []
assert.equal('enum' in delegation.parameters.properties.route, false, 'empty enum is omitted, not emitted as []')
assert.match(delegation.parameters.properties.route.description, /No route is enabled/)
await assert.rejects(
  () => delegation.execute({ description: 'x', prompt: 'y', route: 'tx/glm-5.3' }, { agent: h.agent }),
  /no subagent routes are enabled/,
)
const emptyStatus = await call(h.routes.get(STATUS_ROUTE), { sessionId: SESSION })
assert.equal(emptyStatus.body.value.tool.global, true)
assert.equal(emptyStatus.body.value.tool.routes.length, 0)
assert.match(await discovery.execute({}, {}), /no subagent routes are enabled/)
assert.equal(await listLiveRoutes(h.ctx, {}, undefined), '(no subagent routes are enabled in the current settings)')

// a disabled selection hides stale allowedModels instead of exposing them
currentRoutes = [
  { provider: 'tx', model: 'glm-5.3' },
  { provider: 'yapi-neight-claude', model: 'claude-opus-5-5' },
]
h.setSelectionEnabled(false)
assert.equal('enum' in delegation.parameters.properties.route, false, 'disabled selection has no enum')
const disabledStatus = await call(h.routes.get(STATUS_ROUTE), { sessionId: SESSION })
assert.equal(disabledStatus.body.value.live.enabled, false)
assert.equal(disabledStatus.body.value.live.routes.length, 0)
assert.equal(disabledStatus.body.value.tool.routes.length, 0)
await assert.rejects(
  () => delegation.execute({ description: 'x', prompt: 'y', route: 'tx/glm-5.3' }, { agent: h.agent }),
  /no subagent routes are enabled/,
)
h.setSelectionEnabled(true)

// ── discovery, scope and cleanup ───────────────────────────────────────────
const listed = await discovery.execute({}, {})
assert.match(listed, /yapi-neight-claude/)
assert.match(listed, /claude-opus-5-5/)
assert.match(listed, /\b2 routes from the current subagent model-selection settings/)
assert.equal(await listLiveRoutes(h.ctx, { provider: 'tx' }, undefined), 'tx: glm-5.3')
await assert.rejects(() => listLiveRoutes(h.ctx, { provider: 'spawn' }, undefined), /no route enabled/)
await assert.rejects(() => listLiveRoutes(h.ctx, { provider: 'tx', model: 'nope' }, undefined), /not enabled/)
assert.equal(typeof createLiveListTool(h.ctx).execute, 'function')
assert.match(h.sections[0].text({ scope: 'session' }), /list_subagent_models_live/)

// an unknown session is a 409 with the stable code
const missing = await call(h.routes.get(STATUS_ROUTE), { sessionId: 'session-missing' })
assert.equal(missing.status, 409)
assert.equal(missing.body.error.code, 'session/inactive')

// tool shape sanity: registry-ready definition
const shape = createLiveTool(h.ctx)
assert.equal(shape.output.render({}, { subagentId: 'x' })[0].text, 'started subagent x')
assert.equal(typeof shape.execute, 'function')
assert.equal(shape.parameters.required.includes('route'), true)

// unloading the root effects unregisters both global tools and the guidance section
for (const cleanup of h.effects) cleanup()
assert.equal(h.registered.length, 0)
assert.equal(h.ctx.tools.get(TOOL_NAME), undefined)
assert.equal(h.sections.length, 0, 'model guidance section disposed')

console.log('ok — dsh-subagent-refresh host checks passed')
