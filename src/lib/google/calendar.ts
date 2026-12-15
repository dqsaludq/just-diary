import { OAuth2Client } from "google-auth-library";
import { calendar as googleCalendarApi, type calendar_v3 } from "@googleapis/calendar";
import type { SupabaseClient } from "@supabase/supabase-js";
import { DateTime } from "luxon";
import { getServerEnv } from "@/lib/env";
import { computeEventSyncHash, decryptSecret, encryptSecret } from "@/lib/security/crypto";
import type { CalendarEvent } from "@/types/database";

export const GOOGLE_CALENDAR_SCOPES = [
  "https://www.googleapis.com/auth/calendar.events",
  "https://www.googleapis.com/auth/calendar.readonly",
  "https://www.googleapis.com/auth/userinfo.email",
];

export function isGoogleCalendarConfigured(): boolean {
  const env = getServerEnv();
  return Boolean(env.googleClientId && env.googleClientSecret && env.tokenEncryptionKey);
}

export function createGoogleOAuthClient(): OAuth2Client {
  const env = getServerEnv();
  if (!env.googleClientId || !env.googleClientSecret) {
    throw new Error("Google OAuth client credentials are not configured.");
  }
  return new OAuth2Client(env.googleClientId, env.googleClientSecret, env.googleRedirectUri);
}

interface GoogleIntegrationRow {
  id: string;
  user_id: string;
  google_email: string | null;
  calendar_id: string;
  access_token_encrypted: string;
  refresh_token_encrypted: string | null;
  token_expires_at: string | null;
  sync_token: string | null;
  auto_sync_enabled: boolean;
  last_synced_at: string | null;
}

async function getAuthorizedCalendarClient(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  client: calendar_v3.Calendar;
  integration: GoogleIntegrationRow;
  oauthClient: OAuth2Client;
} | null> {
  const { data: integration } = await supabase
    .from("google_integrations")
    .select("*")
    .eq("user_id", userId)
    .maybeSingle<GoogleIntegrationRow>();

  if (!integration) return null;

  const oauthClient = createGoogleOAuthClient();
  const accessToken = decryptSecret(integration.access_token_encrypted);
  const refreshToken = integration.refresh_token_encrypted
    ? decryptSecret(integration.refresh_token_encrypted)
    : undefined;

  oauthClient.setCredentials({
    access_token: accessToken,
    refresh_token: refreshToken,
    expiry_date: integration.token_expires_at
      ? new Date(integration.token_expires_at).getTime()
      : undefined,
  });

  // Refresh proactively if within 5 minutes of expiry
  const expiresAtMs = integration.token_expires_at
    ? new Date(integration.token_expires_at).getTime()
    : 0;
  if (refreshToken && (!expiresAtMs || expiresAtMs - Date.now() < 5 * 60_000)) {
    const { credentials } = await oauthClient.refreshAccessToken();
    oauthClient.setCredentials(credentials);
    if (credentials.access_token) {
      await supabase
        .from("google_integrations")
        .update({
          access_token_encrypted: encryptSecret(credentials.access_token),
          token_expires_at: credentials.expiry_date
            ? new Date(credentials.expiry_date).toISOString()
            : null,
        })
        .eq("id", integration.id);
    }
  }

  return {
    client: googleCalendarApi({ version: "v3", auth: oauthClient }),
    integration,
    oauthClient,
  };
}

