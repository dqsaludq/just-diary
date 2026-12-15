import type { LanguageCode } from "@/types/database";

export interface UIStrings {
  appName: string;
  nav: {
    diary: string;
    tasks: string;
    calendar: string;
    settings: string;
  };
  common: {
    speakNow: string;
    recording: string;
    paused: string;
    pause: string;
    resume: string;
    stop: string;
    save: string;
    cancel: string;
    delete: string;
    edit: string;
    search: string;
    loading: string;
    logout: string;
    today: string;
  };
  diary: {
    title: string;
    promptQuestion: string;
    newEntry: string;
    saveEntry: string;
    noEntries: string;
    futureDisabledHint: string;
  };
}

export const TRANSLATIONS: Record<LanguageCode, UIStrings> = {
  ml: {
    appName: "Just Diary",
    nav: {
      diary: "ഡയറി",
      tasks: "ടാസ്കുകൾ",
      calendar: "കലണ്ടർ",
      settings: "സെറ്റിംഗ്സ്",
    },
    common: {
      speakNow: "സംസാരിക്കുക",
      recording: "റെക്കോർഡ് ചെയ്യുന്നു...",
      paused: "താൽക്കാലികമായി നിർത്തി",
      pause: "താൽക്കാലികം",
      resume: "തുടരുക",
      stop: "നിർത്തുക",
      save: "സേവ് ചെയ്യുക",
      cancel: "റദ്ദാക്കുക",
      delete: "ഡിലീറ്റ്",
      edit: "എഡിറ്റ്",
      search: "തിരയുക",
      loading: "ലോഡ് ചെയ്യുന്നു...",
      logout: "ലോഗ് ഔട്ട്",
      today: "ഇന്ന്",
    },
    diary: {
      title: "ഡയറി",
      promptQuestion: "ഇന്ന് നിങ്ങൾ എന്തൊക്കെയാണ് ചെയ്തത്?",
      newEntry: "പുതിയ കുറിപ്പ്",
      saveEntry: "സേവ് ചെയ്യുക",
      noEntries: "ഈ തീയതിയിൽ ഡയറി കുറിപ്പുകളൊന്നുമില്ല.",
      futureDisabledHint: "ഭാവി തീയതികൾ ഡയറിയിൽ ലഭ്യമല്ല. ഭാവി കാര്യങ്ങൾ ടാസ്കുകളിലോ കലണ്ടറിലോ ചേർക്കുക.",
    },
  },
  en: {
    appName: "Just Diary",
    nav: {
      diary: "Diary",
      tasks: "Tasks",
      calendar: "Calendar",
      settings: "Settings",
    },
    common: {
      speakNow: "Voice",
      recording: "Recording...",
      paused: "Paused",
      pause: "Pause",
      resume: "Resume",
      stop: "Stop",
      save: "Save",
      cancel: "Cancel",
      delete: "Delete",
      edit: "Edit",
      search: "Search",
      loading: "Loading...",
      logout: "Sign out",
      today: "Today",
    },
    diary: {
      title: "Diary",
      promptQuestion: "What did you do today?",
      newEntry: "Add Entry",
      saveEntry: "Save",
      noEntries: "No diary entries for this date yet.",
      futureDisabledHint: "Future dates are disabled in Diary. Add future plans in Tasks or Calendar.",
    },
  },
};
