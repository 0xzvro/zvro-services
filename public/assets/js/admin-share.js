import { heroArt } from "./builtin-art.js";
import { pictureAddress } from "./site-content.js";

// Keeps the picture people see under a shared link the same as the home page. It is drawn here, in the
// owner's browser, from the saved top section and header, whenever one of those no longer matches it.

const WIDTH = 1200; const HEIGHT = 630; const EDGE = 64; const COPY = 580;
const LAYOUT = 1; // Raise this when the drawing below changes, so the picture is drawn again.
const logoArt = new URL("../img/zv-mark.svg", import.meta.url).href;
const token = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();

/** SVG files get a size first, because Firefox can't draw them without one. */
async function openPicture(url, width, height) {
  const response = await fetch(url); if (!response.ok) throw new Error("A picture could not be loaded.");
  let blob = await response.blob();
  if (blob.type.startsWith("image/svg")) blob = new Blob([(await blob.text()).replace("<svg ", `<svg width="${width}" height="${height}" `)], { type: "image/svg+xml" });
  const image = new Image(); image.src = URL.createObjectURL(blob);
  try { await image.decode(); return image; } finally { URL.revokeObjectURL(image.src); }
}

/** The text in lines no wider than max. A word that is too long on its own keeps its own line. */
function wrap(context, text, max) {
  const lines = [""];
  for (const word of text.split(" ")) {
    const longer = lines.at(-1) ? `${lines.at(-1)} ${word}` : word;
    if (lines.at(-1) && context.measureText(longer).width > max) lines.push(word); else lines[lines.length - 1] = longer;
  }
  return lines;
}

async function draw(hero, header) {
  const canvas = Object.assign(document.createElement("canvas"), { width: WIDTH, height: HEIGHT });
  const context = canvas.getContext("2d"); const font = token("--font-sans"); const bold = token("--weight-bold");
  await Promise.all([document.fonts.load(`${bold} 80px Geist`, hero.title + header.name), document.fonts.load("400 25px Geist", hero.lede)]);
  context.imageSmoothingQuality = "high"; context.textBaseline = "alphabetic";
  context.fillStyle = token("--color-bg"); context.fillRect(0, 0, WIDTH, HEIGHT);

  /* Picture, on the right like on the home page */
  if (hero.imageUrl) {
    const image = await openPicture(hero.imageUrl);
    const scale = Math.min(480 / image.naturalWidth, (HEIGHT - 2 * EDGE) / image.naturalHeight);
    const [width, height] = [image.naturalWidth * scale, image.naturalHeight * scale]; const x = WIDTH - EDGE - 240 - width / 2; const y = (HEIGHT - height) / 2;
    context.save(); context.beginPath(); context.roundRect(x, y, width, height, 24); context.clip(); context.drawImage(image, x, y, width, height); context.restore();
  } else context.drawImage(await openPicture(heroArt, 780, 552), 480, 50, 780, 552);

  /* Logo and name */
  const logo = header.logo ? await openPicture(pictureAddress(header.logo)) : await openPicture(logoArt, 180, 203);
  const logoWidth = Math.min(170, 44 * logo.naturalWidth / logo.naturalHeight); const logoHeight = logoWidth * logo.naturalHeight / logo.naturalWidth;
  context.drawImage(logo, EDGE, 78 - logoHeight / 2, logoWidth, logoHeight);
  context.fillStyle = token("--color-text"); context.font = `${bold} 28px ${font}`; context.fillText(header.name, EDGE + logoWidth + 16, 88);

  /* Button, paragraph and headline, from the bottom up */
  let bottom = HEIGHT - EDGE;
  context.font = `${bold} 22px ${font}`;
  const buttonWidth = context.measureText(hero.buttonLabel).width + 56;
  context.fillStyle = token("--color-accent-soft"); context.beginPath(); context.roundRect(EDGE, bottom - 56, buttonWidth, 56, 28); context.fill();
  context.fillStyle = token("--color-accent-ink"); context.fillText(hero.buttonLabel, EDGE + 28, bottom - 20);
  bottom -= 56 + 30;
  if (hero.lede) {
    context.font = `400 25px ${font}`; context.fillStyle = token("--color-text-soft");
    const lines = wrap(context, hero.lede, 500); const shown = lines.slice(0, 3);
    if (lines.length > 3) shown[2] = `${shown[2].replace(/[\s.,;:]+$/, "")}…`;
    shown.forEach((text, index) => context.fillText(text, EDGE, bottom - 8 - (shown.length - 1 - index) * 35));
    bottom -= shown.length * 35 + 20;
  }
  context.fillStyle = token("--color-text");
  let size = 104; let lines;
  do {
    size -= 4; context.font = `${bold} ${size}px ${font}`; context.letterSpacing = `${-.045 * size}px`; lines = wrap(context, hero.title, COPY);
  } while (size > 32 && (lines.length * size > bottom - 140 || lines.some((text) => context.measureText(text).width > COPY)));
  lines.forEach((text, index) => context.fillText(text, EDGE, bottom - size * .2 - (lines.length - 1 - index) * size));

  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, "image/jpeg", .9); });
  return new File([blob], "home-page.jpg", { type: "image/jpeg" });
}

/** current is the stored picture, { key, made }. made says what it was drawn from. onChange gets the new one. */
export function createShareCard({ request, post, onChange }) {
  let hero; let header; let current; let running = false;

  const recipe = async () => {
    const parts = JSON.stringify([LAYOUT, hero.title, hero.lede, hero.buttonLabel, hero.imageUrl || heroArt, header.name, header.logo?.key || logoArt]);
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(parts));
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
  };
  /** Runs after everything else has loaded or saved. Does nothing while the picture still matches. */
  async function sync() {
    if (running || !hero || !header) return;
    running = true;
    try {
      // Something can be saved again while a picture is being made, so look once more after each one.
      for (let made = await recipe(); made !== current?.made; made = await recipe()) {
        const data = new FormData(); data.append("preview", await draw(hero, header));
        const { imageKey } = await request("/api/admin/upload", { method: "POST", body: data });
        ({ card: current } = await post("/api/admin/share-card", { card: { key: imageKey, made } }));
        onChange(current);
      }
    } catch (error) {
      // The change itself is saved, and opening the Dev page tries this again.
      console.error("The picture for shared links was not updated:", error);
    } finally { running = false; }
  }
  return {
    setHero(value) { hero = value; void sync(); },
    setHeader(value, card = current) { header = value; current = card; void sync(); },
  };
}
