import crypto from "node:crypto";
import { getServerEnv } from "@/lib/env";

function getAesKeyBuffer(): Buffer {
  const { tokenEncryptionKey } = getServerEnv();
  if (!tokenEncryptionKey) {
    throw new Error("TOKEN_ENCRYPTION_KEY is not configured on the server.");
  }

  // Support 64-char hex or base64 32-byte keys, or derive 32 bytes deterministically with SHA-256 if arbitrary passphrase
  if (/^[0-9a-fA-F]{64}$/.test(tokenEncryptionKey)) {
    return Buffer.from(tokenEncryptionKey, "hex");
  }

  const base64Buf = Buffer.from(tokenEncryptionKey, "base64");
  if (base64Buf.length === 32) {
    return base64Buf;
  }

  return crypto.createHash("sha256").update(tokenEncryptionKey, "utf8").digest();
}

export function encryptSecret(plaintext: string): string {
  const key = getAesKeyBuffer();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return `${iv.toString("base64")}.${authTag.toString("base64")}.${encrypted.toString("base64")}`;
}

export function decryptSecret(payload: string): string {
  const parts = payload.split(".");
  if (parts.length !== 3) {
    throw new Error("Invalid encrypted token payload format.");
  }
  const [ivB64, tagB64, dataB64] = parts;
  const key = getAesKeyBuffer();
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    key,
    Buffer.from(ivB64, "base64")
  );
  decipher.setAuthTag(Buffer.from(tagB64, "base64"));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataB64, "base64")),
    decipher.final(),
  ]);
  return decrypted.toString("utf8");
}

export function computeEventSyncHash(input: {
  title: string;
  description?: string | null;
  location?: string | null;
  start_at: string;
  end_at: string;
  is_all_day: boolean;
  status: string;
  recurrence_rule?: string | null;
  reminder_minutes?: number[];
}): string {
  const normalized = JSON.stringify({
    title: input.title.trim(),
    description: (input.description ?? "").trim(),
    location: (input.location ?? "").trim(),
    start_at: new Date(input.start_at).toISOString(),
    end_at: new Date(input.end_at).toISOString(),
    is_all_day: Boolean(input.is_all_day),
    status: input.status,
    recurrence_rule: input.recurrence_rule ?? null,
    reminder_minutes: [...(input.reminder_minutes ?? [])].sort((a, b) => a - b),
  });
  return crypto.createHash("sha256").update(normalized).digest("hex");
}
