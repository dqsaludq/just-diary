"use client";

import React from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import {
  BookOpen,
  CheckSquare,
  CalendarDays,
  Settings,
  Mic,
  Sun,
  Moon,
  LogOut,
  Bell,
  Globe,
} from "lucide-react";
import { useApp } from "@/components/providers/AppProvider";
import { getWeekdayInfo } from "@/lib/datetime";
import { cn } from "@/lib/utils";
import { QuickVoiceModal } from "@/components/voice/QuickVoiceModal";

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const {
    t,
    language,
    setLanguage,
    resolvedDark,
    setTheme,
    user,
    profile,
    unreadNotifications,
    setQuickVoiceOpen,
  } = useApp();

  const isAuthPage =
    pathname.startsWith("/login") ||
    pathname.startsWith("/signup") ||
    pathname.startsWith("/forgot-password") ||
    pathname.startsWith("/auth/");

  if (isAuthPage) {
    return <div className="min-h-screen bg-[var(--bg-app)]">{children}</div>;
  }

  const todayInfo = getWeekdayInfo(undefined, profile?.timezone || "Asia/Kolkata");

  // Strictly 4 essential sections: DIARY | TASKS | CALENDAR | SETTINGS
  const navItems = [
    { href: "/", label: t.nav.diary, icon: BookOpen, matchPaths: ["/", "/diary"] },
    { href: "/tasks", label: t.nav.tasks, icon: CheckSquare, matchPaths: ["/tasks"] },
    { href: "/calendar", label: t.nav.calendar, icon: CalendarDays, matchPaths: ["/calendar"] },
    { href: "/settings", label: t.nav.settings, icon: Settings, matchPaths: ["/settings"] },
  ];

  const handleLogout = async () => {
    if (user?.id) {
      localStorage.removeItem(`just_diary_offline_${user.id}`);
      localStorage.removeItem(`just_diary_draft_${user.id}`);
    }
    await fetch("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  return (
    <div className="min-h-screen bg-[var(--bg-app)] text-[var(--text-main)] flex flex-col lg:flex-row">
      {/* Desktop Minimal Sidebar */}
      <aside className="hidden lg:flex lg:w-56 lg:flex-col lg:fixed lg:inset-y-0 border-r border-[var(--border-subtle)] bg-[var(--bg-card)] z-30">
        <div className="px-4 py-4 border-b border-[var(--border-subtle)] flex items-center gap-2.5">
          <div className="h-7 w-7 rounded-md bg-teal-700 text-white flex items-center justify-center">
            <BookOpen className="h-4 w-4" />
          </div>
          <span className="font-semibold text-sm">{t.appName}</span>
        </div>

        <nav className="flex-1 p-2.5 space-y-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = item.matchPaths.includes(pathname);
            return (
              <Link
                key={item.href}
                href={item.href}
                className={cn(
                  "flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium",
                  active
                    ? "bg-[var(--bg-muted)] text-[var(--text-main)] font-semibold"
                    : "text-[var(--text-muted)] hover:bg-[var(--bg-muted)] hover:text-[var(--text-main)]"
                )}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span className="font-malayalam">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <div className="p-3 border-t border-[var(--border-subtle)] space-y-2">
          <button
            type="button"
            onClick={() => setQuickVoiceOpen(true)}
            className="w-full flex items-center justify-center gap-2 rounded-lg bg-teal-700 hover:bg-teal-800 text-white py-2 px-3 text-xs font-medium"
          >
            <Mic className="h-3.5 w-3.5" />
            <span className="font-malayalam">{t.common.speakNow}</span>
          </button>

          {user && (
            <div className="flex items-center justify-between px-1 pt-0.5">
              <span className="text-xs text-[var(--text-muted)] truncate max-w-[110px]">
                {profile?.full_name || user.email}
              </span>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center gap-1 rounded px-1.5 py-1 text-xs text-[var(--text-muted)] hover:text-rose-600"
              >
                <LogOut className="h-3.5 w-3.5" />
                <span>{t.common.logout}</span>
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Main Content */}
      <div className="flex-1 lg:pl-56 flex flex-col min-h-screen pb-20 lg:pb-6">
        <header className="sticky top-0 z-20 border-b border-[var(--border-subtle)] bg-[var(--bg-app)] px-4 sm:px-6 py-2.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <span className="lg:hidden font-semibold text-sm">{t.appName}</span>
            <span className="lg:hidden text-[var(--border-subtle)]">•</span>
            <div className="text-xs sm:text-sm font-medium font-malayalam flex items-center gap-1.5 text-[var(--text-muted)]">
              <span className="text-[var(--text-main)]">{todayInfo.formattedDate}</span>
              <span>•</span>
              <span>{language === "ml" ? todayInfo.malayalamDay : todayInfo.englishDay}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setLanguage(language === "ml" ? "en" : "ml")}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--border-subtle)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-muted)]"
              aria-label="Switch language"
            >
              <Globe className="h-3.5 w-3.5 text-teal-700 dark:text-teal-400" />
              <span>{language === "ml" ? "മലയാളം" : "English"}</span>
            </button>

            <button
              type="button"
              onClick={() => setTheme(resolvedDark ? "light" : "dark")}
              className="rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-muted)]"
              aria-label="Toggle theme"
            >
              {resolvedDark ? <Sun className="h-3.5 w-3.5" /> : <Moon className="h-3.5 w-3.5" />}
            </button>

            <Link
              href="/notifications"
              className="relative rounded-lg border border-[var(--border-subtle)] p-1.5 hover:bg-[var(--bg-muted)]"
              aria-label="Notifications"
            >
              <Bell className="h-3.5 w-3.5" />
              {unreadNotifications > 0 && (
                <span className="absolute -top-1 -right-1 h-4 min-w-[16px] rounded-full bg-rose-600 px-1 text-[10px] font-semibold text-white flex items-center justify-center">
                  {unreadNotifications}
                </span>
              )}
            </Link>
          </div>
        </header>

        <main className="flex-1 px-4 sm:px-6 py-5 max-w-4xl w-full mx-auto">{children}</main>
      </div>

      {/* Mobile Bottom Navigation: DIARY | TASKS | MIC | CALENDAR | SETTINGS */}
      <nav className="lg:hidden fixed bottom-0 inset-x-0 z-30 border-t border-[var(--border-subtle)] bg-[var(--bg-card)] pb-[env(safe-area-inset-bottom)]">
        <div className="grid grid-cols-5 items-center h-15">
          <Link
            href="/"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
              pathname === "/" || pathname === "/diary"
                ? "text-teal-700 dark:text-teal-400"
                : "text-[var(--text-muted)]"
            )}
          >
            <BookOpen className="h-5 w-5" />
            <span>{t.nav.diary}</span>
          </Link>

          <Link
            href="/tasks"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
              pathname === "/tasks" ? "text-teal-700 dark:text-teal-400" : "text-[var(--text-muted)]"
            )}
          >
            <CheckSquare className="h-5 w-5" />
            <span>{t.nav.tasks}</span>
          </Link>

          <div className="flex items-center justify-center">
            <button
              type="button"
              onClick={() => setQuickVoiceOpen(true)}
              aria-label="Speak to Just Diary"
              className="-mt-4 h-12 w-12 rounded-full bg-teal-700 hover:bg-teal-800 text-white shadow-sm ring-4 ring-[var(--bg-app)] flex items-center justify-center"
            >
              <Mic className="h-5 w-5" />
            </button>
          </div>

          <Link
            href="/calendar"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
              pathname === "/calendar" ? "text-teal-700 dark:text-teal-400" : "text-[var(--text-muted)]"
            )}
          >
            <CalendarDays className="h-5 w-5" />
            <span>{t.nav.calendar}</span>
          </Link>

          <Link
            href="/settings"
            className={cn(
              "flex flex-col items-center justify-center gap-0.5 text-[10px] font-medium",
              pathname === "/settings" ? "text-teal-700 dark:text-teal-400" : "text-[var(--text-muted)]"
            )}
          >
            <Settings className="h-5 w-5" />
            <span>{t.nav.settings}</span>
          </Link>
        </div>
      </nav>

      <QuickVoiceModal />
    </div>
  );
}
