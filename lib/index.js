/**
 * dsh-subagent-refresh — Host half.
 *
 * Why this exists: the shipped `subagent` tool captures the session's
 * `subagent/model-selection-policy` snapshot once, when the Agent is composed.
 * The projection that feeds it is first-write-wins, so later edits to the
 * "subagent model selection" settings never reach an already started Session —
 * the model cannot list the new routes and the tool rejects them.
 *
 * This plugin cannot and does not rewrite that durable record. Instead it
 * registers one global delegation tool and one global route-listing tool that
 * read the Host settings on every call. The tools are available to every
 * Session without a per-Session activation step; the header action only
 * re-reads and displays the live catalogue.
 *
 * Nothing here imports a DSH package: local profile plugins resolve from the
 * workspace, so the tool definition is written in the compiled registry shape
 * that `ctx.tools.register()` accepts.
 *
 * @module dsh-subagent-refresh
 */

/** Display/registration name of this plugin. */
export const name = 'dsh-subagent-refresh'

/** Host services required before the tools and status route can exist. */
export const inject = ['connection', 'agents', 'sessionProjections', 'tools', 'subagents', 'systemPrompt']

/** Authenticated Fetch route consumed by the browser half. */
export const STATUS_ROUTE = '/api/dsh-subagent-refresh.status'

/** Model-facing tool name of the live-policy delegation entry point. */
export const TOOL_NAME = 'subagent_live'

/** Model-facing tool name of the live route listing. */
export const LIST_TOOL_NAME = 'list_subagent_models_live'

/** Durable projection key owned by the shipped delegation tool. */
export const POLICY_KEY = 'subagentModelSelectionPolicy'

/** Upper bound for one JSON request body. */
const MAX_BODY_BYTES = 8 * 1024

/** One Host-side refusal with a stable machine code and HTTP status. */
class RefreshError extends Error {
  constructor(code, message, status, details) {
    super(message)
    this.name = 'RefreshError'
    this.code = code
    this.status = status
    this.details = details
  }
}

/** JSON response helper with the shared `{ok}` envelope. */
function json(status, body) {
  return Response.json(body, {
    status,
    headers: { 'cache-control': 'no-store' },
  })
}

/** Successful `{ok:true,value}` response. */
function ok(value) {
  return json(200, { ok: true, value })
}

/** Failed `{ok:false,error}` response. */
function fail(status, code, message, details) {
  return json(status, {
    ok: false,
    error: { code, message, ...(details === undefined ? {} : { details }) },
  })
}

/** Message of an unknown thrown value. */
function messageOf(error) {
  return error instanceof Error ? error.message : String(error)
}

/** Narrow an unknown value to a plain record. */
function asRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? value : undefined
}

/** Whether a value is a non-empty bounded identifier. */
export function isId(value) {
  return typeof value === 'string' && value.length > 0 && value.length <= 256 && value.trim() === value
}

/**
 * Normalize one route list to detached `{provider, model}` records.
 * Malformed entries are dropped rather than thrown: the caller only displays
 * and compares them.
 * @param value candidate list, possibly not an array.
 * @returns detached routes in input order.
 */
export function normalizeRoutes(value) {
  if (!Array.isArray(value)) return []
  const routes = []
  const seen = new Set()
  for (const entry of value) {
    const route = asRecord(entry)
    const provider = route?.provider
    const model = route?.model
    if (typeof provider !== 'string' || provider.length === 0) continue
    if (typeof model !== 'string' || model.length === 0) continue
    const key = provider + '\u0000' + model
    if (seen.has(key)) continue
    seen.add(key)
    routes.push({ provider, model })
  }
  return routes
}

/** Stable identity for one provider/model pair. */
export function routeKey(route) {
  return route.provider + '/' + route.model
}

/**
 * Split a model-facing `<provider>/<model>` route string.
 * @param value candidate string.
 * @returns the pair, or undefined when the shape is unusable.
 */
export function splitRoute(value) {
  if (typeof value !== 'string') return undefined
  const cut = value.indexOf('/')
  if (cut <= 0 || cut === value.length - 1) return undefined
  const provider = value.slice(0, cut)
  const model = value.slice(cut + 1)
  if (provider.trim() !== provider || model.trim() !== model) return undefined
  return { provider, model }
}

/**
 * Compare the Session's locked routes with the Host's live routes.
 * @param locked routes captured when the Agent was composed.
 * @param live routes the settings expose right now.
 * @returns added, removed, kept and a `changed` flag.
 */
