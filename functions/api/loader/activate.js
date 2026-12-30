import { keygenReady, linkDevice } from "../../_keygen.js";
import { readLoaderRequest } from "../../_loader.js";
import { error, json } from "../../_shared.js";

/**
 * { key, device, name } links the key to this PC and says which Keygen product it is for. The app then
 * checks the key with Keygen itself. It is done here because it takes the KEYGEN_TOKEN secret, which
 * can never be in the app. Asking again for the same PC changes nothing.
 */
export async function onRequestPost({ request, env }) {
  const found = await readLoaderRequest(request, env);
  if (found.response) return found.response;
  if (!keygenReady(env)) return error("Keys can’t be checked right now. Try again later.", 503);
  const result = await linkDevice(env, found.licenseId, found.device, found.name);
  if (result === "taken") return error("This key is already linked to a different PC. Delete its device in Keygen to move it, then try again.", 409);
  if (result === "plan") return error("Your Keygen plan is out of device slots. Remove old devices in Keygen, then try again.", 409);
  if (String(result).startsWith("failed")) return error(`The key could not be linked to this PC right now (${String(result).replace(/^failed:?/, "") || "unknown"}). Try again in a minute.`, 503);
  if (result !== "ok") return error("The key could not be linked to this PC right now. Try again in a minute.", 503);
  return json({ product: found.keygenProduct });
}
