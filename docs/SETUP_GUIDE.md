# Just Diary — Free-First Production Setup Guide

This guide explains how to configure **Just Diary** across Laptop and Android Mobile using free tiers wherever possible (no paid AI billing and no paid Google Cloud billing required).

---

## 1. Environment Configuration

Copy `.env.example` to `.env.local` (locally) or set these environment variables in your hosting provider:

```bash
cp .env.example .env.local
```

Generate the required cryptographic secrets locally:

```bash
# 32-byte AES-256-GCM token encryption key (for Google OAuth refresh tokens at rest)
node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"

# Cron secret for background reminder delivery
node -e "console.log(require('crypto').randomBytes(24).toString('hex'))"

# VAPID Web Push keypair
npm run generate:vapid
```

---

## 2. Supabase Configuration (Free Tier Auth, PostgreSQL, Storage & RLS)

1. Open your project in [Supabase](https://supabase.com/).
2. Go to **Project Settings -> Data API / API Keys** and set:
   - `NEXT_PUBLIC_SUPABASE_URL`
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` (publishable key)
   - `SUPABASE_SERVICE_ROLE_KEY` (secret server-only key required for background reminder cron & push dispatch)
3. Ensure database migrations in `supabase/migrations/` are applied (all tables have strict Row Level Security `auth.uid() = user_id`).
4. Go to **Authentication -> URL Configuration**:
   - **Site URL**: `http://localhost:3000` (or your HTTPS production URL)
   - **Redirect URLs**: add `http://localhost:3000/auth/callback` and `https://your-domain.com/auth/callback`
5. Optional for faster personal login: in **Authentication -> Providers -> Email**, turn **Confirm email** OFF if you don't want email verification links when creating your personal account.

---

## 3. Google Gemini API (Free Tier Only — No Paid Billing)

Just Diary uses **Google Gemini Free Tier** (`gemini-2.5-flash`) exclusively for Malayalam/English transcription and diary-vs-task separation. Paid OpenAI APIs are not used.

1. Open [Google AI Studio](https://aistudio.google.com/) -> **Get API key** -> **Create API key**.
2. Choose a free-tier project without enabling paid billing.
3. Set in `.env.local`:
   ```env
   GEMINI_API_KEY=your_gemini_api_key
   GEMINI_MODEL=gemini-2.5-flash
   ```
4. If the free-tier rate limit (`HTTP 429`) is temporarily reached, Just Diary shows a clear notice in Settings/Diary while keeping **manual Diary, Tasks, and Calendar** 100% functional. Only the current diary text (never your entire history) is sent to Gemini per extraction request.

---

## 4. Google Calendar OAuth — Personal / Testing Mode (No Paid Billing or Trial)

You do **NOT** need to activate a Google Cloud 90-day trial or add a credit card / billing account for Google Calendar OAuth + Google Calendar API.

1. Open [Google Cloud Console](https://console.cloud.google.com/) (skip/dismiss any "Activate trial / billing" popup).
2. Create or select a project -> **APIs & Services -> Library** -> search **Google Calendar API** -> **Enable**.
3. Open **Google Auth Platform** (or **APIs & Services -> OAuth consent screen**):
   - Audience / User type: **External** in **Testing** mode (personal use; completely free without app verification!).
   - Under **Test users**, add your own Google account email (e.g., `yourname@gmail.com`).
   - Add scopes:
     - `https://www.googleapis.com/auth/calendar.events`
     - `https://www.googleapis.com/auth/calendar.readonly`
     - `https://www.googleapis.com/auth/userinfo.email`
4. Open **Clients** (or **Credentials -> Create OAuth Client ID -> Web application**):
   - Authorized redirect URIs:
     - `http://localhost:3000/api/google/oauth/callback`
     - `https://your-domain.com/api/google/oauth/callback`
5. Set in `.env.local`:
   ```env
   GOOGLE_CLIENT_ID=...
   GOOGLE_CLIENT_SECRET=...
   GOOGLE_REDIRECT_URI=http://localhost:3000/api/google/oauth/callback
   TOKEN_ENCRYPTION_KEY=your_base64_32_byte_key
   ```

---

## 5. Android Push Notifications & Free Background Cron

### Browser / Android Web Push
1. Generate VAPID keys with `npm run generate:vapid`.
2. Add `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, and `VAPID_SUBJECT` (`mailto:you@gmail.com`).
3. On Android Chrome, open Just Diary over HTTPS, install it as a PWA (**Install App** in Settings or Chrome Menu -> **Install app**), and tap **Enable Push on This Device** in **Settings**.

### Reliable Free Background Reminder Scheduler
- **Important Free Hosting Limitation:** Vercel's free Hobby plan only allows one daily cron invocation (so `*/5 * * * *` cannot run every 5 minutes natively on Vercel Hobby).
- **Free Solution:** Keep Just Diary hosted anywhere on HTTPS and use a free external scheduler like **[cron-job.org](https://cron-job.org/)** or **GitHub Actions** to call your endpoint every 1–5 minutes:
  - URL: `https://your-domain.com/api/cron/reminders`
  - Method: `GET`
  - Header: `Authorization: Bearer <CRON_SECRET>`
- **Local / Self-Hosted Testing:** Run `npm run worker:reminders` alongside `npm run start`.

---

## 6. Build, Test & Run

```bash
npm install
npm run typecheck
npm run lint
npm test
npm run build
npm run start
```