function buildGoogleEventPayload(event: CalendarEvent): calendar_v3.Schema$Event {
  const tz = event.timezone || "Asia/Kolkata";
  const startDt = DateTime.fromISO(event.start_at, { zone: tz });
  const endDt = DateTime.fromISO(event.end_at, { zone: tz });
  const startDateOnly = startDt.isValid ? startDt.toISODate()! : event.start_at.slice(0, 10);
  const rawEndDateOnly = endDt.isValid ? endDt.toISODate()! : event.end_at.slice(0, 10);
  // Google Calendar API requires exclusive end.date for all-day events
  const exclusiveEndDate = DateTime.fromISO(
    rawEndDateOnly >= startDateOnly ? rawEndDateOnly : startDateOnly,
    { zone: tz }
  )
    .plus({ days: 1 })
    .toISODate()!;

  const reminders: calendar_v3.Schema$Event["reminders"] =
    event.reminder_minutes && event.reminder_minutes.length > 0
      ? {
          useDefault: false,
          overrides: event.reminder_minutes.slice(0, 5).map((minutes) => ({
            method: "popup",
            minutes,
          })),
        }
      : { useDefault: true };

  return {
    summary: event.title,
    description: event.description ?? undefined,
    location: event.location ?? undefined,
    status: event.status,
    start: event.is_all_day
      ? { date: startDateOnly }
      : { dateTime: new Date(event.start_at).toISOString(), timeZone: tz },
    end: event.is_all_day
      ? { date: exclusiveEndDate }
      : { dateTime: new Date(event.end_at).toISOString(), timeZone: tz },
    recurrence: event.recurrence_rule ? [`RRULE:${event.recurrence_rule.replace(/^RRULE:/i, "")}`] : undefined,
    reminders,
    extendedProperties: {
      private: {
        sahayiEventId: event.id,
      },
    },
  };
}

export async function pushLocalEventToGoogle(
  supabase: SupabaseClient,
  userId: string,
  event: CalendarEvent
): Promise<{ synced: boolean; googleEventId?: string; reason?: string }> {
  if (!isGoogleCalendarConfigured()) {
    return { synced: false, reason: "Google Calendar integration is not configured on the server." };
  }

  const auth = await getAuthorizedCalendarClient(supabase, userId);
  if (!auth) {
    return { synced: false, reason: "Google Calendar is not connected for this user." };
  }

  const { client, integration } = auth;
  const calId = event.google_calendar_id || integration.calendar_id || "primary";
  const payload = buildGoogleEventPayload(event);

  try {
    let remote: calendar_v3.Schema$Event;

    if (event.google_event_id) {
      const res = await client.events.patch({
        calendarId: calId,
        eventId: event.google_event_id,
        requestBody: payload,
      });
      remote = res.data;
    } else {
      // Duplicate prevention: search Google Calendar by privateExtendedProperty sahayiEventId
      const existingCheck = await client.events.list({
        calendarId: calId,
        privateExtendedProperty: [`sahayiEventId=${event.id}`],
        maxResults: 1,
      });
      const existing = existingCheck.data.items?.[0];
      if (existing?.id) {
        const res = await client.events.patch({
          calendarId: calId,
          eventId: existing.id,
          requestBody: payload,
        });
        remote = res.data;
      } else {
        const res = await client.events.insert({
          calendarId: calId,
          requestBody: payload,
        });
        remote = res.data;
      }
    }

    const syncHash = computeEventSyncHash(event);
    const nowIso = new Date().toISOString();

    await supabase
      .from("calendar_events")
      .update({
        google_event_id: remote.id ?? event.google_event_id,
        google_calendar_id: calId,
        google_etag: remote.etag ?? null,
        google_updated_at: remote.updated ?? nowIso,
        sync_status: "synced",
        sync_hash: syncHash,
        last_synced_at: nowIso,
        last_modified_source: "app",
      })
      .eq("id", event.id)
      .eq("user_id", userId);

    return { synced: true, googleEventId: remote.id ?? undefined };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Google Calendar push error";
    await supabase
      .from("calendar_events")
      .update({ sync_status: "sync_error" })
      .eq("id", event.id)
      .eq("user_id", userId);
    return { synced: false, reason: message };
  }
}

export async function deleteEventFromGoogle(
  supabase: SupabaseClient,
  userId: string,
  event: Pick<CalendarEvent, "google_event_id" | "google_calendar_id">
): Promise<boolean> {
  if (!event.google_event_id || !isGoogleCalendarConfigured()) return false;
  const auth = await getAuthorizedCalendarClient(supabase, userId);
  if (!auth) return false;

  try {
    await auth.client.events.delete({
      calendarId: event.google_calendar_id || auth.integration.calendar_id || "primary",
      eventId: event.google_event_id,
    });
    return true;
  } catch {
    return false;
  }
}

