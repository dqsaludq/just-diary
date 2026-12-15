import { DateTime } from "luxon";

export const DEFAULT_TIMEZONE = "Asia/Kolkata";
export const DEFAULT_DATE_FORMAT = "DD/MM/YYYY";

export const MALAYALAM_WEEKDAYS = [
  "ഞായറാഴ്ച",
  "തിങ്കളാഴ്ച",
  "ചൊവ്വാഴ്ച",
  "ബുധനാഴ്ച",
  "വ്യാഴാഴ്ച",
  "വെള്ളിയാഴ്ച",
  "ശനിയാഴ്ച",
];

export const ENGLISH_WEEKDAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
];

export const MALAYALAM_MONTHS = [
  "ജനുവരി",
  "ഫെബ്രുവരി",
  "മാർച്ച്",
  "ഏപ്രിൽ",
  "മേയ്",
  "ജൂൺ",
  "ജൂലൈ",
  "ഓഗസ്റ്റ്",
  "സെപ്റ്റംബർ",
  "ഒക്ടോബർ",
  "നവംബർ",
  "ഡിസംബർ",
];

export function nowInTz(tz: string = DEFAULT_TIMEZONE): DateTime {
  const dt = DateTime.now().setZone(tz);
  return dt.isValid ? dt : DateTime.now().setZone(DEFAULT_TIMEZONE);
}

export function todayIsoDate(tz: string = DEFAULT_TIMEZONE): string {
  return nowInTz(tz).toISODate()!;
}

export function formatDDMMYYYY(input: string | Date, tz: string = DEFAULT_TIMEZONE): string {
  const dt =
    typeof input === "string"
      ? DateTime.fromISO(input, { zone: tz })
      : DateTime.fromJSDate(input, { zone: tz });
  if (!dt.isValid) return typeof input === "string" ? input : "";
  return dt.toFormat("dd/MM/yyyy");
}

export function formatTime12h(input: string | Date, tz: string = DEFAULT_TIMEZONE): string {
  if (/^\d{2}:\d{2}(:\d{2})?$/.test(String(input))) {
    const [h, m] = String(input).split(":").map(Number);
    const dt = DateTime.fromObject({ hour: h, minute: m }, { zone: tz });
    return dt.isValid ? dt.toFormat("hh:mm a") : String(input);
  }
  const dt =
    typeof input === "string"
      ? DateTime.fromISO(input, { zone: tz })
      : DateTime.fromJSDate(input, { zone: tz });
  if (!dt.isValid) return "";
  return dt.toFormat("hh:mm a");
}

export function formatDateTimeReadable(
  input: string | Date,
  tz: string = DEFAULT_TIMEZONE
): string {
  const dt =
    typeof input === "string"
      ? DateTime.fromISO(input, { zone: tz })
      : DateTime.fromJSDate(input, { zone: tz });
  if (!dt.isValid) return "";
  return dt.toFormat("dd/MM/yyyy, hh:mm a");
}

export function getWeekdayInfo(
  isoDate?: string,
  tz: string = DEFAULT_TIMEZONE
): {
  isoDate: string;
  formattedDate: string;
  malayalamDay: string;
  englishDay: string;
  dayOfWeekIndex: number; // 0 = Sunday .. 6 = Saturday
} {
  const dt = isoDate ? DateTime.fromISO(isoDate, { zone: tz }) : nowInTz(tz);
  const safeDt = dt.isValid ? dt : nowInTz(tz);
  const luxonWeekday = safeDt.weekday; // 1 = Mon .. 7 = Sun
  const dayOfWeekIndex = luxonWeekday === 7 ? 0 : luxonWeekday;
  return {
    isoDate: safeDt.toISODate()!,
    formattedDate: safeDt.toFormat("dd/MM/yyyy"),
    malayalamDay: MALAYALAM_WEEKDAYS[dayOfWeekIndex],
    englishDay: ENGLISH_WEEKDAYS[dayOfWeekIndex],
    dayOfWeekIndex,
  };
}

export function combineDateAndTimeToIso(
  isoDate: string,
  timeHHmm: string,
  tz: string = DEFAULT_TIMEZONE
): string {
  const [hourStr, minuteStr] = timeHHmm.split(":");
  const dt = DateTime.fromISO(isoDate, { zone: tz }).set({
    hour: Number(hourStr || 0),
    minute: Number(minuteStr || 0),
    second: 0,
    millisecond: 0,
  });
  return dt.toISO()!;
}

export function addDaysIso(isoDate: string, days: number, tz: string = DEFAULT_TIMEZONE): string {
  return DateTime.fromISO(isoDate, { zone: tz }).plus({ days }).toISODate()!;
}

export function formatDurationMMSS(totalSeconds: number): string {
  const mins = Math.floor(totalSeconds / 60);
  const secs = Math.floor(totalSeconds % 60);
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

export function buildUpcomingCalendarContext(
  referenceNow: DateTime = nowInTz(DEFAULT_TIMEZONE),
  days: number = 21
): Array<{ isoDate: string; ddmmyyyy: string; englishDay: string; malayalamDay: string }> {
  const list: Array<{ isoDate: string; ddmmyyyy: string; englishDay: string; malayalamDay: string }> = [];
  for (let i = 0; i < days; i++) {
    const dt = referenceNow.plus({ days: i });
    const dow = dt.weekday === 7 ? 0 : dt.weekday;
    list.push({
      isoDate: dt.toISODate()!,
      ddmmyyyy: dt.toFormat("dd/MM/yyyy"),
      englishDay: ENGLISH_WEEKDAYS[dow],
      malayalamDay: MALAYALAM_WEEKDAYS[dow],
    });
  }
  return list;
}
