// The Zvro Loader program itself, uploaded once on the Dev page. Customers get it with their
// order, from api/download/loader.js, and from the bot's /getloader command.
const KEY = "loader-app";

// Discord refuses a bot's file over 10 MB.
export const MAX_LOADER_BYTES = 9 * 1024 * 1024;

const describe = (object) => object && { name: object.customMetadata?.name || "ZvroLoader.exe", size: object.size, updatedAt: object.uploaded.toISOString() };

export const loaderInfo = async (env) => (env.MEDIA ? describe(await env.MEDIA.head(KEY)) || null : null);

/** Where customers download it, or "" while none is uploaded. */
export const loaderAddress = async (env, site = "") => ((await loaderInfo(env)) ? `${site}/api/download/loader` : "");

export async function readLoaderApp(env) {
  const object = await env.MEDIA?.get(KEY);
  return object ? { ...describe(object), data: await object.arrayBuffer() } : null;
}

export const saveLoaderApp = (env, name, data) => env.MEDIA.put(KEY, data, { httpMetadata: { contentType: "application/octet-stream" }, customMetadata: { name } });

export const removeLoaderApp = (env) => env.MEDIA.delete(KEY);
