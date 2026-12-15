"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCheck,
  Clock,
  Smartphone,
  Send,
  X,
  AlertCircle,
  CheckCircle2,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { DEFAULT_TIMEZONE, formatDateTimeReadable } from "@/lib/datetime";
import type { NotificationPreferences, Reminder } from "@/types/database";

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

export default function NotificationsPage() {
  const { profile, integrations, refreshAppState } = useApp();
  const tz = profile?.timezone || DEFAULT_TIMEZONE;

  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
  const [subscriptions, setSubscriptions] = useState<
    Array<{ id: string; device_label: string | null; is_active: boolean; last_error: string | null }>
  >([]);
  const [permissionState, setPermissionState] = useState<string>("unknown");
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const loadAll = useCallback(async () => {
    setLoading(true);
    try {
      const [notifRes, prefRes] = await Promise.all([
        fetch("/api/notifications", { cache: "no-store" }),
        fetch("/api/notifications/preferences", { cache: "no-store" }),
      ]);
      if (notifRes.ok) {
        const nj = await notifRes.json();
        setReminders(nj.reminders ?? []);
        setSubscriptions(nj.subscriptions ?? []);
      }
      if (prefRes.ok) {
        const pj = await prefRes.json();
        setPrefs(pj.preferences ?? null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if ("Notification" in window) {
      setPermissionState(Notification.permission);
    } else {
      setPermissionState("unsupported");
    }
    void loadAll();
  }, [loadAll]);

  const handleEnableBrowserPush = async () => {
    setStatusMessage(null);
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setStatusMessage("Browser Push API is not supported in this browser.");
      return;
    }

    const perm = await Notification.requestPermission();
    setPermissionState(perm);
    if (perm !== "granted") {
      setStatusMessage(
        "Browser notification permission was denied. Enable notifications in browser site settings."
      );
      return;
    }

    const vapidPublicKey = process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY;
    if (!vapidPublicKey) {
      setStatusMessage(
        "Browser permission granted, but NEXT_PUBLIC_VAPID_PUBLIC_KEY is not configured on the server for Web Push."
      );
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
      const data = await res.json();
      if (res.ok) {
        setStatusMessage("Device subscribed to real Web Push reminders.");
        void loadAll();
      } else {
        setStatusMessage(data.error || "Could not save push subscription.");
      }
    } catch (err) {
      setStatusMessage(err instanceof Error ? err.message : "Web Push subscription failed.");
    }
  };

  const handleSendTest = async () => {
    setStatusMessage(null);
    const res = await fetch("/api/notifications/test", { method: "POST" });
    const json = await res.json();
    if (res.ok) {
      const o = json.outcome;
      setStatusMessage(
        `Test processed — Status: ${o.status}. In-app saved: ${o.inAppRecorded}. Web Push delivered: ${o.pushSucceeded}/${o.pushAttempted}${
          o.errors?.length ? ` (${o.errors.join("; ")})` : ""
        }`
      );
      void loadAll();
      void refreshAppState();
    } else {
      setStatusMessage(json.error || "Test failed.");
    }
  };

  const handleAction = async (
    action: "mark_read" | "mark_all_read" | "dismiss" | "snooze",
    id?: string
  ) => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, action, snoozeMinutes: 15 }),
    });
    void loadAll();
    void refreshAppState();
  };

  const togglePref = async (key: keyof NotificationPreferences, value: boolean) => {
    const res = await fetch("/api/notifications/preferences", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ [key]: value }),
    });
    if (res.ok) {
      const json = await res.json();
      setPrefs(json.preferences);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold font-malayalam flex items-center gap-2">
            <Bell className="h-6 w-6 text-teal-600" />
            Smart Reminders & Notifications
          </h1>
          <p className="text-sm text-[var(--text-muted)]">
            In-app, browser Web Push, and daily morning/evening summaries.
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleAction("mark_all_read")}
            className="inline-flex items-center gap-1.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-card)] px-3 py-2 text-xs font-semibold"
          >
            <CheckCheck className="h-4 w-4 text-teal-600" /> Mark All Read
          </button>
          <button
            type="button"
            onClick={() => void handleSendTest()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-3.5 py-2 text-xs font-semibold"
          >
            <Send className="h-4 w-4" /> Test Notification
          </button>
        </div>
      </div>

      {/* Browser Push Permission & Status */}
      <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="space-y-1">
            <div className="text-sm font-bold flex items-center gap-2">
              <Smartphone className="h-4 w-4 text-teal-600" />
              Browser Push Notifications
            </div>
            <p className="text-xs text-[var(--text-muted)]">
              Permission: <strong className="capitalize">{permissionState}</strong> • Server VAPID:{" "}
              <strong>{integrations?.webPush.configured ? "Configured" : "Not Configured"}</strong> •
              Registered Devices: <strong>{subscriptions.filter((s) => s.is_active).length}</strong>
            </p>
          </div>

          <button
            type="button"
            onClick={() => void handleEnableBrowserPush()}
            className="rounded-xl bg-teal-700 hover:bg-teal-800 text-white px-4 py-2 text-xs font-semibold"
          >
            Enable Push on This Device
          </button>
        </div>

        {permissionState === "denied" && (
          <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center gap-2">
            <AlertCircle className="h-4 w-4 shrink-0" />
            <span>
              Browser notifications are blocked for this site. Click the padlock icon in your browser
              address bar to allow Notifications, then click Enable Push again.
            </span>
          </div>
        )}

        {statusMessage && (
          <div className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-3 text-xs flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-teal-600 shrink-0" />
            <span>{statusMessage}</span>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Reminders Timeline */}
        <div className="lg:col-span-2 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
          <div className="font-bold text-sm">Scheduled & Delivered Reminders</div>

          {loading ? (
            <div className="h-40 rounded-2xl bg-[var(--bg-muted)] animate-pulse" />
          ) : reminders.length === 0 ? (
            <p className="text-xs text-[var(--text-muted)] py-8 text-center">
              No reminders queued yet. Schedule a meeting or task with a reminder to see them here.
            </p>
          ) : (
            <div className="space-y-2.5">
              {reminders.map((rem) => (
                <div
                  key={rem.id}
                  className={`rounded-2xl border p-3.5 flex flex-wrap items-center justify-between gap-3 ${
                    rem.is_read
                      ? "border-[var(--border-subtle)] bg-[var(--bg-app)] opacity-80"
                      : "border-teal-600/40 bg-teal-500/5"
                  }`}
                >
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className="font-bold text-sm font-malayalam">{rem.title}</span>
                      <span className="rounded-md bg-[var(--bg-muted)] px-2 py-0.5 text-[10px] capitalize">
                        {rem.reminder_type.replace("_", " ")}
                      </span>
                      <span
                        className={`rounded-md px-2 py-0.5 text-[10px] font-semibold capitalize ${
                          rem.status === "sent"
                            ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                            : rem.status === "failed"
                            ? "bg-rose-500/15 text-rose-600"
                            : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                        }`}
                      >
                        {rem.status}
                      </span>
                    </div>
                    {rem.message && (
                      <p className="text-xs text-[var(--text-muted)] font-malayalam">{rem.message}</p>
                    )}
                    <div className="text-[11px] text-[var(--text-muted)] flex items-center gap-1">
                      <Clock className="h-3 w-3" />
                      {formatDateTimeReadable(rem.scheduled_for, tz)}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5">
                    {!rem.is_read && (
                      <button
                        type="button"
                        onClick={() => void handleAction("mark_read", rem.id)}
                        className="rounded-lg bg-[var(--bg-muted)] px-2.5 py-1 text-xs font-medium"
                      >
                        Read
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => void handleAction("snooze", rem.id)}
                      className="rounded-lg bg-[var(--bg-muted)] px-2.5 py-1 text-xs font-medium"
                    >
                      +15m
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleAction("dismiss", rem.id)}
                      className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-500/10"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        {/* Notification Preferences */}
        <div className="rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-5 space-y-3">
          <div className="font-bold text-sm">Notification Preferences</div>
          {prefs ? (
            <div className="space-y-3 text-xs">
              {(
                [
                  ["morning_summary_enabled", "Daily Morning Schedule Summary"],
                  ["evening_summary_enabled", "Evening Pending-Task Summary"],
                  ["upcoming_meetings_enabled", "Upcoming Meeting Alerts"],
                  ["one_hour_reminder_enabled", "1-Hour Before Reminders"],
                  ["thirty_min_reminder_enabled", "30-Minute Before Reminders"],
                  ["overdue_tasks_enabled", "Overdue Task Alerts"],
                  ["habit_reminders_enabled", "Habit Reminders"],
                  ["in_app_enabled", "In-App Notifications"],
                  ["browser_push_enabled", "Browser Push Notifications"],
                  ["google_calendar_notifications_enabled", "Google Calendar Notifications"],
                ] as const
              ).map(([key, label]) => (
                <label
                  key={key}
                  className="flex items-center justify-between gap-2 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-3 cursor-pointer"
                >
                  <span>{label}</span>
                  <input
                    type="checkbox"
                    checked={Boolean(prefs[key])}
                    onChange={(e) => void togglePref(key, e.target.checked)}
                    className="h-4 w-4 accent-teal-700"
                  />
                </label>
              ))}
            </div>
          ) : (
            <p className="text-xs text-[var(--text-muted)]">Sign in to manage preferences.</p>
          )}
        </div>
      </div>
    </div>
  );
}
