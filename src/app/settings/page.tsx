"use client";

import React, { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  Bell,
  Calendar,
  CheckCircle2,
  Download,
  LogOut,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
  Smartphone,
  Sparkles,
  XCircle,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import type { LanguageCode, NotificationPreferences, ThemeMode } from "@/types/database";

interface VerifiedCheck {
  ready: boolean;
  detail: string;
  missingEnv: string[];
}

interface AIUsageInfo {
  date: string;
  requestsToday: number;
  quotaHitsToday: number;
  lastError: string | null;
  model: string;
}

function urlBase64ToUint8Array(base64String: string) {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(rawData.length);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export default function SettingsPage() {
  const router = useRouter();
  const {
    user,
    profile,
    notificationPreferences,
    googleIntegration,
    integrations,
    refreshAppState,
    language,
    setLanguage,
    theme,
    setTheme,
    canInstallPWA,
    triggerInstallPWA,
  } = useApp();

  const [prefs, setPrefs] = useState<NotificationPreferences | null>(notificationPreferences);
  const [permissionState, setPermissionState] = useState<string>("unknown");
  const [savingPref, setSavingPref] = useState(false);
  const [verifying, setVerifying] = useState(false);
  const [verifiedChecks, setVerifiedChecks] = useState<Record<string, VerifiedCheck> | null>(null);
  const [aiUsage, setAiUsage] = useState<AIUsageInfo | null>(null);
  const [msg, setMsg] = useState<string | null>(null);

  useEffect(() => {
    setPrefs(notificationPreferences);
  }, [notificationPreferences]);

  useEffect(() => {
    if (typeof window !== "undefined" && "Notification" in window) {
      setPermissionState(Notification.permission);
    } else {
      setPermissionState("unsupported");
    }
  }, []);

  const runLiveVerification = useCallback(async () => {
    setVerifying(true);
    try {
      const res = await fetch("/api/integrations/verify", { method: "POST" });
      if (res.ok) {
        const json = await res.json();
        setVerifiedChecks(json.checks ?? null);
        setAiUsage(json.aiUsage ?? null);
      }
    } finally {
      setVerifying(false);
    }
  }, []);

  useEffect(() => {
    if (user) {
      void runLiveVerification();
    }
  }, [runLiveVerification, user]);

  const handleThemeChange = async (nextTheme: ThemeMode) => {
    setTheme(nextTheme);
    setSavingPref(true);
    setMsg(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ theme: nextTheme }),
      });
      if (res.ok) {
        await refreshAppState();
        setMsg(`Theme switched to ${nextTheme}.`);
      }
    } finally {
      setSavingPref(false);
    }
  };

  const handleLanguageChange = async (nextLang: LanguageCode) => {
    setLanguage(nextLang);
    setSavingPref(true);
    setMsg(null);
    try {
      const res = await fetch("/api/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          primary_language: nextLang,
          speech_language: nextLang === "ml" ? "ml-IN" : "en-IN",
        }),
      });
      if (res.ok) {
        await refreshAppState();
        setMsg(nextLang === "ml" ? "Primary language set to Malayalam." : "Primary language set to English.");
      }
    } finally {
      setSavingPref(false);
    }
  };

  const handleGoogleSyncNow = async () => {
    setMsg(null);
    const res = await fetch("/api/google/sync", { method: "POST" });
    const json = await res.json();
    if (res.ok && json.summary) {
      setMsg(
        `Google Calendar synced (${json.summary.pulled} pulled, ${json.summary.pushed} pushed).`
      );
      await refreshAppState();
      await runLiveVerification();
    } else {
      setMsg(json.error || "Google Calendar sync failed.");
    }
  };

  const handleGoogleDisconnect = async () => {
    await fetch("/api/google/disconnect", { method: "POST" });
    await refreshAppState();
    await runLiveVerification();
    setMsg("Google Calendar disconnected.");
  };

  const handleEnableBrowserPush = async () => {
    setMsg(null);
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setMsg("Web Push notifications are not supported on this browser.");
      return;
    }

    const perm = await Notification.requestPermission();
    setPermissionState(perm);
    if (perm !== "granted") {
      setMsg("Notification permission denied. Allow notifications in browser site settings.");
      return;
    }

    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidPublicKey) {
      setMsg("Permission granted, but NEXT_PUBLIC_VAPID_PUBLIC_KEY is missing on the server.");
      return;
    }

    try {
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(vapidPublicKey),
      });
      const jsonSub = sub.toJSON();
      const res = await fetch("/api/notifications/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: jsonSub.endpoint,
          keys: jsonSub.keys,
        }),
      });
      if (res.ok) {
        setMsg("This device is subscribed for Android/browser push reminders.");
        await runLiveVerification();
      } else {
        const err = await res.json();
        setMsg(err.error || "Could not save push subscription.");
      }
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Failed to subscribe for Web Push.");
    }
  };

  const handleSendTestNotification = async () => {
    setMsg(null);
    const res = await fetch("/api/notifications/test", { method: "POST" });
    const json = await res.json();
    if (res.ok && json.outcome) {
      const o = json.outcome as {
        status: string;
        inAppRecorded: boolean;
        pushAttempted: number;
        pushSucceeded: number;
        errors?: string[];
      };
      setMsg(
        `Reminder test: ${o.status} (In-app saved: ${o.inAppRecorded}, Push delivered: ${o.pushSucceeded}/${o.pushAttempted}${
          o.errors?.length ? ` — ${o.errors.join("; ")}` : ""
        }).`
      );
      await refreshAppState();
    } else {
      setMsg(json.error || "Test reminder failed.");
    }
  };

  const toggleNotificationPref = async (key: keyof NotificationPreferences, value: boolean) => {
    const res = await fetch("/api/notifications/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [key]: value }),
    });
    if (res.ok) {
      const json = await res.json();
      setPrefs(json.preferences);
      await refreshAppState();
    }
  };

  const handleInstallApp = async () => {
    const accepted = await triggerInstallPWA();
    if (!accepted) {
      setMsg(
        "To install Just Diary on Android/Chrome: open browser menu (⋮) and tap 'Install app' or 'Add to Home screen'."
      );
    }
  };

  const handleLogout = async () => {
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-xl font-semibold flex items-center gap-2">
          <Settings className="h-5 w-5 text-teal-700 dark:text-teal-400" />
          Settings
        </h1>
        <p className="text-xs text-[var(--text-muted)]">
          Theme, language, Google Calendar, notifications, Gemini Free Tier status, and account.
        </p>
      </div>

      {msg && (
        <div className="rounded-xl border border-teal-600/30 bg-teal-500/10 p-3 text-xs font-medium">
          {msg}
        </div>
      )}

      {/* 1. Theme & Language */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 text-xs">
          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-muted)] block">Theme</span>
            <select
              disabled={savingPref}
              value={theme}
              onChange={(e) => void handleThemeChange(e.target.value as ThemeMode)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm capitalize"
            >
              <option value="light">Light</option>
              <option value="dark">Dark</option>
              <option value="system">System</option>
            </select>
          </label>

          <label className="space-y-1.5">
            <span className="font-semibold text-[var(--text-muted)] block">Language</span>
            <select
              disabled={savingPref}
              value={language}
              onChange={(e) => void handleLanguageChange(e.target.value as LanguageCode)}
              className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2 text-sm"
            >
              <option value="ml">Malayalam (മലയാളം)</option>
              <option value="en">English</option>
            </select>
          </label>
        </div>

        <p className="text-[11px] text-[var(--text-muted)]">
          Timezone: <strong>{profile?.timezone || "Asia/Kolkata"}</strong> • Date format:{" "}
          <strong>DD/MM/YYYY</strong> • Default meeting reminder: <strong>1 hour before</strong>
        </p>
      </section>

      {/* 2. Verified Live Backend Status */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="font-semibold text-sm flex items-center gap-2">
            <ShieldCheck className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            Live Backend Connection Status
          </div>
          {user && (
            <button
              type="button"
              disabled={verifying}
              onClick={() => void runLiveVerification()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] px-3 py-1 text-xs font-medium hover:bg-[var(--bg-muted)]"
            >
              <RefreshCw className={`h-3 w-3 ${verifying ? "animate-spin" : ""}`} />
              {verifying ? "Testing..." : "Test Connections"}
            </button>
          )}
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-xs">
          <StatusPill
            title="Supabase"
            ready={Boolean(verifiedChecks?.supabase?.ready)}
            configured={Boolean(integrations?.supabase.configured)}
            detail={
              verifiedChecks?.supabase?.detail ||
              (integrations?.supabase.configured
                ? "Click Test Connections to verify"
                : "Missing NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY")
            }
            missingEnv={verifiedChecks?.supabase?.missingEnv}
          />
          <StatusPill
            title="Gemini AI (Free)"
            ready={Boolean(verifiedChecks?.ai?.ready)}
            configured={Boolean(integrations?.ai.configured)}
            detail={
              verifiedChecks?.ai?.detail ||
              (integrations?.ai.configured
                ? "Gemini key set — click Test Connections"
                : "Set GEMINI_API_KEY (Google AI Studio Free Tier)")
            }
            missingEnv={verifiedChecks?.ai?.missingEnv}
          />
          <StatusPill
            title="Google Calendar"
            ready={Boolean(verifiedChecks?.googleCalendar?.ready)}
            configured={Boolean(integrations?.googleCalendar.configured)}
            detail={
              verifiedChecks?.googleCalendar?.detail ||
              (integrations?.googleCalendar.configured
                ? "OAuth configured — connect account below"
                : "Set GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET")
            }
            missingEnv={verifiedChecks?.googleCalendar?.missingEnv}
          />
          <StatusPill
            title="Web Push"
            ready={Boolean(verifiedChecks?.webPush?.ready)}
            configured={Boolean(integrations?.webPush.configured)}
            detail={
              verifiedChecks?.webPush?.detail ||
              (integrations?.webPush.configured
                ? "VAPID configured"
                : "Missing NEXT_PUBLIC_VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY")
            }
            missingEnv={verifiedChecks?.webPush?.missingEnv}
          />
          <StatusPill
            title="Reminder Cron"
            ready={Boolean(verifiedChecks?.cron?.ready)}
            configured={Boolean(integrations?.cron.configured)}
            detail={
              verifiedChecks?.cron?.detail ||
              (integrations?.cron.configured
                ? "CRON_SECRET configured"
                : "Requires CRON_SECRET + SUPABASE_SERVICE_ROLE_KEY")
            }
            missingEnv={verifiedChecks?.cron?.missingEnv}
          />
        </div>

        {aiUsage && (
          <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 text-xs flex flex-wrap items-center justify-between gap-2">
            <span className="flex items-center gap-1.5 font-medium">
              <Sparkles className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              Gemini Model: <code>{aiUsage.model}</code> • Requests today:{" "}
              <strong>{aiUsage.requestsToday}</strong> • Quota hits:{" "}
              <strong>{aiUsage.quotaHitsToday}</strong>
            </span>
            {aiUsage.quotaHitsToday > 0 && (
              <span className="text-amber-600 dark:text-amber-400 font-medium">
                Free quota hit — manual Diary, Tasks &amp; Calendar continue working.
              </span>
            )}
          </div>
        )}
      </section>

      {/* 3. Google Calendar Connection (Personal Mode / No Paid Billing) */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="space-y-1 max-w-xl">
          <div className="font-semibold text-sm flex items-center gap-2">
            <Calendar className="h-4 w-4 text-teal-700 dark:text-teal-400" />
            Google Calendar Connection (Personal Mode — No Paid Billing)
          </div>
          {googleIntegration?.connected ? (
            <p className="text-xs text-[var(--text-muted)]">
              Connected as <strong>{googleIntegration.google_email || "Google Account"}</strong> •
              Last sync:{" "}
              {googleIntegration.last_synced_at
                ? new Date(googleIntegration.last_synced_at).toLocaleString()
                : "Just connected"}
            </p>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">
              Connect your Google account via OAuth 2.0 in Google Auth Platform{" "}
              <strong>Testing / Personal</strong> mode (no paid billing or 90-day trial required).
            </p>
          )}
        </div>

        <div className="flex flex-wrap gap-2">
          {googleIntegration?.connected ? (
            <>
              <button
                type="button"
                onClick={() => void handleGoogleSyncNow()}
                className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-2 text-xs font-semibold"
              >
                <RefreshCw className="h-3.5 w-3.5" /> Sync Now
              </button>
              <button
                type="button"
                onClick={() => void handleGoogleDisconnect()}
                className="rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 px-3.5 py-2 text-xs font-semibold"
              >
                Disconnect
              </button>
            </>
          ) : (
            <a
              href="/api/google/oauth/start"
              className={`rounded-lg px-4 py-2 text-xs font-semibold text-white ${
                integrations?.googleCalendar.configured
                  ? "bg-teal-700 hover:bg-teal-800"
                  : "bg-slate-400 pointer-events-none opacity-60"
              }`}
            >
              Connect Google Calendar
            </a>
          )}
        </div>
      </section>

      {/* 4. Notification Settings */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="font-semibold text-sm flex items-center gap-2">
              <Bell className="h-4 w-4 text-teal-700 dark:text-teal-400" />
              Notification Settings
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Browser push permission: <strong className="capitalize">{permissionState}</strong>
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void handleEnableBrowserPush()}
              className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)] px-3 py-1.5 text-xs font-semibold"
            >
              Enable Push on This Device
            </button>
            <button
              type="button"
              onClick={() => void handleSendTestNotification()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-teal-700 hover:bg-teal-800 text-white px-3 py-1.5 text-xs font-semibold"
            >
              <Send className="h-3.5 w-3.5" /> Test Reminder
            </button>
          </div>
        </div>

        {prefs && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            {(
              [
                ["one_hour_reminder_enabled", "Default 1-hour meeting reminder"],
                ["thirty_min_reminder_enabled", "Optional 30-minute meeting reminder"],
                ["morning_summary_enabled", "Morning schedule summary"],
                ["evening_summary_enabled", "Evening pending-task summary"],
              ] as const
            ).map(([key, label]) => (
              <label
                key={key}
                className="flex items-center justify-between rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] px-3 py-2.5 cursor-pointer"
              >
                <span>{label}</span>
                <input
                  type="checkbox"
                  checked={Boolean(prefs[key])}
                  onChange={(e) => void toggleNotificationPref(key, e.target.checked)}
                  className="h-4 w-4 accent-teal-700"
                />
              </label>
            ))}
          </div>
        )}

        <p className="text-[11px] text-[var(--text-muted)]">
          Background delivery note: Free Vercel Hobby runs cron jobs only once per day. For
          minute-by-minute Android reminders when the app is closed, use a free scheduler like{" "}
          <strong>cron-job.org</strong> or GitHub Actions to ping{" "}
          <code>/api/cron/reminders</code> with <code>CRON_SECRET</code>.
        </p>
      </section>

      {/* 5. Install Mobile App (PWA) & Account Logout */}
      <section className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold text-sm">Just Diary App &amp; Account</div>
          <p className="text-xs text-[var(--text-muted)]">
            Signed in as <strong>{user?.email || "Not signed in"}</strong>
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleInstallApp()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)] px-3 py-2 text-xs font-semibold"
          >
            <Smartphone className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
            {canInstallPWA ? "Install App" : "Install App (Android PWA)"}
          </button>

          <a
            href="/api/export"
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] hover:bg-[var(--bg-muted)] px-3 py-2 text-xs font-semibold"
          >
            <Download className="h-3.5 w-3.5" /> Export JSON
          </a>

          {user && (
            <button
              type="button"
              onClick={() => void handleLogout()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 px-3.5 py-2 text-xs font-semibold"
            >
              <LogOut className="h-3.5 w-3.5" /> Logout
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function StatusPill({
  title,
  ready,
  configured,
  detail,
  missingEnv,
}: {
  title: string;
  ready: boolean;
  configured: boolean;
  detail: string;
  missingEnv?: string[];
}) {
  return (
    <div
      className={`min-w-0 overflow-hidden rounded-xl border p-3 space-y-1 ${
        ready
          ? "border-emerald-500/30 bg-emerald-500/10"
          : configured
          ? "border-[var(--border-subtle)] bg-[var(--bg-app)]"
          : "border-amber-500/30 bg-amber-500/10"
      }`}
    >
      <div className="flex items-center justify-between gap-1 font-semibold">
        <span className="flex items-center gap-1.5 min-w-0">
          {ready ? (
            <CheckCircle2 className="h-3.5 w-3.5 text-emerald-600 shrink-0" />
          ) : (
            <XCircle className="h-3.5 w-3.5 text-amber-600 shrink-0" />
          )}
          <span className="truncate">{title}</span>
        </span>
        <span
          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${
            ready
              ? "bg-emerald-600 text-white"
              : configured
              ? "bg-[var(--bg-muted)] text-[var(--text-muted)]"
              : "bg-amber-600 text-white"
          }`}
        >
          {ready ? "READY" : configured ? "CHECK" : "SETUP"}
        </span>
      </div>
      <div className="text-[11px] text-[var(--text-muted)] break-all">{detail}</div>
      {missingEnv && missingEnv.length > 0 && (
        <div className="text-[10px] font-mono text-amber-700 dark:text-amber-300 break-all">
          Needs: {missingEnv.join(", ")}
        </div>
      )}
    </div>
  );
}