export function diffRoutes(locked, live) {
  const before = new Map(normalizeRoutes(locked).map((route) => [routeKey(route), route]))
  const after = new Map(normalizeRoutes(live).map((route) => [routeKey(route), route]))
  const added = [...after].filter(([key]) => !before.has(key)).map(([, route]) => route)
  const removed = [...before].filter(([key]) => !after.has(key)).map(([, route]) => route)
  const kept = [...after].filter(([key]) => before.has(key)).map(([, route]) => route)
  return { added, removed, kept, changed: added.length > 0 || removed.length > 0 }
}

/**
 * Read the Host's live subagent model-selection settings.
 * @param ctx Host plugin context.
 * @returns availability, enabled flag, routes and an optional read error.
 */
export function liveSettings(ctx) {
  const service = ctx.get('subagentModelSelection')
  if (service === undefined || typeof service.current !== 'function') {
    return { available: false, enabled: false, routes: [], error: undefined }
  }
  try {
    const current = service.current()
    const enabled = current?.enabled === true
    return {
      available: true,
      enabled,
      routes: enabled ? normalizeRoutes(current?.allowedModels) : [],
      error: undefined,
    }
  } catch (error) {
    return { available: true, enabled: false, routes: [], error: messageOf(error) }
  }
}

/** Read and validate one `{sessionId}` request body. */
export async function readSessionRequest(request) {
  const media = request.headers.get('content-type')?.split(';', 1)[0]?.trim().toLowerCase()
  if (media !== 'application/json') {
    throw new RefreshError('request/unsupported-media-type', 'content-type must be application/json', 415)
  }
  let text
  try {
    text = await request.text()
  } catch {
    throw new RefreshError('request/unreadable', 'request body could not be read', 400)
  }
  if (text.length > MAX_BODY_BYTES) {
    throw new RefreshError('request/too-large', 'request body is too large', 413)
  }
  let value
  try {
    value = JSON.parse(text)
  } catch {
    throw new RefreshError('request/invalid-json', 'request body must be JSON', 400)
  }
  const sessionId = asRecord(value)?.sessionId
  if (!isId(sessionId)) {
    throw new RefreshError('request/invalid-session', 'sessionId must be a non-empty string', 400)
  }
  return { sessionId }
}

/** Resolve one live Agent, or refuse with a stable code. */
function agentOf(ctx, sessionId) {
  const agent = ctx.agents.get(sessionId)
  if (agent === undefined) {
    throw new RefreshError('session/inactive', 'this Session is not active in the current Host', 409)
  }
  return agent
}

/**
 * Describe what the Session locked at compose time versus what the Host offers now.
 * @param ctx Host plugin context.
 * @param sessionId live Session id.
 * @returns the status payload rendered by the header panel.
 */
export function describe(ctx, sessionId) {
  const agent = agentOf(ctx, sessionId)
  const recorded = ctx.sessionProjections.stateOf(agent.session, POLICY_KEY)
  const locked = Array.isArray(recorded) ? normalizeRoutes(recorded) : null
  const live = liveSettings(ctx)
  const presets = ctx.get('agentPresets')
  let preset
  try {
    preset = typeof presets?.composedPreset === 'function' ? presets.composedPreset(agent.ctx) : undefined
  } catch {
    preset = undefined
  }
  let maxDepth
  try {
    maxDepth = ctx.get('subagents')?.resolveMaxDepth?.(undefined)
  } catch {
    maxDepth = undefined
  }
  return {
    sessionId,
    agentStatus: agent.status,
    preset: preset ?? null,
    locked: { recorded: locked !== null, routes: locked ?? [] },
    live,
    diff: diffRoutes(locked ?? [], live.routes),
    tool: {
      name: TOOL_NAME,
      listName: LIST_TOOL_NAME,
      global: true,
      routes: live.routes.map((route) => ({ ...route })),
    },
    maxDepth: maxDepth ?? null,
  }
}

/**
 * Parent Agent options inherited by a child, mirroring the harness helper:
 * the latest request header owns the route after the first request.
 */
export function parentOptionsOf(agent) {
  const created = asRecord(agent?.options) ?? {}
  let requestConfig
  try {
    requestConfig = agent?.session?.requestHeader?.()?.config
  } catch {
    requestConfig = undefined
  }
  const base = {}
  if (requestConfig !== undefined) {
    base.provider = requestConfig.provider
    base.model = requestConfig.model
    if (requestConfig.reasoningEffort !== undefined) base.reasoningEffort = requestConfig.reasoningEffort
  } else {
    if (created.provider !== undefined) base.provider = created.provider
    if (created.model !== undefined) base.model = created.model
    if (created.reasoningEffort !== undefined) base.reasoningEffort = created.reasoningEffort
  }
  if (created.maxTokens !== undefined) base.maxTokens = created.maxTokens
  return base
}

