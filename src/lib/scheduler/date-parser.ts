import { DateTime } from "luxon";
import { DEFAULT_TIMEZONE } from "@/lib/datetime";

export interface ParsedDateResult {
  isoDate: string | null;
  formattedDate: string | null;
  ambiguous: boolean;
  reason?: string;
  matchedExpression?: string;
}

export interface ParsedTimeResult {
  time24: string | null; // "HH:mm"
  ambiguous: boolean;
  matchedExpression?: string;
}

const WEEKDAY_TOKENS: Array<{ luxonWeekday: number; patterns: RegExp[] }> = [
  {
    luxonWeekday: 1, // Monday
    patterns: [/തിങ്കളാഴ്ച/i, /തിങ്കൾ/i, /\bmonday\b/i, /\bmon\b/i, /\bthingal\b/i],
  },
  {
    luxonWeekday: 2, // Tuesday
    patterns: [/ചൊവ്വാഴ്ച/i, /ചൊവ്വ/i, /\btuesday\b/i, /\btue\b/i, /\bchovva\b/i],
  },
  {
    luxonWeekday: 3, // Wednesday
    patterns: [/ബുധനാഴ്ച/i, /ബുധൻ/i, /\bwednesday\b/i, /\bwed\b/i, /\bbudhan\b/i],
  },
  {
    luxonWeekday: 4, // Thursday
    patterns: [/വ്യാഴാഴ്ച/i, /വ്യാഴം/i, /\bthursday\b/i, /\bthu\b/i, /\bvyazham\b/i],
  },
  {
    luxonWeekday: 5, // Friday
    patterns: [/വെള്ളിയാഴ്ച/i, /വെള്ളി/i, /\bfriday\b/i, /\bfri\b/i, /\bvelli\b/i],
  },
  {
    luxonWeekday: 6, // Saturday
    patterns: [/ശനിയാഴ്ച/i, /ശനി/i, /\bsaturday\b/i, /\bsat\b/i, /\bshani\b/i],
  },
  {
    luxonWeekday: 7, // Sunday
    patterns: [/ഞായറാഴ്ച/i, /ഞായർ/i, /\bsunday\b/i, /\bsun\b/i, /\bnjayar\b/i],
  },
];

const MALAYALAM_NUMBER_WORDS: Record<string, number> = {
  ഒന്ന്: 1,
  ഒരു: 1,
  രണ്ട്: 2,
  രണ്ടു: 2,
  മൂന്ന്: 3,
  മൂന്നു: 3,
  നാല്: 4,
  നാലു: 4,
  അഞ്ച്: 5,
  അഞ്ചു: 5,
  ആറ്: 6,
  ആറു: 6,
  ഏഴ്: 7,
  ഏഴു: 7,
  എട്ട്: 8,
  എട്ടു: 8,
  ഒമ്പത്: 9,
  ഒൻപത്: 9,
  പത്ത്: 10,
  പത്തു: 10,
  പതിനൊന്ന്: 11,
  പന്ത്രണ്ട്: 12,
};

const MONTH_NAME_MAP: Record<string, number> = {
  january: 1, jan: 1, ജനുവരി: 1,
  february: 2, feb: 2, ഫെബ്രുവരി: 2,
  march: 3, mar: 3, മാർച്ച്: 3,
  april: 4, apr: 4, ഏപ്രിൽ: 4,
  may: 5, മേയ്: 5,
  june: 6, jun: 6, ജൂൺ: 6,
  july: 7, jul: 7, ജൂലൈ: 7,
  august: 8, aug: 8, ഓഗസ്റ്റ്: 8,
  september: 9, sep: 9, sept: 9, സെപ്റ്റംബർ: 9,
  october: 10, oct: 10, ഒക്ടോബർ: 10,
  november: 11, nov: 11, നവംബർ: 11,
  december: 12, dec: 12, ഡിസംബർ: 12,
};

/**
 * Resolves a Malayalam, Manglish, or English date expression relative to `referenceDate`
 * in the target timezone (default: Asia/Kolkata).
 */
