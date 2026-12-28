import { storeName } from "./_site.js";

const RESEND_API = "https://api.resend.com/emails";

/** Email needs the RESEND_API_KEY secret. Without it, everything about email stays hidden. */
export function emailReady(env) {
  return Boolean(env.DB && env.RESEND_API_KEY && env.EMAIL_FROM);
}

const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (mark) => `&#${mark.charCodeAt(0)};`);

const FONT = "font-family:-apple-system,'Segoe UI',Helvetica,Arial,sans-serif";
const MONO = "font-family:ui-monospace,Consolas,Menlo,monospace";
const paragraph = (html, style = "") => `<p style="margin:0 0 16px;${FONT};font-size:16px;line-height:1.6;color:#b8b8b8;${style}">${html}</p>`;

function page(store, title, content) {
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width"><meta name="color-scheme" content="dark"><title>${escapeHtml(title)}</title></head>
<body style="margin:0;padding:0;background:#0a0a0a" bgcolor="#0a0a0a"><table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#0a0a0a"><tr><td align="center" style="padding:40px 20px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:520px"><tr><td>
<p style="margin:0 0 32px;${FONT};font-size:16px;font-weight:600;color:#f5f5f5">${escapeHtml(store)}</p>
<h1 style="margin:0 0 16px;${FONT};font-size:28px;line-height:1.2;letter-spacing:-.02em;font-weight:600;color:#f5f5f5">${escapeHtml(title)}</h1>
${content}
</td></tr></table></td></tr></table></body></html>`;
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Sends one email through Resend. Throws when Resend doesn't accept it. */
async function send(env, message) {
  // The key makes the second try safe: Resend sends a repeated request only once.
  const headers = {
    authorization: `Bearer ${env.RESEND_API_KEY}`,
    "content-type": "application/json",
    "idempotency-key": crypto.randomUUID(),
  };
  const body = JSON.stringify({ from: env.EMAIL_FROM, ...message });
  let problem;
  for (let attempt = 0; attempt < 2; attempt += 1) {
    if (attempt) await pause(1000);
    let response;
    try {
      response = await fetch(RESEND_API, { method: "POST", headers, body, signal: AbortSignal.timeout(8000) });
    } catch (cause) {
      problem = cause;
      continue;
    }
    if (response.ok) return;
    const { name = "" } = await response.json().catch(() => ({}));
    problem = new Error(`Resend answered ${response.status} ${name}`);
    // A used-up quota won't come back in a second, and other refusals never change.
    if (/quota/.test(name) || (response.status !== 429 && response.status < 500)) break;
  }
  // The reason goes to the Cloudflare log. It never holds the address, the code or the key.
  console.error("Email was not sent:", problem.message);
  throw problem;
}

/** The code email has no links on purpose: there is nothing in it to click or to imitate. */
export async function sendCode(env, email, code, minutes) {
  const store = await storeName(env);
  const title = "Your code";
  const notes = [`Enter it on the page where you asked for it. It works once, for ${minutes} minutes.`,
    "If you didn’t ask for this, ignore this email. Never give the code to anyone, including us."];
  return send(env, {
    to: [email],
    subject: `${code} is your ${store} code`,
    text: [title, code, ...notes].join("\n\n"),
    html: page(store, title, `<p style="margin:24px 0;padding:20px;border-radius:16px;background:#1d1d1d;${MONO};font-size:34px;letter-spacing:.2em;text-align:center;color:#f5f5f5">${code}</p>${notes.map((note) => paragraph(note)).join("")}`),
  });
}

/** items come from withDelivery() in _delivery.js. */
export async function sendOrder(env, email, orderId, items, profileUrl) {
  const store = await storeName(env);
  const title = "Your order is ready";
  const number = orderId.slice(0, 8);
  const ending = "Your orders are always on your profile. Sign in with this email address to see them.";
  const text = [title, `Order ${number}`, ...items.map((item) => [
    item.title,
    ...item.keys.map((key) => `Key: ${key}`),
    item.downloadUrl ? `Download: ${item.downloadUrl}` : "",
    item.inLoader ? "Enter your key in Zvro Loader to start it." : "",
    item.loaderUrl ? `Download Zvro Loader: ${item.loaderUrl}` : "",
    item.delivery_details,
  ].filter(Boolean).join("\n")), ending, profileUrl].join("\n\n");

  const blocks = items.map((item) => `<div style="margin:0 0 16px;padding:20px;border-radius:16px;background:#1d1d1d">
<p style="margin:0;${FONT};font-size:17px;font-weight:600;color:#f5f5f5">${escapeHtml(item.title)}</p>
${item.keys.map((key) => `<p style="margin:12px 0 0;padding:12px 14px;border-radius:10px;background:#0a0a0a;${MONO};font-size:15px;line-height:1.5;color:#f5f5f5;word-break:break-all">${escapeHtml(key)}</p>`).join("")}
${item.downloadUrl ? `<p style="margin:12px 0 0;${FONT};font-size:15px"><a href="${escapeHtml(item.downloadUrl)}" style="color:#f5f5f5">Download</a></p>` : ""}
${item.inLoader ? `<p style="margin:12px 0 0;${FONT};font-size:15px;line-height:1.6;color:#b8b8b8">Enter your key in Zvro Loader to start it.${item.loaderUrl ? ` <a href="${escapeHtml(item.loaderUrl)}" style="color:#f5f5f5">Download Zvro Loader</a>` : ""}</p>` : ""}
${item.delivery_details ? `<p style="margin:12px 0 0;${FONT};font-size:15px;line-height:1.6;color:#b8b8b8;white-space:pre-line">${escapeHtml(item.delivery_details)}</p>` : ""}
</div>`).join("");
  return send(env, {
    to: [email],
    subject: `Your ${store} order ${number} is ready`,
    text,
    html: page(store, title, `${paragraph(`Order <span style="${MONO}">${number}</span>`)}${blocks}
<p style="margin:28px 0"><a href="${escapeHtml(profileUrl)}" style="display:inline-block;padding:13px 24px;border-radius:999px;background:#f2f2f2;${FONT};font-size:15px;font-weight:600;color:#0a0a0a;text-decoration:none">See your orders</a></p>${paragraph(ending, "font-size:14px")}`),
  });
}
