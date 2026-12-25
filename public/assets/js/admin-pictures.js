// Makes uploaded pictures small enough for the store before they are saved.
const MAX_SIDE = 2000;
const QUALITY = .86;

/** PNG and JPG pictures from before this existed. Everything saved since is WebP. */
export const isHeavy = (imageKey) => /\.(png|jpg)$/.test(imageKey || "");

/** The picture as a WebP no larger than the store shows it. Returns the same file when that isn't possible. */
export async function compress(file) {
  const picture = await createImageBitmap(file).catch(() => { throw new Error("That picture could not be read. Save it as a PNG and try again."); });
  const scale = Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height));
  if (file.type === "image/webp" && scale === 1) { picture.close(); return file; }
  const canvas = document.createElement("canvas");
  canvas.width = Math.round(picture.width * scale);
  canvas.height = Math.round(picture.height * scale);
  const context = canvas.getContext("2d");
  context.imageSmoothingQuality = "high";
  context.drawImage(picture, 0, 0, canvas.width, canvas.height);
  picture.close();
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, "image/webp", QUALITY); });
  // Safari can't write WebP and answers with a PNG instead.
  if (blob?.type !== "image/webp") return file;
  return new File([blob], file.name.replace(/\.\w+$/, "") + ".webp", { type: "image/webp" });
}

export async function readPicture(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error("A picture could not be loaded. Try again.");
  const blob = await response.blob();
  return new File([blob], url.split("/").pop(), { type: blob.type });
}
