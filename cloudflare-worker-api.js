/**
 * Cloudflare Worker: secure edge API for the portfolio (yashadake.com)
 *
 * This file is the exact source to paste into the Cloudflare dashboard.
 * See DEPLOY-BACKEND.md for the steps.
 *
 * Handles two responsibilities:
 * 1. POST  -> Contact form submissions (validated, then proxied to Google Apps Script)
 * 2. GET   -> Page view counter (?action=count increments, ?action=getCount only reads)
 *
 * Security:
 * - Strict CORS: the request Origin is validated against an allowlist and only
 *   an allowed origin is echoed back. A disallowed origin gets no
 *   Access-Control-Allow-Origin header at all (no wildcard, no "null").
 * - POST is refused (403) unless the Origin header is on the allowlist.
 * - The Google Apps Script URL is read from env.GOOGLE_SCRIPT_URL (a secret).
 *   There is intentionally NO hardcoded fallback: if it is unset the Worker
 *   returns a 500 instead of depending on a baked-in deployment URL.
 * - Request bodies are capped (20 KB) and must be form data.
 * - Server-side field validation: the frontend checks are advisory only; the
 *   Worker re-validates so direct POSTs cannot push junk to the backend. Only
 *   the four known fields are forwarded, trimmed.
 * - Honeypot: the hidden "hp_note" field is empty for real people. If it is
 *   filled the Worker answers "success" and forwards nothing.
 * - Upstream calls have a timeout, and the Worker only reports success when
 *   the Apps Script actually said so (its reply body is parsed, not just the
 *   HTTP status, because Apps Script answers 200 even when it fails).
 * - Turnstile-ready: drop the token check in where marked.
 *
 * Field names are a contract shared with index.html and Code.gs. They are
 * case-sensitive: Name, Email, Subject, Message (and the honeypot, hp_note).
 */

const ALLOWED_ORIGINS = new Set([
  "https://yashadake.com",
  "https://www.yashadake.com",
]);

const ALLOWED_METHODS = "GET, POST, OPTIONS";

// NOTE: The Google Apps Script URL MUST be provided as a Worker secret/env var:
//   wrangler secret put GOOGLE_SCRIPT_URL   (or set it in the dashboard)
// There is no hardcoded fallback: requests fail with a 500 if it is missing.

/** Largest request body accepted for the contact form, in bytes. */
const MAX_BODY_BYTES = 20 * 1024;

/** How long to wait for the Apps Script before giving up, in milliseconds. */
const UPSTREAM_TIMEOUT_MS = 12000;

/** Form field names (case-sensitive, must match index.html and Code.gs). */
const FIELD = {
  name: "Name",
  email: "Email",
  subject: "Subject",
  message: "Message",
  honeypot: "hp_note",
};

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Build CORS headers for a given request origin (only echoes allowed ones). */
function corsHeadersFor(origin) {
  const headers = {
    "Access-Control-Allow-Methods": ALLOWED_METHODS,
    "Access-Control-Allow-Headers": "Content-Type",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin",
  };
  if (origin && ALLOWED_ORIGINS.has(origin)) {
    headers["Access-Control-Allow-Origin"] = origin;
  }
  return headers;
}

/** JSON response. Never cached, never sniffed as another type. */
function json(body, status, cors, extraHeaders) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...cors,
      ...extraHeaders,
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    },
  });
}