/**
 * Child Agent options for one explicitly selected route.
 * A route change drops the parent's route-owned reasoning effort so the
 * selected model resolves its own default, exactly like the shipped tool.
 */
export function childOptionsOf(agent, route, reasoningEffort) {
  const options = parentOptionsOf(agent)
  const routeChanged = options.provider !== route.provider || options.model !== route.model
  const effort = typeof reasoningEffort === 'string' && reasoningEffort.length > 0 ? reasoningEffort : undefined
  const next = { ...options, provider: route.provider, model: route.model }
  if (effort !== undefined) next.reasoningEffort = effort
  else if (routeChanged) delete next.reasoningEffort
  return next
}

/** Render one advertised model the way the shipped discovery tool does. */
function modelLine(provider, model) {
  return provider + '/' + model.id + ' — ' + model.name + (model.description === undefined ? '' : ': ' + model.description)
}

/**
 * Read the routes the current settings enable, in the same three shapes as the
 * shipped `list_subagent_models`: providers, one provider's models, one model.
 * @param runtimeCtx Agent-scoped context carrying the Host settings and llm.
 * @param request provider/model filter.
 * @param signal caller cancellation.
 * @returns human-readable route list.
 */
export async function listLiveRoutes(runtimeCtx, request, signal) {
  const live = liveSettings(runtimeCtx)
  if (!live.available) throw new Error('cannot list live subagent routes because the Host does not provide the subagent model-selection service')
  if (live.error !== undefined) throw new Error('cannot read the subagent model selection: ' + live.error)
  const routes = live.routes
  if (routes.length === 0) return '(no subagent routes are enabled in the current settings)'
  const providerId = typeof request?.provider === 'string' && request.provider.length > 0 ? request.provider : undefined
  const modelId = typeof request?.model === 'string' && request.model.length > 0 ? request.model : undefined
  if (modelId !== undefined && providerId === undefined) throw new Error('`model` requires `provider`')
  const llm = runtimeCtx.get('llm')
  if (providerId === undefined) {
    const grouped = new Map()
    for (const route of routes) {
      if (!grouped.has(route.provider)) grouped.set(route.provider, [])
      grouped.get(route.provider).push(route.model)
    }
    const lines = [...grouped].map(([id, models]) => id + ' — ' + models.join(', '))
    return lines.join('\n') + '\n\n(' + routes.length + ' routes from the current subagent model-selection settings; this Session’s startup record may differ)'
  }
  const allowed = routes.filter((route) => route.provider === providerId)
  if (allowed.length === 0) {
    throw new Error('LLM provider "' + providerId + '" has no route enabled in the current subagent model-selection settings')
  }
  const fallback = providerId + ': ' + allowed.map((route) => route.model).join(', ')
  if (modelId !== undefined) {
    if (!allowed.some((route) => route.model === modelId)) {
      throw new Error('child LLM route "' + providerId + '/' + modelId + '" is not enabled in the current settings')
    }
    if (llm === undefined || typeof llm.resolveModelInfo !== 'function') return providerId + '/' + modelId
    const info = await llm.resolveModelInfo(providerId, modelId, signal)
    const efforts = (info.reasoning?.efforts ?? [])
      .map((effort) => effort.id + (info.reasoning.defaultEffort === effort.id ? ' (default)' : '') + ' — ' + effort.name)
      .join('\n') || '(no advertised reasoning efforts)'
    return modelLine(providerId, info) + '\nReasoning efforts:\n' + efforts
  }
  if (llm === undefined || typeof llm.listModels !== 'function') return fallback
  let advertised
  try {
    advertised = await llm.listModels(providerId)
  } catch {
    return fallback
  }
  const filtered = Array.isArray(advertised) ? advertised.filter((model) => allowed.some((route) => route.model === model.id)) : []
  return filtered.length === 0 ? fallback : filtered.map((model) => modelLine(providerId, model)).join('\n')
}

/**
 * Build the registry-ready live route listing tool.
 * @param runtimeCtx Global Host context that owns the registration.
 * @returns a tool definition accepted by `ctx.tools.register()`.
 */
