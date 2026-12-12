/**
 * Cifrado de tokens con AES-GCM.
 * Formato almacenado: "<iv_base64>.<ciphertext_base64>"
 */

const enc = new TextEncoder();
const dec = new TextDecoder();

function toB64(buf: ArrayBuffer | Uint8Array): string {
  const bytes = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  let bin = "";
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
  return btoa(bin);
}

function fromB64(s: string): Uint8Array {
  const bin = atob(s);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function importKey(secret: string): Promise<CryptoKey> {
  return crypto.subtle.importKey(
    "raw",
    fromB64(secret),
    { name: "AES-GCM" },
    false,
    ["encrypt", "decrypt"],
  );
}

export async function encryptToken(secret: string, plain: string): Promise<string> {
  const key = await importKey(secret);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const ct = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, enc.encode(plain));
  return toB64(iv) + "." + toB64(ct);
}

export async function decryptToken(secret: string, stored: string): Promise<string> {
  // Compatibilidad con tokens guardados en claro antes del cifrado
  if (!stored.includes(".")) return stored;

  const [ivB64, ctB64] = stored.split(".");
  if (!ivB64 || !ctB64) return stored;

  try {
    const key = await importKey(secret);
    const pt = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv: fromB64(ivB64) },
      key,
      fromB64(ctB64),
    );
    return dec.decode(pt);
  } catch {
    throw new Error("No se pudo descifrar el token. Revisa TOKEN_ENCRYPTION_KEY.");
  }
}
