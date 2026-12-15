"use client";

import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import { TRANSLATIONS, type UIStrings } from "@/lib/i18n/translations";
import type {
  GoogleIntegrationPublic,
  IntegrationStatusSummary,
  LanguageCode,
  NotificationPreferences,
  Profile,
  ThemeMode,
} from "@/types/database";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface AppContextValue {
  language: LanguageCode;
  setLanguage: (lang: LanguageCode) => void;
  t: UIStrings;
  theme: ThemeMode;
  setTheme: (theme: ThemeMode) => void;
  resolvedDark: boolean;
  user: { id: string; email?: string } | null;
  profile: Profile | null;
  notificationPreferences: NotificationPreferences | null;
  googleIntegration: GoogleIntegrationPublic | null;
  integrations: IntegrationStatusSummary | null;
  unreadNotifications: number;
  refreshAppState: () => Promise<void>;
  quickVoiceOpen: boolean;
  setQuickVoiceOpen: (open: boolean) => void;
  isLoadingAuth: boolean;
  canInstallPWA: boolean;
  triggerInstallPWA: () => Promise<boolean>;
}

const AppContext = createContext<AppContextValue | null>(null);

export function AppProvider({ children }: { children: React.ReactNode }) {
  const [language, setLanguageState] = useState<LanguageCode>("ml");
  const [theme, setThemeState] = useState<ThemeMode>("light");
  const [resolvedDark, setResolvedDark] = useState(false);
  const [user, setUser] = useState<{ id: string; email?: string } | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [notificationPreferences, setNotificationPreferences] =
    useState<NotificationPreferences | null>(null);
  const [googleIntegration, setGoogleIntegration] = useState<GoogleIntegrationPublic | null>(null);
  const [integrations, setIntegrations] = useState<IntegrationStatusSummary | null>(null);
  const [unreadNotifications, setUnreadNotifications] = useState(0);
  const [quickVoiceOpen, setQuickVoiceOpen] = useState(false);
  const [isLoadingAuth, setIsLoadingAuth] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    const storedLang = localStorage.getItem("just_diary_lang") as LanguageCode | null;
    if (storedLang === "ml" || storedLang === "en") setLanguageState(storedLang);
    const storedTheme = localStorage.getItem("just_diary_theme") as ThemeMode | null;
    if (storedTheme === "light" || storedTheme === "dark" || storedTheme === "system") {
      setThemeState(storedTheme);
    }
  }, []);

  useEffect(() => {
    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener("beforeinstallprompt", handler);
    return () => window.removeEventListener("beforeinstallprompt", handler);
  }, []);

  useEffect(() => {
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      const shouldDark = theme === "dark" || (theme === "system" && media.matches);
      document.documentElement.classList.toggle("dark", shouldDark);
      setResolvedDark(shouldDark);
    };
    apply();
    media.addEventListener("change", apply);
    return () => media.removeEventListener("change", apply);
  }, [theme]);

  useEffect(() => {
    if ("serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => undefined);
    }
  }, []);

  const refreshAppState = useCallback(async () => {
    try {
      const healthRes = await fetch("/api/health", { cache: "no-store" });
      if (healthRes.ok) {
        const healthJson = await healthRes.json();
        setIntegrations(healthJson.integrations ?? null);
      }

      const profileRes = await fetch("/api/profile", { cache: "no-store" });
      if (profileRes.ok) {
        const json = await profileRes.json();
        setUser(json.user ?? null);
        setProfile(json.profile ?? null);
        setNotificationPreferences(json.notificationPreferences ?? null);
        setGoogleIntegration(json.googleIntegration ?? null);
        if (json.integrations) setIntegrations(json.integrations);
        if (json.profile?.primary_language) {
          setLanguageState(json.profile.primary_language);
          localStorage.setItem("just_diary_lang", json.profile.primary_language);
        }

        const notifRes = await fetch("/api/notifications", { cache: "no-store" });
        if (notifRes.ok) {
          const notifJson = await notifRes.json();
          setUnreadNotifications(notifJson.unreadCount ?? 0);
        }
      } else {
        setUser(null);
        setProfile(null);
      }
    } catch {
      // Offline mode continues gracefully
    } finally {
      setIsLoadingAuth(false);
    }
  }, []);

  useEffect(() => {
    void refreshAppState();
  }, [refreshAppState]);

  const setLanguage = useCallback(
    (lang: LanguageCode) => {
      setLanguageState(lang);
      localStorage.setItem("just_diary_lang", lang);
      if (user) {
        void fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ primary_language: lang }),
        });
      }
    },
    [user]
  );

  const setTheme = useCallback(
    (nextTheme: ThemeMode) => {
      setThemeState(nextTheme);
      localStorage.setItem("just_diary_theme", nextTheme);
      if (user) {
        void fetch("/api/profile", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ theme: nextTheme }),
        });
      }
    },
    [user]
  );

  const triggerInstallPWA = useCallback(async () => {
    if (!installPrompt) return false;
    await installPrompt.prompt();
    const res = await installPrompt.userChoice;
    if (res.outcome === "accepted") {
      setInstallPrompt(null);
      return true;
    }
    return false;
  }, [installPrompt]);

  return (
    <AppContext.Provider
      value={{
        language,
        setLanguage,
        t: TRANSLATIONS[language],
        theme,
        setTheme,
        resolvedDark,
        user,
        profile,
        notificationPreferences,
        googleIntegration,
        integrations,
        unreadNotifications,
        refreshAppState,
        quickVoiceOpen,
        setQuickVoiceOpen,
        isLoadingAuth,
        canInstallPWA: Boolean(installPrompt),
        triggerInstallPWA,
      }}
    >
      {children}
    </AppContext.Provider>
  );
}

export function useApp() {
  const ctx = useContext(AppContext);
  if (!ctx) {
    throw new Error("useApp must be used inside AppProvider");
  }
  return ctx;
}
