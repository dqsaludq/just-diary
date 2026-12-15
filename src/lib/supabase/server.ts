import { createServerClient, type CookieOptions } from "@supabase/ssr";
import { cookies } from "next/headers";
import { getPublicSupabaseEnv } from "@/lib/env";
import type { User } from "@supabase/supabase-js";

export async function createServerSupabaseClient() {
  const { url, anonKey, isConfigured } = getPublicSupabaseEnv();
  if (!isConfigured) {
    return null;
  }

  const cookieStore = await cookies();

  return createServerClient(url, anonKey, {
    cookies: {
      getAll() {
        return cookieStore.getAll();
      },
      setAll(cookiesToSet: Array<{ name: string; value: string; options: CookieOptions }>) {
        try {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieStore.set(name, value, options)
          );
        } catch {
          // Called from a Server Component where cookies cannot be mutated directly
        }
      },
    },
  });
}

export async function getAuthenticatedContext(): Promise<
  | { ok: true; user: User; supabase: NonNullable<Awaited<ReturnType<typeof createServerSupabaseClient>>> }
  | { ok: false; status: 401 | 503; error: string; code: "NOT_CONFIGURED" | "UNAUTHORIZED" }
> {
  const supabase = await createServerSupabaseClient();
  if (!supabase) {
    return {
      ok: false,
      status: 503,
      error: "Supabase is not configured. Add NEXT_PUBLIC_SUPABASE_URL and NEXT_PUBLIC_SUPABASE_ANON_KEY.",
      code: "NOT_CONFIGURED",
    };
  }

  const {
    data: { user },
    error,
  } = await supabase.auth.getUser();

  if (error || !user) {
    return {
      ok: false,
      status: 401,
      error: "Authentication required. Please sign in.",
      code: "UNAUTHORIZED",
    };
  }

  return { ok: true, user, supabase };
}
