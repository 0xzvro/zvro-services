import { uploadFile } from "./admin-files.js";
import { fileSize } from "./file-size.js";
import { LICENSES } from "./licenses.js";

// The Automatic delivery and Orders panels on the Dev page. admin.js passes in its shared helpers.
const byId = (id) => document.getElementById(id);
const plural = (count, one, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

export function createOrderPanels({ balanceChanged, el, button, pill, empty, money, shortDate, request, post, remove, show, notice, setCount, confirmAction }) {
  const form = byId("delivery-form");
  let setups = [];
  let keygen = { ready: false, problem: "" };
  let orders = [];
  let unmatched = [];
  let month = { sales: 0, cents: 0 };
  let toDeliver = 0;
  let search = "";
  let messages = { discord: false, email: false };

  /* Automatic delivery */

  const hasLengths = (setup) => setup.stock.some((entry) => entry.license);

  function describe(setup) {
    const parts = [];
    if (setup.keySource === "keygen") parts.push("Keys from Keygen", `${setup.usedKeys} given out`);
    if (setup.keySource === "list") {
      const left = setup.stock.filter((entry) => entry.onSale).map((entry) => (entry.license ? `${LICENSES[entry.license]}: ${entry.freeKeys}` : plural(entry.freeKeys, "key")));
      parts.push(`${left.join(", ")} left`, `${setup.usedKeys} given out`);
    }
    if (setup.fileName) parts.push(`${setup.fileName}, ${fileSize(setup.fileSize)}`);
    else if (setup.downloadUrl) parts.push("Download link");
    if (setup.waiting) parts.push(`${plural(setup.waiting, "paid order")} waiting for ${setup.keySource === "keygen" ? "Keygen" : "keys"}`);
    return parts.join(" · ") || "Delivered by hand";
  }
  function setupPill(setup) {
    if (setup.keySource === "keygen") return keygen.ready && !keygen.problem ? pill("Automatic", "on") : pill("Keygen problem", "error");
    const lowest = Math.min(...setup.stock.filter((entry) => entry.onSale).map((entry) => entry.freeKeys));
    if (setup.keySource === "list" && !lowest) return pill("Out of keys", "error");
    if (setup.keySource === "list" && lowest < 5) return pill("Low stock", "warn");
    return setup.keySource === "list" || setup.downloadUrl || setup.fileName ? pill("Automatic", "on") : pill("By hand", "off");
  }
  function renderSetups() {
    const list = byId("delivery-list");
    list.replaceChildren(...setups.map((setup) => {
      const row = el("article", "admin-row");
      const main = el("div", "admin-row-main");
      main.append(el("strong", "", setup.title), el("small", "", describe(setup)));
      const actions = el("div", "admin-row-actions");
      actions.append(button("Set up", "secondary", () => openSetup(setup), `Set up delivery for ${setup.title}`));
      row.append(main, setupPill(setup), actions);
      return row;
    }));
    if (!setups.length) list.append(empty("Add a product first, then choose what customers get when they buy it."));
    setCount("delivery", setups.length);
  }
  function showFile(setup) {
    const current = byId("delivery-file-current");
    current.hidden = !setup.fileName;
    current.textContent = setup.fileName ? `Now: ${setup.fileName}, ${fileSize(setup.fileSize)}. Choose another file to replace it.` : "";
    byId("delivery-file-remove").hidden = !setup.fileName;
    // The file is used instead of a link, so only one of them is on screen.
    byId("delivery-link").hidden = Boolean(setup.fileName);
  }
  const keySource = form.elements.keySource;
  function showSource() {
    const setup = setups.find((item) => item.productId === form.elements.productId.value);
    const chosen = keySource.value;
    byId("delivery-keys").hidden = chosen !== "list";
    byId("key-source-hint").textContent = {
      none: "Customers get only the download, or what you deliver by hand.",
      list: "Each order takes one key from the list. The product shows as out of stock when they run out.",
      keygen: `Keygen makes a key for each order. It works for the length that was bought. The time starts when your program first checks the key.${setup?.keygenId ? ` Product ID for your program: ${setup.keygenId}` : " Save, then open this again to see the product ID for your program."}`,
    }[chosen];
  }
  keySource.addEventListener("change", showSource);

  /** A box for new keys for each license length, with its stock. */
  function showKeys(setup) {
    byId("delivery-keys").replaceChildren(...[...setup.stock].sort((a, b) => b.onSale - a.onSale).map((entry) => {
      const title = entry.license ? `keys for ${LICENSES[entry.license]}` : hasLengths(setup) ? "keys without a length" : "keys";
      const field = el("label", "field", `Add ${title}, one on each line`);
      const keys = el("textarea", "input");
      Object.assign(keys, { autocapitalize: "none", autocomplete: "off", spellcheck: false });
      keys.dataset.license = entry.license;
      field.append(keys);
      const stock = el("p", "admin-hint", [`${plural(entry.freeKeys, "unused key")} in stock.`,
        entry.waiting ? `${plural(entry.waiting, "paid order")} waiting.` : "", entry.onSale ? "" : "No longer sold."].filter(Boolean).join(" "));
      const foot = el("div", "delivery-stock");
      foot.append(stock);
      if (entry.freeKeys) foot.append(button("Remove unused", "danger", () => clearKeys(setup, entry, title), `Remove unused ${title}`));
      const box = el("div", "delivery-length");
      box.append(field, foot);
      return box;
    }));
  }
  function closeSetup() { form.reset(); form.hidden = true; show(byId("delivery-message"), ""); }
  function openSetup(setup) {
    form.reset(); form.hidden = false; notice("delivery", ""); show(byId("delivery-message"), "");
    form.elements.productId.value = setup.productId;
    const option = keySource.querySelector('[value="keygen"]');
    option.disabled = !keygen.ready && setup.keySource !== "keygen";
    option.textContent = option.disabled ? "Keygen (not connected)" : "A new key from Keygen";
    keySource.value = setup.keySource;
    showSource();
    form.elements.downloadUrl.value = setup.downloadUrl;
    showFile(setup); show(byId("delivery-file-message"), "");
    byId("delivery-form-title").textContent = `Delivery for ${setup.title}`;
    showKeys(setup);
    form.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
    byId("delivery-file").focus({ preventScroll: true });
  }
  async function reload(kind, message) {
    try { await refresh(); notice(kind, message); } catch { notice(kind, `${message} The list could not reload, so refresh the page.`, true); }
  }

  /* Download file */

  let uploading = null;
  const picker = byId("delivery-file");
  const fileMessage = byId("delivery-file-message");
  /** Reads the stock again without closing the form or touching what is typed in it. */
  async function fileChanged(productId, message) {
    show(fileMessage, message);
    try { await refresh(); } catch { show(fileMessage, `${message} The list could not reload, so refresh the page.`, true); return; }
    const setup = setups.find((item) => item.productId === productId);
    if (setup && form.elements.productId.value === productId) showFile(setup);
  }
  function setUploading(controller) {
    uploading = controller;
    byId("delivery-progress").hidden = !controller;
    // Saving, closing or opening another product now would leave the upload without its form.
    picker.disabled = Boolean(controller);
    byId("delivery-file-remove").disabled = Boolean(controller);
    form.querySelectorAll(".form-actions button").forEach((item) => { item.disabled = Boolean(controller); });
    byId("delivery-list").inert = Boolean(controller);
  }
  picker.addEventListener("change", async () => {
    const file = picker.files[0];
    if (!file || uploading) return;
    const productId = form.elements.productId.value;
    const controller = new AbortController();
    const progress = (sent) => {
      const percent = Math.floor((sent / (file.size || 1)) * 100);
      byId("delivery-bar").value = percent;
      byId("delivery-sent").textContent = sent < file.size ? `${percent}%, ${fileSize(sent)} of ${fileSize(file.size)}` : "Finishing…";
    };
    setUploading(controller);
    show(fileMessage, `Uploading ${file.name}. Keep this page open.`);
    progress(0);
    let problem;
    try { await uploadFile(productId, file, { signal: controller.signal, onProgress: progress }); } catch (error) { problem = error; }
    setUploading(null);
    // Lets the same file be chosen again after a failure.
    picker.value = "";
    if (problem) show(fileMessage, problem.message, !controller.signal.aborted);
    else await fileChanged(productId, `${file.name} uploaded. Customers get it from now on.`);
  });
  byId("delivery-stop").addEventListener("click", () => uploading?.abort());
  window.addEventListener("beforeunload", (event) => { if (uploading) event.preventDefault(); });
  byId("delivery-file-remove").addEventListener("click", async () => {
    const productId = form.elements.productId.value;
    const setup = setups.find((item) => item.productId === productId);
    if (!(await confirmAction(`Remove ${setup.fileName}?`, "Customers who already bought this product won’t be able to download it any more. To give them a new version, choose another file instead.", "Remove file"))) return;
    try { await remove("/api/admin/files", { productId }); } catch (error) { show(fileMessage, error.message, true); return; }
    await fileChanged(productId, "File removed.");
  });

  byId("delivery-cancel").addEventListener("click", closeSetup);
  async function clearKeys({ productId, title }, { license, freeKeys }, keysTitle) {
    if (!(await confirmAction(`Remove ${plural(freeKeys, "unused key")}?`, `This empties the stock of ${keysTitle} for ${title}. Keys that customers already have stay on their profiles.`, "Remove keys"))) return;
    try { await remove("/api/admin/delivery", { productId, license }); } catch (error) { show(byId("delivery-message"), error.message, true); return; }
    closeSetup();
    await reload("delivery", "Unused keys removed.");
  }
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    const submit = form.querySelector('[type="submit"]');
    const message = byId("delivery-message");
    const productId = form.elements.productId.value;
    const body = {
      productId,
      keySource: keySource.value,
      downloadUrl: form.elements.downloadUrl.value.trim(),
      keys: keySource.value !== "list" ? {} : Object.fromEntries([...byId("delivery-keys").querySelectorAll("textarea")].map((box) => [box.dataset.license, box.value.split(/\r?\n/).map((key) => key.trim()).filter(Boolean)])),
    };
    submit.disabled = true;
    show(message, "Saving…");
    try {
      let result = await post("/api/admin/delivery", body);
      const { added, skipped } = result;
      let delivered = result.delivered;
      // Waiting orders are served in groups, so carry on while there are more and keys are left for them.
      while (result.delivered && result.waiting) {
        result = await post("/api/admin/delivery", { ...body, keys: {} });
        delivered += result.delivered;
      }
      closeSetup();
      const parts = ["Delivery saved."];
      if (added) parts.push(`${plural(added, "key")} added.`);
      if (skipped) parts.push(`${plural(skipped, "key")} skipped because ${skipped === 1 ? "it was" : "they were"} added before.`);
      if (delivered) parts.push(`${plural(delivered, "waiting order")} delivered.`);
      if (result.waiting) parts.push(`${plural(result.waiting, "order")} still waiting for keys.`);
      await reload("delivery", parts.join(" "));
    } catch (error) { show(message, error.message, true); } finally { submit.disabled = false; }
  });

  /* Orders */

  byId("order-search").addEventListener("submit", async (event) => {
    event.preventDefault();
    // Customers see "Order 1a2b3c4d", so that can be pasted as it is.
    search = event.currentTarget.elements.q.value.trim().replace(/^(order\s*)?#?/i, "");
    notice("order", "Searching…");
    try { await refresh(); notice("order", search ? `${plural(orders.length, "order")} found for “${search}”.` : ""); } catch (error) { notice("order", error.message, true); }
  });

  const needsDelivery = (order) => order.state === "paid" && order.items.some((item) => !item.delivered_at);

  function handForm(item) {
    const box = el("form", "order-hand");
    box.hidden = true;
    const label = el("label", "field", item.delivered_at ? "What the customer sees" : "What to show the customer");
    const details = el("textarea", "input");
    details.maxLength = 4000;
    details.value = item.delivery_details;
    details.placeholder = "A key, a link, or a note such as: Sent to you on Discord";
    label.append(details);
    const save = el("button", "page-button small", item.delivered_at ? "Save" : "Mark as delivered");
    save.type = "submit";
    const message = el("span", "admin-message");
    message.setAttribute("role", "status");
    const actions = el("div", "form-actions");
    actions.append(save);
    const send = async (delivered, done) => {
      save.disabled = true;
      show(message, "Saving…");
      try {
        await post("/api/admin/orders", { action: "save", itemId: item.id, details: details.value, delivered });
        await reload("order", done);
      } catch (error) { show(message, error.message, true); save.disabled = false; }
    };
    if (item.delivered_at && !item.keys.length) actions.append(button("Mark as not delivered", "secondary", () => send(false, `${item.title} is marked as not delivered.`)));
    actions.append(message);
    box.append(label, actions);
    box.addEventListener("submit", (event) => { event.preventDefault(); void send(true, item.delivered_at ? "Delivery details saved." : `${item.title} marked as delivered.`); });
    return box;
  }

  async function act(control, body, done) {
    control.disabled = true;
    try { const result = await post("/api/admin/orders", body); await reload("order", typeof done === "function" ? done(result) : done); void balanceChanged().catch(() => {}); } catch (error) { notice("order", error.message, true); control.disabled = false; }
  }

  const hasDiscord = (order) => Boolean(order.discord_id) && !order.discord_id.startsWith("email:");
  // An account can have both. The store then sends both and records one result.
  const messageName = (order) => (!order.account_email ? "Discord message" : hasDiscord(order) ? "Message" : "Email");

  const KEYGEN_PROBLEMS = {
    limit: "Waiting for Keygen: your plan is full. Delete keys you don’t need there, or upgrade.",
    access: "Waiting for Keygen: it refused the token. Check KEYGEN_TOKEN in Cloudflare.",
    unreachable: "Waiting for Keygen: it didn’t answer. The store keeps trying.",
  };

  function describeLine(order, item) {
    if (!item.delivered_at && item.keygen_problem) return KEYGEN_PROBLEMS[item.keygen_problem];
    if (!item.delivered_at) return item.awaiting_stock ? "Waiting for keys. Add stock under Automatic delivery." : "Not delivered";
    const parts = [`Delivered ${shortDate(item.delivered_at)}`];
    if (item.keys.length) parts.push(plural(item.keys.length, "key"));
    if (item.discord_state === "sent") parts.push({ "Discord message": "Sent on Discord", Email: "Sent by email", Message: "Message sent" }[messageName(order)]);
    if (item.discord_state === "failed") parts.push(`${messageName(order)} failed`);
    if (item.discord_state === "sending") parts.push(`${messageName(order)} not confirmed`);
    return parts.join(" · ");
  }

  function orderLine(order, item) {
    const line = el("li", "order-line");
    const main = el("div", "admin-row-main");
    main.append(el("strong", "", item.quantity > 1 ? `${item.title} × ${item.quantity}` : item.title));
    if (order.state === "paid") main.append(el("small", "", describeLine(order, item)));
    line.append(main);
    if (order.state !== "paid") return line;
    const actions = el("div", "admin-row-actions");
    const hand = handForm(item);
    if (!item.delivered_at && item.automatic) {
      const send = button("Deliver now", "", () => act(send, { action: "automatic", itemId: item.id }, `${item.title} delivered.`), `Deliver ${item.title} automatically`);
      actions.append(send);
    }
    if (((order.account_email && messages.email) || (hasDiscord(order) && messages.discord)) && ["failed", "sending"].includes(item.discord_state)) {
      const again = button(messageName(order) === "Email" ? "Email again" : "Message again", "secondary", () => act(again, { action: "message", itemId: item.id }, `${messageName(order)} sent.`), `Send the ${messageName(order).replace(/^[EM]/, (letter) => letter.toLowerCase())} for ${item.title} again`);
      actions.append(again);
    }
    const toggle = button(item.delivered_at ? "Edit" : "Deliver by hand", "secondary", () => {
      hand.hidden = !hand.hidden;
      toggle.setAttribute("aria-expanded", String(!hand.hidden));
      if (!hand.hidden) hand.querySelector("textarea").focus();
    }, `${item.delivered_at ? "Edit delivery of" : "Deliver by hand:"} ${item.title}`);
    toggle.setAttribute("aria-expanded", "false");
    actions.append(toggle);
    line.append(actions, hand);
    return line;
  }

  function transactionLink(url) {
    const link = el("a", "order-transaction", "View transaction");
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }

  function renderUnmatched() {
    const area = byId("unmatched");
    area.hidden = !unmatched.length;
    byId("unmatched-list").replaceChildren(...unmatched.map((payment) => {
      const row = el("article", "admin-row");
      const main = el("div", "admin-row-main");
      main.append(el("strong", "", payment.amount), el("small", "", `Received ${shortDate(payment.receivedAt)}`), transactionLink(payment.transactionUrl));
      const actions = el("div", "admin-row-actions");
      const done = button("Dismiss", "secondary", () => act(done, { action: "dismiss", coin: payment.coin, txid: payment.txid }, "Payment dismissed."), `Dismiss ${payment.amount}`);
      actions.append(done);
      row.append(main, actions);
      return row;
    }));
  }

  function orderRow(order) {
    const row = el("article", "order-row");
    const head = el("div", "order-row-head");
    const main = el("div", "admin-row-main");
    main.append(el("strong", "", order.made_by ? `Made by ${order.made_by}` : order.username || order.customer_email || "Customer not recorded"),
      el("small", "", [`Order ${order.id.slice(0, 8)}`, shortDate(order.created_at), order.username && order.username !== order.customer_email ? order.customer_email : "", order.kind === "topup" ? "Money added to balance" : "", order.from_balance ? "Paid from balance" : "", order.made_by ? "/genkey on Discord" : "", order.crypto?.amount].filter(Boolean).join(" · ")));
    if (order.crypto?.transactionUrl) main.append(transactionLink(order.crypto.transactionUrl));
    const topUp = order.kind === "topup";
    const tone = { paid: "on", failed: "error", pending: "warn" }[order.state] || "off";
    head.append(main, el("span", "admin-price", money(order.amount_cents, order.currency)),
      needsDelivery(order) ? pill("To deliver", "warn") : pill(order.state, tone));
    const lines = el("ul", "order-lines");
    lines.append(...order.items.map((item) => orderLine(order, item)));
    row.append(head);
    if (order.items.length) row.append(lines);
    if (order.crypto && ["pending", "failed"].includes(order.state)) {
      const paid = button("Mark as paid", "secondary", async () => {
        if (!(await confirmAction("Mark this order as paid?", `Check your wallet first. The order asked for ${order.crypto.amount}. ${topUp ? "The money is added to the customer’s balance" : "The customer gets their product"} right away.`, "Mark as paid"))) return;
        await act(paid, { action: "paid", orderId: order.id }, "Order marked as paid.");
      }, `Mark order ${order.id.slice(0, 8)} as paid`);
      row.append(el("div", "order-crypto"));
      row.lastChild.append(paid);
    }
    if (["paid", "refunded"].includes(order.state)) {
      const undo = order.state === "refunded";
      const staff = Boolean(order.made_by);
      const refund = button(staff ? (undo ? "Turn keys on" : "Turn keys off") : undo ? "Undo refund" : "Mark as refunded", "secondary", async () => {
        if (!undo && staff && !(await confirmAction("Turn these keys off?", "They stop working in Zvro Loader. You can turn them on again.", "Turn off"))) return;
        if (!undo && !staff && !(await confirmAction("Mark this order as refunded?", topUp ? "This takes the money off the customer’s balance. It doesn’t send any crypto, so refund them from your wallet too." : `${order.from_balance ? "The money goes back to the customer’s balance." : "This doesn’t send any money, so refund the customer first."} Their key and download disappear from their account. Keys made by Keygen are turned off too. A key from a pasted list keeps working until you cancel it where it was made.`, "Mark as refunded"))) return;
        await act(refund, { action: "refunded", orderId: order.id, undo }, ({ keysChanged }) => `${staff ? `Keys turned ${undo ? "on" : "off"}.` : undo ? "The order counts as paid again." : "Order marked as refunded."}${keysChanged ? "" : ` Keygen didn’t confirm that its key is ${undo ? "on" : "off"}, so check it there.`}`);
      }, `${staff ? `Turn keys ${undo ? "on" : "off"}:` : undo ? "Undo the refund of" : "Mark as refunded:"} order ${order.id.slice(0, 8)}`);
      row.append(el("div", "order-crypto"));
      row.lastChild.append(refund);
    }
    return row;
  }
  function renderOrders() {
    const onlyOpen = byId("orders-open").checked;
    const shown = onlyOpen ? orders.filter(needsDelivery) : orders;
    const list = byId("order-list");
    list.replaceChildren(...shown.map(orderRow));
    if (!shown.length) list.append(empty(search ? "No order matches that." : onlyOpen ? "Every paid order has been delivered." : "No orders have come through yet."));
    setCount("order", orders.length);
  }
  byId("orders-open").addEventListener("change", renderOrders);

  async function refresh() {
    const [delivery, recent] = await Promise.all([request("/api/admin/delivery"), request(`/api/admin/orders${search ? `?q=${encodeURIComponent(search)}` : ""}`)]);
    setups = delivery.products; keygen = delivery.keygen; orders = recent.orders; unmatched = recent.unmatched; month = recent.month; toDeliver = recent.toDeliver; messages = { discord: recent.discordMessages, email: recent.emailMessages };
    byId("discord-state").textContent = [
      messages.discord ? "Discord customers also get it as a direct message." : "Discord messages are off until the DISCORD_BOT_TOKEN secret is added in Cloudflare.",
      messages.email ? "Email customers also get it by email." : "Email sign-in and order emails are off until the RESEND_API_KEY secret is added in Cloudflare.",
      keygen.ready ? "Keygen is connected." : "Keygen is off until the KEYGEN_TOKEN secret is added in Cloudflare.",
    ].join(" ");
    renderSetups(); renderUnmatched(); renderOrders();
  }
  /** Shows every order that still has to be delivered, whatever was searched for before. */
  function showUndelivered() {
    byId("orders-open").checked = true;
    if (!search) { renderOrders(); return; }
    search = ""; byId("order-search").reset(); notice("order", "");
    void refresh().catch((error) => notice("order", error.message, true));
  }
  return { refresh, showUndelivered, summary: () => ({ setups, keygen, toDeliver, unmatched: unmatched.length, month }) };
}