export function resolveMalayalamDateReference(
  text: string,
  referenceNow: DateTime = DateTime.now().setZone(DEFAULT_TIMEZONE)
): ParsedDateResult {
  const tzNow = referenceNow.setZone(DEFAULT_TIMEZONE);
  const input = text.trim();

  // 1. Explicit DD/MM/YYYY or DD-MM-YYYY
  const dmyMatch = input.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})\b/);
  if (dmyMatch) {
    const [, d, m, y] = dmyMatch;
    const dt = DateTime.fromObject(
      { year: Number(y), month: Number(m), day: Number(d) },
      { zone: DEFAULT_TIMEZONE }
    );
    if (dt.isValid) {
      return {
        isoDate: dt.toISODate()!,
        formattedDate: dt.toFormat("dd/MM/yyyy"),
        ambiguous: false,
        matchedExpression: dmyMatch[0],
      };
    }
  }

  // 2. Explicit YYYY-MM-DD
  const isoMatch = input.match(/\b(\d{4})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const dt = DateTime.fromISO(isoMatch[0], { zone: DEFAULT_TIMEZONE });
    if (dt.isValid) {
      return {
        isoDate: dt.toISODate()!,
        formattedDate: dt.toFormat("dd/MM/yyyy"),
        ambiguous: false,
        matchedExpression: isoMatch[0],
      };
    }
  }

  // 3. "ഈ മാസം 25-ാം തീയതി" / "ഈ മാസം 25" / "this month 25th"
  const thisMonthDay = input.match(
    /(?:ഈ\s*മാസം|this\s*month)\s*(\d{1,2})(?:-?(?:ാം\s*തീയതി|th|st|nd|rd))?/i
  );
  if (thisMonthDay) {
    const dayNum = Number(thisMonthDay[1]);
    const dt = tzNow.set({ day: dayNum });
    if (dt.isValid && dt.month === tzNow.month) {
      return {
        isoDate: dt.toISODate()!,
        formattedDate: dt.toFormat("dd/MM/yyyy"),
        ambiguous: false,
        matchedExpression: thisMonthDay[0],
      };
    }
    return {
      isoDate: null,
      formattedDate: null,
      ambiguous: true,
      reason: `Day ${dayNum} is invalid for current month.`,
      matchedExpression: thisMonthDay[0],
    };
  }

  // 4. "അടുത്ത മാസം 10" / "next month 10th"
  const nextMonthDay = input.match(
    /(?:അടുത്ത\s*മാസം|next\s*month)\s*(\d{1,2})(?:-?(?:ാം\s*തീയതി|th|st|nd|rd))?/i
  );
  if (nextMonthDay) {
    const dayNum = Number(nextMonthDay[1]);
    const nextM = tzNow.plus({ months: 1 });
    const dt = nextM.set({ day: dayNum });
    if (dt.isValid && dt.month === nextM.month) {
      return {
        isoDate: dt.toISODate()!,
        formattedDate: dt.toFormat("dd/MM/yyyy"),
        ambiguous: false,
        matchedExpression: nextMonthDay[0],
      };
    }
  }

  // 5. Named month + day ("ഡിസംബർ 20", "December 20", "20 December")
  for (const [monthToken, monthNum] of Object.entries(MONTH_NAME_MAP)) {
    const mAfter = input.match(new RegExp(`${monthToken}\\s+(\\d{1,2})(?:st|nd|rd|th|-?ാം)?`, "i"));
    const mBefore = input.match(new RegExp(`(\\d{1,2})(?:st|nd|rd|th|-?ാം)?\\s+${monthToken}`, "i"));
    const match = mAfter || mBefore;
    if (match) {
      const dayNum = Number(match[1]);
      let candidate = DateTime.fromObject(
        { year: tzNow.year, month: monthNum, day: dayNum },
        { zone: DEFAULT_TIMEZONE }
      );
      if (candidate.isValid && candidate.startOf("day") < tzNow.startOf("day")) {
        candidate = candidate.plus({ years: 1 });
      }
      if (candidate.isValid) {
        return {
          isoDate: candidate.toISODate()!,
          formattedDate: candidate.toFormat("dd/MM/yyyy"),
          ambiguous: false,
          matchedExpression: match[0],
        };
      }
    }
  }

  // 6. Relative day keywords: Day after tomorrow -> Tomorrow -> Today -> Yesterday
  if (/മറ്റന്നാൾ|day\s*after\s*tomorrow|mattannal/i.test(input)) {
    const dt = tzNow.plus({ days: 2 });
    return {
      isoDate: dt.toISODate()!,
      formattedDate: dt.toFormat("dd/MM/yyyy"),
      ambiguous: false,
      matchedExpression: "മറ്റന്നാൾ / day after tomorrow",
    };
  }
  if (/നാളെ|tomorrow|nale/i.test(input)) {
    const dt = tzNow.plus({ days: 1 });
    return {
      isoDate: dt.toISODate()!,
      formattedDate: dt.toFormat("dd/MM/yyyy"),
      ambiguous: false,
      matchedExpression: "നാളെ / tomorrow",
    };
  }
  if (/ഇന്ന്|ഇന്നേ|today|innu/i.test(input)) {
    return {
      isoDate: tzNow.toISODate()!,
      formattedDate: tzNow.toFormat("dd/MM/yyyy"),
      ambiguous: false,
      matchedExpression: "ഇന്ന് / today",
    };
  }
  if (/ഇന്നലെ|yesterday|innale/i.test(input)) {
    const dt = tzNow.minus({ days: 1 });
    return {
      isoDate: dt.toISODate()!,
      formattedDate: dt.toFormat("dd/MM/yyyy"),
      ambiguous: false,
      matchedExpression: "ഇന്നലെ / yesterday",
    };
  }

  // 7. Weekday expressions with optional "ഈ" (this) / "അടുത്ത" (next)
  const hasNextModifier = /അടുത്ത|next\b/i.test(input);
  const hasThisModifier = /ഈ\s+|this\b/i.test(input);

  for (const weekday of WEEKDAY_TOKENS) {
    for (const pat of weekday.patterns) {
      const m = input.match(pat);
      if (m) {
        const currentDow = tzNow.weekday; // 1=Mon .. 7=Sun
        let diff = weekday.luxonWeekday - currentDow;
        if (hasNextModifier) {
          // Next week's occurrence if diff <= 0, or if user explicitly said "next <weekday>"
          if (diff <= 0) {
            diff += 7;
          } else if (diff <= 6) {
            // If today is Monday and user says "next Friday", in conversational speech if diff > 0 it could mean upcoming Friday or Friday of next week.
            // Wait: if today is Mon and Friday is in 4 days, "അടുത്ത വെള്ളിയാഴ്ച" usually means the upcoming Friday unless "ഈ ആഴ്ച" vs "അടുത്ത ആഴ്ച".
            // Let's keep upcoming occurrence when diff > 0, and next week when diff <= 0, unless "next week" is explicitly stated!
            if (/അടുത്ത\s*ആഴ്ച|next\s*week/i.test(input)) {
              diff += 7;
            }
          }
        } else if (hasThisModifier) {
          if (diff < 0) diff += 7;
        } else {
          // Bare weekday ("വെള്ളിയാഴ്ച"): upcoming occurrence (if today IS Friday, assume upcoming next Friday unless "today" mentioned; or today if diff === 0? Wait: "വെള്ളിയാഴ്ച കോഴിക്കോട് പോകണം" on Friday usually means today or next Friday — if diff < 0 -> +7, if diff === 0 -> 0 unless past)
          if (diff < 0) diff += 7;
        }

        const target = tzNow.plus({ days: diff });
        return {
          isoDate: target.toISODate()!,
          formattedDate: target.toFormat("dd/MM/yyyy"),
          ambiguous: false,
          matchedExpression: m[0],
        };
      }
    }
  }

  // 8. "അടുത്ത ആഴ്ച" / "next week" (ambiguous day unless weekday given)
  if (/അടുത്ത\s*ആഴ്ച|next\s*week/i.test(input)) {
    return {
      isoDate: tzNow.plus({ weeks: 1 }).startOf("week").toISODate()!,
      formattedDate: tzNow.plus({ weeks: 1 }).startOf("week").toFormat("dd/MM/yyyy"),
      ambiguous: true,
      reason: "Next week specified without an exact weekday.",
      matchedExpression: "next week",
    };
  }

  // 9. "അടുത്ത മാസം" / "next month" without specific day
  if (/അടുത്ത\s*മാസം|next\s*month/i.test(input)) {
    const dt = tzNow.plus({ months: 1 }).startOf("month");
    return {
      isoDate: dt.toISODate()!,
      formattedDate: dt.toFormat("dd/MM/yyyy"),
      ambiguous: true,
      reason: "Next month specified without an exact date.",
      matchedExpression: "next month",
    };
  }

  // 10. Bare ordinal date like "25-ാം തീയതി" or "on the 25th"
  const bareOrdinal = input.match(/\b(\d{1,2})(?:-?ാം\s*തീയതി|th|st|nd|rd)\b/i);
  if (bareOrdinal) {
    const dayNum = Number(bareOrdinal[1]);
    let candidate = tzNow.set({ day: dayNum });
    if (candidate.isValid && candidate.startOf("day") < tzNow.startOf("day")) {
      candidate = candidate.plus({ months: 1 });
    }
    if (candidate.isValid) {
      return {
        isoDate: candidate.toISODate()!,
        formattedDate: candidate.toFormat("dd/MM/yyyy"),
        ambiguous: false,
        matchedExpression: bareOrdinal[0],
      };
    }
  }

  return {
    isoDate: null,
    formattedDate: null,
    ambiguous: true,
    reason: "No explicit date found in expression.",
  };
}

