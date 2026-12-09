import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import { randomUUID, createHash } from "node:crypto";

export const SITE = "https://www.musicbuddy.cn";
export const GATEWAY = `${SITE}/openapi/musicbuddy`;
export const PASSPORT = "https://y.tencentmusic.com";
export const DEFAULT_CLIENT_VERSION = "20261208T140756570Z";

const AUTH_FILE =
  process.env.MUSICBUDDY_AUTH_FILE ??
  join(process.env.APPDATA ?? join(homedir(), ".config"), "musicbuddy-magpie", "auth.json");

const SESSION_CAP = 200;
const sessions = new Map();

function trace() {
  return randomUUID().replace(/-/g, "");
}

export function hashMessages(messages) {
  const head = messages.slice(0, -1).map((m) => `${m.role}:${normalizeText(m.content)}`);
  return createHash("sha256").update(head.join("\u0000")).digest("hex").slice(0, 32);
}

export function normalizeText(content) {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === "object" && typeof part.text === "string" ? part.text : ""))
      .join("");
  }
  if (content == null) return "";
  return String(content);
}

async function readAuth() {
  try {
    return JSON.parse(await readFile(AUTH_FILE, "utf8"));
  } catch {
    return {};
  }
}

async function writeAuth(patch) {
  const next = { ...(await readAuth()), ...patch };
  await mkdir(dirname(AUTH_FILE), { recursive: true });
  await writeFile(AUTH_FILE, JSON.stringify(next, null, 2), { mode: 0o600 });
  return next;
}

export function authPath() {
  return AUTH_FILE;
}

function headers({ token, cookie, version, json = true }) {
  const h = {
    "tme-header-token": token,
    "tme-header-herf": `${SITE}/`,
    "tme-header-trace": trace(),
    "tme-source-platform": "10",
    "x-musicbuddy-client-version": version ?? DEFAULT_CLIENT_VERSION,
    origin: SITE,
    referer: `${SITE}/`,
    accept: json ? "application/json" : "text/event-stream",
  };
  if (cookie) h.cookie = cookie;
  return h;
}

async function requestJSON(path, { token, cookie, version, method = "GET", body, signal } = {}) {
  const res = await fetch(path.startsWith("http") ? path : `${GATEWAY}${path}`, {
    method,
    headers: { ...headers({ token, cookie, version }), ...(body ? { "content-type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
    signal,
  });
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    throw new Error(`MusicBuddy returned non-JSON (HTTP ${res.status}): ${text.slice(0, 200)}`);
  }
  if (data && data.ok === true) return data;
  if (data && (data.code === 0 || data.code === "0")) return data;
  const message = data?.error?.message ?? data?.message ?? data?.msg ?? `HTTP ${res.status}`;
  const err = new Error(message);
  err.status = res.status;
  err.code = data?.code ?? data?.error?.type;
  throw err;
}

export async function startQRLogin({ version } = {}) {
  const id = await requestJSON(`${PASSPORT}/passport/v1/common/getReqId?businessType=wxlogin`, { version });
  const reqId = id.data;
  const qr = await requestJSON(`${PASSPORT}/passport/v1/wx/createMpQRCode`, {
    version,
    method: "POST",
    body: { action_info: { scene: { scene_str: reqId } }, action_name: "QR_STR_SCENE" },
  });
  return { reqId, qrUrl: qr.data };
}

export async function pollQRLogin(reqId, { version } = {}) {
  const res = await fetch(`${PASSPORT}/passport/v1/qrCode/login`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: SITE,
      referer: `${SITE}/`,
      "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/131.0.0.0 Safari/537.36",
    },
    body: JSON.stringify({ reqId }),
  });
  const data = await res.json();
  if (data?.code === "100014") return { pending: true };
  if (data?.code !== "0" || !data?.success) {
    throw new Error(data?.message ?? data?.msg ?? "sign-in failed");
  }
  const token = typeof data.data === "string" ? data.data : data.data?.token;
  if (!token) throw new Error("sign-in returned no token");
  return { token };
}

export async function waitQRLogin(reqId, { timeoutMs = 240_000, intervalMs = 2000, onTick } = {}) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const r = await pollQRLogin(reqId);
    if (r.token) {
      const info = await whoami(r.token);
      await writeAuth({ token: r.token, accountId: info.accountId, savedAt: new Date().toISOString() });
      return { token: r.token, ...info };
    }
    onTick?.(deadline - Date.now());
    await new Promise((r2) => setTimeout(r2, intervalMs));
  }
  throw new Error("sign-in timed out");
}

export async function whoami(token) {
  const auth = await readAuth();
  const data = await requestJSON("/user/info", { token: token ?? auth.token, cookie: auth.cookie });
  return data.data;
}