export async function synchronizeGoogleCalendar(
  supabase: SupabaseClient,
  userId: string
): Promise<{
  pulled: number;
  pushed: number;
  deleted: number;
  skipped: number;
  errors: string[];
}> {
  const result = { pulled: 0, pushed: 0, deleted: 0, skipped: 0, errors: [] as string[] };
  if (!isGoogleCalendarConfigured()) {
    result.errors.push("Google Calendar integration is not configured.");
    return result;
  }

  const auth = await getAuthorizedCalendarClient(supabase, userId);
  if (!auth) {
    result.errors.push("Google account is not connected.");
    return result;
  }

  const { client, integration } = auth;
  const calId = integration.calendar_id || "primary";

  // 1. PULL FROM GOOGLE (with incremental syncToken, fallback to 90-day window on 410 Gone)
  let nextSyncToken: string | null = null;
  const remoteEvents: calendar_v3.Schema$Event[] = [];

  try {
    let pageToken: string | undefined;
    let useSyncToken = Boolean(integration.sync_token);

    do {
      try {
        const res = await client.events.list({
          calendarId: calId,
          singleEvents: false,
          showDeleted: true,
          maxResults: 250,
          pageToken,
          ...(useSyncToken && integration.sync_token
            ? { syncToken: integration.sync_token }
            : {
                timeMin: new Date(Date.now() - 30 * 86400_000).toISOString(),
                timeMax: new Date(Date.now() + 180 * 86400_000).toISOString(),
              }),
        });
        if (res.data.items) remoteEvents.push(...res.data.items);
        pageToken = res.data.nextPageToken ?? undefined;
        if (res.data.nextSyncToken) nextSyncToken = res.data.nextSyncToken;
      } catch (err: unknown) {
        const status = (err as { code?: number; status?: number })?.code ?? (err as { status?: number })?.status;
        if (useSyncToken && status === 410) {
          useSyncToken = false;
          pageToken = undefined;
          remoteEvents.length = 0;
          continue;
        }
        throw err;
      }
    } while (pageToken);
  } catch (err) {
    result.errors.push(err instanceof Error ? err.message : "Failed to fetch Google Calendar events.");
  }

  for (const item of remoteEvents) {
    if (!item.id) continue;

    // Locate existing local record either by google_event_id or private sahayiEventId
    const linkedAppId = item.extendedProperties?.private?.sahayiEventId;
    const { data: existing } = await supabase
      .from("calendar_events")
      .select("*")
      .eq("user_id", userId)
      .or(
        linkedAppId
          ? `google_event_id.eq.${item.id},id.eq.${linkedAppId}`
          : `google_event_id.eq.${item.id}`
      )
      .maybeSingle<CalendarEvent>();

    if (item.status === "cancelled") {
      if (existing && existing.status !== "cancelled") {
        await supabase
          .from("calendar_events")
          .update({
            status: "cancelled",
            sync_status: "synced",
            last_synced_at: new Date().toISOString(),
            last_modified_source: "google",
          })
          .eq("id", existing.id);
        result.deleted++;
      } else {
        result.skipped++;
      }
      continue;
    }

    const isAllDay = Boolean(item.start?.date && !item.start?.dateTime);
    const startAt = item.start?.dateTime || (item.start?.date ? `${item.start.date}T00:00:00+05:30` : null);
    let inclusiveEndDate = item.end?.date ?? null;
    if (isAllDay && item.start?.date && item.end?.date && item.end.date > item.start.date) {
      inclusiveEndDate = DateTime.fromISO(item.end.date, { zone: "Asia/Kolkata" })
        .minus({ days: 1 })
        .toISODate();
    }
    const endAt =
      item.end?.dateTime || (inclusiveEndDate ? `${inclusiveEndDate}T23:59:59+05:30` : startAt);
    if (!startAt || !endAt) {
      result.skipped++;
      continue;
    }

    const reminderMinutes =
      item.reminders?.overrides?.map((o) => o.minutes ?? 60).filter((m) => Number.isFinite(m)) ?? [
        60,
      ];
    const rrule = item.recurrence?.find((r) => r.startsWith("RRULE:"))?.replace(/^RRULE:/, "") ?? null;

    const normalizedCandidate = {
      title: item.summary?.trim() || "(Untitled Event)",
      description: item.description ?? null,
      location: item.location ?? null,
      start_at: new Date(startAt).toISOString(),
      end_at: new Date(endAt).toISOString(),
      is_all_day: isAllDay,
      status: (item.status === "tentative" ? "tentative" : "confirmed") as "confirmed" | "tentative",
      recurrence_rule: rrule,
      reminder_minutes: reminderMinutes.length > 0 ? reminderMinutes : [60],
    };

    const incomingHash = computeEventSyncHash(normalizedCandidate);

    if (existing) {
      // Infinite loop safeguard: skip if hash & etag unchanged or app modification is pending push
      if (
        existing.sync_status === "pending_push" ||
        existing.sync_hash === incomingHash ||
        (existing.google_etag && item.etag && existing.google_etag === item.etag)
      ) {
        result.skipped++;
        continue;
      }

      await supabase
        .from("calendar_events")
        .update({
          ...normalizedCandidate,
          google_event_id: item.id,
          google_calendar_id: calId,
          google_etag: item.etag ?? null,
          google_updated_at: item.updated ?? new Date().toISOString(),
          sync_status: "synced",
          sync_hash: incomingHash,
          last_synced_at: new Date().toISOString(),
          last_modified_source: "google",
        })
        .eq("id", existing.id);
      result.pulled++;
    } else {
      await supabase.from("calendar_events").insert({
        user_id: userId,
        ...normalizedCandidate,
        event_type: "meeting",
        timezone: item.start?.timeZone || "Asia/Kolkata",
        source: "google",
        google_event_id: item.id,
        google_calendar_id: calId,
        google_etag: item.etag ?? null,
        google_updated_at: item.updated ?? new Date().toISOString(),
        sync_status: "synced",
        sync_hash: incomingHash,
        last_synced_at: new Date().toISOString(),
        last_modified_source: "google",
      });
      result.pulled++;
    }
  }

  // 2. PUSH PENDING LOCAL EVENTS TO GOOGLE
  const { data: pendingLocal } = await supabase
    .from("calendar_events")
    .select("*")
    .eq("user_id", userId)
    .in("sync_status", ["pending_push", "local_only"])
    .neq("status", "cancelled");

  for (const ev of (pendingLocal ?? []) as CalendarEvent[]) {
    if (!integration.auto_sync_enabled && ev.sync_status === "local_only") {
      continue;
    }
    const pushRes = await pushLocalEventToGoogle(supabase, userId, ev);
    if (pushRes.synced) result.pushed++;
    else if (pushRes.reason) result.errors.push(pushRes.reason);
  }

  // Update sync checkpoint
  await supabase
    .from("google_integrations")
    .update({
      ...(nextSyncToken ? { sync_token: nextSyncToken } : {}),
      last_synced_at: new Date().toISOString(),
      last_sync_status: result.errors.length > 0 ? "partial_error" : "synced",
      last_sync_error: result.errors.length > 0 ? result.errors.join("; ") : null,
    })
    .eq("id", integration.id);

  return result;
}