/**
 * Resolves a Malayalam/English time expression to 24h "HH:mm".
 */
export function parseMalayalamTimeReference(text: string): ParsedTimeResult {
  const input = text.trim();

  // Period indicators in Malayalam & English
  const isMorning = /രാവിലെ|morning|\bam\b/i.test(input);
  const isAfternoon = /ഉച്ചയ്ക്ക്|ഉച്ചക്ക്|ഉച്ച|afternoon/i.test(input);
  const isEvening = /വൈകുന്നേരം|വൈകിട്ട്|സന്ധ്യയ്ക്ക്|evening/i.test(input);
  const isNight = /രാത്രി|night/i.test(input);
  const isPMExplicit = /\bpm\b/i.test(input);
  const isAMExplicit = /\bam\b/i.test(input);

  // 1. Numeric time: "10:30 AM", "8 മണിക്ക്", "10.30", "14:00"
  const numTimeMatch = input.match(
    /(\d{1,2})(?:[:.](\d{2}))?\s*(?:am|pm|മണിക്ക്|മണി|a\.m\.|p\.m\.)?/i
  );

  // Make sure we don't accidentally match a date number (like "25-ാം തീയതി" or "12/14/2026")
  const explicitTimePattern =
    /(?:രാവിലെ|ഉച്ചയ്ക്ക്|ഉച്ചക്ക്|ഉച്ച|വൈകുന്നേരം|വൈകിട്ട്|രാത്രി)?\s*(\d{1,2})(?:[:.](\d{2}))?\s*(?:am|pm|a\.m\.|p\.m\.|മണിക്ക്|മണി)/i;
  const colonTimePattern = /\b([01]?\d|2[0-3]):([0-5]\d)\b/;

  const mExplicit = input.match(explicitTimePattern);
  const mColon = input.match(colonTimePattern);
  const matched = mExplicit || mColon;

  let hour: number | null = null;
  let minute = 0;
  let matchedStr: string | undefined;

  if (matched) {
    hour = Number(matched[1]);
    minute = matched[2] ? Number(matched[2]) : 0;
    matchedStr = matched[0];
  } else {
    // Try Malayalam number word + മണി
    for (const [word, val] of Object.entries(MALAYALAM_NUMBER_WORDS)) {
      const reg = new RegExp(`${word}\\s*(?:മണിക്ക്|മണി|അര)`, "i");
      const wm = input.match(reg);
      if (wm) {
        hour = val;
        minute = /അര/.test(wm[0]) ? 30 : 0;
        matchedStr = wm[0];
        break;
      }
    }
  }

  // Fallback check if only `numTimeMatch` had AM/PM or period prefix attached
  if (hour === null && numTimeMatch && (isAMExplicit || isPMExplicit)) {
    hour = Number(numTimeMatch[1]);
    minute = numTimeMatch[2] ? Number(numTimeMatch[2]) : 0;
    matchedStr = numTimeMatch[0];
  }

  if (hour === null || hour > 23 || minute > 59) {
    return { time24: null, ambiguous: true };
  }

  // Convert 12h to 24h using period markers
  if (isPMExplicit || isAfternoon || isEvening || isNight) {
    if (hour >= 1 && hour <= 11) {
      // Wait: "രാത്രി 12" is 00:00, "ഉച്ചയ്ക്ക് 12" is 12:00, "രാത്രി 9" is 21:00
      if (isNight && hour === 12) hour = 0;
      else hour += 12;
    }
  } else if (isAMExplicit || isMorning) {
    if (hour === 12) hour = 0;
  } else if (!mColon && hour >= 1 && hour <= 12) {
    // Bare "8 മണിക്ക്" without AM/PM/രാവിലെ/വൈകുന്നേരം is ambiguous if no 24h colon format
    return {
      time24: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
      ambiguous: true,
      matchedExpression: matchedStr,
    };
  }

  return {
    time24: `${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}`,
    ambiguous: false,
    matchedExpression: matchedStr,
  };
}