export function createLiveListTool(runtimeCtx) {
  return {
    name: LIST_TOOL_NAME,
    description:
      'List the subagent LLM routes enabled in the current subagent model-selection settings — not the list this Session locked at startup. '
      + 'Call with no arguments for every enabled route, with `provider` for one provider, or with `provider` and `model` for reasoning efforts. '
      + 'Use the returned ids as `' + TOOL_NAME + '` route values. When the user asks how many subagent routes this session can use, call this tool instead of `list_subagent_models`.',
    parameters: {
      type: 'object',
      properties: {
        provider: { type: 'string', description: 'LLM provider id. Omit to list every enabled route.' },
        model: { type: 'string', description: 'Exact model id to inspect. Requires provider.' },
      },
    },
    output: { schema: { type: 'string' }, render: (_args, value) => [{ type: 'text', text: String(value) }] },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      return listLiveRoutes(runtimeCtx, args ?? {}, exec?.signal)
    },
  }
}

/** Build the delegation parameters for one route snapshot. */
export function delegationParameters(routes) {
  const keys = normalizeRoutes(routes).map(routeKey)
  const route = {
    type: 'string',
    description: keys.length === 0
      ? 'No route is enabled in the current subagent model-selection settings. Call `' + LIST_TOOL_NAME + '` after enabling a route.'
      : 'Provider/model route for the child. The enum follows the current subagent model-selection settings, so it can be newer than the list this Session locked at startup.',
  }
  // JSON Schema treats an empty enum as "no value is valid", which makes the
  // tool unusable before the first route is enabled. Omit it instead; execute
  // still checks the live list and returns a clear refusal.
  if (keys.length > 0) route.enum = keys
  return {
    type: 'object',
    properties: {
      description: {
        type: 'string',
        description: 'A short (3-5 word) description of the delegated task, for display.',
      },
      prompt: {
        type: 'string',
        description: 'The complete, self-contained task for the subagent. It does not share this conversation’s context, so include everything it needs.',
      },
      route,
      reasoning_effort: {
        type: 'string',
        description: 'Adapter-owned reasoning effort for the selected route; omitted uses the model default.',
      },
      cwd: {
        type: 'string',
        description: 'Initial child working directory. Relative paths use the current directory; omitted inherits it.',
      },
    },
    required: ['description', 'prompt', 'route'],
  }
}

/**
 * Build the registry-ready live delegation tool.
 *
 * `parameters` is a getter on purpose: the tool registry reads it when it
 * assembles each request, so the route enum follows the current settings
 * without disposing and re-registering the tool (a re-register can silently
 * lose the race against the previous registration and leave the old enum).
 *
 * @param runtimeCtx Global Host context that owns the registration.
 * @returns a tool definition accepted by `ctx.tools.register()`.
 */
export function createLiveTool(runtimeCtx) {
  const readRoutes = () => liveSettings(runtimeCtx).routes
  const definition = {
    name: TOOL_NAME,
    description:
      'Delegate a task to a subagent with an LLM route chosen from the current subagent model-selection settings, ignoring the route list this Session locked at startup. '
      + 'The route enum follows the current settings on every request; use `' + LIST_TOOL_NAME + '` when you need to see the list first. '
      + 'The tool returns the child id immediately and the runtime delivers the final answer as a completion notice.',
    output: {
      schema: {
        type: 'object',
        additionalProperties: false,
        properties: {
          kind: { type: 'string', const: 'activation' },
          subagentId: { type: 'string' },
        },
        required: ['kind', 'subagentId'],
      },
      render: (_args, value) => [{ type: 'text', text: 'started subagent ' + value.subagentId }],
    },
    isConcurrencySafe: () => true,
    async execute(args, exec) {
      const route = splitRoute(args?.route)
      if (route === undefined) {
        throw new Error('route must be "<provider>/<model>"')
      }
      if (typeof args?.description !== 'string' || args.description.length === 0) {
        throw new Error('description is required')
      }
      if (typeof args?.prompt !== 'string' || args.prompt.length === 0) {
        throw new Error('prompt is required')
      }
      const current = liveSettings(runtimeCtx)
      if (!current.available) {
        throw new Error('cannot delegate because the Host does not provide the subagent model-selection service')
      }
      if (current.error !== undefined) {
        throw new Error('cannot read the current subagent model selection: ' + current.error)
      }
      if (current.routes.length === 0) {
        throw new Error('no subagent routes are enabled in the current settings; enable and save one in the subagent model-selection plugin first')
      }
      if (!current.routes.some((item) => item.provider === route.provider && item.model === route.model)) {
        throw new Error(
          'route "' + args.route + '" is not enabled by the current subagent model selection; '
          + 'pick a route from `' + LIST_TOOL_NAME + '`',
        )
      }
      const agent = exec?.agent
      if (agent === undefined) throw new Error('subagent_live requires an active calling agent')
      const agentOptions = childOptionsOf(agent, route, args.reasoning_effort)
      const llm = runtimeCtx.get('llm')
      if (llm !== undefined && typeof llm.resolveCallConfig === 'function') {
        await llm.resolveCallConfig({ provider: route.provider, model: route.model }, exec?.signal)
        exec?.signal?.throwIfAborted?.()
      }
      const request = {
        prompt: [{ type: 'text', text: args.prompt }],
        parent: agent,
        agentOptions,
        ...(typeof args.cwd === 'string' && args.cwd.length > 0 ? { cwd: args.cwd } : {}),
      }
      const started = await runtimeCtx.subagents.startActivation({
        provider: 'spawn',
        label: args.description,
        request,
        signal: exec?.signal,
        delivery: 'parent',
      })
      return { kind: 'activation', subagentId: started.childId }
    },
  }
  Object.defineProperty(definition, 'parameters', {
    enumerable: true,
    get: () => delegationParameters(readRoutes()),
  })
  return definition
}

