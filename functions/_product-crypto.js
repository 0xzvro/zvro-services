import { xchacha20poly1305 } from "@noble/ciphers/chacha.js";

/**
 * Encrypts a product file for the Zvro Loader.
 *
 * Output format: [1 byte version][24 bytes nonce][16 bytes MAC][ciphertext]
 *
 * The nonce is generated from the platform CSPRNG. The Poly1305 MAC is verified
 * by the loader during decryption, rejecting any corrupted or tampered files.
 *
 * Compatible with monocypher's crypto_aead_lock / crypto_aead_unlock (both
 * implement standard XChaCha20-Poly1305).
 */
export function encryptProduct(plainBytes, keyHex, version) {
  if (version < 1 || version > 76) throw new Error("Key version must be 1-76");
  const key = hexToBytes(keyHex);
  if (key.length !== 32) throw new Error("Key must be 32 bytes (64 hex characters)");

  const nonce = new Uint8Array(24);
  crypto.getRandomValues(nonce);

  const cipher = xchacha20poly1305(key, nonce);
  const sealed = cipher.encrypt(plainBytes); // ciphertext || 16-byte tag

  // Split the tag out so the file matches the loader's expected format.
  const ciphertext = sealed.subarray(0, sealed.length - 16);
  const mac = sealed.subarray(sealed.length - 16);

  const out = new Uint8Array(1 + 24 + 16 + ciphertext.length);
  out[0] = version;
  out.set(nonce, 1);
  out.set(mac, 1 + 24);
  out.set(ciphertext, 1 + 24 + 16);
  return out;
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  return bytes;
}
