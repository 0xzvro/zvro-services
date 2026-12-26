import { showBalance } from "./balance.js";
import { showOrders } from "./orders.js";
import { emailSteps, signInPanel } from "./sign-in.js";
import { STORE_NAME } from "./site.js";

const card = document.querySelector("#account-card");
const notice = document.querySelector("#account-notice");
const lede = document.querySelector("#account-lede");
const logout = document.querySelector("#account-logout");
const session = document.querySelector("#account-session");
const logoutError = document.querySelector("#account-logout-error");

const node = (tag, cls, content) => {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (content !== undefined) el.textContent = content;
  return el;
};
const link = (href, cls, content) => {
  const el = node("a", cls, content);
  el.href = href;
  return el;
};

function avatarFor(user) {
  const avatar = node("span", "account-avatar", [...user.username][0]?.toUpperCase() || "?");
  avatar.setAttribute("aria-hidden", "true");
  if (user.avatar) {
    // The initial stays unless the Discord picture really loads.
    const image = document.createElement("img");
    image.alt = "";
    image.addEventListener("load", () => avatar.append(image), { once: true });
    image.src = user.avatar;
  }
  return avatar;
}

function fact(term, value, cls = "") {
  const row = node("div");
  row.append(node("dt", "", term), node("dd", cls, value));
  return row;
}

const button = (cls, label, onClick) => {
  const el = node("button", cls, label);
  el.type = "button";
  el.addEventListener("click", onClick);
  return el;
};

const LINK_RESULTS = {
  connected: "Discord is connected. You can now sign in with Discord or your email.",
  cancelled: "Discord wasn’t connected, because the sign-in was cancelled.",
  expired: "Your email sign-in ended before Discord was connected. Sign in with your email and try again.",
  "has-email": "That Discord account already has another email, so it wasn’t connected. Sign in with Discord and remove that email first.",
  "other-discord": "Your account is already connected to a different Discord account.",
  "sign-in-cancelled": "Discord sign-in was cancelled, so you’re not signed in.",
  "sign-in-failed": "Signing in with Discord didn’t finish. Please try again.",
  taken: "Your email already opens another Discord account, so nothing was changed.",
};

/** One way to sign in: its name, what is connected, and a control. Returns the row, with room below for a form. */
function loginRow(name, value, control) {
  const row = node("li", "login-row");
  const copy = node("div");
  copy.append(node("h3", "", name), node("p", "", value));
  row.append(copy);
  if (control) row.append(control);
  return row;
}

/** Opens a box under the row in place of its button. */
function openBelow(row, trigger, content) {
  const box = node("div", "login-more");
  const close = () => { box.remove(); trigger.hidden = false; trigger.focus(); };
  box.append(...content(close));
  trigger.hidden = true;
  row.append(box);
  box.querySelector("input, button")?.focus();
}

function removeControl(kind, copy) {
  const trigger = button("button secondary small", "Remove", () => openBelow(trigger.closest("li"), trigger, (close) => {
    const problem = node("p", "service-error");
    problem.setAttribute("role", "alert");
    const confirm = button("button danger small", kind === "email" ? "Remove email" : "Remove Discord", async () => {
      confirm.disabled = true;
      try {
        const response = await fetch("/api/auth/unlink", {
          method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify({ remove: kind }),
        });
        const result = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(result.error || "That didn’t work. Please try again.");
        await load(kind === "email" ? "Your email was removed. Sign in with Discord from now on." : "Discord was removed. Sign in with your email from now on.");
      } catch (cause) {
        problem.textContent = cause instanceof TypeError ? "Nothing was changed. Check your connection and try again." : cause.message;
        confirm.disabled = false;
      }
    });
    const actions = node("div", "login-actions");
    actions.append(confirm, button("button secondary small", "Cancel", close));
    return [node("p", "", copy), problem, actions];
  }));
  trigger.setAttribute("aria-label", kind === "email" ? "Remove email" : "Remove Discord");
  return trigger;
}

function loginMethods(user, emailSignIn) {
  const both = user.hasDiscord && user.email;
  const inUse = () => node("span", "login-note", "In use now");

  let discord;
  if (!user.hasDiscord) {
    const connect = link("/api/auth/discord/start?link=1", "button secondary small", "Connect");
    connect.setAttribute("aria-label", "Connect Discord");
    discord = loginRow("Discord", "Not connected", connect);
  } else {
    discord = loginRow("Discord", user.username, both && (user.method === "discord" ? inUse()
      : removeControl("discord", "Discord will stop opening this account. Your orders and balance stay here, and you’ll sign in with your email. Signing in with Discord later starts a new, empty account.")));
  }

  let email;
  if (user.email) {
    email = loginRow("Email", user.email, both && (user.method === "email" ? inUse()
      : removeControl("email", "This email will stop opening this account. Your orders and balance stay here, and you’ll sign in with Discord. Signing in with the email later starts a new, empty account.")));
  } else if (emailSignIn) {
    const add = button("button secondary small", "Add", () => openBelow(add.closest("li"), add, (close) => [
      emailSteps({
        link: true,
        onDone: ({ moved }) => void load(`Your email was added. You can now sign in with Discord or your email.${moved ? ` ${moved === 1 ? "1 order" : `${moved} orders`} from your email account moved here.` : ""}`),
      }),
      button("sign-in-link", "Cancel", close),
    ]));
    add.setAttribute("aria-label", "Add an email");
    email = loginRow("Email", "Not added", add);
  }

  const section = node("section", "login-methods");
  const title = node("h3", "login-title", "Ways to sign in");
  title.id = "login-methods-title";
  section.setAttribute("aria-labelledby", title.id);
  const list = node("ul");
  list.append(discord, ...(email ? [email] : []));
  section.append(title, list);
  return section;
}

