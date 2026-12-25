import { showOrders } from "./orders.js";
import { signInPanel } from "./sign-in.js";

const card = document.querySelector("#account-card");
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

function showUser(user) {
  lede.textContent = `You’re signed in with ${user.email ? "email" : "Discord"}.`;
  const copy = node("div");
  copy.append(node("h2", "", user.username), node("p", "", user.isAdmin ? "Store administrator" : user.email ? "Email account" : "Discord account"));
  const person = node("div", "account-person");
  person.append(avatarFor(user), copy);
  const facts = node("dl", "account-facts");
  facts.append(fact("Sign-in method", user.email ? "Code by email" : "Discord"), user.email ? fact("Email", user.email) : fact("Discord ID", user.id, "is-mono"));
  const actions = node("div", "service-actions");
  if (user.isAdmin) actions.append(link("/admin/", "button", "Open Dev page"));
  actions.append(link("/#products", user.isAdmin ? "button secondary" : "button", "Browse products"));
  card.replaceChildren(person, facts, actions);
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

async function load() {
  card.setAttribute("aria-busy", "true");
  try {
    const response = await fetch("/api/auth/me", { headers: { accept: "application/json" } });
    if (!response.ok) throw new Error(`Account request failed: ${response.status}`);
    const { user, emailSignIn } = await response.json();
    if (user) {
      // The cart asked for this sign-in, so carry on there.
      if (takeReturnToCart()) { location.replace("/cart.html"); return; }
      showUser(user);
      void showOrders(document.querySelector("#account-orders"));
    } else if (emailSignIn) {
      lede.textContent = "Sign in to see your orders, keys and downloads.";
      card.replaceChildren(...signInPanel(() => void load()));
    } else {
      lede.textContent = "Sign in to see your account.";
      showNotice("You’re signed out", "Zvro Services uses your Discord account, so there’s no separate password.",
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
      retry, link("/status.html", "button secondary", "Check service status"));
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

void load();
