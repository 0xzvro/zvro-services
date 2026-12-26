import { heroArt } from "./builtin-art.js";

// Editor for the home page's top section. The Dev page shows the section as customers see it,
// and the text is typed straight into it.

// The same text and artwork as the hero in public/index.html. Change both together.
const BUILT_IN = {
  title: "R6, Rust and HWID services.",
  lede: "Pick a category to compare products and prices. If you need a hand choosing, ask us on Discord.",
  buttonLabel: "Browse products",
  imageKey: "", sourceKey: "", imageUrl: "", imageWidth: null, imageHeight: null,
};
// Same rule as functions/index.js.
const isLong = (title) => title.length > 36 || /\S{10,}/.test(title);
// Limits match functions/api/admin/home.js.
const FIELDS = { title: ["Headline", 80], lede: ["Paragraph", 300], buttonLabel: ["Button text", 30] };

export function createHomeEditor({ request, post, remove, show, confirmAction, checkFile, previewUpload, onSaved }) {
  const byId = (id) => document.getElementById(id);
  const panel = byId("home-page"); const picture = byId("home-picture"); const input = byId("home-image");
  const message = byId("home-message"); const save = byId("home-save"); const undo = byId("home-undo");
  const reset = byId("home-reset"); const lineArt = byId("home-line-art");
  const boxes = Object.fromEntries(Object.keys(FIELDS).map((key) => [key, panel.querySelector(`[data-home="${key}"]`)]));
  let saved = null; // null while the built-in section is in use
  let art = BUILT_IN; // the picture on screen, unless a new file is waiting
  let file = null;
  let busy = false;

  const read = (key) => boxes[key].textContent.replace(/\s+/g, " ").trim();
  const current = () => saved || BUILT_IN;
  const isDirty = () => Boolean(file) || art.imageKey !== current().imageKey || Object.keys(FIELDS).some((key) => read(key) !== current()[key]);

  function showPicture(url) {
    if (picture.src.startsWith("blob:")) URL.revokeObjectURL(picture.src);
    picture.classList.toggle("is-custom", Boolean(url));
    picture.src = url || heroArt;
  }
  function update() {
    const dirty = isDirty();
    boxes.title.classList.toggle("is-long", isLong(read("title")));
    save.disabled = busy || !dirty; undo.disabled = busy || !dirty; reset.disabled = busy || !saved;
    lineArt.hidden = !file && !art.imageKey;
    input.disabled = busy;
    for (const box of Object.values(boxes)) box.setAttribute("aria-disabled", String(busy));
  }
  function edited() { update(); show(message, isDirty() ? "Unsaved changes." : ""); }
  function render() {
    for (const key of Object.keys(FIELDS)) boxes[key].textContent = current()[key];
    art = current(); file = null; input.value = ""; showPicture(art.imageUrl); update();
  }

  for (const [key, [label, max]] of Object.entries(FIELDS)) {
    const box = boxes[key];
    box.setAttribute("role", "textbox"); box.setAttribute("aria-label", label);
    // Older browsers don't know plaintext-only. beforeinput below keeps those to plain text too.
    box.contentEditable = "true"; try { box.contentEditable = "plaintext-only"; } catch { /* keeps "true" */ }
    box.addEventListener("beforeinput", (event) => {
      if (busy || /^format|insertParagraph|insertLineBreak/.test(event.inputType)) { event.preventDefault(); return; }
      if (!event.inputType.startsWith("insert") || event.isComposing) return;
      const added = (event.data ?? event.dataTransfer?.getData("text/plain") ?? "").replace(/\s+/g, " ");
      const selected = getSelection().toString().length;
      if (box.textContent.length - selected + added.length > max) {
        event.preventDefault(); show(message, `${label} can be up to ${max} characters.`, true);
      } else if (event.dataTransfer) {
        event.preventDefault(); document.execCommand("insertText", false, added);
      }
    });
    box.addEventListener("input", () => {
      // Deleting everything can leave a stray line break, which would hide the placeholder.
      if (!box.textContent.trim()) box.textContent = "";
      edited();
    });
  }

  input.addEventListener("change", () => {
    const chosen = input.files[0]; if (!chosen) return;
    const problem = checkFile("product", chosen);
    if (problem) { input.value = ""; show(message, problem, true); return; }
    file = chosen;
    // Browsers can't draw a PSD, so its picture appears once it has been saved.
    if (chosen.name.toLowerCase().endsWith(".psd")) { update(); show(message, "Unsaved changes. The PSD shows here after you save."); return; }
    showPicture(URL.createObjectURL(chosen)); edited();
  });
  lineArt.addEventListener("click", () => { file = null; input.value = ""; art = BUILT_IN; showPicture(""); edited(); input.focus(); });
  undo.addEventListener("click", () => { render(); show(message, "Changes undone."); boxes.title.focus(); });

  async function run(label, action, done) {
    busy = true; update(); show(message, label);
    try { saved = (await action()).hero; render(); show(message, done); onSaved(current()); } catch (error) { show(message, error.message, true); } finally { busy = false; update(); }
  }
  /** Stored with the picture so the home page can reserve its space while it loads. */
  async function measure(url) {
    const image = new Image(); image.src = url;
    try { await image.decode(); return { imageWidth: image.naturalWidth, imageHeight: image.naturalHeight }; } catch { return { imageWidth: null, imageHeight: null }; }
  }
  save.addEventListener("click", () => {
    const body = Object.fromEntries(Object.keys(FIELDS).map((key) => [key, read(key)]));
    const blank = ["title", "buttonLabel"].find((key) => !body[key]);
    if (blank) { show(message, `${FIELDS[blank][0]} can’t be empty.`, true); boxes[blank].focus(); return; }
    void run("Saving…", async () => {
      if (file) {
        const uploaded = await previewUpload(file);
        art = { ...uploaded, ...(await measure(uploaded.imageUrl)) };
        // Kept in case the save below fails, so trying again doesn't upload a second copy.
        file = null; input.value = ""; showPicture(art.imageUrl);
      }
      const { imageKey, sourceKey, imageWidth, imageHeight } = art;
      return post("/api/admin/home", { ...body, imageKey, sourceKey, imageWidth, imageHeight });
    }, "Saved. The home page now shows this.");
  });
  reset.addEventListener("click", async () => {
    if (!(await confirmAction("Go back to the original?", "This replaces your text and picture on the home page with the ones it started with.", "Use original"))) return;
    void run("Saving…", () => remove("/api/admin/home", {}), "The home page is back to the original.");
  });
  addEventListener("beforeunload", (event) => { if (isDirty()) event.preventDefault(); });

  // Loads on its own, so a problem here never takes the rest of the Dev page down.
  async function load() {
    try { saved = (await request("/api/admin/home")).hero; render(); panel.querySelector(".home-editor").hidden = false; onSaved(current()); } catch (error) { show(message, error.message, true); }
  }
  return { load };
}