export async function points(token) {
  const auth = await readAuth();
  const data = await requestJSON("/api/points/current", { token: token ?? auth.token, cookie: auth.cookie });
  return data.data;
}

export async function listModels({ token, chatOnly = true } = {}) {
  const auth = await readAuth();
  const data = await requestJSON("/api/agui/models", { token: token ?? auth.token, cookie: auth.cookie });
  const models = Array.isArray(data.models) ? data.models : [];
  const seen = new Set();
  const out = [];
  for (const m of models) {
    if (chatOnly && m.category !== "text" && m.category !== "lyrics") continue;
    const key = `${m.category}/${m.id}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: m.id,
      name: m.label ?? m.id,
      category: m.category,
      description: m.description,
      availability: m.availability,
      costMultiplier: m.costMultiplier,
    });
  }
  return out;
}

async function ensureSession(key, auth) {
  const hit = sessions.get(key);
  if (hit) return hit;
  const data = await requestJSON("/api/agui/sessions/create", {
    token: auth.token,
    cookie: auth.cookie,
    method: "POST",
    body: {},
  });
  const id = data.session?.id;
  if (!id) throw new Error("MusicBuddy created no session");
  sessions.set(key, id);
  if (sessions.size > SESSION_CAP) sessions.delete(sessions.keys().next().value);
  return id;
}

export function forgetSession(key) {
  sessions.delete(key);
}

function sseEvents(chunk, carry) {
  const buf = carry + chunk;
  const parts = buf.split("\n\n");
  const rest = parts.pop() ?? "";
  const events = [];
  for (const block of parts) {
    for (const line of block.split("\n")) {
      if (!line.startsWith("data:")) continue;
      const payload = line.slice(5).trim();
      if (!payload || payload === "[DONE]") continue;
      try {
        events.push(JSON.parse(payload));
      } catch {
        events.push({ raw: payload });
      }
    }
  }
  return { events, carry: rest };
}

export async function* streamChat({ model, messages, signal, token, cookie }) {
  const auth = await readAuth();
  const tk = token ?? auth.token;
  if (!tk) throw new Error("not signed in: run the login flow first");
  const key = hashMessages(messages) + "|" + model;
  const threadId = await ensureSession(key, { token: tk, cookie: auth.cookie ?? cookie });
  const lastUser = [...messages].reverse().find((m) => m.role === "user");
  const body = {
    threadId,
    runId: randomUUID(),
    messages: [
      { id: randomUUID(), role: "user", content: normalizeText(lastUser?.content ?? "") },
    ],
    tools: [],
    context: [],
    state: { model_selection: { text: model } },
    forwardedProps: {},
  };
  const res = await fetch(`${GATEWAY}/api/agui/chat`, {
    method: "POST",
    headers: {
      ...headers({ token: tk, cookie: auth.cookie ?? cookie, json: false }),
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const text = await res.text();
    const err = new Error(`MusicBuddy chat HTTP ${res.status}: ${text.slice(0, 300)}`);
    err.status = res.status;
    if (res.status === 404 && /session/i.test(text)) {
      forgetSession(key);
      err.retry = true;
    }
    throw err;
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let carry = "";
  let finished = false;
  while (!finished) {
    const { done, value } = await reader.read();
    if (done) break;
    const { events, carry: next } = sseEvents(decoder.decode(value, { stream: true }), carry);
    carry = next;
    for (const ev of events) {
      if (ev.type === "TEXT_MESSAGE_CONTENT" && typeof ev.delta === "string") {
        yield { type: "text", text: ev.delta, messageId: ev.messageId };
      } else if (ev.type === "REASONING_MESSAGE_CONTENT" && typeof ev.delta === "string") {
        yield { type: "reasoning", text: ev.delta };
      } else if (ev.type === "TOOL_CALL_START") {
        yield { type: "tool_call_start", name: ev.toolCallName, id: ev.toolCallId };
      } else if (ev.type === "RUN_ERROR") {
        yield { type: "error", message: ev.message ?? "upstream run error" };
      } else if (ev.type === "RUN_FINISHED") {
        finished = true;
      }
    }
  }
  yield { type: "done" };
}

export async function completeChat(opts) {
  let text = "";
  let reasoning = "";
  const tools = [];
  for await (const ev of streamChat(opts)) {
    if (ev.type === "text") text += ev.text;
    else if (ev.type === "reasoning") reasoning += ev.text;
    else if (ev.type === "tool_call_start") tools.push({ id: ev.id, name: ev.name });
    else if (ev.type === "error") throw new Error(ev.message);
  }
  return { text, reasoning, tools };
}
