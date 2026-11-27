/**
 * Offline render check for the browser half.
 *
 * The component is rendered with a minimal hook runtime: createElement builds
 * plain nodes, useState returns scripted values, effects do not run. This
 * proves the panel maps route data to labels and that panel/toast go through
 * document.body without a browser or a real React renderer.
 */
import assert from 'node:assert/strict'

const body = {}
const portals = []
globalThis.document = {
  body,
  addEventListener() {},
  removeEventListener() {},
}
globalThis.window = {
  innerWidth: 1200,
  addEventListener() {},
  removeEventListener() {},
  __ModuleLoader__: { load: (module) => { captured = module } },
}

let captured
const Fragment = Symbol('Fragment')
const h = (type, props, ...children) => ({
  type,
  props: { ...(props ?? {}), children: children.flat(Infinity).filter((child) => child !== null && child !== undefined && child !== false) },
})

const script = []
let cursor = 0
const React = {
  createElement: h,
  Fragment,
  useState: (initial) => {
    const value = cursor < script.length ? script[cursor] : initial
    cursor += 1
    return [value, () => {}]
  },
  useRef: (initial) => ({ current: initial ?? null }),
  useCallback: (fn) => fn,
  useEffect: () => undefined,
}
const ReactDOM = {
  createPortal(node, target) {
    portals.push(target)
    return node
  },
}

await import('../lib/client.js')
assert.equal(captured?.id, 'dsh-subagent-refresh')
const exports = captured.factory((name) => {
  if (name === 'react') return React
  if (name === 'react-dom') return ReactDOM
  throw new Error('unexpected require: ' + name)
})
assert.equal(exports.name, 'dsh-subagent-refresh')
assert.deepEqual(exports.inject, ['slots', 'locale'])

const zh = exports.__test.zh
const en = exports.__test.en

function t(key, vars) {
  const template = zh[key]
  if (template === undefined) throw new Error('missing key ' + key)
  if (vars === undefined) return template
  return template.replace(/\{(\w+)\}/g, (_, name) => String(vars[name] ?? ''))
}

function textOf(node) {
  if (node === null || node === undefined || node === false) return ''
  if (Array.isArray(node)) return node.map(textOf).join('')
  if (typeof node === 'string' || typeof node === 'number') return String(node)
  return textOf(node.props.children)
}

function collect(node, out) {
  if (node === null || node === undefined || node === false) return out
  if (Array.isArray(node)) {
    for (const child of node) collect(child, out)
    return out
  }
  if (typeof node === 'string' || typeof node === 'number') {
    out.push(String(node))
    return out
  }
  const { children, ...rest } = node.props
  out.push({ tag: node.type, props: rest, text: textOf(children) })
  return collect(children, out)
}

function buttons(flat) {
  return flat.filter((item) => item !== null && typeof item === 'object' && item.tag === 'button')
}

const data = {
  sessionId: 's1',
  agentStatus: 'idle',
  preset: 'ptc',
  locked: {
    recorded: true,
    routes: [{ provider: 'tx', model: 'glm-5.3' }, { provider: 'yapi-gpt-default', model: 'grok-4.7' }],
  },
  live: {
    available: true,
    enabled: true,
    routes: [
      { provider: 'tx', model: 'glm-5.3' },
      { provider: 'yapi-gpt-default', model: 'grok-4.7' },
      { provider: 'yapi-neight-claude', model: 'claude-opus-5-5' },
    ],
  },
  diff: { added: [{ provider: 'yapi-neight-claude', model: 'claude-opus-5-5' }], removed: [], kept: [], changed: true },
  tool: {
    name: 'subagent_live',
    listName: 'list_subagent_models_live',
    global: true,
    routes: [
      { provider: 'tx', model: 'glm-5.3' },
      { provider: 'yapi-gpt-default', model: 'grok-4.7' },
      { provider: 'yapi-neight-claude', model: 'claude-opus-5-5' },
    ],
  },
  maxDepth: 2,
}

