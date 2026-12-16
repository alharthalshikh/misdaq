import { HttpError } from "./supabaseAdmin.ts";

const CODE_ALPHABET = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const encoder = new TextEncoder();
const decoder = new TextDecoder();

export function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
}

export function hexToBytes(hex: string): Uint8Array {
  const clean = hex.trim().replace(/^\\x/, "");
  if (clean.length % 2 !== 0 || !/^[0-9a-fA-F]*$/.test(clean)) {
    throw new HttpError(400, "Invalid hexadecimal byte payload.", "INVALID_HEX");
  }
  const out = new Uint8Array(clean.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

export function hexToPgBytea(hex: string): string {
  return `\\x${hex.toLowerCase()}`;
}

function decodeKeyMaterial(raw: string): Uint8Array {
  const trimmed = raw.trim();
  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return hexToBytes(trimmed);
  }
  const binStr = atob(trimmed);
  const bytes = new Uint8Array(binStr.length);
  for (let i = 0; i < binStr.length; i++) {
    bytes[i] = binStr.charCodeAt(i);
  }
  if (bytes.length < 32) {
    throw new HttpError(
      500,
      "Cryptographic key must be at least 32 bytes (256 bits).",
      "CONFIG_ERROR",
    );
  }
  return bytes;
}

function loadVersionedKeyMap(envName: string): Record<string, Uint8Array> {
  const raw = Deno.env.get(envName);
  if (!raw) {
    throw new HttpError(
      500,
      `Missing required secret environment variable: ${envName}`,
      "CONFIG_ERROR",
    );
  }
  let parsed: Record<string, string>;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new HttpError(
      500,
      `Invalid JSON in secret environment variable: ${envName}`,
      "CONFIG_ERROR",
    );
  }
  const result: Record<string, Uint8Array> = {};
  for (const [ver, secretStr] of Object.entries(parsed)) {
    result[ver] = decodeKeyMaterial(secretStr);
  }
  return result;
}

export function generateOpaqueVerificationCode(prefix = "MSDQ"): string {
  // 26 symbols from unambiguous 32-char alphabet => 130 bits of CSPRNG entropy
  const randomBytes = new Uint8Array(32);
  crypto.getRandomValues(randomBytes);
  let body = "";
  for (let i = 0; i < 26; i++) {
    body += CODE_ALPHABET[randomBytes[i] % CODE_ALPHABET.length];
  }
  return `${prefix}-${body}`;
}

export function normalizeVerificationCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, "");
}

export async function sha256Hex(value: string | Uint8Array): Promise<string> {
  const data = typeof value === "string" ? encoder.encode(value) : value;
  const digest = await crypto.subtle.digest("SHA-256", data);
  return bytesToHex(new Uint8Array(digest));
}

export async function hmacSha256Hex(keyBytes: Uint8Array, message: string): Promise<string> {
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, encoder.encode(message));
  return bytesToHex(new Uint8Array(sig));
}

export function getActiveHmacConfig(): {
  activeVersion: number;
  keys: Record<string, Uint8Array>;
} {
  const activeVersionRaw = Deno.env.get("ACTIVE_HMAC_KEY_VERSION");
  if (!activeVersionRaw || !/^\d+$/.test(activeVersionRaw)) {
    throw new HttpError(500, "Missing or invalid ACTIVE_HMAC_KEY_VERSION.", "CONFIG_ERROR");
  }
  const keys = loadVersionedKeyMap("VERIFICATION_HMAC_KEYS_JSON");
  if (!keys[activeVersionRaw]) {
    throw new HttpError(
      500,
      `Active HMAC key version "${activeVersionRaw}" missing from VERIFICATION_HMAC_KEYS_JSON.`,
      "CONFIG_ERROR",
    );
  }
  return { activeVersion: Number(activeVersionRaw), keys };
}

export async function buildVerificationHmacCandidates(normalizedCode: string): Promise<
  Array<{ version: number; hash_hex: string }>
