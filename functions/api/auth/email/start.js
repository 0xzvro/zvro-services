import { emailReady, sendCode } from "../../../_email.js";
import { cookie, error, json, nowIso, randomToken, sameOrigin, sha256, text } from "../../../_shared.js";

const CODE_MINUTES = 10;
const COOLDOWN_SECONDS = 30;
const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
// Codes for one address, and codes asked for from one network.
const PER_EMAIL = { hour: 5, day: 10 };
const PER_NETWORK = { hour: 8, day: 20 };

/** One plain address. Quoted names, lists and anything else that could add a recipient are refused. */
function readEmail(value) {
  const email = text(value, 255).toLowerCase();
  return email.length <= 254 && /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]{1,64}@(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z][a-z0-9-]{0,61}[a-z0-9]$/.test(email) ? email : "";
}

/** The caller's IPv4 address, or the /64 network of an IPv6 one, since one customer holds that whole range. */
function networkOf(request) {
  const ip = request.headers.get("CF-Connecting-IP") || "unknown";
  if (!ip.includes(":")) return ip;
  const [head, tail] = ip.toLowerCase().split("::");
  const start = head ? head.split(":") : [];
  const end = tail ? tail.split(":") : [];
  const zeros = tail === undefined ? 0 : Math.max(0, 8 - start.length - end.length);
  return [...start, ...Array(zeros).fill("0"), ...end].slice(0, 4).join(":");
}

/** Six digits, each equally likely. */
function randomCode() {
  const limit = 4294967296 - (4294967296 % 1000000);
  let value;
  do { [value] = crypto.getRandomValues(new Uint32Array(1)); } while (value >= limit);
  return String(value % 1000000).padStart(6, "0");
}

/**
 * { email } sends a sign-in code. It never looks at the accounts, so its answer can't show
 * whether an address has one.
 */
export async function onRequestPost({ request, env }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!emailReady(env)) return error("Email sign-in is not set up yet.", 503);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const email = readEmail(body?.email);
  if (!email) return error("Enter a full email address, such as name@example.com.");

  const now = Date.now();
  const ago = (ms) => new Date(now - ms).toISOString();
  const network = networkOf(request);
  const token = randomToken(32);
  const tokenHash = await sha256(token);
  const code = randomCode();
  // Resend's free plan sends 100 emails a day, counted from midnight UTC. The rest is left for orders.
  const dailyLimit = Number(env.EMAIL_DAILY_CODES) || 80;
  const count = (condition) => `(SELECT COUNT(*) FROM email_codes WHERE ${condition})`;

  // The limits are checked by the statement that saves the code, so requests at the same moment can't pass together.
  const [, saved] = await env.DB.batch([
    env.DB.prepare("DELETE FROM email_codes WHERE created_at < ?").bind(ago(DAY)),
    env.DB.prepare(
      `INSERT INTO email_codes (token_hash, email, code_hash, network, created_at, expires_at)
       SELECT ?1, ?2, ?3, ?4, ?5, ?6
        WHERE ${count("email = ?2 AND created_at > ?7")} = 0
          AND ${count("email = ?2 AND created_at > ?8")} < ${PER_EMAIL.hour}
          AND ${count("email = ?2")} < ${PER_EMAIL.day}
          AND ${count("network = ?4 AND created_at > ?8")} < ${PER_NETWORK.hour}
          AND ${count("network = ?4")} < ${PER_NETWORK.day}
          AND ${count("created_at >= ?9")} < ?10`
    ).bind(tokenHash, email, await sha256(`${token}:${code}`), network, nowIso(), new Date(now + CODE_MINUTES * MINUTE).toISOString(),
      ago(COOLDOWN_SECONDS * 1000), ago(HOUR), `${nowIso().slice(0, 10)}T00:00:00.000Z`, dailyLimit),
  ]);
  if (!saved.meta.changes) {
    const recent = await env.DB.prepare("SELECT 1 FROM email_codes WHERE email = ? AND created_at > ?")
      .bind(email, ago(COOLDOWN_SECONDS * 1000)).first();
    return error(recent
      ? "A code was just sent to that address. Wait half a minute before asking for another."
      : "Too many codes have been sent. Try again later, or sign in with Discord.", 429);
  }

  try {
    await sendCode(env, email, code, CODE_MINUTES);
  } catch {
    // Nothing useful was sent, so it doesn't count and the customer can try again straight away.
    await env.DB.prepare("DELETE FROM email_codes WHERE token_hash = ?").bind(tokenHash).run();
    return error("The code couldn’t be sent. Try again in a moment, or sign in with Discord.", 502);
  }
  return json({ ok: true, email, waitSeconds: COOLDOWN_SECONDS }, 200, {
    "set-cookie": cookie("__Host-zvro_email", token, CODE_MINUTES * 60),
  });
}
