import { listModels, streamChat, startQRLogin, waitQRLogin, whoami, points, authPath } from "./core.mjs";

const PORT = Number(process.env.MUSICBUDDY_PORT ?? 3499);
const HOST = process.env.MUSICBUDDY_HOST ?? "127.0.0.1";
const PREFIX = "/v1";

function json(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8" },
  });
}

function openaiError(message, status = 400, type = "invalid_request_error") {
  return json({ error: { message, type, code: status } }, status);
}

function chunk(id, model, delta, finishReason = null) {
  const payload = {
    id,
    object: "chat.completion.chunk",
    created: Math.floor(Date.now() / 1000),
    model,
    choices: [{ index: 0, delta, finish_reason: finishReason }],
  };
  return `data: ${JSON.stringify(payload)}\n\n`;
}

async function handleModels() {
  try {
    const models = await listModels({ chatOnly: true });
    return json({
      object: "list",
      data: models.map((m) => ({
        id: m.id,
        object: "model",
        owned_by: "musicbuddy",
        name: m.name,
        category: m.category,
        availability: m.availability,
      })),
    });
  } catch (e) {
    return openaiError(`model list failed: ${e.message}`, 502, "api_error");
  }
}

async function handleChat(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return openaiError("request body must be JSON");
  }
  const model = body?.model;
  const messages = Array.isArray(body?.messages) ? body.messages : null;
  if (!model) return openaiError("missing model");
  if (!messages || !messages.length) return openaiError("missing messages");
  const id = `chatcmpl-${crypto.randomUUID().replace(/-/g, "").slice(0, 24)}`;

  if (body.stream === true) {
    const stream = new ReadableStream({
      async start(controller) {
        const enc = new TextEncoder();
        const send = (s) => controller.enqueue(enc.encode(s));
        try {
          send(chunk(id, model, { role: "assistant", content: "" }));
          for await (const ev of streamChat({ model, messages, signal: req.signal })) {
            if (ev.type === "text") send(chunk(id, model, { content: ev.text }));
            else if (ev.type === "reasoning") send(chunk(id, model, { reasoning_content: ev.text }));
            else if (ev.type === "error") {
              send(`data: ${JSON.stringify({ error: { message: ev.message, type: "api_error" } })}\n\n`);
              break;
            }
          }
          send(chunk(id, model, {}, "stop"));
          send("data: [DONE]\n\n");
        } catch (e) {
          send(`data: ${JSON.stringify({ error: { message: e.message, type: "api_error" } })}\n\n`);
        } finally {
          controller.close();
        }
      },
    });
    return new Response(stream, {
      headers: {
        "content-type": "text/event-stream; charset=utf-8",
        "cache-control": "no-cache",
        connection: "keep-alive",
      },
    });
  }

  try {
    let text = "";
    let reasoning = "";
    for await (const ev of streamChat({ model, messages, signal: req.signal })) {
      if (ev.type === "text") text += ev.text;
      else if (ev.type === "reasoning") reasoning += ev.text;
      else if (ev.type === "error") throw new Error(ev.message);
    }
    const message = { role: "assistant", content: text };
    if (reasoning) message.reasoning_content = reasoning;
    return json({
      id,
      object: "chat.completion",
      created: Math.floor(Date.now() / 1000),
      model,
      choices: [{ index: 0, message, finish_reason: "stop" }],
      usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
    });
  } catch (e) {
    return openaiError(`chat failed: ${e.message}`, 502, "api_error");
  }
}

async function handleLoginQR() {
  try {
    const { reqId, qrUrl } = await startQRLogin();
    return json({ reqId, qrUrl, expiresInSec: 240 });
  } catch (e) {
    return openaiError(`QR creation failed: ${e.message}`, 502, "api_error");
  }
}

async function handleLoginWait(req) {
  const reqId = new URL(req.url).searchParams.get("reqId");
  if (!reqId) return openaiError("missing reqId");
  try {
    const r = await waitQRLogin(reqId, { timeoutMs: 240_000 });
    return json({ ok: true, accountId: r.accountId, savedAt: authPath() });
  } catch (e) {
    return openaiError(`sign-in failed: ${e.message}`, 502, "api_error");
  }
}

async function handleHealth() {
  try {
    const me = await whoami();
    let pts = null;
    try {
      pts = await points();
    } catch {}
    return json({ ok: true, accountId: me?.accountId, points: pts?.availablePoints ?? null, authFile: authPath() });
  } catch (e) {
    return json({ ok: false, error: e.message, authFile: authPath() }, 200);
  }
}

const server = Bun.serve({
  hostname: HOST,
  port: PORT,
  idleTimeout: 255,
  async fetch(req) {
    const url = new URL(req.url);
    const path = url.pathname;
    if (req.method === "GET" && (path === "/health" || path === `${PREFIX}/health`)) return handleHealth();
    if (req.method === "GET" && path === `${PREFIX}/models`) return handleModels();
    if (req.method === "POST" && path === `${PREFIX}/chat/completions`) return handleChat(req);
    if (req.method === "GET" && path === "/login/qr") return handleLoginQR();
    if (req.method === "GET" && path === "/login/wait") return handleLoginWait(req);
    return openaiError(`no route for ${req.method} ${path}`, 404, "not_found");
  },
});

console.log(`musicbuddy shim listening on http://${HOST}:${server.port}`);
console.log(`  openai base: http://${HOST}:${server.port}/v1`);
