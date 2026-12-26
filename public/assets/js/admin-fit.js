// Fits an uploaded tab icon or logo to where it is shown. Empty edges are cut off so it fills its space,
// and a picture that would disappear against what is behind it gets a tile in a color it stands out on.

const LOOK = 480; // The size a picture is examined at. It is drawn from the full file.
const LIGHT = [255, 255, 255]; const DARK = [10, 10, 10];
// behind: every color the picture has to be readable on. Browser tabs can be light or dark.
export const ICON = { width: 128, height: 128, square: true, behind: [LIGHT, [43, 42, 51]] };
export const LOGO = { width: 480, height: 120, square: false, behind: [DARK] };

const light = (value) => { const part = value / 255; return part <= .04045 ? part / 12.92 : ((part + .055) / 1.055) ** 2.4; };
const luminance = ([red, green, blue]) => .2126 * light(red) + .7152 * light(green) + .0722 * light(blue);
const contrast = (one, two) => (Math.max(one, two) + .05) / (Math.min(one, two) + .05);
const distance = (one, two) => Math.max(...one.map((value, index) => Math.abs(value - two[index])));
const css = (color) => `rgb(${color.join(" ")})`;

/** Finds what is on the picture: { box, backdrop, colors }. backdrop is its plain color, null when clear, and box is null for a photo. */
function examine(source) {
  const scale = Math.min(1, LOOK / Math.max(source.width, source.height));
  const width = Math.max(1, Math.round(source.width * scale)); const height = Math.max(1, Math.round(source.height * scale));
  const canvas = Object.assign(document.createElement("canvas"), { width, height });
  const context = canvas.getContext("2d", { willReadFrequently: true }); context.drawImage(source, 0, 0, width, height);
  const { data } = context.getImageData(0, 0, width, height);
  const pixel = (x, y) => { const at = 4 * (y * width + x); return [...data.subarray(at, at + 4)]; };
  const corners = [pixel(0, 0), pixel(width - 1, 0), pixel(0, height - 1), pixel(width - 1, height - 1)];
  const clear = corners.every((corner) => corner[3] < 16);
  if (!clear && corners.some((corner) => distance(corner, corners[0]) > 24)) return { box: null, backdrop: null, colors: [] };
  const backdrop = clear ? null : corners[0].slice(0, 3);

  let [left, top, right, bottom] = [width, height, -1, -1]; const colors = [];
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const color = pixel(x, y);
      if (color[3] < 32 || (backdrop && distance(color.slice(0, 3), backdrop) < 40)) continue;
      left = Math.min(left, x); right = Math.max(right, x); top = Math.min(top, y); bottom = Math.max(bottom, y);
      if (color[3] > 200) colors.push(luminance(color));
    }
  }
  if (right < 0) return { box: null, backdrop, colors };
  return { box: { x: left / scale, y: top / scale, width: (right - left + 1) / scale, height: (bottom - top + 1) / scale }, backdrop, colors };
}

/** How much of the picture can be told apart from a color, from 0 to 1. */
const visible = (colors, behind) => (colors.length ? colors.filter((color) => contrast(color, luminance(behind)) >= 1.7).length / colors.length : 1);

/** The picture as { file, width, height }, ready to upload. */
export async function fitPicture(file, { width, height, square, behind }) {
  const source = await createImageBitmap(file).catch(() => { throw new Error("That picture could not be read. Save it as a PNG and try again."); });
  let { box, backdrop, colors } = examine(source);
  let tile = backdrop;
  if (!tile && box && behind.some((color) => visible(colors, color) < .85)) tile = visible(colors, LIGHT) > visible(colors, DARK) ? LIGHT : DARK;
  const photo = !box;
  if (photo && square) {
    const side = Math.min(source.width, source.height);
    box = { x: (source.width - side) / 2, y: (source.height - side) / 2, width: side, height: side };
  } else if (photo) box = { x: 0, y: 0, width: source.width, height: source.height };

  // A tile needs some room around the picture. Everything else goes right up to the edge.
  const room = tile && !photo ? .1 * (square ? width : height) : 0;
  const scale = Math.min((width - 2 * room) / box.width, (height - 2 * room) / box.height);
  const [drawnWidth, drawnHeight] = [box.width * scale, box.height * scale];
  const canvas = Object.assign(document.createElement("canvas"), { width: square ? width : Math.max(1, Math.round(drawnWidth + 2 * room)), height: square ? height : Math.max(1, Math.round(drawnHeight + 2 * room)) });
  const context = canvas.getContext("2d"); context.imageSmoothingQuality = "high";
  if (tile || photo) { context.beginPath(); context.roundRect(0, 0, canvas.width, canvas.height, .18 * canvas.height); context.clip(); }
  if (tile) { context.fillStyle = css(tile); context.fillRect(0, 0, canvas.width, canvas.height); }
  context.drawImage(source, box.x, box.y, box.width, box.height, (canvas.width - drawnWidth) / 2, (canvas.height - drawnHeight) / 2, drawnWidth, drawnHeight);
  source.close();
  const blob = await new Promise((resolve) => { canvas.toBlob(resolve, "image/png"); });
  return { file: new File([blob], "picture.png", { type: "image/png" }), width: canvas.width, height: canvas.height };
}
