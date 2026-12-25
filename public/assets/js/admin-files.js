// Sends a product's download file to the store in parts, because Cloudflare limits the size of one request.
import { fileSize } from "./file-size.js";

export const MAX_FILE_BYTES = 2 * 1024 * 1024 * 1024;
const TRIES = 4;
const API = "/api/admin/files";

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** XMLHttpRequest, because fetch can't report how much of a request has been sent. */
function send(method, url, body, signal, onProgress = () => {}) {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest();
    const fail = (message, retry) => reject(Object.assign(new Error(message), { retry }));
    const stop = () => request.abort();
    request.open(method, url);
    request.responseType = "json";
    request.timeout = 10 * 60 * 1000;
    if (typeof body === "string") request.setRequestHeader("content-type", "application/json");
    request.upload.addEventListener("progress", (event) => onProgress(event.loaded));
    request.addEventListener("load", () => {
      signal.removeEventListener("abort", stop);
      if (request.status >= 200 && request.status < 300 && request.response) resolve(request.response);
      else if (request.status === 401) fail("Your sign-in ended during the upload. Sign in again, then choose the file again.");
      else fail(request.response?.error || `The store answered with an error (${request.status}).`, request.status >= 500 || request.status === 429);
    });
    request.addEventListener("error", () => fail("The connection was lost. Check it and choose the file again.", true));
    request.addEventListener("timeout", () => fail("The connection is too slow to send this file.", true));
    request.addEventListener("abort", () => fail("Upload cancelled."));
    if (signal.aborted) { fail("Upload cancelled."); return; }
    signal.addEventListener("abort", stop, { once: true });
    request.send(body);
  });
}

/** Uploads the file and makes it the product's download. onProgress gets the bytes sent so far. */
export async function uploadFile(productId, file, { signal, onProgress }) {
  if (!file.size) throw new Error("That file is empty.");
  if (file.size > MAX_FILE_BYTES) throw new Error(`That file is ${fileSize(file.size)}. The largest a file can be is 2 GB.`);
  const about = { productId, name: file.name, size: file.size };
  const { key, uploadId, partBytes } = await send("POST", API, JSON.stringify({ action: "start", ...about }), signal);
  try {
    const parts = [];
    for (let start = 0; start < file.size; start += partBytes) {
      const url = `${API}?${new URLSearchParams({ key, uploadId, part: parts.length + 1 })}`;
      for (let attempt = 1; ; attempt += 1) {
        try {
          parts.push(await send("PUT", url, file.slice(start, start + partBytes), signal, (sent) => onProgress(Math.min(file.size, start + sent))));
          break;
        } catch (problem) {
          if (!problem.retry || attempt === TRIES || signal.aborted) throw problem;
          await pause(1000 * 2 ** attempt);
        }
      }
    }
    onProgress(file.size);
    return await send("POST", API, JSON.stringify({ action: "finish", ...about, key, uploadId, parts }), signal);
  } catch (problem) {
    fetch(API, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "cancel", key, uploadId }) }).catch(() => {});
    throw problem;
  }
}
