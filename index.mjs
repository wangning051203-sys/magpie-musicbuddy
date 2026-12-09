const ID = "musicbuddy";
const SITE = "https://www.musicbuddy.cn";
const GATEWAY = `${SITE}/openapi/musicbuddy`;
const PASSPORT = "https://y.tencentmusic.com";
const DUMMY_BASE = `${GATEWAY}/api/agui`;
const CLIENT_VERSION = "20261208T140756570Z";
const NPM = "@ai-sdk/openai-compatible";
const SESSION_CAP = 200;

const STATIC_MODELS = {
  "ds-v4.1-flash-official": { name: "DeepSeek V4.1 Flash (MusicBuddy)", context: 131072 },
  "glm-5.3": { name: "GLM-5.3 (MusicBuddy)", context: 131072 },
  "tokenhub-glm-5.3-flash-conversation": { name: "GLM-5.3 Flash (MusicBuddy)", context: 131072 },
  "tokenhub-kimi-k3.1-pro": { name: "Kimi K3.1 Pro (MusicBuddy)", context: 131072 },
  "kimi-k2.8-preview": { name: "Kimi K2.8 Preview (MusicBuddy)", context: 131072 },
};

const sessions = new Map();

function traceId() {
  return crypto.randomUUID().replace(/-/g, "");
}

function textOf(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.filter((p) => p && typeof p.text === "string").map((p) => p.text).join("");
  }
  return content == null ? "" : String(content);
}

function digest(messages) {
  const parts = messages.map((m) => `${m.role}\u0000${textOf(m.content)}`);
  return Bun.hash(parts.join("\u0001")).toString(36);
}

function headers(token, { json = true } = {}) {
  const h = {
    "tme-header-token": token,
    "tme-header-herf": `${SITE}/`,
    "tme-header-trace": traceId(),
    "tme-source-platform": "10",
    "x-musicbuddy-client-version": CLIENT_VERSION,
    origin: SITE,
    referer: `${SITE}/`,
    accept: json ? "application/json" : "text/event-stream",
  };
  return h;
}

async function callJSON(path, token, { method = "GET", body, signal } = {}) {
  const url = path.startsWith("http") ? path : `${GATEWAY}${path}`;
  const res = await fetch(url, {
    method,
    headers: { ...headers(token), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`MusicBuddy returned non-JSON (HTTP ${res.status})`);
  }
  if (data?.ok === true || data?.code === 0 || data?.code === "0") return data;
  const err = new Error(data?.error?.message ?? data?.message ?? `HTTP ${res.status}`);
  err.status = res.status;
  err.code = data?.code ?? data?.error?.type;
  throw err;
}

async function createSession(token, signal) {
  const data = await callJSON("/api/agui/sessions/create", token, { method: "POST", body: {}, signal });
  const id = data.session?.id;
  if (!id) throw new Error("MusicBuddy created no session");
  return id;
}

function remember(key, id) {
  sessions.set(key, id);
  if (sessions.size > SESSION_CAP) sessions.delete(sessions.keys().next().value);
}

function parseSSE(chunk, carry) {
  const buf = carry + chunk;
  const blocks = buf.split("\n\n");
  const rest = blocks.pop() ?? "";
  const events = [];
  for (const block of blocks) {
    for (const line of block.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        events.push(JSON.parse(payload));
      } catch {}
    }
  }
  return { events, rest };
}