/**
 * Register the two model-facing tools once on the root Host context.
 * The tools read the live settings on every request, so a settings change
 * never requires disposing and re-registering them.
 * @param ctx Host plugin context carrying tools and subagents.
 * @returns an idempotent unregister function.
 */
export function registerGlobalTools(ctx) {
  const unregisterDelegation = ctx.tools.register(createLiveTool(ctx))
  const unregisterListing = ctx.tools.register(createLiveListTool(ctx))
  return () => {
    unregisterListing()
    unregisterDelegation()
  }
}

/**
 * Add model guidance that distinguishes the startup snapshot from the live
 * route list. The section is scoped to this plugin and disappears on unload.
 * @param ctx Host plugin context.
 * @returns the prompt-section disposer, when the section was registered.
 */
export function registerModelGuidance(ctx) {
  if (typeof ctx.systemPrompt?.section !== 'function') return
  try {
    return ctx.systemPrompt.section({
      name: 'tool:' + TOOL_NAME,
      order: typeof ctx.systemPrompt.getSectionOrder === 'function'
        ? ctx.systemPrompt.getSectionOrder('TOOL_SUBAGENT')
        : undefined,
      text: (context) => {
        if (typeof ctx.tools.get === 'function' && ctx.tools.get(TOOL_NAME, context?.scope) === undefined) return ''
        return 'Every Session has the global tool `' + TOOL_NAME + '`, whose route enum and execution-time check read the current subagent model-selection settings. '
          + 'The shipped `subagent` and `list_subagent_models` tools still report the route list saved when this Session started. '
          + 'For the routes enabled right now call `' + LIST_TOOL_NAME + '`, and pass one of its ids as `' + TOOL_NAME + '`.route. '
          + 'When the user asks how many subagent routes this session can use, answer from `' + LIST_TOOL_NAME + '`, not from `list_subagent_models`.'
      },
    })
  } catch {
    /* the tools work without the guidance section */
  }
}

/**
 * Register the authenticated read-only status route on this profile.
 * @param ctx Host plugin context carrying connection/agents/sessionProjections.
 */
export function apply(ctx) {
  ctx.effect(() => registerGlobalTools(ctx), 'dsh-subagent-refresh: global tools')
  ctx.effect(() => registerModelGuidance(ctx), 'dsh-subagent-refresh: model guidance')

  const handler = (run) => async (request) => {
    let ids
    try {
      ids = await readSessionRequest(request)
    } catch (error) {
      return error instanceof RefreshError
        ? fail(error.status, error.code, error.message, error.details)
        : fail(400, 'request/invalid', messageOf(error))
    }
    try {
      return ok(await run(ids.sessionId))
    } catch (error) {
      return error instanceof RefreshError
        ? fail(error.status, error.code, error.message, error.details)
        : fail(500, 'refresh/failed', messageOf(error))
    }
  }

  ctx.connection.fetch.register({
    path: STATUS_ROUTE,
    methods: ['POST'],
    requestBody: 'buffered',
    fetch: handler(async (sessionId) => describe(ctx, sessionId)),
  })
}
