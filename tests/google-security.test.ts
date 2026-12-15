import { afterEach, describe, expect, it, vi } from "vitest";
import { computeEventSyncHash, decryptSecret, encryptSecret } from "@/lib/security/crypto";
import { checkRateLimit } from "@/lib/security/rate-limit";
import {
  diaryCreateSchema,
  habitCreateSchema,
  taskCreateSchema,
} from "@/lib/validation/schemas";

describe("Modules 4, 11, 12: Security, Token Encryption, Sync Deduplication & Validation", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("Test 10: encrypts and decrypts Google OAuth tokens with AES-256-GCM", () => {
    vi.stubEnv("TOKEN_ENCRYPTION_KEY", "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef");

    const secret = "ya29.test_refresh_token_secret_payload";
    const encrypted = encryptSecret(secret);
    expect(encrypted).not.toContain(secret);
    expect(encrypted.split(".")).toHaveLength(3);
    expect(decryptSecret(encrypted)).toBe(secret);
  });

  it("Test 12: computes deterministic sync hashes to prevent duplicate updates & sync loops", () => {
    const hashA = computeEventSyncHash({
      title: "  Client Review  ",
      description: "Weekly sync",
      location: "Kochi",
      start_at: "2026-12-18T10:00:00+05:30",
      end_at: "2026-12-18T11:00:00+05:30",
      is_all_day: false,
      status: "confirmed",
      reminder_minutes: [30, 60],
    });

    const hashB = computeEventSyncHash({
      title: "Client Review",
      description: "Weekly sync",
      location: "Kochi",
      start_at: "2026-12-18T04:30:00.000Z", // equivalent UTC instant
      end_at: "2026-12-18T05:30:00.000Z",
      is_all_day: false,
      status: "confirmed",
      reminder_minutes: [60, 30], // different order
    });

    expect(hashA).toBe(hashB);
  });

  it("enforces sliding-window rate limits per user/route", () => {
    const key = `test-rl-${Date.now()}`;
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(true);
    expect(checkRateLimit(key, 2, 60_000).allowed).toBe(false);
  });

  it("Test 9: validates diary, task, and habit persistence payloads strictly", () => {
    expect(
      diaryCreateSchema.safeParse({
        content: "ഇന്ന് വളരെ നല്ലൊരു ദിവസമായിരുന്നു.",
        category: "Personal",
        entry_date: "2026-12-14",
      }).success
    ).toBe(true);

    expect(
      diaryCreateSchema.safeParse({
        content: "",
        category: "InvalidCat",
      }).success
    ).toBe(false);

    expect(
      taskCreateSchema.safeParse({
        title: "നാളെ സപ്ലയറെ വിളിക്കണം",
        category: "Business",
        due_date: "2026-12-15",
        recurrence: "weekly",
      }).success
    ).toBe(true);

    expect(
      habitCreateSchema.safeParse({
        title: "Reading",
        frequency: "daily",
        recurrence_type: "every_day",
      }).success
    ).toBe(true);
  });
});
