# dsh-subagent-refresh

DSH 插件：**全局启用按当前设置选择路由的子智能体工具**，并在会话标题栏显示启动快照与最新配置的差异。

装好后，会话头部（模式标签旁边）会多出一个「配置刷新」小按钮。点开是一张只读面板：

```
子智能体实时配置
会话开始时会锁定一份子智能体模型清单；这里读取最新设置。实时委派工具已全局启用，无需手动开启。
┌──────────────────────────────────────────────┐
│ 启动时记录                   已记录 4 条路由  │
│ 设置最新                        19 条路由     │
│ [新增 15]                                     │
│   tx                    hy4-preview-f        │
│   yapi-neight-claude    claude-opus-5-5      │
│   …                                          │
│ 实时委派工具        已全局启用，19 条路由     │
└──────────────────────────────────────────────┘
[刷新显示]
“启动时记录”写在会话日志里，不会因为改设置而更新；
实时工具每次调用都读当前设置。
```

面板使用 `document.body` Portal 渲染，因此不会被会话标题栏的 `overflow: clip` 和
`mask-image` 裁切；点击面板外部或按 `Escape` 关闭。

## 解决的是什么

DSH 的 `subagent` 工具在会话组装时读一次 `subagent/model-selection-policy`，把当时的
`allowedModels` 原样写进会话日志。那个投影是**先写先得**，之后设置里再加多少路由，
已经开始的会话都读不到（`list_subagent_models` 不返回），也调不了
（`child LLM route "…" is not allowed for this Session`）。

本插件**不改写会话日志**，也不会在每次使用时重启 Host。它在插件加载时向根上下文注册一次全局工具，
每个会话都可以直接调用：

1. **读取**：把会话锁定的那份清单和设置里的最新清单并排显示，给出新增/移除。
2. **接通**：用 `subagent_live` 按最新设置委派，用 `list_subagent_models_live` 查最新清单。

没有“启用实时委派”按钮，也没有按会话注册/注销流程；设置变化后下一次工具调用立即生效。

## 两个全局工具

| 工具 | 作用 |
|---|---|
| `subagent_live` | 按**当前设置**委派；`route` 枚举是动态 getter，每次组装请求时重算，不会停在注册时的旧清单 |
| `list_subagent_models_live` | 按**当前设置**列路由（无参=全部、给 provider=该组、再给 model=推理档位），让模型回答“现在能用多少条”时不再去读启动快照 |

另外会注册一段系统提示：告诉模型“启动快照是旧的，问路由时用 `list_subagent_models_live`”。

## `subagent_live` 与内置 `subagent` 的区别

| | 内置 `subagent` | `subagent_live` |
|---|---|---|
| 路由清单 | 会话创建时锁定 | 每次调用都读当前设置 |
| 参数 | `provider` + `model` + `reasoning_effort` | 单个 `route`（`provider/model` 枚举，每次请求重算） |
| 出现时机 | 会话组装时 | 插件加载后全局可用，无需手动开启 |
| 写入日志 | 是（策略事件） | 否 |

模型同时有 `subagent`、`subagent_live`、`list_subagent_models_live`：**锁定清单里的路由继续用 `subagent`，
新增路由用 `subagent_live`**。没有启用任何路由时，`subagent_live` 仍会显示在工具清单里，
但参数中不包含空枚举；执行时会返回明确的“当前没有启用路由”错误，而不是注册失败。

## 接口

Host 半边只注册一条同源、经 Connection 认证的只读窄路由（`POST`，`{sessionId}`）：

| 路由 | 作用 |
|---|---|
| `/api/dsh-subagent-refresh.status` | 读取锁定值 / 最新值 / diff / 全局工具状态 |

响应统一是 `{ok:true,value}` 或 `{ok:false,error:{code,message}}`。稳定错误码：
`session/inactive`、`request/*`。

## 文件

| 文件 | 作用 |
|---|---|
| `lib/index.js` | Host：全局工具注册、状态读取、动态枚举、`startActivation` 委派 |
| `lib/client.js` | 浏览器：`conversation.session.header.actions` 里的按钮与 Portal 面板 |
| `cordis.patch.yml` | bundle patch，插入一行 Loader entry |
| `locale/*.json` | 插件管理器里的标题与说明 |
| `test/check.mjs` | 离线自检（假 Cordis 表面跑通全局注册、动态枚举、路由与委派） |
| `test/client.mjs` | 浏览器半边的最小 hook 运行时与中英文键集校验 |

Host 半边不 import 任何 `@deepseek-ai/*` 包：本地 profile 插件从工作区解析，拿不到 DSH 自带依赖，
所以工具定义直接写成 `ctx.tools.register()` 接受的编译后形状（`parameters` 是 JSON Schema）。

## 安装

profile 的 `package.json` 加依赖与 bundle 行，然后安装：

```json
"dependencies": { "dsh-subagent-refresh": "link:<本目录>" },
"dsh": { "profile": { "bundles": [ "…", "dsh-subagent-refresh" ] } }
```

```
pnpm install
```

或用支持 `plugin_manager` 的组合安装同一目录。**Host 半边要重启一次 DSH 才会加载**；
浏览器半边在页面刷新后生效。

## 已知边界

- 不改写会话日志：内置 `subagent` 的锁定清单**依旧**是锁定的，本插件只是另开一条实时通道。
- `subagent_live` 走 `spawn` 提供方（一次性子任务），不接受 `agent_preset`；
  需要沿用当前对话上下文时仍用内置 `subagent_fork`。
- 递归深度、并发上限等 Host 设置本来就是每次调用实时读取，本插件不重复管理。
- 工具在 Host 启动时注册一次；设置变化不需要重新注册，面板里的「刷新显示」只刷新显示内容。
- 不静默修改内置 `subagentModelSelection` 设置；没有可用路由时只报告状态并拒绝委派。

## 自检

```
node --check lib/index.js
node --check lib/client.js
node test/check.mjs     # Host：全局注册/卸载、动态路由枚举、委派调用、错误码
node test/client.mjs    # 浏览器半边：最小 hook 运行时渲染面板、Portal、中英文键集
```

`test/client.mjs` 还校验 zh/en 键集完全一致——漏翻一个键就会失败。

## 安装状态

已经装进 `desktop` profile（`package.json` 的 `dependencies` + `dsh.profile.bundles`，
依赖用 `link:` 指向本目录）。**Host 半边需要重启一次 DSH 才会加载**；重启后打开任意会话，
右上角「配置刷新」即可使用，无需手动开启实时委派。
