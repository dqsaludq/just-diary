# Just Diary — Simple Malayalam Personal Diary & Task App

**Just Diary** is a simple, minimal, Malayalam-first Personal Diary, Task & Calendar Progressive Web App (PWA) for **Android mobile** and **Laptop** (`Asia/Kolkata`, `DD/MM/YYYY`), powered by Supabase, Google Gemini Free Tier, Google Calendar Personal OAuth (no paid billing), and Web Push notifications.

## Sections

- **Diary (`/`)**: Today's date, weekday, date calendar selector (today + past dates editable; future dates disabled in diary), voice & text input, draft auto-save, attachments, and AI separation of past diary logs vs future tasks.
- **Tasks (`/tasks`)**: Clean 6-tab task manager (`Today's Tasks`, `Upcoming Tasks`, `Daily Tasks`, `Weekly Tasks`, `Monthly Tasks`, `Completed Tasks`) with single-occurrence completion (`task_completions`) and automatic next-occurrence tracking.
- **Calendar (`/calendar`)**: Meetings, appointments, upcoming tasks, important dates, create/edit/delete events, and two-way Google Calendar synchronization.
- **Settings (`/settings`)**: Theme (Light / Dark), Language (`മലയാളം` / English), live verified backend status (`Test Connections`), Google Calendar OAuth connection, Android Web Push & test reminder, Gemini Free Tier status/quota monitor, PWA Install App, and Logout.

## Quick Start

1. Install dependencies:
   ```bash
   npm install
   ```
2. Configure `.env.local` using [docs/SETUP_GUIDE.md](./docs/SETUP_GUIDE.md) (free Supabase + free Google AI Studio Gemini key + optional personal Google Calendar OAuth + generated VAPID/Cron keys).
3. Verify & run:
   ```bash
   npm run typecheck
   npm run lint
   npm test
   npm run build
   npm run start
   ```
