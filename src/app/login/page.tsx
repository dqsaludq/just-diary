"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Mic, Mail, Lock, AlertCircle, ArrowRight } from "lucide-react";
import { createBrowserSupabaseClient } from "@/lib/supabase/client";
import { useApp } from "@/components/providers/AppProvider";

export default function LoginPage() {
  const router = useRouter();
  const { integrations, refreshAppState } = useApp();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const supabase = createBrowserSupabaseClient();

  const handleResendConfirmation = async () => {
    if (!supabase || !email) return;
    setNotice(null);
    const { error: resendErr } = await supabase.auth.resend({
      type: "signup",
      email,
      options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
    });
    if (resendErr) setError(resendErr.message);
    else setNotice(`Confirmation email resent to ${email}.`);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!supabase) {
      setError("Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.");
      return;
    }
    setLoading(true);
    setError(null);

    const { error: signInErr } = await supabase.auth.signInWithPassword({ email, password });
    if (signInErr) {
      setError(signInErr.message);
      setLoading(false);
      return;
    }

    await refreshAppState();
    router.push("/");
    router.refresh();
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md rounded-3xl border border-[var(--border-subtle)] bg-[var(--bg-card)] p-6 sm:p-8 shadow-xl space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-11 w-11 rounded-xl bg-teal-700 text-white flex items-center justify-center">
            <Mic className="h-5 w-5" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Just Diary</h1>
          <p className="text-sm text-[var(--text-muted)]">
            Simple Malayalam &amp; English Personal Diary
          </p>
        </div>

        {integrations && !integrations.supabase.configured && (
          <div className="rounded-2xl border border-amber-500/40 bg-amber-500/10 p-3.5 text-xs text-amber-700 dark:text-amber-300 space-y-1 break-words overflow-hidden">
            <strong>Supabase Not Configured</strong>
            <p className="break-words">
              Set <code className="break-all">NEXT_PUBLIC_SUPABASE_URL</code> and{" "}
              <code className="break-all">NEXT_PUBLIC_SUPABASE_ANON_KEY</code> in{" "}
              <code>.env.local</code> (or Vercel Environment Variables) and apply{" "}
              <code className="break-all">supabase/migrations/001_initial_schema.sql</code>.
            </p>
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label className="text-xs font-semibold text-[var(--text-muted)] block mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="h-4 w-4 absolute left-3.5 top-3 text-[var(--text-muted)]" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] pl-10 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-xs font-semibold text-[var(--text-muted)]">Password</label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-teal-700 dark:text-teal-400 hover:underline"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="h-4 w-4 absolute left-3.5 top-3 text-[var(--text-muted)]" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] pl-10 pr-3 py-2.5 text-sm focus:outline-none focus:ring-2 focus:ring-teal-600"
              />
            </div>
          </div>

          {error && (
            <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 space-y-2">
              <div className="flex items-center gap-2">
                <AlertCircle className="h-4 w-4 shrink-0" />
                <span>{error}</span>
              </div>
              {error.toLowerCase().includes("email not confirmed") && (
                <div className="pt-1 border-t border-rose-500/20 space-y-1.5 text-[11px] text-[var(--text-main)]">
                  <p>
                    Supabase requires email confirmation by default. Check your inbox or turn off{" "}
                    <strong>Confirm email</strong> in{" "}
                    <a
                      href="https://supabase.com/dashboard/project/rjxgjgusgiwnebwenujq/auth/providers"
                      target="_blank"
                      rel="noreferrer"
                      className="underline text-teal-700 dark:text-teal-400 font-medium"
                    >
                      Supabase Auth → Email Provider
                    </a>
                    .
                  </p>
                  <button
                    type="button"
                    onClick={() => void handleResendConfirmation()}
                    className="rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-card)] px-2.5 py-1 text-xs font-medium hover:bg-[var(--bg-muted)]"
                  >
                    Resend Confirmation Email
                  </button>
                </div>
              )}
            </div>
          )}

          {notice && (
            <div className="rounded-xl border border-emerald-500/40 bg-emerald-500/10 p-3 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          <button
            type="submit"
            disabled={loading || !supabase}
            className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-teal-700 hover:bg-teal-800 disabled:opacity-50 text-white py-2.5 text-sm font-semibold transition-colors"
          >
            {loading ? "Signing in..." : "Sign In"}
            <ArrowRight className="h-4 w-4" />
          </button>
        </form>

        <div className="text-center text-xs text-[var(--text-muted)]">
          Don&apos;t have an account?{" "}
          <Link href="/signup" className="font-semibold text-teal-700 dark:text-teal-400 hover:underline">
            Create Account
          </Link>
        </div>
      </div>
    </div>
  );
}
