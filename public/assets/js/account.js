const card = document.querySelector("#account-card");
async function load() {
  try {
    const response = await fetch("/api/auth/me", { headers: { accept: "application/json" } });
    const data = await response.json();
    if (!response.ok || !data.user) { location.assign("/api/auth/discord/start"); return; }
    const user = data.user;
    card.replaceChildren();
    const person = document.createElement("div"); person.className = "account-person";
    const avatar = document.createElement("img"); avatar.alt = ""; avatar.src = user.avatar || "/assets/img/zv-logo.png";
    const name = document.createElement("div"); const strong = document.createElement("strong"); strong.textContent = user.username;
    const detail = document.createElement("small"); detail.textContent = user.isAdmin ? "Store administrator" : "Discord account"; name.append(strong, detail); person.append(avatar, name); card.append(person);
    if (user.isAdmin) { const link = document.createElement("a"); link.className = "page-button"; link.href = "/admin/"; link.textContent = "Open dev page"; link.style.marginTop = "20px"; card.append(link); }
  } catch { card.textContent = "Your account details could not be loaded."; }
}
document.querySelector("#account-logout").addEventListener("click", async () => { await fetch("/api/auth/logout", { method: "POST" }); location.assign("/"); });
void load();
