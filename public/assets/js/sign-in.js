// Sign-in on the account page: Discord or a code sent by email, and adding an email to a Discord account.
import { button, el, link } from "./cart-view.js";

async function post(path, body) {
  let response;
  try {
    response = await fetch(path, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
  } catch {
    throw new Error("Nothing was sent. Check your connection and try again.");
  }
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(result.error || "Something went wrong. Please try again."), { ended: result.ended });
  return result;
}

/** A form with one field, one button and an error line. submit(value) may throw an Error to show. */
function oneFieldForm({ label, hint, input, action, busy, submit }) {
  Object.assign(input, { id: `sign-in-${input.name}`, className: "input", required: true });
  const name = el("label", "", label);
  name.htmlFor = input.id;
  const problem = el("p", "service-error");
  problem.id = `${input.id}-error`;
  problem.setAttribute("role", "alert");
  const send = el("button", "button", action);
  const form = el("form", "sign-in-form", name, input, problem, send);
  // The message below the field replaces the browser's own pop-up.
  form.noValidate = true;
  input.setAttribute("aria-describedby", problem.id);
  if (hint) {
    hint.id = `${input.id}-hint`;
    input.before(hint);
    input.setAttribute("aria-describedby", `${hint.id} ${problem.id}`);
  }
  const fail = (text) => {
    problem.textContent = text;
    if (text) { input.setAttribute("aria-invalid", "true"); input.focus(); } else input.removeAttribute("aria-invalid");
  };
  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    if (send.disabled) return;
    send.disabled = true;
    send.textContent = busy;
    fail("");
    try { await submit(input.value.trim()); } catch (cause) { fail(cause.message); }
    send.disabled = false;
    send.textContent = action;
  });
  return { form, fail };
}

/**
 * The two steps: ask for the address, then for the code. onDone gets the server's answer once the
 * code is accepted. With link, the address is added to the Discord account that is signed in.
 */
export function emailSteps({ link: linking = false, onDone }) {
  const action = linking ? "Add email" : "Sign in";
  const busy = linking ? "Adding…" : "Signing in…";
  const step = el("div", "sign-in-step");

  function askEmail(value = "", message = "") {
    const input = Object.assign(el("input"), { name: "email", type: "email", autocomplete: "email", maxLength: 254, value, placeholder: "name@example.com" });
    input.setAttribute("autocapitalize", "none");
    input.spellcheck = false;
    const { form, fail } = oneFieldForm({
      label: "Email address", input, action: "Email me a code", busy: "Sending…",
      async submit(email) {
        if (!input.checkValidity()) throw new Error("Enter a full email address, such as name@example.com.");
        const sent = await post("/api/auth/email/start", { email });
        askCode(sent.email, sent.waitSeconds);
      },
    });
    step.replaceChildren(form);
    if (message) fail(message); else if (value) input.focus();
  }

  function askCode(email, waitSeconds) {
    const input = Object.assign(el("input"), { name: "code", type: "text", inputMode: "numeric", autocomplete: "one-time-code", maxLength: 12 });
    const hint = el("p", "sign-in-hint", "We sent 6 digits to ", el("strong", "", email), ". They work for 10 minutes. Check your spam folder too.");
    const { form, fail } = oneFieldForm({
      label: "Code from the email", hint, input, action, busy,
      async submit(code) {
        let result;
        try {
          result = await post("/api/auth/email/verify", { code, link: linking });
        } catch (cause) {
          if (!cause.ended) throw cause;
          clearInterval(timer);
          askEmail(email, cause.message);
          return;
        }
        clearInterval(timer);
        onDone(result);
      },
    });
    form.classList.add("is-code");

    const status = el("p", "sr-only");
    status.setAttribute("role", "status");
    const again = button("sign-in-link", "", async () => {
      again.disabled = true;
      fail("");
      try {
        const sent = await post("/api/auth/email/start", { email });
        input.value = "";
        input.focus();
        status.textContent = "A new code was sent. Only the newest one works.";
        countDown(sent.waitSeconds);
      } catch (cause) {
        fail(cause.message);
        again.disabled = false;
      }
    });
    let timer;
    function countDown(seconds) {
      const until = Date.now() + seconds * 1000;
      const tick = () => {
        const left = Math.ceil((until - Date.now()) / 1000);
        again.disabled = left > 0;
        again.textContent = left > 0 ? `Send a new code in ${left}s` : "Send a new code";
        if (left <= 0) clearInterval(timer);
      };
      clearInterval(timer);
      timer = setInterval(tick, 1000);
      tick();
    }
    const change = button("sign-in-link", "Use another address", () => { clearInterval(timer); askEmail(email); });
    step.replaceChildren(form, el("div", "sign-in-more", again, change), status);
    countDown(waitSeconds);
    input.focus();
  }

  askEmail();
  return step;
}

/** Returns the panel's content. onSignedIn runs once the code is accepted. */
export function signInPanel(onSignedIn) {
  const or = el("p", "sign-in-or", "or");
  return [
    el("h2", "", "Sign in"),
    el("p", "account-notice", "There’s no password. Use Discord, or get a code by email."),
    el("div", "sign-in", link("/api/auth/discord/start", "button", "Sign in with Discord"), or, emailSteps({ onDone: onSignedIn })),
    el("p", "sign-in-note", "Already use Discord here? Sign in with Discord, then add your email on this page. Both will open the same account."),
  ];
}
