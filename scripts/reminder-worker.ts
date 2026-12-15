/**
 * Standalone reminder worker for self-hosted deployments (when not using Vercel Cron).
 * Usage: npm run worker:reminders
 * Requires NEXT_PUBLIC_APP_URL and CRON_SECRET in environment.
 */
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
const CRON_SECRET = process.env.CRON_SECRET;
const INTERVAL_MS = Number(process.env.REMINDER_POLL_INTERVAL_MS || 60_000);

if (!CRON_SECRET) {
  console.error("CRON_SECRET is required to run the reminder worker.");
  process.exit(1);
}

async function tick() {
  try {
    const res = await fetch(`${APP_URL}/api/cron/reminders`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${CRON_SECRET}`,
      },
    });
    const data = await res.json();
    console.log(`[${new Date().toISOString()}] Reminder tick (${res.status}):`, JSON.stringify(data));
  } catch (err) {
    console.error(`[${new Date().toISOString()}] Reminder tick error:`, err);
  }
}

console.log(`Sahayi Reminder Worker polling ${APP_URL}/api/cron/reminders every ${INTERVAL_MS / 1000}s`);
void tick();
setInterval(() => {
  void tick();
}, INTERVAL_MS);
