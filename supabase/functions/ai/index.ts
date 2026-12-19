// Deckademy AI server function (Supabase Edge Function named "ai")
// ---------------------------------------------------------------------------
// The browser never sees the AI key. Deckademy sends its request here, this
// function checks who is asking, adds the key and passes the request on to
// Gemini: the assistant chat, reading papers (handwriting too), write-ups.
//
// Secrets (Supabase dashboard > Edge Functions > Secrets):
//   GEMINI_API_KEY      required
//   MODELS_TOP          optional, comma list, default
//                       gemini-3.8-flash,gemini-3.6-flash,gemini-4-hydrogen
//                       Reading papers (handwriting) and the exam planner.
//                       The Flash models first: Hydrogen reads a little better
//                       but is much slower, so it is the last resort.
//   MODELS_SMART        optional, default
//                       gemini-3.8-flash,gemini-3.6-flash,gemini-4-hydrogen,gemini-3.5-flash-lite
//                       The assistant (it calls the app's tools).
//   MODELS_QUICK        optional, default
//                       gemini-3.6-flash,gemini-3.8-flash,gemini-3.5-flash-lite
//                       Hard quiz questions and the parent and teacher report.
//   Every model has its own free daily allowance, so each kind of task starts
//   on a different model and moves down its list when one is used up or busy.
//   Flash-Lite makes more mistakes, so it is only the last resort, and never
//   for reading papers or the planner. All of these are on the free tier.
//   DAILY_GEMINI        optional, chat requests per person per day, default 200
//   DAILY_READS         optional, paper reads per person per day, default 20
//   READ_THINKING       optional, thinking levels to try for paper reads, default minimal,low
//   READ_DETAIL         optional, scanned page detail for reads, default MEDIA_RESOLUTION_MEDIUM
//
// Who may call: a Deckademy student account, or a parent or
// teacher account (row g:<id>). The request carries the account id and its
// password code (the same SHA-256 code the record holds), and this function
// checks them against the record before doing anything.
// Files: only papers in this project's public "pdfs" bucket are fetched.
// ---------------------------------------------------------------------------

import { encodeBase64 } from "jsr:@std/encoding@1/base64";

// Shown to the app, so it can tell when this function needs redeploying
const VERSION = 10;         // 10: reads think as little as the model allows, medium page detail; 9: failed requests do not count towards the daily allowance; 8: a paper read gets all the time on one model; answer length capped; token counts logged; 7: busy (503) models are tried again; Google's message shown; 6: a slow model cannot use all the time; says which models were tried; 5: time limit, less thinking on reads; 4: reads only the password code; 3: files as links
const SUPABASE_URL = Deno.env.get("SUPABASE_URL") ?? "";
const GEMINI_KEY = Deno.env.get("GEMINI_API_KEY") ?? "";
const list = (name: string, fallback: string) =>
  (Deno.env.get(name) || fallback).split(",").map((m) => m.trim()).filter(Boolean);
const TIERS: Record<string, string[]> = {
  top: list("MODELS_TOP", "gemini-3.8-flash,gemini-3.6-flash,gemini-4-hydrogen"),
  smart: list("MODELS_SMART", "gemini-3.8-flash,gemini-3.6-flash,gemini-4-hydrogen,gemini-3.5-flash-lite"),
  quick: list("MODELS_QUICK", "gemini-3.6-flash,gemini-3.8-flash,gemini-3.5-flash-lite"),
};
const LITE = /lite/i;
// A model that said its allowance is used up is skipped for a while, so the
// next request does not wait on it again (per running copy of this function)
const restingUntil = new Map<string, number>();
const DAILY = {
  gemini: Number(Deno.env.get("DAILY_GEMINI") || 200),
  reads: Number(Deno.env.get("DAILY_READS") || 20),
};
// Only for local testing against stand-ins; leave unset in Supabase
const GEMINI_BASE = Deno.env.get("GEMINI_ENDPOINT") || "https://generativelanguage.googleapis.com";
const FILE_PREFIX = `${SUPABASE_URL}/storage/v1/object/public/pdfs/`;
const MAX_FILE = 15 * 1024 * 1024;
const MAX_FILES = 3;
const DEADLINE_MS = Number(Deno.env.get("TEST_DEADLINE_MS")) || 135 * 1000;   // Supabase cuts the request at 150 s
// Paper reads think as little as each model allows: the first level a model
// takes is used ("minimal" is Flash-Lite's own default; some models start at "low")
const READ_THINKING = (Deno.env.get("READ_THINKING") || "minimal,low").split(",").map((x) => x.trim()).filter(Boolean);
const READ_DETAIL = Deno.env.get("READ_DETAIL") || "MEDIA_RESOLUTION_MEDIUM";   // LOW, MEDIUM or HIGH
const PER_MODEL_MS = Number(Deno.env.get("TEST_PER_MODEL_MS")) || 75 * 1000;   // one model's share when another is left to try

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const reply = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });
const fail = (status: number, error: string, extra: Record<string, unknown> = {}) => reply({ ok: false, error, ...extra }, status);

