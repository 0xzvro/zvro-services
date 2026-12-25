import { error, json, nowIso } from "../../_shared.js";

function hex(bytes) {
  return [...new Uint8Array(bytes)].map((part) => part.toString(16).padStart(2, "0")).join("");
}

function constantTimeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let index = 0; index < a.length; index++) diff |= a.charCodeAt(index) ^ b.charCodeAt(index);
  return diff === 0;
}

async function validStripeSignature(raw, header, secret) {
  const parts = String(header || "").split(",").map((part) => part.split("="));
  const timestamp = parts.find(([key]) => key === "t")?.[1];
  const signatures = parts.filter(([key]) => key === "v1").map(([, value]) => value);
  if (!timestamp || !/^\d+$/.test(timestamp) || Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;
  const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const expected = hex(await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(`${timestamp}.${raw}`)));
  return signatures.some((signature) => constantTimeEqual(signature, expected));
}

export async function onRequestPost({ request, env }) {
  if (!env.DB || !env.STRIPE_WEBHOOK_SECRET) return error("Payment webhook is not configured.", 503);
  const raw = await request.text();
  if (!(await validStripeSignature(raw, request.headers.get("Stripe-Signature"), env.STRIPE_WEBHOOK_SECRET))) {
    return error("Payment event signature was rejected.", 400);
  }
  let event;
  try { event = JSON.parse(raw); } catch { return error("Invalid payment event."); }
  const session = event.data?.object;
  const sessionId = String(session?.id || "");
  if (!sessionId) return json({ received: true });
  const timestamp = nowIso();
  if (event.type === "checkout.session.completed" || event.type === "checkout.session.async_payment_succeeded") {
    await env.DB.prepare(
      `UPDATE orders SET state = 'paid', payment_intent_id = ?, customer_email = ?, updated_at = ? WHERE stripe_session_id = ?`
    ).bind(String(session.payment_intent || ""), String(session.customer_details?.email || ""), timestamp, sessionId).run();
  } else if (event.type === "checkout.session.expired" || event.type === "checkout.session.async_payment_failed") {
    await env.DB.prepare("UPDATE orders SET state = 'failed', updated_at = ? WHERE stripe_session_id = ?")
      .bind(timestamp, sessionId).run();
  }
  return json({ received: true });
}
