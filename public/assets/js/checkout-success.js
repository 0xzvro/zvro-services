import { removePurchased } from "./cart.js";
import { STORE_NAME } from "./site.js";

// Stripe adds session_id to the return link. Without it, nobody has just checked out.
const sessionId = new URLSearchParams(location.search).get("session_id");
const state = document.querySelector("#checkout-state");

// The store marks the order as paid when Stripe tells it to, usually within seconds of this page opening.
const WAITS = [0, 2000, 3000, 5000, 10000, 15000, 30000];

async function follow() {
  let paid = false;
  for (const wait of WAITS) {
    await new Promise((resolve) => setTimeout(resolve, wait));
    try {
      const response = await fetch(`/api/checkout?session_id=${encodeURIComponent(sessionId)}`, { headers: { accept: "application/json" } });
      if (response.status === 401) {
        state.textContent = "Your sign-in ended while you were paying. Sign in again to see your order.";
        return;
      }
      if (!response.ok) continue;
      const order = await response.json();
      if (order.state === "paid" && order.delivered) {
        state.textContent = "Your payment is confirmed and your order is ready on your profile.";
        return;
      }
      if (order.state === "failed") {
        state.textContent = "The payment didn’t go through, so nothing was ordered. You can try again from the store.";
        return;
      }
      if (order.state === "paid" && !paid) {
        paid = true;
        state.textContent = "Your payment is confirmed. We’re getting your order ready.";
      }
    } catch {
      // A dropped connection is tried again on the next round.
    }
  }
  state.textContent = paid
    ? "Your payment is confirmed. Your order isn’t delivered yet, and it will show up on your profile."
    : "Stripe hasn’t confirmed the payment yet. Some payment methods take longer. Your order shows up on your profile once it does.";
}

if (sessionId) {
  removePurchased();
  void follow();
} else {
  document.querySelector("#checkout-returned").hidden = true;
  document.querySelector("#checkout-missing").hidden = false;
  document.title = `No checkout to show — ${STORE_NAME}`;
}