> {
  const { activeVersion, keys } = getActiveHmacConfig();
  const candidates: Array<{ version: number; hash_hex: string }> = [];

  // Index 0 MUST be activeVersion
  candidates.push({
    version: activeVersion,
    hash_hex: await hmacSha256Hex(keys[String(activeVersion)], normalizedCode),
  });

  const olderVersions = Object.keys(keys)
    .map((v) => Number(v))
    .filter((v) => Number.isInteger(v) && v !== activeVersion)
    .sort((a, b) => b - a);

  for (const ver of olderVersions) {
    candidates.push({
      version: ver,
      hash_hex: await hmacSha256Hex(keys[String(ver)], normalizedCode),
    });
  }

  return candidates;
}

export function getActiveEncConfig(): {
  activeVersion: string;
  keys: Record<string, Uint8Array>;
} {
  const activeVersion = Deno.env.get("ACTIVE_ENC_KEY_VERSION")?.trim();
  if (!activeVersion) {
    throw new HttpError(500, "Missing ACTIVE_ENC_KEY_VERSION.", "CONFIG_ERROR");
  }
  const keys = loadVersionedKeyMap("VERIFICATION_ENC_KEYS_JSON");
  if (!keys[activeVersion]) {
    throw new HttpError(
      500,
      `Active encryption key version "${activeVersion}" missing from VERIFICATION_ENC_KEYS_JSON.`,
      "CONFIG_ERROR",
    );
  }
  return { activeVersion, keys };
}

function buildPrintAad(
  companyId: string,
  batchId: string,
  unitNumber: number,
  encKeyVersion: string,
): Uint8Array {
  return encoder.encode(`bshar:${companyId}:${batchId}:${unitNumber}:${encKeyVersion}`);
}

export async function encryptPrintTokenHex(
  rawToken: string,
  keyBytes: Uint8Array,
  encKeyVersion: string,
  companyId: string,
  batchId: string,
  unitNumber: number,
): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes.slice(0, 32),
    { name: "AES-GCM" },
    false,
    ["encrypt"],
  );
  const cipherBuf = await crypto.subtle.encrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: buildPrintAad(companyId, batchId, unitNumber, encKeyVersion),
    },
    cryptoKey,
    encoder.encode(rawToken),
  );
  const cipherBytes = new Uint8Array(cipherBuf);
  const combined = new Uint8Array(iv.length + cipherBytes.length);
  combined.set(iv, 0);
  combined.set(cipherBytes, iv.length);
  return bytesToHex(combined);
}

export async function decryptPrintTokenHex(
  combinedHex: string,
  keyBytes: Uint8Array,
  encKeyVersion: string,
  companyId: string,
  batchId: string,
  unitNumber: number,
): Promise<string> {
  const combined = hexToBytes(combinedHex);
  if (combined.length < 13) {
    throw new HttpError(500, "Corrupted verification token ciphertext.", "DECRYPT_ERROR");
  }
  const iv = combined.slice(0, 12);
  const cipherBytes = combined.slice(12);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBytes.slice(0, 32),
    { name: "AES-GCM" },
    false,
    ["decrypt"],
  );
  const plainBuf = await crypto.subtle.decrypt(
    {
      name: "AES-GCM",
      iv,
      additionalData: buildPrintAad(companyId, batchId, unitNumber, encKeyVersion),
    },
    cryptoKey,
    cipherBytes,
  );
  return decoder.decode(plainBuf);
}

export function extractClientIp(req: Request): string {
  const xff = req.headers.get("x-forwarded-for");
  if (xff) {
    return xff.split(",")[0].trim();
  }
  return (
    req.headers.get("cf-connecting-ip")?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    "unknown"
  );
}

export function extractCountryCode(req: Request): string | null {
  const raw =
    req.headers.get("cf-ipcountry") ||
    req.headers.get("x-vercel-ip-country") ||
    req.headers.get("x-country-code") ||
    "";
  const cleaned = raw.trim().toUpperCase();
  return /^[A-Z]{2}$/.test(cleaned) && cleaned !== "XX" ? cleaned : null;
}

export async function hashClientIpPgBytea(ip: string): Promise<string> {
  const salt = Deno.env.get("IP_HASH_SALT");
  if (!salt) {
    throw new HttpError(500, "Missing required secret environment variable: IP_HASH_SALT", "CONFIG_ERROR");
  }
  const hex = await sha256Hex(`${salt}:${ip}`);
  return hexToPgBytea(hex);
}

export function sanitizeCsvCell(value: unknown): string {
  let str = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(str)) {
    str = `'${str}`;
  }
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}