// open panel, ready state: global tool, no per-session activation controls
script.push(true, { phase: 'ready', data, error: undefined }, false, undefined, undefined)
cursor = 0
const flat = collect(exports.__test.SubagentRefresh({ sessionId: 's1', t }), [])
const strings = flat.filter((item) => typeof item === 'string')
assert.ok(strings.includes('新增 1'), 'added chip rendered')
assert.ok(strings.includes('已记录 2 条路由'), 'locked count rendered')
assert.ok(strings.includes('3 条路由'), 'live count rendered')
assert.ok(strings.includes('yapi-neight-claude'), 'added provider rendered')
assert.ok(strings.includes('claude-opus-5-5'), 'added model rendered')
assert.ok(strings.includes('已全局启用：subagent_live，3 条路由'), 'global tool status')
assert.ok(strings.includes('所有会话都可调用 3 条路由（其中新增 1 条）；枚举随设置实时更新，模型可用 list_subagent_models_live 查清单'), 'global effective routes')
assert.equal(flat.filter((item) => typeof item === 'object' && item.props?.className === 'dsr-panel').length, 1)
assert.equal(flat.filter((item) => typeof item === 'object' && item.props?.className === 'dsr-panel')[0].props.role, 'dialog')
assert.equal(portals.length, 1, 'panel rendered through a body portal')
assert.equal(portals[0], body)
const labels = buttons(flat).map((button) => button.text)
assert.ok(labels.includes('刷新显示'), 'read-only reload action')
assert.ok(!labels.includes('按最新清单接入'), 'no enable action')
assert.ok(!labels.includes('重新挂载'), 'no remount action')
assert.ok(!labels.includes('关闭实时委派'), 'no disable action')
assert.equal(buttons(flat).filter((button) => button.props?.['aria-label'] === '刷新显示').length, 1, 'reload icon button present')

// toast is also portaled outside the clipped header
script.length = 0
script.push(true, { phase: 'ready', data, error: undefined }, false, 'notice.refreshed', undefined)
cursor = 0
portals.length = 0
const flatToast = collect(exports.__test.SubagentRefresh({ sessionId: 's1', t }), [])
assert.ok(flatToast.filter((item) => typeof item === 'string').includes('已重新读取最新配置。'))
assert.equal(portals.length, 2, 'panel and toast rendered through body portals')
assert.deepEqual(portals, [body, body])

// live settings unavailable + no diff: still reports the global tool
const dataOn = {
  ...data,
  live: { available: false, enabled: false, routes: [] },
  diff: { added: [], removed: [], kept: [], changed: false },
  tool: { name: 'subagent_live', listName: 'list_subagent_models_live', global: true, routes: [{ provider: 'tx', model: 'glm-5.3' }] },
}
script.length = 0
script.push(true, { phase: 'ready', data: dataOn, error: undefined }, false, undefined, undefined)
cursor = 0
const flatOn = collect(exports.__test.SubagentRefresh({ sessionId: 's1', t }), [])
const stringsOn = flatOn.filter((item) => typeof item === 'string')
assert.ok(stringsOn.includes('与锁定清单一致'), 'same chip')
assert.ok(stringsOn.includes('当前 Host 没有提供子智能体模型选择服务'), 'unavailable live settings')
assert.ok(stringsOn.includes('已全局启用：subagent_live，1 条路由'), 'tool remains globally listed')

// enabled but empty route set is distinct from disabled/unavailable
const dataEmpty = {
  ...data,
  live: { available: true, enabled: true, routes: [] },
  diff: { added: [], removed: [], kept: [], changed: false },
  tool: { name: 'subagent_live', listName: 'list_subagent_models_live', global: true, routes: [] },
}
script.length = 0
script.push(true, { phase: 'ready', data: dataEmpty, error: undefined }, false, undefined, undefined)
cursor = 0
const stringsEmpty = collect(exports.__test.SubagentRefresh({ sessionId: 's1', t }), []).filter((item) => typeof item === 'string')
assert.ok(stringsEmpty.includes('当前设置没有启用任何路由'), 'empty live settings message')
assert.ok(stringsEmpty.includes('已全局启用：subagent_live，0 条路由'), 'zero-route global tool status')

// error state without data
script.length = 0
script.push(true, { phase: 'error', data: undefined, error: Object.assign(new Error('boom'), { code: 'session/inactive' }) }, false, undefined, undefined)
cursor = 0
const flatError = collect(exports.__test.SubagentRefresh({ sessionId: 's1', t }), [])
assert.ok(flatError.filter((item) => typeof item === 'string').includes('读取失败：boom'), 'error rendered')

// closed panel renders only the trigger
script.length = 0
script.push(false, { phase: 'idle', data: undefined, error: undefined }, false, undefined, undefined)
cursor = 0
const closed = collect(exports.__test.SubagentRefresh({ sessionId: 's1', t }), [])
assert.equal(closed.filter((item) => typeof item === 'object' && item.props?.className === 'dsr-panel').length, 0)

assert.equal(exports.__test.localizeError(Object.assign(new Error('x'), { code: 'session/inactive' }), t), '这个会话当前没有活动的 Agent，请重新打开会话。')
assert.match(exports.__test.localizeError(new Error('x'), t), /^操作失败：x$/)
assert.equal(exports.__test.messageOf(new Error('x')), 'x')
assert.equal(exports.__test.routeLabel({ provider: 'a', model: 'b' }), 'a/b')
assert.deepEqual(Object.keys(zh).sort(), Object.keys(en).sort(), 'zh/en key parity')

console.log('ok — dsh-subagent-refresh client render checks passed')