// A key that can read and write app_storage from here (never sent to the browser)
function dbKey(): string {
  try {
    const named = JSON.parse(Deno.env.get("SUPABASE_SECRET_KEYS") || "{}");
    if (named.default) return named.default;
  } catch (_) { /* fall through */ }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || Deno.env.get("SUPABASE_ANON_KEY") || "";
}
function dbHeaders(): Record<string, string> {
  const key = dbKey();
  const h: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (key.startsWith("eyJ")) h.Authorization = `Bearer ${key}`;   // the older keys are JWTs
  return h;
}
async function readRow(key: string): Promise<any> {
  const res = await fetch(`${SUPABASE_URL}/rest/v1/app_storage?key=eq.${encodeURIComponent(key)}&select=value`, { headers: dbHeaders() });
  if (!res.ok) throw new Error(`database ${res.status}`);
  const rows = await res.json();
  return rows.length ? rows[0].value : null;
}
async function writeRow(key: string, value: unknown) {
  await fetch(`${SUPABASE_URL}/rest/v1/app_storage?on_conflict=key`, {
    method: "POST",
    headers: { ...dbHeaders(), Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify({ key, value }),
  });
}

// Dhaka day, as the app counts days
const today = () => new Date(Date.now() + 6 * 3600 * 1000).toISOString().slice(0, 10);

// Counts one request against the person's daily allowance. Returns false when used up.
async function allow(user: string, kind: "gemini" | "reads"): Promise<{ ok: boolean; left: number }> {
  let usage = await readRow("ai:usage").catch(() => null);
  if (!usage || usage.day !== today()) usage = { day: today(), counts: {} };
  const mine = usage.counts[user] || (usage.counts[user] = { gemini: 0, reads: 0 });
  if ((mine[kind] || 0) >= DAILY[kind]) return { ok: false, left: 0 };
  mine[kind] = (mine[kind] || 0) + 1;
  await writeRow("ai:usage", usage).catch(() => {});
  return { ok: true, left: DAILY[kind] - mine[kind] };
}

// A request that got no answer (Gemini busy, too slow, an error) is handed back
async function giveBack(user: string, kind: "gemini" | "reads") {
  const usage = await readRow("ai:usage").catch(() => null);
  if (!usage || usage.day !== today() || !usage.counts?.[user]?.[kind]) return;
  usage.counts[user][kind] -= 1;
  await writeRow("ai:usage", usage).catch(() => {});
}

// who: "guardian" for a parent or teacher account (row g:<id>), else a student (u:<id>)
async function checkUser(user: unknown, hash: unknown, who: unknown): Promise<string | null> {
  if (typeof user !== "string" || !/^[a-z0-9_-]{1,40}$/i.test(user) || typeof hash !== "string" || hash.length < 8) return "Log in again to use the AI.";
  // Only the two fields needed, not the whole record: a student's record holds
  // every session, test and note, and reading all of it here costs memory and CPU
  const key = `${who === "guardian" ? "g" : "u"}:${user}`;
  const res = await fetch(`${SUPABASE_URL}/rest/v1/app_storage?key=eq.${encodeURIComponent(key)}&select=pw:value->>pwHash,state:value->access->>state`, { headers: dbHeaders() });
  if (!res.ok) throw new Error(`database ${res.status}`);
  const rows = await res.json();
  const rec = rows.length ? rows[0] : null;
  if (!rec || !rec.pw || rec.pw !== hash) return "Log in again to use the AI.";
  if (who === "guardian") return null;
  if (rec.state === "blocked" || rec.state === "pending") return "Your account is not admitted yet.";
  return null;
}

// Only papers in this project's public bucket are accepted; anything else is refused.
// Files are passed to Gemini as their public link: Gemini fetches them itself.
// Downloading and re-encoding a scanned paper here ran past this function's
// memory and CPU limits (Supabase: 256 MB, 2 s of CPU). Only the size and type
// are checked here, with a HEAD request that downloads nothing.
const SMALL_INLINE = 4 * 1024 * 1024;     // fallback: a file this small may be sent inline
const fileType = (url: string, header: string | null) => {
  const t = (header || "").split(";")[0].trim();
  if (/^(application\/pdf|image\/(png|jpeg|webp|gif))$/.test(t)) return t;
  return /\.pdf$/i.test(url) ? "application/pdf" : /\.png$/i.test(url) ? "image/png" : /\.webp$/i.test(url) ? "image/webp" : "image/jpeg";
};
async function checkFile(url: unknown): Promise<{ type: string; url: string; size: number | null }> {
  if (typeof url !== "string" || !url.startsWith(FILE_PREFIX) || url.includes("..")) throw new Error("That file is not one of your papers.");
  const res = await fetch(url, { method: "HEAD" });
  if (!res.ok) throw new Error("The paper could not be found in storage.");
  const size = Number(res.headers.get("content-length")) || null;
  if (size && size > MAX_FILE) throw new Error("That paper is over 15 MB.");
  return { type: fileType(url, res.headers.get("content-type")), url, size };
}
// Only when Gemini will not fetch a link: send a small file's bytes instead
async function inlineFile(f: { type: string; url: string }): Promise<{ inlineData: { mimeType: string; data: string } }> {
  const res = await fetch(f.url);
  if (!res.ok) throw new Error("The paper could not be fetched from storage.");
  const buf = new Uint8Array(await res.arrayBuffer());
  return { inlineData: { mimeType: f.type, data: encodeBase64(buf) } };
}

// Gemini's schema format: OpenAPI style, with the type names in capitals
const KEEP = ["type", "description", "enum", "properties", "items", "required", "nullable", "format", "minimum", "maximum"];
function geminiSchema(x: any): any {
  if (Array.isArray(x)) return x.map(geminiSchema);
  if (!x || typeof x !== "object") return x;
  const out: any = {};
  for (const k of KEEP) {
    if (!(k in x)) continue;
    if (k === "type") out.type = String(x.type).toUpperCase();
    else if (k === "properties") out.properties = Object.fromEntries(Object.entries(x.properties).map(([n, v]) => [n, geminiSchema(v)]));
    else if (k === "items") out.items = geminiSchema(x.items);
    else out[k] = x[k];
  }
  return out;
}

/* ---------- Gemini ----------
   body: { system, contents, tools?, json? (a response schema), files? [urls] }
   Files are added to the last user turn. Returns the first candidate's content. */
async function gemini(body: any) {
  if (!GEMINI_KEY) return fail(503, "The Gemini key is not set up yet. See the README.", { setup: "gemini" });
  const contents = Array.isArray(body.contents) ? body.contents.slice(-40) : [];
  if (!contents.length) return fail(400, "Nothing to send.");
  const files = Array.isArray(body.files) ? body.files.slice(0, MAX_FILES) : [];
  const checked = [];
  for (const f of files) checked.push(await checkFile(f));
  const withFiles = (parts: any[]) => {
    if (!parts.length) return contents;
    const out = contents.slice();
    const last = out[out.length - 1];
    out[out.length - 1] = { ...last, parts: parts.concat(Array.isArray(last.parts) ? last.parts : []) };   // files first, in the order sent
    return out;
  };
  const linkParts = checked.map((f) => ({ fileData: { mimeType: f.type, fileUri: f.url } }));
  const req: any = { contents: withFiles(linkParts) };
  if (body.system) req.systemInstruction = { parts: [{ text: String(body.system).slice(0, 20000) }] };
  if (Array.isArray(body.tools) && body.tools.length) req.tools = [{
    functionDeclarations: body.tools.slice(0, 64).map((t: any) => ({ name: t.name, description: t.description, ...(t.parameters ? { parameters: geminiSchema(t.parameters) } : {}) })),
  }];
  if (body.json) req.generationConfig = { responseMimeType: "application/json", responseSchema: geminiSchema(body.json) };
  // Reading a paper is mostly copying marks and naming questions: less thinking
  // makes it much faster. A model that does not take the setting gets it removed.
  // A cap on the answer's length: a paper's JSON is a few thousand tokens, and a
  // model that starts repeating itself would otherwise write until the time runs out
  // Medium detail for scanned pages: crosses and marks are big, and fewer image
  // tokens are much quicker to work through than full detail.
  if (body.task === "read") req.generationConfig = { ...(req.generationConfig || {}), thinkingConfig: { thinkingLevel: READ_THINKING[0] }, mediaResolution: READ_DETAIL, maxOutputTokens: 12000 };
  // Supabase stops waiting for this function after 150 s, so Gemini gets until
  // DEADLINE and the student hears why, instead of a request that never ends
  const deadline = Date.now() + DEADLINE_MS;
  // First model, then the fallback when the first is over its limit or busy.
  // Thought signatures belong to the model that wrote them: a model that did
  // not write one is told to skip checking it (Google's documented stand-in).
  const skipSigs = (r: any) => ({
    ...r,
    contents: r.contents.map((c: any) => ({ ...c, parts: (c.parts || []).map((pt: any) => (pt.thoughtSignature ? { ...pt, thoughtSignature: "skip_thought_signature_validator" } : pt)) })),
  });
  let waitMs = DEADLINE_MS;                            // set for each model below
  const send = (model: string, body: any) => fetch(`${GEMINI_BASE}/v1beta/models/${model}:generateContent`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-goog-api-key": GEMINI_KEY },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(Math.max(1000, Math.min(waitMs, deadline - Date.now()))),
  });
  const tier = TIERS[body.tier] ? body.tier : body.task === "read" ? "top" : "smart";
  const all = TIERS[tier];
  const now = Date.now();
  const awake = all.filter((m) => (restingUntil.get(m) || 0) <= now);
  const models = awake.length ? awake : all;
  let res: Response | null = null, out: any = {}, used = models[0];
  // What happened with each model, for the error message and the Logs tab
  const tried: string[] = [];
  const nice = (m: string) => m.replace(/^gemini-/, "").replace(/-/g, " ");
  let timedOut = false;
  for (const [i, model] of models.entries()) {
    const left = deadline - Date.now();
    if (i > 0 && left < 10000) break;                          // no time left to try another model
    // With another model still to try, this one gets at most PER_MODEL_MS,
    // so one slow model cannot use up all the time
    // Reading a paper: the first model that takes it gets all the time (a slow
    // answer beats none; busy or used-up models fail fast and are skipped anyway).
    // Other tasks: a share, so one slow model cannot use up all the time.
    waitMs = body.task === "read" || i === models.length - 1 ? left : Math.min(PER_MODEL_MS, left - 10000);
    used = model;
    const t0 = Date.now();
    try {
      res = await send(model, i ? skipSigs(req) : req);
      out = await res.json().catch(() => ({}));
      // 503 or 500: Google's servers for this model are busy. Google's advice is
      // to wait a moment and send it again, so try twice more before moving on.
      for (const pause of [2000, 5000]) {
        if (res.status !== 503 && res.status !== 500) break;
        if (deadline - Date.now() < pause + 20000) break;
        await new Promise((r) => setTimeout(r, pause));
        res = await send(model, i ? skipSigs(req) : req);
        out = await res.json().catch(() => ({}));
      }
      // A setting this model does not take: the next thinking level, or no detail
      // setting, or (last) no thinking setting; then the same request again
      for (let tries = 0; tries < 4 && res.status === 400; tries++) {
        const why = out?.error?.message || "";
        const gc = req.generationConfig || {};
        if (gc.thinkingConfig && /thinking/i.test(why)) {
          const next = READ_THINKING[READ_THINKING.indexOf(gc.thinkingConfig.thinkingLevel) + 1];
          if (next && body.task === "read") gc.thinkingConfig = { thinkingLevel: next };
          else delete gc.thinkingConfig;
        } else if (gc.mediaResolution && /media|resolution/i.test(why)) delete gc.mediaResolution;
        else break;
        res = await send(model, i ? skipSigs(req) : req);
        out = await res.json().catch(() => ({}));
      }
      if (res.status === 400 && /signature/i.test(out?.error?.message || "")) {     // an older turn came from another model
        res = await send(model, skipSigs(req));
        out = await res.json().catch(() => ({}));
      }
      if (res.status === 400 && checked.length && /file|uri|url|fetch|download/i.test(out?.error?.message || "")
          && checked.every((f) => f.size != null && f.size <= SMALL_INLINE)) {      // the link was refused: small files go inline
        const inline = [];
        for (const f of checked) inline.push(await inlineFile(f));
        req.contents = withFiles(inline);
        res = await send(model, i ? skipSigs(req) : req);
        out = await res.json().catch(() => ({}));
      }
    } catch (e) {
      if ((e as Error).name !== "TimeoutError" && (e as Error).name !== "AbortError") throw e;
      timedOut = true;
      res = null;
      tried.push(`${nice(model)}: no answer after ${Math.round((Date.now() - t0) / 1000)} s`);
      continue;
    }
    const secs = Math.round((Date.now() - t0) / 1000);
    if (res.status === 429) {
      const daily = /per ?day|PerDay|daily/i.test(JSON.stringify(out?.error || ""));
      restingUntil.set(model, Date.now() + (daily ? 60 * 60 * 1000 : 60 * 1000));
      tried.push(`${nice(model)}: ${daily ? "today's free allowance is used up" : "too many requests this minute"}`);
    } else if (res.ok) {
      const u = out?.usageMetadata || {};
      tried.push(`${nice(model)}: answered in ${secs} s (${u.promptTokenCount ?? "?"} tokens in, ${u.candidatesTokenCount ?? "?"} out, ${u.thoughtsTokenCount ?? 0} thinking, ${out?.candidates?.[0]?.finishReason || "?"})`);
    }
    else tried.push(`${nice(model)}: error ${res.status}${out?.error?.message ? `, "${String(out.error.message).slice(0, 90)}"` : ""}`);
    if (res.ok || ![404, 429, 500, 503].includes(res.status)) break;    // 404: a model name this key cannot use, try the next
  }
  console.log(`ai ${body.task} ${tier}: ${tried.join("; ")}`);       // shows in Supabase > Edge Functions > ai > Logs
  const how = tried.length ? ` (${tried.join("; ")})` : "";
  if (!res || !res.ok) {
    if (!res && timedOut) {
      return fail(504, body.task === "read"
        ? `Gemini took too long to read this paper${how}. Try again, or use a smaller file (one paper per file; photos of the pages work too).`
        : `Gemini took too long to answer${how}. Try again.`);
    }
    const status = res ? res.status : 502;
    const msg = out?.error?.message || `Gemini error ${status}`;
    return fail(status === 429 ? 429 : 502, status === 429
      ? `Gemini's free allowance is used up${how}. Daily allowances come back at 2 PM Dhaka time (midnight in California).`
      : `${msg}${how}`);
  }
  const cand = out?.candidates?.[0];
  if (!cand?.content) return fail(502, "Gemini gave no answer. Try rewording it.", { finish: cand?.finishReason || null });
  return reply({ ok: true, model: used, lite: LITE.test(used), tier, content: cand.content, finish: cand.finishReason || null });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return fail(405, "Use POST.");
  let body: any;
  try { body = await req.json(); } catch (_) { return fail(400, "Bad request."); }
  try {
    const denied = await checkUser(body.user, body.hash, body.who);
    if (denied) return fail(401, denied);
    if (body.task === "ping") return reply({ ok: true, gemini: Boolean(GEMINI_KEY), tiers: TIERS, version: VERSION });
    // "read" is a paper read (counted on its own), "chat" everything else; both go to Gemini
    const kind = body.task === "read" ? "reads" : body.task === "chat" ? "gemini" : null;
    if (!kind) return fail(400, "Unknown task.");
    const quota = await allow(`${body.who === "guardian" ? "g:" : ""}${body.user}`, kind);
    if (!quota.ok) return fail(429, kind === "reads" ? `You have used today's ${DAILY.reads} paper reads. They reset at midnight.` : "You have used today's AI requests. They reset at midnight.");
    const who = `${body.who === "guardian" ? "g:" : ""}${body.user}`;
    let answer: Response;
    try { answer = await gemini(body); } catch (e) { await giveBack(who, kind); throw e; }
    if (!answer.ok) await giveBack(who, kind);          // only answered requests count towards the daily allowance
    return answer;
  } catch (e) {
    return fail(500, (e as Error).message || "Something went wrong.");
  }
});
