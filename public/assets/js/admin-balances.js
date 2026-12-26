import { historyList } from "./balance.js";

// The Balances panel on the Dev page. admin.js passes in its shared helpers.
const byId = (id) => document.getElementById(id);

export function createBalancePanel({ el, button, empty, money, request, post, show, notice, setCount, confirmAction }) {
  let customers = [];
  let search = "";
  const dollars = (cents) => money(cents, "usd");

  function editor(customer) {
    const box = el("form", "order-hand balance-edit");
    const field = (label, properties) => {
      const wrap = el("label", "field", label);
      const input = el("input", "input");
      Object.assign(input, properties);
      wrap.append(input);
      box.append(wrap);
      return input;
    };
    const amount = field("Amount (USD)", { type: "number", min: "0.01", max: "10000", step: "0.01", inputMode: "decimal", required: true });
    const note = field("Note, which the customer sees", { type: "text", maxLength: 200, required: true, placeholder: "Payment that arrived with a different amount" });
    const message = el("span", "admin-message");
    message.setAttribute("role", "status");
    // The same change keeps its id until it is saved, so a second try can't count twice.
    let attempt = { key: "", id: "" };
    const save = async (sign) => {
      if (!box.reportValidity()) return;
      const cents = sign * Math.round(Number(amount.value) * 100);
      const words = `${sign > 0 ? "Add" : "Take"} ${dollars(Math.abs(cents))} ${sign > 0 ? "to" : "from"} ${customer.username}’s balance?`;
      if (!(await confirmAction(words, "This changes what they can spend in the store. It doesn’t send any crypto.", sign > 0 ? "Add money" : "Take money"))) return;
      const key = `${cents} ${note.value}`;
      if (attempt.key !== key) attempt = { key, id: crypto.randomUUID() };
      const controls = box.querySelectorAll("button, input");
      controls.forEach((item) => { item.disabled = true; });
      show(message, "Saving…");
      try {
        await post("/api/admin/balances", { id: attempt.id, userId: customer.id, amountCents: cents, note: note.value });
      } catch (error) {
        show(message, error.message, true);
        controls.forEach((item) => { item.disabled = false; });
        return;
      }
      const done = `${dollars(Math.abs(cents))} ${sign > 0 ? "added to" : "taken from"} ${customer.username}’s balance.`;
      try { await refresh(); notice("balance", done); } catch { notice("balance", `${done} The list could not reload, so refresh the page.`, true); }
    };
    const actions = el("div", "form-actions");
    actions.append(button("Add money", "", () => void save(1)), button("Take money", "secondary", () => void save(-1)), message);
    const history = el("div", "balance-past");
    box.append(actions, history);
    box.addEventListener("submit", (event) => event.preventDefault());
    const load = async () => {
      history.replaceChildren(el("p", "admin-hint", "Loading history…"));
      try {
        const { history: entries } = await request(`/api/admin/balances?user=${encodeURIComponent(customer.id)}`);
        history.replaceChildren(entries.length ? historyList(entries, (entry) => entry.admin && `by ${entry.admin}`) : el("p", "admin-hint", "No changes yet."));
      } catch (error) { history.replaceChildren(el("p", "admin-hint", error.message)); }
    };
    return { box, load, amount };
  }

  function row(customer) {
    const item = el("article", "order-row");
    const head = el("div", "order-row-head");
    const main = el("div", "admin-row-main");
    main.append(el("strong", "", customer.username));
    if (customer.email && customer.email !== customer.username) main.append(el("small", "", customer.email));
    let open = null;
    const toggle = button("Change", "secondary", () => {
      if (open) { open.box.remove(); open = null; } else {
        open = editor(customer);
        item.append(open.box);
        open.amount.focus();
        void open.load();
      }
      toggle.setAttribute("aria-expanded", String(Boolean(open)));
    }, `Change the balance of ${customer.username}`);
    toggle.setAttribute("aria-expanded", "false");
    head.append(main, el("span", "admin-price", dollars(customer.balanceCents)), toggle);
    item.append(head);
    return item;
  }

  async function refresh() {
    const result = await request(`/api/admin/balances${search ? `?q=${encodeURIComponent(search)}` : ""}`);
    customers = result.customers;
    byId("balance-held").textContent = `${dollars(result.totalCents)} held for customers`;
    byId("balance-list").replaceChildren(...customers.map(row));
    if (!customers.length) byId("balance-list").append(empty(search ? "No customer matches that." : "Nobody has money on their balance. Search for a customer to add some."));
    if (!search) setCount("balance", customers.length);
  }

  byId("balance-search").addEventListener("submit", async (event) => {
    event.preventDefault();
    search = event.currentTarget.elements.q.value.trim();
    notice("balance", "Searching…");
    try { await refresh(); notice("balance", ""); } catch (error) { notice("balance", error.message, true); }
  });
  return { refresh };
}