async function* aguiChat({ token, model, messages, signal }) {
  const head = messages.slice(0, -1);
  const key = `${model}|${digest(head)}`;
  let threadId = sessions.get(key);
  if (!threadId) {
    threadId = await createSession(token, signal);
    remember(key, threadId);
  }
  const last = [...messages].reverse().find((m) => m.role === "user");
  const body = {
    threadId,
    runId: crypto.randomUUID(),
    messages: [{ id: crypto.randomUUID(), role: "user", content: textOf(last?.content ?? "") }],
    tools: [],
    context: [],
    state: { model_selection: { text: model } },
    forwardedProps: {},
  };
  const res = await fetch(`${GATEWAY}/api/agui/chat`, {
    method: "POST",
    headers: { ...headers(token, { json: false }), "content-type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text();
    if (res.status === 404 && /session/i.test(text)) sessions.delete(key);
    throw new Error(`MusicBuddy chat HTTP ${res.status}: ${text.slice(0, 200)}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let carry = "";
  let done = false;
  let answer = "";
  while (!done) {
    const { done: eof, value } = await reader.read();
    if (eof) break;
    const parsed = parseSSE(decoder.decode(value, { stream: true }), carry);
    carry = parsed.rest;
    for (const ev of parsed.events) {
      if (ev.type === "TEXT_MESSAGE_CONTENT" && typeof ev.delta === "string") {
        answer += ev.delta;
        yield { kind: "text", text: ev.delta };
      } else if (ev.type === "REASONING_MESSAGE_CONTENT" && typeof ev.delta === "string") {
        yield { kind: "reasoning", text: ev.delta };
      } else if (ev.type === "RUN_ERROR") {
        throw new Error(ev.message ?? "MusicBuddy run error");
      } else if (ev.type === "RUN_FINISHED") {
        done = true;
      }
    }
  }
  if (answer) {
    remember(`${model}|${digest([...messages, { role: "assistant", content: answer }])}`, threadId);
  }
}

function modelRow(id, meta = {}) {
  const known = STATIC_MODELS[id] ?? {};
  const context = meta.context ?? known.context ?? 131072;
  return {
    id,
    name: meta.name ?? known.name ?? id,
    limit: { context, output: 8192 },
    reasoning: true,
    tool_call: false,
    attachment: false,
    temperature: false,
    modalities: { input: ["text"], output: ["text"] },
    cost: { input: 0, output: 0 },
    capabilities: {
      reasoning: true,
      toolcall: false,
      attachment: false,
      temperature: false,
      input: { text: true },
      output: { text: true },
      interleaved: false,
    },
  };
}

function chatChunk(id, model, delta, finish = null) {
  return `data: ${JSON.stringify({
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finish }],
  })}\n\n`;
}

async function handleChat(init, auth) {
  const token = auth?.access;
  if (!token) {
    return new Response(JSON.stringify({ error: { message: "not signed in", type: "authentication_error" } }), {
      status: 401,
      headers: { "content-type": "application/json" },
    });
  }
  let body;
  try {
    body = JSON.parse(typeof init.body === "string" ? init.body : await new Response(init.body).text());
  } catch {
    return new Response(JSON.stringify({ error: { message: "invalid JSON body", type: "invalid_request_error" } }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const model = body?.model;
  const messages = Array.isArray(body?.messages) ? body.messages : [];
  if (!model || !messages.length) {
    return new Response(JSON.stringify({ error: { message: "model and messages are required", type: "invalid_request_error" } }), {
      status: 400,
      headers: { "content-type": "application/json" },
    });
  }
  const id = `chatcmpl-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;
  const signal = init.signal ?? undefined;

  if (body.stream === true) {
    const stream = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();
        const send = (s) => controller.enqueue(enc.encode(s));
        try {
          send(chatChunk(id, model, { role: "assistant", content: "" }));
          for await (const ev of aguiChat({ token, model, messages, signal })) {
            if (ev.kind === "text") send(chatChunk(id, model, { content: ev.text }));
            else if (ev.kind === "reasoning") send(chatChunk(id, model, { reasoning_content: ev.text }));
          }
          send(chatChunk(id, model, {}, "stop"));
          send("data: [DONE]\n\n");
        } catch (e) {
          if (!signal?.aborted) console.error(`[musicbuddy] stream failed: ${e.message}`);
          send(`data: ${JSON.stringify({ error: { message: e.message, type: "api_error" } })}\n\n`);
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: { "content-type": "text/event-stream; charset=utf-8", "cache-control": "no-cache" },
    });
  }

  let text = "";
  let reasoning = "";
  for await (const ev of aguiChat({ token, model, messages, signal })) {
    if (ev.kind === "text") text += ev.text;
    else if (ev.kind === "reasoning") reasoning += ev.text;
  }
  const message = { role: "assistant", content: text };
  if (reasoning) message.reasoning_content = reasoning;
  return new Response(
    JSON.stringify({
      id,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message, finish_reason: "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    }),
    { headers: { "content-type": "application/json" } }
  );
}

function qrPage(reqId, qrUrl) {
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>MusicBuddy 登录</title>
<style>body{font:14px/1.6 system-ui,"Segoe UI",sans-serif;display:flex;flex-direction:column;align-items:center;justify-content:center;height:100vh;margin:0;background:#f9fbff;color:#111}
img{width:280px;height:280px;border:1px solid #dde3ee;border-radius:12px;background:#fff}
h1{font-size:18px;margin:0 0 12px}p{color:#5a6472;margin:14px 0 0}</style></head>
<body><h1>微信扫码登录 MusicBuddy</h1><img src="${qrUrl}" alt="QR">
<p id="s">等待扫码…</p>
<script>
const t=setInterval(async()=>{try{const r=await fetch('/status?reqId=${encodeURIComponent(reqId)}');const j=await r.json();
if(j.ok){document.getElementById('s').textContent='登录成功，可以关闭此页面';clearInterval(t);}
else if(j.done){document.getElementById('s').textContent=j.error||'登录失败';clearInterval(t);}}catch(e){}},2000);
</script></body></html>`;
}

function serveQRSignIn({ timeoutMs = 240_000 } = {}) {
  let settle;
  const done = new Promise((resolve) => {
    settle = resolve;
  });
  const state = { token: null, error: null, finished: false };
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    async fetch(req) {
      const url = new URL(req.url);
      if (url.pathname === "/") {
        let reqId = state.reqId;
        let qrUrl = state.qrUrl;
        if (!reqId) {
          const created = await startQR();
          reqId = created.reqId;
          qrUrl = created.qrUrl;
          state.reqId = reqId;
          state.qrUrl = qrUrl;
          state.waiting = waitToken(reqId);
        }
        return new Response(qrPage(reqId, qrUrl), { headers: { "content-type": "text/html; charset=utf-8" } });
      }
      if (url.pathname === "/status") {
        if (state.token) return Response.json({ ok: true });
        if (state.error) return Response.json({ ok: false, done: true, error: state.error });
        return Response.json({ ok: false, done: false });
      }
      return new Response("not found", { status: 404 });
    },
  });

  async function startQR() {
    const req = await callJSON(`${PASSPORT}/passport/v1/common/getReqId?businessType=wxlogin`, "");
    const reqId = req.data;
    const qr = await callJSON(`${PASSPORT}/passport/v1/wx/createMpQRCode`, "", {
      method: "POST",
      body: { action_info: { scene: { scene_str: reqId } }, action_name: "QR_STR_SCENE" },
    });
    return { reqId, qrUrl: qr.data };
  }

  async function waitToken(reqId) {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      try {
        const res = await fetch(`${PASSPORT}/passport/v1/qrCode/login`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: SITE, referer: `${SITE}/` },
          body: JSON.stringify({ reqId }),
        });
        const data = await res.json();
        if (data?.code === "0" && data?.success) {
          const token = typeof data.data === "string" ? data.data : data.data?.token;
          if (token) {
            state.token = token;
            settle({ ok: true, token });
            return;
          }
        }
      } catch {}
      await new Promise((r) => setTimeout(r, 2000));
    }
    state.error = "登录超时";
    settle({ ok: false, error: state.error });
  }

  return {
    url: `http://127.0.0.1:${server.port}/`,
    result: done,
    close() {
      try {
        server.stop(true);
      } catch {}
    },
  };
}

export function createPlugin() {
  return {
    async config(cfg) {
      cfg.provider ??= {};
      cfg.provider[ID] ??= {
        name: "MusicBuddy",
        npm: NPM,
        api: DUMMY_BASE,
        models: Object.fromEntries(Object.entries(STATIC_MODELS).map(([id, meta]) => [id, modelRow(id, meta)])),
      };
    },

    auth: {
      provider: ID,
      methods: [
        {
          type: "oauth",
          label: "微信扫码登录 MusicBuddy",
          async authorize(_inputs, { signal } = {}) {
            const flow = serveQRSignIn();
            const abort = () => {
              flow.close();
            };
            signal?.addEventListener?.("abort", abort, { once: true });
            return {
              url: flow.url,
              instructions: "浏览器里用微信扫一下二维码并确认；登录成功后这个窗口会自动收尾。",
              method: "auto",
              async callback() {
                try {
                  const r = await flow.result;
                  if (!r.ok) return { type: "failed", error: r.error ?? "登录失败" };
                  const info = await callJSON("/user/info", r.token);
                  return {
                    type: "success",
                    access: r.token,
                    refresh: "",
                    expires: Date.now() + 29 * 24 * 3600 * 1000,
                    accountId: info?.data?.accountId,
                  };
                } catch (e) {
                  return { type: "failed", error: e?.message ?? String(e) };
                } finally {
                  flow.close();
                  signal?.removeEventListener?.("abort", abort);
                }
              },
            };
          },
        },
      ],

      async loader(getAuth) {
        const auth = await getAuth();
        if (auth?.type !== "oauth" || !auth.access) return {};
        return {
          baseURL: DUMMY_BASE,
          apiKey: "musicbuddy",
          fetch: async (input, init = {}) => handleChat(init, auth),
        };
      },

      async usage(getAuth) {
        const auth = await getAuth();
        if (auth?.type !== "oauth" || !auth.access) return { windows: [] };
        try {
          const me = await callJSON("/user/info", auth.access);
          const pts = await callJSON("/api/points/current", auth.access);
          return {
            plan: "MusicBuddy",
            account: me?.data?.phone ?? String(me?.data?.accountId ?? ""),
            windows: [{ name: "积分", balance: pts?.data?.availablePoints ?? 0, unit: "积分" }],
          };
        } catch (e) {
          if (e?.status === 401) return { windows: [], error: "登录已过期，请重新扫码", signIn: "expired" };
          return { windows: [], error: e?.message ?? String(e) };
        }
      },

      async checkin(getAuth) {
        const auth = await getAuth();
        if (auth?.type !== "oauth" || !auth.access) {
          return { outcome: "ineligible", message: "还没有登录 MusicBuddy" };
        }
        try {
          const before = (await callJSON("/api/points/current", auth.access))?.data?.availablePoints ?? 0;
          await callJSON("/user/info", auth.access);
          const after = (await callJSON("/api/points/current", auth.access))?.data?.availablePoints ?? 0;
          const gained = after - before;
          const until = new Date(new Date().setHours(24, 0, 0, 0)).toISOString();
          if (gained > 0) {
            return {
              outcome: "claimed",
              credit: gained,
              message: `每日登录奖励 +${gained} 积分，当前 ${after}`,
              until,
            };
          }
          return {
            outcome: "done",
            message: `今日奖励已到账或无新增，当前 ${after} 积分`,
            until,
          };
        } catch (e) {
          if (e?.status === 401) {
            return { outcome: "failed", message: "登录已过期，请重新扫码", signIn: "expired" };
          }
          return { outcome: "failed", message: e?.message ?? String(e) };
        }
      },
    },

    provider: {
      id: ID,
      async models(provider, { auth } = {}) {
        if (auth?.type !== "oauth" || !auth.access) return provider.models;
        try {
          const data = await callJSON("/api/agui/models", auth.access);
          const list = Array.isArray(data?.models) ? data.models : [];
          const rows = {};
          for (const m of list) {
            if (m?.category !== "text" && m?.category !== "lyrics") continue;
            if (!m?.id) continue;
            rows[m.id] = modelRow(m.id, { name: `${m.label ?? m.id} (MusicBuddy)` });
          }
          return Object.keys(rows).length ? rows : provider.models;
        } catch (e) {
          if (e?.status === 401) {
            throw Object.assign(new Error("MusicBuddy login expired; sign in again"), { signIn: "expired" });
          }
          return provider.models;
        }
      },
    },
  };
}

export const MusicBuddyPlugin = async () => createPlugin();
export const _internal = { createPlugin, modelRow, digest, aguiChat, GATEWAY };