/** The configured Apps Script URL as a URL object, or null if unset/invalid. */
function upstreamUrl(env) {
  const raw = env && typeof env.GOOGLE_SCRIPT_URL === "string" ? env.GOOGLE_SCRIPT_URL.trim() : "";
  if (!raw) return null;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** One text field from the form, trimmed. Files and missing fields become "". */
function field(form, key) {
  const value = form.get(key);
  // A form sends each line break as CR LF. Count it as one character, as the
  // browser's maxlength does, or a long message with line breaks is refused.
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
}

/**
 * Server-side validation mirroring the frontend rules. Takes the already
 * trimmed fields and returns an error string, or null if the submission is
 * acceptable. Caps lengths to keep abusive payloads from reaching the Apps
 * Script and its auto-reply.
 */
function validateContact({ name, email, subject, message }) {
  if (name.length < 2 || name.length > 100) return "Invalid name.";
  if (!EMAIL_RE.test(email) || email.length > 254) return "Invalid email.";
  if (subject.length < 3 || subject.length > 200) return "Invalid subject.";
  if (message.length < 10 || message.length > 5000) return "Invalid message.";
  return null;
}

/**
 * Read the request body, stopping as soon as it exceeds maxBytes. Returns the
 * bytes, or null if the body is too large. Content-Length is checked by the
 * caller first; this also covers a missing or untrue Content-Length.
 */
async function readBodyCapped(request, maxBytes) {
  if (!request.body) return new Uint8Array(0);
  const reader = request.body.getReader();
  const chunks = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > maxBytes) {
      await reader.cancel().catch(() => {});
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return bytes;
}

/** fetch() the Apps Script with a hard timeout. Throws on network error/timeout. */
function fetchUpstream(url, init) {
  return fetch(url, {
    redirect: "follow", // Apps Script answers through a 302 to googleusercontent.com
    ...init,
    signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  });
}

/** JSON.parse that returns null instead of throwing. */
function parseJson(text) {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

// ---- GET: page view counter ---------------------------------------------
async function handleCounter(request, env, cors) {
  const action = new URL(request.url).searchParams.get("action");
  if (action !== "count" && action !== "getCount") {
    return json({ success: false, error: "Invalid action parameter" }, 400, cors);
  }

  const target = upstreamUrl(env);
  if (!target) {
    return json({ success: false, error: "backend not configured" }, 500, cors);
  }
  target.searchParams.set("action", action);

  let text;
  try {
    const gasResponse = await fetchUpstream(target.toString(), { method: "GET" });
    if (!gasResponse.ok) {
      return json({ success: false, error: "Counter service unavailable" }, 502, cors);
    }
    text = await gasResponse.text();
  } catch {
    return json({ success: false, error: "Counter service unavailable" }, 502, cors);
  }

  // Only pass on a well-formed reply. An Apps Script error page is HTML with
  // status 200, so the body has to be checked, not just the status.
  const data = parseJson(text);
  const count = data && data.success === true ? data.count : null;
  if (typeof count !== "number" || !Number.isFinite(count) || count < 0) {
    return json({ success: false, error: "Counter service unavailable" }, 502, cors);
  }

  return json({ success: true, count }, 200, cors);
}

// ---- POST: contact form -------------------------------------------------
async function handleContact(request, env, cors, origin) {
  // Reject cross-origin POSTs at the server (defense in depth: the browser
  // already blocks them, but a direct POST has no Origin restriction).
  if (!origin || !ALLOWED_ORIGINS.has(origin)) {
    return json({ success: false, error: "Forbidden origin" }, 403, cors);
  }

  const target = upstreamUrl(env);
  if (!target) {
    return json({ success: false, error: "backend not configured" }, 500, cors);
  }

  // Form data only (what a browser <form> / FormData sends).
  const contentType = request.headers.get("Content-Type") || "";
  const mediaType = contentType.split(";")[0].trim().toLowerCase();
  if (mediaType !== "multipart/form-data" && mediaType !== "application/x-www-form-urlencoded") {
    return json({ success: false, error: "Unsupported content type" }, 415, cors);
  }

  // Size cap: trust Content-Length for a cheap early reject, then enforce the
  // same cap while reading in case the header is missing or wrong.
  const declared = Number(request.headers.get("Content-Length"));
  if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) {
    return json({ success: false, error: "Request too large" }, 413, cors);
  }

  let form;
  try {
    const bytes = await readBodyCapped(request, MAX_BODY_BYTES);
    if (bytes === null) {
      return json({ success: false, error: "Request too large" }, 413, cors);
    }
    form = await new Response(bytes, { headers: { "Content-Type": contentType } }).formData();
  } catch {
    return json({ success: false, error: "Invalid form data" }, 400, cors);
  }

  // Honeypot: a hidden field real people never fill. Answer "success" so the
  // bot learns nothing, and forward nothing.
  if (field(form, FIELD.honeypot) !== "") {
    return json({ success: true }, 200, cors);
  }

  // --- Turnstile (CAPTCHA) hook: uncomment once a widget is added ---------
  // Needs the secret TURNSTILE_SECRET on the Worker and the Turnstile widget
  // inside the <form> (it adds the "cf-turnstile-response" field by itself).
  //
  // try {
  //   const verify = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
  //     method: "POST",
  //     body: new URLSearchParams({
  //       secret: env.TURNSTILE_SECRET,
  //       response: field(form, "cf-turnstile-response"),
  //       remoteip: request.headers.get("CF-Connecting-IP") || "",
  //     }),
  //     signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS),
  //   }).then((r) => r.json());
  //   if (!verify.success) {
  //     return json({ success: false, error: "Failed challenge" }, 403, cors);
  //   }
  // } catch {
  //   return json({ success: false, error: "Challenge check unavailable" }, 502, cors);
  // }
  // -------------------------------------------------------------------------

  // Server-side validation: the frontend checks are easily bypassed.
  const contact = {
    name: field(form, FIELD.name),
    email: field(form, FIELD.email),
    subject: field(form, FIELD.subject),
    message: field(form, FIELD.message),
  };
  const invalid = validateContact(contact);
  if (invalid) {
    return json({ success: false, error: invalid }, 400, cors);
  }

  // Forward only the four known fields, trimmed. Anything else that was
  // posted (honeypot, unknown fields, files) stops here.
  const clean = new FormData();
  clean.set(FIELD.name, contact.name);
  clean.set(FIELD.email, contact.email);
  clean.set(FIELD.subject, contact.subject);
  clean.set(FIELD.message, contact.message);

  let text;
  try {
    const gasResponse = await fetchUpstream(target.toString(), { method: "POST", body: clean });
    if (!gasResponse.ok) {
      return json({ success: false, error: "Message could not be delivered" }, 502, cors);
    }
    text = await gasResponse.text();
  } catch {
    return json({ success: false, error: "Message could not be delivered" }, 502, cors);
  }

  // Only report success if the Apps Script really accepted the message.
  // Current Code.gs replies with JSON {"success":true}. The older Code.gs
  // replied with the plain text "Success", which is still accepted so this
  // Worker can be deployed before or after the Apps Script.
  const data = parseJson(text);
  const accepted = (data && data.success === true) || text.trim() === "Success";
  if (!accepted) {
    return json({ success: false, error: "Message could not be delivered" }, 502, cors);
  }

  return json({ success: true }, 200, cors);
}

export default {
  async fetch(request, env) {
    const origin = request.headers.get("Origin");
    const cors = corsHeadersFor(origin);

    try {
      // ---- CORS preflight -------------------------------------------------
      if (request.method === "OPTIONS") {
        return new Response(null, { status: 204, headers: cors });
      }

      if (request.method === "GET") {
        return await handleCounter(request, env, cors);
      }

      if (request.method === "POST") {
        return await handleContact(request, env, cors, origin);
      }

      // ---- Anything else --------------------------------------------------
      return json({ success: false, error: "Method not allowed" }, 405, cors, {
        Allow: ALLOWED_METHODS,
      });
    } catch {
      // Last resort: never let an unexpected error surface as an HTML page.
      return json({ success: false, error: "Edge function failed" }, 500, cors);
    }
  },
};
