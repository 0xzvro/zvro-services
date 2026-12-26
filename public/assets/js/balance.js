// The store balance on the account page: what is on it, adding money with crypto, and its history.
import { button, el, link, money } from "./cart-view.js";
import { COIN_NAMES } from "./coins.js";

const QUICK_AMOUNTS = [1000, 2500, 5000, 10000];
const coinName = (coin) => COIN_NAMES[coin] || coin.toUpperCase();
const dollars = (cents) => money(cents, "usd");
const day = (value) => new Intl.DateTimeFormat(undefined, { dateStyle: "medium" }).format(new Date(value));

function describe(entry) {
  const order = `order ${entry.orderId.slice(0, 8)}`;
  if (entry.kind === "topup") return entry.coin ? `Added with ${coinName(entry.coin)}` : "Money added";
  if (entry.kind === "purchase") return `Paid for ${order}`;
  if (entry.kind === "adjustment") return entry.note;
  // Money goes the other way when a refund is taken back.
  if (entry.isTopUp) return entry.amountCents < 0 ? "Added money was refunded" : "Refund taken back";
  return entry.amountCents > 0 ? `Refund for ${order}` : `Refund taken back for ${order}`;
}

export function historyList(history, detail = () => "") {
  return el("ul", "balance-history", ...history.map((entry) => el("li", "",
    el("div", "", el("p", "balance-what", describe(entry)), el("p", "balance-when", [day(entry.createdAt), detail(entry)].filter(Boolean).join(" · "))),
    el("strong", "", `${entry.amountCents > 0 ? "+" : "−"}${dollars(Math.abs(entry.amountCents))}`))));
}

function addForm({ minCents, maxCents, coins }) {
  const amount = el("input", "input");
  Object.assign(amount, { id: "balance-amount", type: "number", inputMode: "decimal", min: minCents / 100, max: maxCents / 100, step: "0.01", required: true, value: "25" });
  amount.setAttribute("aria-describedby", "balance-limits");
  const label = el("label", "", "Amount in US dollars");
  label.htmlFor = amount.id;
  const quick = el("div", "balance-quick", ...QUICK_AMOUNTS.filter((cents) => cents >= minCents && cents <= maxCents).map((cents) => {
    const choice = button("button secondary small", `$${cents / 100}`, () => { amount.value = cents / 100; });
    choice.setAttribute("aria-label", `Set the amount to $${cents / 100}`);
    return choice;
  }));
  const limits = el("p", "balance-small", `From $${minCents / 100} to $${maxCents / 100}. The money is added once your payment is confirmed. It can be spent in this store and can’t be cashed out.`);
  limits.id = "balance-limits";
  const problem = el("p", "service-error");
  problem.setAttribute("role", "alert");
  const form = el("form", "balance-form");
  const pay = async (control, coin) => {
    if (!form.reportValidity()) return;
    const controls = form.querySelectorAll("button, input");
    const name = control.textContent;
    controls.forEach((item) => { item.disabled = true; });
    control.textContent = "Opening…";
    problem.textContent = "";
    try {
      const response = await fetch("/api/balance", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ amountCents: Math.round(Number(amount.value) * 100), coin }),
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok || !result.url) throw new Error(result.error || "Adding money isn’t available right now. Please try again later.");
      location.assign(result.url);
    } catch (cause) {
      problem.textContent = cause instanceof TypeError ? "Check your connection and try again." : cause.message;
      controls.forEach((item) => { item.disabled = false; });
      control.textContent = name;
    }
  };
  const pays = coins.map((coin) => {
    const control = button("button", coinName(coin), () => void pay(control, coin));
    control.setAttribute("aria-label", `Add money with ${coinName(coin)}`);
    return control;
  });
  // Enter in the amount box must not pick a coin for the customer.
  form.addEventListener("submit", (event) => event.preventDefault());
  form.append(label, el("div", "balance-amount", amount, quick), limits, el("p", "crypto-choice-title", "Add with"), el("div", "crypto-choice", ...pays), problem);
  return form;
}

function openTopUp(item) {
  const pay = link(item.payUrl, "button secondary small", item.seen ? "Follow the payment" : "Finish paying");
  return el("li", "", el("p", "", `${dollars(item.amountCents)} with ${coinName(item.coin)}, ${item.seen ? "waiting to be confirmed" : "waiting for payment"}`), pay);
}

/** Fills the balance section of the account page. */
export async function showBalance(section) {
  const area = section.querySelector("#balance-content");
  section.hidden = false;
  area.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/balance", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`Balance request failed: ${response.status}`);
    const balance = await response.json();
    const parts = [el("p", "balance-total", dollars(balance.balanceCents))];
    if (balance.open.length) parts.push(el("ul", "balance-open", ...balance.open.map(openTopUp)));
    parts.push(balance.coins.length ? addForm(balance) : el("p", "balance-small", "Adding money isn’t available right now."));
    if (balance.history.length) parts.push(el("details", "balance-more", el("summary", "", "History"), historyList(balance.history)));
    area.replaceChildren(...parts);
  } catch {
    area.replaceChildren(el("p", "", "Your balance didn’t load. Your money is safe."), el("div", "service-actions", button("button secondary", "Try again", () => void showBalance(section))));
  }
  area.removeAttribute("aria-busy");
}
