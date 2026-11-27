/**
 * dsh-subagent-refresh — browser half.
 *
 * One header action beside the shipped preset label. It opens a panel that
 * re-reads the Host's live subagent model routes, shows them next to the route
 * list this Session locked at startup, and reports the globally registered
 * live-policy delegation tools.
 *
 * @module dsh-subagent-refresh/client
 */
window.__ModuleLoader__.load({
  id: 'dsh-subagent-refresh',
  factory(require) {
    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useCallback, useEffect, useRef, useState } = React

    const PLUGIN = 'dsh-subagent-refresh'
    const NS = 'subagentRefresh'
    const STATUS_ROUTE = '/api/dsh-subagent-refresh.status'
    const STYLE_TAG_ID = PLUGIN + '/styles.v1.css'
    const NOTICE_MS = 6000

    const zh = {
      'meta.title': '子智能体实时配置刷新',
      'meta.description': '全局启用按最新设置选择路由的子智能体工具，并显示启动快照与当前配置的差异。',
      'trigger.label': '配置刷新',
      'trigger.hint': '重新读取子智能体路由与其他会话开始时锁定的配置',
      'panel.title': '子智能体实时配置',
      'panel.subtitle': '会话开始时会锁定一份子智能体模型清单；这里读取最新设置。实时委派工具已全局启用，无需手动开启。',
      'panel.loading': '正在读取配置…',
      'panel.error': '读取失败：{message}',
      'panel.retry': '重试',
      'locked.title': '启动时记录',
      'locked.recorded': '已记录 {count} 条路由',
      'locked.none': '这个会话没有记录路由（会话创建时未开启模型选择）',
      'live.title': '设置最新',
      'live.disabled': '设置里没有启用子智能体模型选择',
      'live.unavailable': '当前 Host 没有提供子智能体模型选择服务',
      'live.none': '当前设置没有启用任何路由',
      'live.error': '读取设置失败：{message}',
      'live.routes': '{count} 条路由',
      'diff.added': '新增 {count}',
      'diff.removed': '移除 {count}',
      'diff.same': '与锁定清单一致',
      'tool.title': '实时委派工具',
      'tool.off': '当前 Host 没有注册实时委派工具。',
      'tool.on': '已全局启用：{name}，{count} 条路由',
      'tool.effective': '所有会话都可调用 {count} 条路由（其中新增 {added} 条）；枚举随设置实时更新，模型可用 {list} 查清单',
      'other.title': '其他会话级配置',
      'other.preset': '会话模式：{preset}',
      'other.presetNote': '会话开始时锁定，切换模式请用模式热切换',
      'other.maxDepth': '递归深度：{depth}',
      'other.maxDepthNote': '每次委派实时读取，不受会话锁定影响',
      'action.reload': '刷新显示',
      'note': '“启动时记录”是会话日志里的历史事实，重新读取只更新右边那一列，不会改写它；实时委派工具每次调用都读当前设置，新增路由无需重新挂载。',
      'notice.refreshed': '已重新读取最新配置。',
      'error.inactive': '这个会话当前没有活动的 Agent，请重新打开会话。',
      'error.generic': '操作失败：{message}',
      'aria.panel': '子智能体配置刷新',
      'route.more': '还有 {count} 条',
    }

    const en = {
      'meta.title': 'Subagent live config refresh',
      'meta.description': 'Globally enables subagent tools that follow the current route settings, and compares the startup snapshot with the current configuration.',
      'trigger.label': 'Refresh config',
      'trigger.hint': 'Re-read subagent routes and other configuration locked when the session started',
      'panel.title': 'Subagent live configuration',
      'panel.subtitle': 'A session locks its subagent model list at startup; this panel reads the current settings. Live delegation is globally enabled, with no per-session activation.',
      'panel.loading': 'Reading configuration…',
      'panel.error': 'Could not read the configuration: {message}',
      'panel.retry': 'Retry',
      'locked.title': 'Recorded at startup',
      'locked.recorded': '{count} routes recorded',
      'locked.none': 'No routes recorded (model selection was off when the session started)',
      'live.title': 'Current settings',
      'live.disabled': 'Subagent model selection is not enabled in settings',
      'live.unavailable': 'This Host does not provide the subagent model-selection service',
      'live.none': 'No routes are enabled in the current settings',
      'live.error': 'Could not read the settings: {message}',
      'live.routes': '{count} routes',
      'diff.added': '{count} added',
      'diff.removed': '{count} removed',
      'diff.same': 'Matches the locked list',
      'tool.title': 'Live delegation tool',
      'tool.off': 'This Host did not register the live delegation tool.',
      'tool.on': 'Globally enabled: {name}, {count} routes',
      'tool.effective': 'Every session can call {count} routes ({added} of them new); the enum follows the settings live, and {list} lists them',
      'other.title': 'Other session-level settings',
      'other.preset': 'Session mode: {preset}',
      'other.presetNote': 'Locked at startup; use the mode switch to change it',
      'other.maxDepth': 'Delegation depth: {depth}',
      'other.maxDepthNote': 'Read on every delegation; unaffected by the session lock',
      'action.reload': 'Refresh view',
      'note': '"Recorded at startup" is history in the session log; re-reading only refreshes the right column and never rewrites it. Live delegation reads the current settings on every call, so new routes need no remount.',
      'notice.refreshed': 'Re-read the latest configuration.',
      'error.inactive': 'This session has no active agent. Reopen it and try again.',
      'error.generic': 'Action failed: {message}',
      'aria.panel': 'Subagent configuration refresh',
      'route.more': '{count} more',
    }

    const CSS = [
      '.dsr-root{position:relative;display:inline-flex;align-items:center;flex:none;min-width:0}',
      '.dsr-trigger{box-sizing:border-box;display:inline-flex;align-items:center;gap:5px;height:22px;padding:0 6px;border:0;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-fill-tsp-secondary);color:var(--dsw-alias-label-tertiary);font-family:inherit;font-size:12px;line-height:22px;white-space:nowrap;cursor:pointer;transition:background .12s,color .12s}',
      '.dsr-trigger:hover:not(:disabled),.dsr-trigger[aria-expanded=true]{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsr-trigger:focus-visible{outline:var(--dsw-focus-ring-width) solid var(--dsw-focus-ring-color);outline-offset:2px}',
      '.dsr-panel{position:fixed;z-index:1200;box-sizing:border-box;display:flex;flex-direction:column;gap:10px;width:min(400px,calc(100vw - 16px));max-height:min(70vh,600px);padding:12px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-lg);background:var(--dsw-specific-menu);backdrop-filter:var(--dsw-menu-backdrop-filter);box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);overflow-y:auto}',
      '.dsr-head{display:flex;flex-direction:column;gap:2px}',
      '.dsr-title{font-size:13px;font-weight:600;line-height:20px}',
      '.dsr-headRow{display:flex;align-items:center;justify-content:space-between;gap:8px}',
      '.dsr-iconButton{display:inline-flex;align-items:center;justify-content:center;width:22px;height:22px;padding:0;border:0;border-radius:var(--dsw-radius-xs);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer}',
      '.dsr-iconButton:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.dsr-iconButton:disabled{opacity:.55;cursor:default}',
      '.dsr-sub{color:var(--dsw-alias-label-tertiary);font-size:12px;line-height:17px}',
      '.dsr-section{display:flex;flex-direction:column;gap:4px;padding:8px;border-radius:var(--dsw-radius-md);background:var(--dsw-alias-fill-tsp-secondary)}',
      '.dsr-label{display:flex;align-items:center;justify-content:space-between;gap:8px;font-size:12px;font-weight:600;line-height:17px}',
      '.dsr-value{color:var(--dsw-alias-label-secondary);font-size:12px;line-height:17px;font-weight:400}',
      '.dsr-chips{display:flex;flex-wrap:wrap;gap:4px}',
      '.dsr-chip{padding:0 6px;border-radius:var(--dsw-radius-xs);background:var(--dsw-alias-fill-tsp-tertiary);color:var(--dsw-alias-label-secondary);font-size:11px;line-height:18px}',
      '.dsr-chip--added{color:var(--dsw-alias-state-success-primary)}',
      '.dsr-chip--removed{color:var(--dsw-alias-state-error-primary)}',
      '.dsr-routes{display:flex;flex-direction:column;gap:2px;max-height:132px;overflow-y:auto}',
      '.dsr-route{display:flex;align-items:baseline;gap:6px;font-size:11px;line-height:16px;color:var(--dsw-alias-label-secondary)}',
      '.dsr-route b{font-weight:500;color:var(--dsw-alias-label-primary)}',
      '.dsr-actions{display:flex;flex-wrap:wrap;gap:6px}',
      '.dsr-button{box-sizing:border-box;display:inline-flex;align-items:center;justify-content:center;height:26px;padding:0 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:transparent;color:var(--dsw-alias-label-primary);font-family:inherit;font-size:12px;cursor:pointer}',
      '.dsr-button:hover:not(:disabled){background:var(--dsw-alias-interactive-bg-hover)}',
      '.dsr-button:disabled{opacity:.55;cursor:default}',
      '.dsr-button--primary{border-color:transparent;background:var(--dsw-alias-state-business-primary);color:#fff}',
      '.dsr-note{color:var(--dsw-alias-label-tertiary);font-size:11px;line-height:16px}',
      '.dsr-error{color:var(--dsw-alias-state-error-primary);font-size:12px;line-height:17px}',
      '.dsr-toast{position:fixed;z-index:1300;padding:6px 10px;border:1px solid var(--dsw-alias-border-l1);border-radius:var(--dsw-radius-md);background:var(--dsw-specific-menu);box-shadow:var(--dsw-elevation-panel);color:var(--dsw-alias-label-primary);font-size:12px;line-height:17px}',
    ].join('\n')

    function installStyles() {
      if (document.getElementById(STYLE_TAG_ID) !== null) return () => undefined
      const tag = document.createElement('style')
      tag.id = STYLE_TAG_ID
      tag.textContent = CSS
      document.head.appendChild(tag)
      return () => tag.remove()
    }

    function messageOf(error) {
      if (error === null || error === undefined) return 'unknown error'
      if (typeof error === 'string') return error
      if (typeof error.message === 'string') return error.message
      return String(error)
    }

    /**
     * Call one refresh route and unwrap the shared envelope.
     * @param path route path.
     * @param sessionId target session.
     * @returns the route value.
     */
    async function callRoute(path, sessionId) {
      const response = await fetch(path, {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      })
      let body
      try {
        body = await response.json()
      } catch {
        throw new Error('Host returned HTTP ' + response.status)
      }
      if (body?.ok === true) return body.value
      const code = typeof body?.error?.code === 'string' ? body.error.code : 'refresh/failed'
      const message = typeof body?.error?.message === 'string' ? body.error.message : 'Host returned HTTP ' + response.status
      const failure = new Error(message)
      failure.code = code
      throw failure
    }

    function localizeError(error, t) {
      const code = typeof error?.code === 'string' ? error.code : ''
      if (code === 'session/inactive') return t('error.inactive')
      return t('error.generic', { message: messageOf(error) })
    }

    function routeLabel(route) {
      return String(route?.provider ?? '?') + '/' + String(route?.model ?? '?')
    }

    function IconRefresh() {
      return h('svg', { width: 13, height: 13, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true' },
        h('path', { d: 'M13.3 6.2A5.4 5.4 0 1 0 13 10.4', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round' }),
        h('path', { d: 'M13.6 2.7v3.7H9.9', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', strokeLinejoin: 'round' }),
      )
    }

    function SubagentRefresh({ sessionId, t }) {
      const [open, setOpen] = useState(false)
      const [state, setState] = useState({ phase: 'idle', data: undefined, error: undefined })
      const [busy, setBusy] = useState(false)
      const [notice, setNotice] = useState(undefined)
      const [pos, setPos] = useState(undefined)
      const rootRef = useRef(null)
      const triggerRef = useRef(null)
      const panelRef = useRef(null)

      const load = useCallback(async (announce) => {
        setBusy(true)
        setState((previous) => ({ ...previous, phase: 'loading', error: undefined }))
        try {
          const data = await callRoute(STATUS_ROUTE, sessionId)
          setState({ phase: 'ready', data, error: undefined })
          if (announce === true) setNotice('notice.refreshed')
        } catch (error) {
          setState({ phase: 'error', data: undefined, error })
          setNotice(undefined)
        } finally {
          setBusy(false)
        }
      }, [sessionId])

      useEffect(() => {
        if (!open) return undefined
        void load(false)
        return undefined
      }, [open, load])

      useEffect(() => {
        if (notice === undefined) return undefined
        const timer = setTimeout(() => setNotice(undefined), NOTICE_MS)
        return () => clearTimeout(timer)
      }, [notice])

      const place = useCallback(() => {
        const rect = triggerRef.current?.getBoundingClientRect()
        if (rect === undefined) return
        const width = Math.min(400, window.innerWidth - 16)
        const left = Math.min(Math.max(8, rect.left), Math.max(8, window.innerWidth - width - 8))
        setPos({ left, top: rect.bottom + 6, width })
      }, [])

      useEffect(() => {
        if (!open) return undefined
        place()
        const onPointerDown = (event) => {
          const insideRoot = rootRef.current !== null && rootRef.current.contains(event.target)
          const insidePanel = panelRef.current !== null && panelRef.current.contains(event.target)
          if (!insideRoot && !insidePanel) setOpen(false)
        }
        const onKeyDown = (event) => {
          if (event.key === 'Escape') setOpen(false)
        }
        const onResize = () => place()
        document.addEventListener('pointerdown', onPointerDown, true)
        document.addEventListener('keydown', onKeyDown)
        window.addEventListener('resize', onResize)
        window.addEventListener('scroll', onResize, true)
        return () => {
          document.removeEventListener('pointerdown', onPointerDown, true)
          document.removeEventListener('keydown', onKeyDown)
          window.removeEventListener('resize', onResize)
          window.removeEventListener('scroll', onResize, true)
        }
      }, [open, place])

      const data = state.data
      const lockedCount = data?.locked?.routes?.length ?? 0
      const liveCount = data?.live?.routes?.length ?? 0
      const added = data?.diff?.added ?? []
      const removed = data?.diff?.removed ?? []
      const tool = data?.tool ?? undefined
      const showing = added.length + removed.length > 0 ? [...added, ...removed] : (data?.live?.routes ?? [])

      let body
      if (data === undefined && state.phase === 'loading') {
        body = h('div', { className: 'dsr-sub' }, t('panel.loading'))
      } else if (data === undefined && state.error !== undefined) {
        body = h('div', { className: 'dsr-error' }, t('panel.error', { message: messageOf(state.error) }))
      } else if (data === undefined) {
        body = h('div', { className: 'dsr-sub' }, t('panel.loading'))
      } else {
        body = h(React.Fragment, null,
          h('div', { className: 'dsr-section' },
            h('div', { className: 'dsr-label' },
              h('span', null, t('locked.title')),
              h('span', { className: 'dsr-value' }, data.locked.recorded ? t('locked.recorded', { count: lockedCount }) : t('locked.none')),
            ),
            h('div', { className: 'dsr-label' },
              h('span', null, t('live.title')),
              h('span', { className: 'dsr-value' }, data.live.available === false
                ? t('live.unavailable')
                : data.live.enabled === false
                  ? t('live.disabled')
                  : t('live.routes', { count: liveCount })),
            ),
            data.live.error === undefined ? null : h('div', { className: 'dsr-error' }, t('live.error', { message: data.live.error })),
            data.live.available !== false && data.live.enabled !== false && liveCount === 0
              ? h('div', { className: 'dsr-route' }, t('live.none'))
              : null,
            h('div', { className: 'dsr-chips' },
              added.length > 0 ? h('span', { className: 'dsr-chip dsr-chip--added' }, t('diff.added', { count: added.length })) : null,
              removed.length > 0 ? h('span', { className: 'dsr-chip dsr-chip--removed' }, t('diff.removed', { count: removed.length })) : null,
              added.length === 0 && removed.length === 0 ? h('span', { className: 'dsr-chip' }, t('diff.same')) : null,
            ),
            showing.length === 0 ? null : h('div', { className: 'dsr-routes' },
              showing.slice(0, 24).map((route) => h('div', { className: 'dsr-route', key: routeLabel(route) },
                h('b', null, String(route.provider)),
                h('span', null, String(route.model)),
              )),
              showing.length > 24 ? h('div', { className: 'dsr-route' }, t('route.more', { count: showing.length - 24 })) : null,
            ),
          ),
          h('div', { className: 'dsr-section' },
            h('div', { className: 'dsr-label' },
              h('span', null, t('tool.title')),
              h('span', { className: 'dsr-value' }, tool === undefined ? '' : t('tool.on', { name: tool.name, count: tool.routes.length })),
            ),
            h('div', { className: 'dsr-sub' }, tool === undefined
              ? t('tool.off')
              : t('tool.effective', { count: liveCount, added: added.length, list: tool.listName ?? 'list_subagent_models_live' })),
          ),
          h('div', { className: 'dsr-section' },
            h('div', { className: 'dsr-label' }, h('span', null, t('other.title')), h('span', { className: 'dsr-value' }, '')),
            h('div', { className: 'dsr-route' }, h('b', null, t('other.preset', { preset: data.preset ?? '—' })), h('span', null, t('other.presetNote'))),
            h('div', { className: 'dsr-route' }, h('b', null, t('other.maxDepth', { depth: data.maxDepth ?? '—' })), h('span', null, t('other.maxDepthNote'))),
          ),
          state.error === undefined ? null : h('div', { className: 'dsr-error' }, localizeError(state.error, t)),
          h('div', { className: 'dsr-actions' },
            h('button', {
              type: 'button',
              className: 'dsr-button',
              disabled: busy,
              onClick: () => { void load(true) },
            }, t('action.reload')),
          ),
          h('div', { className: 'dsr-note' }, t('note')),
        )
      }

      const panel = open ? h('div', {
        ref: panelRef,
        className: 'dsr-panel',
        role: 'dialog',
        'aria-label': t('aria.panel'),
        style: pos === undefined ? undefined : {
          left: pos.left + 'px',
          top: pos.top + 'px',
          width: pos.width + 'px',
          maxHeight: 'min(70vh, calc(100vh - ' + (pos.top + 8) + 'px))',
        },
      },
        h('div', { className: 'dsr-head' },
          h('div', { className: 'dsr-headRow' },
            h('div', { className: 'dsr-title' }, t('panel.title')),
            h('button', {
              type: 'button',
              className: 'dsr-iconButton',
              title: t('action.reload'),
              'aria-label': t('action.reload'),
              disabled: busy,
              onClick: () => { void load(true) },
            }, h(IconRefresh)),
          ),
          h('div', { className: 'dsr-sub' }, t('panel.subtitle')),
        ),
        body,
      ) : null

      const toast = notice === undefined ? null : h('div', {
        className: 'dsr-toast',
        role: 'status',
        style: pos === undefined ? undefined : { left: pos.left + 'px', top: pos.top + 'px' },
      }, t(notice))

      const portal = (node) => {
        if (node === null || typeof document === 'undefined' || document.body === undefined) return node
        if (typeof ReactDOM.createPortal !== 'function') return node
        return ReactDOM.createPortal(node, document.body)
      }

      return h(React.Fragment, null,
        h('div', { className: 'dsr-root', ref: rootRef },
          h('button', {
            type: 'button',
            ref: triggerRef,
            className: 'dsr-trigger',
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            'aria-label': t('trigger.label'),
            title: t('trigger.hint'),
            onClick: () => setOpen((value) => !value),
          },
            h(IconRefresh),
            h('span', null, t('trigger.label')),
          ),
        ),
        portal(panel),
        portal(toast),
      )
    }
    const inject = ['slots', 'locale']

    function apply(ctx) {
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), PLUGIN + ': dictionaries')
      ctx.effect(() => installStyles(), PLUGIN + ': styles')
      ctx.slots.inject('conversation.session.header.actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.actions',
            id: 'subagent-refresh',
            order: -4,
            locale: NS,
          },
          SubagentRefresh,
        ),
      )
    }

    return {
      name: PLUGIN,
      inject,
      apply,
      __test: { localizeError, messageOf, routeLabel, SubagentRefresh, zh, en },
    }
  },
})