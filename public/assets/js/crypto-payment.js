// The page a customer pays a crypto order on. It follows the payment until the order is delivered.
import { renderSVG } from "uqr";
import { removePurchased } from "./cart.js";
import { link, money } from "./cart-view.js";

const byId = (id) => document.getElementById(id);
const orderId = new URLSearchParams(location.search).get("order") || "";
const DISCORD = "https://discord.gg/VFGTdncfqm";
const POLL = 10_000;

let order;
let shown = false;
let timer;

function say(title, text, actions = []) {
  // Writing the same words again would make screen readers repeat them.
  if (byId("crypto-title").textContent !== title) byId("crypto-title").textContent = title;
  if (byId("crypto-state").textContent !== text) byId("crypto-state").textContent = text;
  const key = JSON.stringify(actions);
  if (byId("crypto-actions").dataset.key === key) return;
  byId("crypto-actions").dataset.key = key;
  byId("crypto-actions").replaceChildren(...actions.map(([label, href], index) => {
    const item = link(href, index || href === "/cart" ? "button secondary" : "button", label);
    if (/^https:/.test(href)) { item.target = "_blank"; item.rel = "noopener noreferrer"; }
    return item;
  }));
}

const arrives = () => (order.topUp ? "The money shows up on your balance." : "Your order arrives on your profile.");

function showDetails() {
  if (shown) return;
  shown = true;
  byId("crypto-qr").innerHTML = renderSVG(order.link, { border: 2 });
  const code = byId("crypto-qr").querySelector("svg");
  code.setAttribute("role", "img");
  code.setAttribute("aria-label", order.link === order.address ? "QR code with the address" : "QR code with the address and amount");
  byId("crypto-amount").textContent = `${order.amount} ${order.symbol}`;
  byId("crypto-address").textContent = order.address;
  byId("crypto-network").textContent = order.network;
  if (order.topUp) byId("crypto-total-name").textContent = "Added to your balance";
  byId("crypto-total").textContent = money(order.amountCents, order.currency);
  byId("crypto-network-note").textContent = {
    btc: "Send Bitcoin on the Bitcoin network. Lightning and wrapped Bitcoin won’t arrive.",
    sol: "Send SOL on the Solana network. Other tokens and networks won’t arrive.",
    eth: "Send ETH on the main Ethereum network. ETH sent on Base, Arbitrum or any other network won’t be recognized.",
    usdt: "Send USDT on the Ethereum network (ERC-20). USDT sent on any other network can be lost.",
  }[order.coin] + (order.link === order.address ? " The QR code only holds the address, so enter the amount yourself." : "");
  byId("crypto-speed").textContent = `${{
    btc: "Bitcoin needs one confirmation, usually 10 to 60 minutes.",
    sol: "This usually takes a minute or two.",
  }[order.coin] || "This usually takes about 5 minutes."} You can close this page. ${arrives()}`;
}

function draw() {
  const orders = order.topUp ? ["See your balance", "/account#balance"] : ["See your orders", "/account#account-orders"];
  const cart = order.topUp ? orders : ["Back to your cart", "/cart"];
  const left = Date.parse(order.quoteUntil) - Date.now();
  const paying = order.state === "pending" && !order.transactionUrl && left > 0;
  if (paying) showDetails();
  byId("crypto-payment").hidden = !paying;
  if (order.state === "paid") {
    say("Payment received.", order.topUp ? `${money(order.amountCents, order.currency)} was added to your balance.` : order.delivered ? "Your order is ready on your profile." : "We’re getting your order ready. It will show up on your profile.", [orders, ["View transaction", order.transactionUrl]].filter(([, href]) => href));
  } else if (order.state === "refunded") {
    say(order.topUp ? "This payment was refunded." : "This order was refunded.", "Message us in Discord if you have a question about it.", [orders]);
  } else if (order.state === "failed") {
    say("This payment has ended.", `No payment arrived in time. If you did send one, message us in Discord with the number ${order.id.slice(0, 8)} and we’ll sort it out.`, [cart, ["Open Discord", DISCORD]]);
  } else if (order.transactionUrl) {
    say("We can see your payment.", `It’s waiting to be confirmed, which usually takes ${order.coin === "btc" ? "10 to 60" : "about 5"} minutes. You can close this page. ${arrives()}`, [["View transaction", order.transactionUrl], orders]);
  } else if (paying) {
    const minutes = Math.floor(left / 60_000);
    byId("crypto-time").textContent = `${minutes}:${String(Math.floor(left / 1000) % 60).padStart(2, "0")}`;
    say(`Pay with ${order.name}`, "Send the payment from your wallet. This page updates by itself when it arrives.", order.link === order.address ? [cart] : [["Open in your wallet app", order.link], cart]);
  } else {
    say("This price has ended.", "Don’t send a payment for it now. Start again for a new amount. If you already sent it, keep this page open and we’ll keep looking.", order.topUp ? [orders] : [cart, orders]);
  }
}

async function follow() {
  clearTimeout(timer);
  try {
    const response = await fetch(`/api/crypto/${encodeURIComponent(orderId)}`, { headers: { accept: "application/json" } });
    if (response.status === 401) {
      byId("crypto-payment").hidden = true;
      order = null;
      say("Sign in to see your payment.", "Your order is saved to your account. Anything you already sent still counts.", [["Sign in", "/account"]]);
      return;
    }
    if (response.status === 404) {
      say("No payment to show.", "This page opens when you choose crypto at checkout.", [["Browse products", "/#products"]]);
      return;
    }
    if (!response.ok) throw new Error(`Payment request failed: ${response.status}`);
    order = await response.json();
    if (!order.topUp && (order.state === "paid" || order.transactionUrl)) removePurchased();
    draw();
    if (order.state === "failed" || order.state === "refunded" || (order.state === "paid" && order.delivered)) return;
  } catch {
    if (!order) say("Pay with crypto", "Your payment didn’t load. We’re trying again.");
  }
  timer = setTimeout(follow, POLL);
}

document.addEventListener("click", async (event) => {
  const control = event.target.closest("[data-copy]");
  if (!control || !order) return;
  const label = control.firstChild;
  try {
    await navigator.clipboard.writeText(order[control.dataset.copy]);
    label.data = "Copied";
  } catch {
    label.data = "Select and copy";
  }
  setTimeout(() => { label.data = "Copy"; }, 2000);
});
// Timers slow down in a hidden tab, so look again as soon as the customer is back.
document.addEventListener("visibilitychange", () => { if (!document.hidden && order?.state === "pending") void follow(); });
setInterval(() => { if (order?.state === "pending") draw(); }, 1000);
if (orderId) void follow();
else say("No payment to show.", "This page opens when you choose crypto at checkout.", [["Browse products", "/#products"]]);
