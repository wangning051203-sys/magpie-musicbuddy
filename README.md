# magpie-musicbuddy

把 [MusicBuddy](https://www.musicbuddy.cn)（腾讯音乐的 AI 音乐创作平台）账号里的模型，接进 [Magpie](https://github.com/yetone/magpie) 和 [OpenCode](https://opencode.ai)。

微信扫码登录，模型列表自动同步，回复流式返回，积分余额显示在用量卡上。

> 非官方插件。走的是 MusicBuddy 网页端接口，账号需要白名单内测资格，接口随时可能变化。

## 特性

- **微信扫码登录**：点一下就起本地登录页，微信扫码确认，token 交给 Magpie 保管
- **模型自动同步**：`GET /api/agui/models`，取 `category=text` 的模型
- **流式回复**：AG-UI 事件流翻译成 OpenAI SSE，`reasoning_content` 一并透出
- **积分用量卡**：可用积分余额 + 每日登录奖励的签到记录
- **会话续接**：按对话历史哈希复用 MusicBuddy 的 session，多轮上下文不断

## 安装

先装 Magpie（<https://usemagpie.ai>），然后二选一。

**A. 直接下载（不装 git）**

到 [Releases](https://github.com/wangning368/magpie-musicbuddy/releases/latest) 下 `magpie-musicbuddy-v0.1.1.zip`，解压到任意目录，然后：

```powershell
magpie plugin add "解压出来的目录"
```

**B. 从源码**

```powershell
git clone https://github.com/wangning368/magpie-musicbuddy.git
magpie plugin add ./magpie-musicbuddy
```

或者用绝对路径：

```powershell
magpie plugin add "C:\path\to\magpie-musicbuddy"
```

装好之后 `magpie plugin list` 里应该能看到：

```
magpie-musicbuddy  on
  musicbuddy (MusicBuddy, 5 models)  not signed in · magpie plugin login musicbuddy
```

## 登录

图形界面里点 MusicBuddy 卡片上的「微信扫码登录 MusicBuddy」，或者在终端：

```powershell
magpie plugin login musicbuddy
```

浏览器会打开一个本地页面，里面是微信二维码；扫码确认后窗口自动收尾，token 保存进 Magpie（约 30 天有效，过期重新扫一次）。

## 用起来

模型在网关里带 `musicbuddy/` 前缀：

```powershell
curl.exe -sS -H "content-type: application/json" `
  -d '{"model":"musicbuddy/glm-5.3","messages":[{"role":"user","content":"你好"}]}' `
  http://127.0.0.1:3425/v1/chat/completions
```

给某个 Agent 换模型：

```powershell
magpie models                          # 看所有可选的 provider/model
magpie claude musicbuddy/glm-5.3       # 让 Claude Code 用它
```

## 已知限制

1. **不支持 function calling**（`tool_call: false`）。适合聊天类 Agent；需要工具循环的编码 Agent 会很别扭。
2. **服务端固定 persona**：请求里的 `system` 消息会被上游忽略，回复始终是「MusicBuddy 音乐助手」的口吻。
3. **上下文在服务端**：插件用历史消息哈希把对话接到 MusicBuddy 的 session；客户端大面积改写历史会开新 session。
4. **要花积分**：按模型 `costMultiplier` 扣（DeepSeek V4.1 Flash 0.1×，Kimi K3.1 Pro 1.86×）。
5. **只能走 Bun / 浏览器**：网关对 TLS 指纹敏感，curl、Python 直连会返回 `{"code":"090001","数据异常"}`；Magpie 的插件 host 是 Bun，正常。
6. **签到是"每日登录奖励"**：MusicBuddy 没有手动签到的接口，`DAILY_LOGIN` 会自动发 1000 积分（当日有效）。插件的 checkin 钩子每天触达一次并比对积分增量，结果写进 Magpie 的签到记录。

## 结构

```
├── index.mjs       实现：config / auth（扫码 + loader.fetch + usage + checkin）/ provider.models
├── opencode.mjs    OpenCode 1.x 入口（只 re-export 插件函数）
├── opencode2.mjs   OpenCode 2.x 适配器（与 magpie-community/plugins 的 scripts/opencode2.mjs 一致）
└── shim/           同一套逻辑的独立 OpenAI 兼容服务，用来绕开 Magpie 调试
```

`shim/` 用法：

```powershell
cd shim
bun server.mjs        # 127.0.0.1:3499
# /v1/models  /v1/chat/completions  /login/qr  /login/wait  /health
```

它把 token 存在 `%APPDATA%\musicbuddy-magpie\auth.json`，和插件的登录互不影响。

## 维护

- 站点发版后接口报错，先改 `index.mjs` 顶部的 `CLIENT_VERSION`，值为任意请求头里的 `X-MusicBuddy-Client-Version`
- 登录路径变了，改 `serveQRSignIn()` 里的三处 passenger 调用
- 接口路径集中在 `GATEWAY` 常量

## 许可

MIT。`opencode2.mjs` 来自 [magpie-community/plugins](https://github.com/magpie-community/plugins)（MIT）。
