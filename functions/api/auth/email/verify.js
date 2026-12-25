import { accountForEmail, linkEmail } from "../../../_accounts.js";
import { emailReady } from "../../../_email.js";
import { cookie, cookieValue, createSession, error, getUser, json, nowIso, sameOrigin, sha256, text } from "../../../_shared.js";

const MAX_ATTEMPTS = 5;
// Longer than a Discord session, because each email sign-in costs the customer a code. The Dev page closes sooner: see adminAccess().
const SESSION_SECONDS = 7 * 24 * 60 * 60;

const LINK_PROBLEMS = {
  "has-email": "Your account already has an email. Remove it first to add another.",
  taken: "That email already opens another Discord account. Remove it there first.",
};

/**
 * { code } finishes the sign-in that this browser started, and creates the account the first time.
 * { code, link: true } adds the address to the Discord account that is signed in instead.
 */
export async function onRequestPost({ request, env }) {
  if (!(await sameOrigin(request))) return error("Request origin was rejected.", 403);
  if (!emailReady(env)) return error("Email sign-in is not set up yet.", 503);
  let body;
  try { body = await request.json(); } catch { return error("Send valid JSON."); }
  const code = text(body?.code, 20).replace(/[\s-]/g, "");
  if (!/^\d{6}$/.test(code)) return error("Enter the 6 digits from the email.");
  const linkTo = body.link === true ? await getUser(request, env) : null;
  if (body.link === true && linkTo?.method !== "discord") return error("Sign in with Discord again to add an email.", 401);
  const token = cookieValue(request, "__Host-zvro_email");
  const ended = () => json({ error: "That code has ended. Ask for a new one.", ended: true }, 400, { "set-cookie": cookie("__Host-zvro_email", "", 0) });
  if (!token) return ended();

  const tokenHash = await sha256(token);
  const timestamp = nowIso();
  // The guess is counted before it is checked, so guesses sent together can't go past the limit.
  const row = await env.DB.prepare(
    `UPDATE email_codes SET attempts = attempts + 1
      WHERE token_hash = ? AND used_at IS NULL AND expires_at > ? AND attempts < ${MAX_ATTEMPTS}
      RETURNING email, code_hash, attempts`
  ).bind(tokenHash, timestamp).first();
  if (!row) return ended();
  // Both sides are hashes that include the browser's secret token, so comparing them gives nothing away.
  if (row.code_hash !== await sha256(`${token}:${code}`)) {
    const left = MAX_ATTEMPTS - row.attempts;
    return left > 0 ? error(`That code isn’t right. You have ${left} ${left === 1 ? "try" : "tries"} left.`) : ended();
  }
  const used = await env.DB.prepare("UPDATE email_codes SET used_at = ? WHERE token_hash = ? AND used_at IS NULL").bind(timestamp, tokenHash).run();
  if (!used.meta.changes) return ended();

  const response = (data, status = 200) => {
    const answer = json(data, status);
    answer.headers.append("set-cookie", cookie("__Host-zvro_email", "", 0));
    return answer;
  };
  if (linkTo) {
    // The Discord session and the code together prove that both are theirs.
    const result = await linkEmail(env, linkTo.id, row.email);
    return result.ok ? response({ ok: true, moved: result.moved }) : response({ error: LINK_PROBLEMS[result.reason], ended: true }, 409);
  }
  const signedIn = response({ ok: true });
  signedIn.headers.append("set-cookie", await createSession(env, await accountForEmail(env, row.email), "email", SESSION_SECONDS));
  return signedIn;
}