export async function disconnectGoogleCalendar(
  supabase: SupabaseClient,
  userId: string
): Promise<void> {
  const auth = await getAuthorizedCalendarClient(supabase, userId).catch(() => null);
  if (auth) {
    try {
      const tokenToRevoke = auth.integration.refresh_token_encrypted
        ? decryptSecret(auth.integration.refresh_token_encrypted)
        : decryptSecret(auth.integration.access_token_encrypted);
      await auth.oauthClient.revokeToken(tokenToRevoke);
    } catch {
      // Token may already be revoked by the user in Google Account settings
    }
  }

  await supabase.from("google_integrations").delete().eq("user_id", userId);
}

export async function verifyGoogleCalendarConnection(
  supabase: SupabaseClient,
  userId: string
): Promise<{ ok: boolean; email?: string | null; reason?: string }> {
  if (!isGoogleCalendarConfigured()) {
    return {
      ok: false,
      reason: "Missing GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, or TOKEN_ENCRYPTION_KEY",
    };
  }
  try {
    const auth = await getAuthorizedCalendarClient(supabase, userId);
    if (!auth) {
      return { ok: false, reason: "Google Calendar account not connected yet." };
    }
    await auth.client.calendarList.list({ maxResults: 1 });
    return { ok: true, email: auth.integration.google_email };
  } catch (err) {
    return {
      ok: false,
      reason: err instanceof Error ? err.message : "Google Calendar verification failed.",
    };
  }
}