function showUser(user, emailSignIn) {
  lede.textContent = `You’re signed in with ${user.method === "email" ? "email" : "Discord"}.`;
  const copy = node("div");
  copy.append(node("h2", "", user.username), node("p", "", user.isAdmin ? "Store administrator" : user.hasDiscord ? "Discord account" : "Email account"));
  const person = node("div", "account-person");
  person.append(avatarFor(user), copy);
  const actions = node("div", "service-actions");
  if (user.isAdmin) actions.append(link("/admin/", "button", "Open Dev page"));
  actions.append(link("/#products", user.isAdmin ? "button secondary" : "button", "Browse products"));
  const parts = [person, loginMethods(user, emailSignIn)];
  if (user.hasDiscord) {
    const facts = node("dl", "account-facts");
    facts.append(fact("Discord ID", user.id, "is-mono"));
    parts.push(facts);
  }
  card.replaceChildren(...parts, actions);
  session.hidden = false;
}

function showNotice(title, copy, ...buttons) {
  const actions = node("div", "service-actions");
  actions.append(...buttons);
  card.replaceChildren(node("h2", "", title), node("p", "account-notice", copy), actions);
}

function takeReturnToCart() {
  try {
    const wanted = sessionStorage.getItem("zvro-return-to-cart");
    sessionStorage.removeItem("zvro-return-to-cart");
    return Boolean(wanted);
  } catch { return false; }
}

/** Remembers a download from an email or message, because signing in with Discord leaves this page. */
function keepDownload() {
  const wanted = new URLSearchParams(location.search).get("download");
  if (!wanted) return "";
  history.replaceState(null, "", location.pathname + location.hash);
  if (wanted === "unavailable") return "That download isn’t available on this account. If you bought it with another sign-in, use that one.";
  try { if (/^[\w-]{1,80}$/.test(wanted)) sessionStorage.setItem("zvro-download", wanted); } catch { /* They can download it from their orders. */ }
  return "";
}

function wantsDownload() {
  try { return Boolean(sessionStorage.getItem("zvro-download")); } catch { return false; }
}

function takeDownload() {
  try {
    const wanted = sessionStorage.getItem("zvro-download");
    sessionStorage.removeItem("zvro-download");
    return wanted || "";
  } catch { return ""; }
}

/** Says that an order was paid from the balance, after the cart sends the customer here. */
function takePaid() {
  if (!new URLSearchParams(location.search).has("paid")) return;
  history.replaceState(null, "", location.pathname + location.hash);
  document.querySelector("#account-paid").textContent = "Paid from your balance. Your new order is first in the list.";
}

/** Reads and clears the result that a trip to Discord leaves in the address. */
function takeLinkResult() {
  const result = LINK_RESULTS[new URLSearchParams(location.search).get("link")] || "";
  if (result) history.replaceState(null, "", location.pathname + location.hash);
  return result;
}

async function load(message = "") {
  notice.textContent = message;
  card.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/auth/me", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`Account request failed: ${response.status}`);
    const { user, emailSignIn } = await response.json();
    if (user) {
      const download = takeDownload();
      if (download) {
        // The answer is a file, so this page stays open.
        location.assign(`/api/download/${encodeURIComponent(download)}`);
        notice.textContent = "Your download is starting. You can also get it from your orders below.";
      }
      // The cart asked for this sign-in, so carry on there.
      if (takeReturnToCart() && !download) { location.replace("/cart"); return; }
      showUser(user, emailSignIn);
      const balance = document.querySelector("#balance");
      const orders = document.querySelector("#account-orders");
      await Promise.all([showBalance(balance), showOrders(orders)]);
      // Both were hidden when the browser looked for the part of the page that the link points at.
      [balance, orders].find((section) => `#${section.id}` === location.hash)?.scrollIntoView();
    } else if (emailSignIn) {
      lede.textContent = wantsDownload() ? "Sign in to get your download." : "Sign in to see your orders, keys and downloads.";
      card.replaceChildren(...signInPanel(() => void load()));
    } else {
      lede.textContent = wantsDownload() ? "Sign in to get your download." : "Sign in to see your account.";
      showNotice("You’re signed out", `${STORE_NAME} uses your Discord account, so there’s no separate password.`,
        link("/api/auth/discord/start", "button", "Sign in with Discord"));
    }
  } catch {
    lede.textContent = "Something went wrong.";
    const retry = node("button", "button", "Try again");
    retry.type = "button";
    retry.addEventListener("click", () => {
      retry.disabled = true;
      retry.textContent = "Trying again…";
      void load();
    });
    showNotice("Your account couldn’t be loaded", "Check your connection and try again. If it keeps happening, let us know in Discord.",
      retry, link("/status", "button secondary", "Check service status"));
  } finally {
    card.removeAttribute("aria-busy");
  }
}

logout.addEventListener("click", async () => {
  logout.disabled = true;
  logout.textContent = "Signing out…";
  logoutError.textContent = "";
  try {
    const response = await fetch("/api/auth/logout", { method: "POST" });
    if (!response.ok) throw new Error(`Sign out failed: ${response.status}`);
    location.assign("/");
  } catch {
    logout.disabled = false;
    logout.textContent = "Sign out";
    logoutError.textContent = "Signing out didn’t work, so you may still be signed in. Please try again.";
  }
});

takePaid();
void load(keepDownload() || takeLinkResult());
