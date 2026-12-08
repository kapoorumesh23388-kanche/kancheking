import { Capacitor } from "@capacitor/core";
import { TextToSpeech } from "@capacitor-community/text-to-speech";
import { getMasterVolume } from "@/lib/soundSystem";
import { isVoiceOn, setMainSoundSuspended } from "@/lib/mainSound";

export type GameLanguage =
  | "hi" | "en" | "ta" | "te" | "kn" | "ml" | "bn" | "mr" | "gu";

interface VoiceLines {
  oddWin: string[];
  oddLose: string[];
  evenWin: string[];
  evenLose: string[];
  hiding: string[];
  guessOdd: string[];
  guessEven: string[];
}

const VOICE_LINES: Record<GameLanguage, VoiceLines> = {
  hi: {
    oddWin:   ["बधाई हो! कली है, तुम जीत गए!", "कली है! शाबाश, जीत गए!", "कली निकली, तुम जीत गए! वाह!"],
    oddLose:  ["कली है, तुम हार गए!", "हाय! कली थी, अगली बार जीतना!", "कली निकली, हार गए!"],
    evenWin:  ["बधाई हो! जोट्टा है, तुम जीत गए!", "जोट्टा है! शाबाश!", "जोट्टा निकला, तुम जीत गए!"],
    evenLose: ["जोट्टा है, तुम हार गए!", "जोट्टा था, हार गए! अगली बार!", "जोट्टा निकला, हार गए!"],
    hiding:   ["मुट्ठी बंद करो!", "छुपाओ कांचे!", "देखने मत देना!"],
    guessOdd: ["कली! मेरा दांव कली पर!", "कली लगाई!", "विषम — कली बोला!"],
    guessEven:["जोट्टा! मेरा दांव जोट्टा पर!", "जोट्टा लगाया!", "सम — जोट्टा बोला!"],
  },
  en: {
    oddWin:   ["Kali! You win! Congratulations!", "It's Kali — odd! You won!", "Kali hai — you win!"],
    oddLose:  ["Kali! Odd — you lose!", "It's Kali, better luck next time!", "Kali hai — you lost!"],
    evenWin:  ["Jotta! Even — you win!", "It's Jotta — you won! Well done!", "Jotta hai — you win!"],
    evenLose: ["Jotta! Even — you lose!", "It's Jotta, better luck next time!", "Jotta hai — you lost!"],
    hiding:   ["Hide your marbles!", "Close your fist!", "Don't let them see!"],
    guessOdd: ["I guess Kali — odd!", "My bet is Kali!", "Going with Kali!"],
    guessEven:["I guess Jotta — even!", "My bet is Jotta!", "Going with Jotta!"],
  },
  ta: {
    oddWin:   ["வாழ்த்துக்கள்! கலி — நீங்கள் வென்றீர்கள்!"],
    oddLose:  ["கலி — நீங்கள் தோற்றீர்கள்!"],
    evenWin:  ["வாழ்த்துக்கள்! ஜோட்டா — நீங்கள் வென்றீர்கள்!"],
    evenLose: ["ஜோட்டா — நீங்கள் தோற்றீர்கள்!"],
    hiding:   ["மறைத்துக்கொள்ளுங்கள்!"],
    guessOdd: ["கலி என்று சொல்கிறேன்!"],
    guessEven:["ஜோட்டா என்று சொல்கிறேன்!"],
  },
  te: {
    oddWin:   ["అభినందనలు! కలి — మీరు గెలిచారు!"],
    oddLose:  ["కలి — మీరు ఓడిపోయారు!"],
    evenWin:  ["అభినందనలు! జోట్టా — మీరు గెలిచారు!"],
    evenLose: ["జోట్టా — మీరు ఓడిపోయారు!"],
    hiding:   ["దాచండి!"],
    guessOdd: ["కలి అంటున్నాను!"],
    guessEven:["జోట్టా అంటున్నాను!"],
  },
  kn: {
    oddWin:   ["ಅಭಿನಂದನೆಗಳು! ಕಲಿ — ನೀವು ಗೆದ್ದಿರಿ!"],
    oddLose:  ["ಕಲಿ — ನೀವು ಸೋತಿರಿ!"],
    evenWin:  ["ಅಭಿನಂದನೆಗಳು! ಜೋಟ್ಟಾ — ನೀವು ಗೆದ್ದಿರಿ!"],
    evenLose: ["ಜೋಟ್ಟಾ — ನೀವು ಸೋತಿರಿ!"],
    hiding:   ["ಅಡಗಿಸಿ!"],
    guessOdd: ["ಕಲಿ ಎನ್ನುತ್ತೇನೆ!"],
    guessEven:["ಜೋಟ್ಟಾ ಎನ್ನುತ್ತೇನೆ!"],
  },
  ml: {
    oddWin:   ["അഭിനന്ദനങ്ങൾ! കലി — നിങ്ങൾ ജയിച്ചു!"],
    oddLose:  ["കലി — നിങ്ങൾ തോറ്റു!"],
    evenWin:  ["അഭിനന്ദനങ്ങൾ! ജോട്ടാ — നിങ്ങൾ ജയിച്ചു!"],
    evenLose: ["ജോട്ടാ — നിങ്ങൾ തോറ്റു!"],
    hiding:   ["ഒളിപ്പിക്കൂ!"],
    guessOdd: ["കലി എന്ന് ഞാൻ പറയുന്നു!"],
    guessEven:["ജോട്ടാ എന്ന് ഞാൻ പറയുന്നു!"],
  },
  bn: {
    oddWin:   ["অভিনন্দন! কালি — তুমি জিতেছ!"],
    oddLose:  ["কালি — তুমি হেরেছ!"],
    evenWin:  ["অভিনন্দন! জোট্টা — তুমি জিতেছ!"],
    evenLose: ["জোট্টা — তুমি হেরেছ!"],
    hiding:   ["লুকিয়ে ফেলো!"],
    guessOdd: ["কালি বলছি!"],
    guessEven:["জোট্টা বলছি!"],
  },
  mr: {
    oddWin:   ["अभिनंदन! काळी — तुम्ही जिंकलात!"],
    oddLose:  ["काळी — तुम्ही हरलात!"],
    evenWin:  ["अभिनंदन! जोट्टा — तुम्ही जिंकलात!"],
    evenLose: ["जोट्टा — तुम्ही हरलात!"],
    hiding:   ["लपवा!"],
    guessOdd: ["काळी म्हणतो!"],
    guessEven:["जोट्टा म्हणतो!"],
  },
  gu: {
    oddWin:   ["અભિનંદન! કળી — તમે જીત્યા!"],
    oddLose:  ["કળી — તમે હાર્યા!"],
    evenWin:  ["અભિનંદન! જોટ્ટા — તમે જીત્યા!"],
    evenLose: ["જોટ્ટા — તમે હાર્યા!"],
    hiding:   ["છુપાવો!"],
    guessOdd: ["કળી કહું છું!"],
    guessEven:["જોટ્ટા કહું છું!"],
  },
};

export const LANGUAGE_NAMES: Record<GameLanguage, string> = {
  hi: "हिंदी", en: "English", ta: "தமிழ்", te: "తెలుగు",
  kn: "ಕನ್ನಡ", ml: "മലയാളം", bn: "বাংলা", mr: "मराठी", gu: "ગુજરાતી",
};

const LANG_CODES: Record<GameLanguage, string> = {
  hi: "hi-IN", en: "en-IN", ta: "ta-IN", te: "te-IN",
  kn: "kn-IN", ml: "ml-IN", bn: "bn-IN", mr: "mr-IN", gu: "gu-IN",
};

function pick<T>(arr: T[]): T {
  return arr[Math.floor(Math.random() * arr.length)];
}

function isAndroidWebView(): boolean {
  if (typeof window === "undefined") return false;
  const ua = navigator.userAgent || "";
  return ua.includes("Android") && (ua.includes("wv") || ua.includes("WebView"));
}

// True only inside the actual Capacitor-wrapped app (Play Store build),
// never in a regular mobile/desktop browser tab — even on Android Chrome.
function isNativeApp(): boolean {
  try {
    return Capacitor.isNativePlatform();
  } catch {
    return false;
  }
}

// Voices preload on module load (browser-only path).
// Wrapped in try/catch: on some Capacitor/Android WebView builds,
// touching speechSynthesis at module-load time can throw synchronously,
// which would otherwise crash this entire module's import and break
// every caller (including result SFX) - not just the voice feature.
let speechSynthesisSupported = false;
try {
  if (!isNativeApp() && typeof window !== "undefined" && "speechSynthesis" in window) {
    window.speechSynthesis.getVoices();
    window.speechSynthesis.onvoiceschanged = () => {
      try { window.speechSynthesis.getVoices(); } catch {}
    };
    speechSynthesisSupported = true;
  }
} catch (e) {
  console.warn("speechSynthesis unavailable on this device:", e);
  speechSynthesisSupported = false;
}

// Callback registry so GamePlay can mute/unmute SFX around voice
type VoidFn = () => void;
let onSpeakStart: VoidFn | null = null;
let onSpeakEnd: VoidFn | null = null;

export function setSpeakCallbacks(onStart: VoidFn, onEnd: VoidFn) {
  onSpeakStart = onStart;
  onSpeakEnd = onEnd;
}

// Inside the native Android app, the browser's Web Speech API
// (speechSynthesis) is unreliable / silently does nothing on many
// WebView builds. Instead we call the device's own native
// text-to-speech engine through the @capacitor-community/text-to-speech
// plugin, which works the same way a normal Android app's TTS does.
function speakNative(text: string, lang: string, callEndOnce: VoidFn, safetyTimer: ReturnType<typeof setTimeout>) {
  TextToSpeech.speak({
    text,
    lang,
    rate: 0.85,
    pitch: 1.0,
    volume: getMasterVolume(),
    category: "ambient",
  })
    .then(() => {
      clearTimeout(safetyTimer);
      callEndOnce();
    })
    .catch((e: unknown) => {
      console.warn("Native TTS error:", e);
      clearTimeout(safetyTimer);
      callEndOnce();
    });
}

// While a voice announcement is spoken the background music pauses, then
// continues a moment after the voice ends.
let speakToken = 0;

function speakWithRetry(text: string, lang: string, retries = 4) {
  // Respect Settings: Voice Off or Volume 0 = no voice announcements.
  if (!isVoiceOn() || getMasterVolume() <= 0) return;
  const myToken = ++speakToken;
  setMainSoundSuspended(true);
  // Always notify GamePlay first, with its own safety net, BEFORE
  // touching speechSynthesis at all. This guarantees SFX gets unmuted
  // even if speechSynthesis access itself throws synchronously below
  // (seen on some Capacitor/Android WebView builds).
  if (onSpeakStart) onSpeakStart();
  let endCalled = false;
  const callEndOnce = () => {
    if (endCalled) return;
    endCalled = true;
    if (onSpeakEnd) onSpeakEnd();
    setTimeout(() => {
      if (myToken === speakToken) setMainSoundSuspended(false);
    }, 500);
  };

  // Native app path: use the device's real TTS engine via the plugin.
  if (isNativeApp()) {
    const safetyTimer = setTimeout(callEndOnce, 6000);
    speakNative(text, lang, callEndOnce, safetyTimer);
    return;
  }

  const safetyNetMs = isAndroidWebView() ? 1800 : 6000;
  const safetyTimer = setTimeout(callEndOnce, safetyNetMs);

  if (!speechSynthesisSupported || typeof window === "undefined" || !("speechSynthesis" in window)) {
    clearTimeout(safetyTimer);
    callEndOnce();
    return;
  }

  try {
    window.speechSynthesis.cancel();
  } catch (e) {
    console.warn("speechSynthesis.cancel() threw:", e);
    clearTimeout(safetyTimer);
    callEndOnce();
    return;
  }

  let attempted = 0;
  // Android WebView speechSynthesis is unreliable on many builds (silently
  // does nothing, no onstart/onerror at all). Don't burn multiple retries
  // and multi-second timeouts here - try once quickly, and let the safety
  // net above unmute SFX fast if it's truly broken on this device.
  const maxAttempts = isAndroidWebView() ? 1 : retries;

  const attempt = () => {
    attempted++;

    let utter: SpeechSynthesisUtterance;
    try {
      utter = new SpeechSynthesisUtterance(text);
    } catch (e) {
      console.warn("Failed to create SpeechSynthesisUtterance:", e);
      clearTimeout(safetyTimer);
      callEndOnce();
      return;
    }
    utter.lang = lang;
    utter.rate = 0.85;
    utter.pitch = 1.0;
    utter.volume = getMasterVolume();

    if (!isAndroidWebView()) {
      const voices = window.speechSynthesis.getVoices();
      const langCode = lang.split("-")[0];
      const voice =
        voices.find(v => v.lang === lang && v.name.toLowerCase().includes("india")) ||
        voices.find(v => v.lang === lang) ||
        voices.find(v => v.lang.startsWith(langCode));
      if (voice) utter.voice = voice;
    }

    utter.onend = () => {
      clearTimeout(safetyTimer);
      callEndOnce();
    };

    utter.onerror = (e) => {
      console.warn("TTS error:", e.error, "attempt:", attempted);
      if (attempted < maxAttempts) {
        setTimeout(attempt, 300);
      } else {
        clearTimeout(safetyTimer);
        callEndOnce();
      }
    };

    try {
      if (window.speechSynthesis.paused) window.speechSynthesis.resume();
      window.speechSynthesis.speak(utter);
    } catch (e) {
      console.warn("TTS speak() threw:", e);
      if (attempted < maxAttempts) setTimeout(attempt, 300);
      else { clearTimeout(safetyTimer); callEndOnce(); }
    }
  };

  // Wait for voices to be available
  try {
    const voices = window.speechSynthesis.getVoices();
    if (voices.length > 0) {
      attempt();
    } else {
      window.speechSynthesis.onvoiceschanged = () => {
        window.speechSynthesis.onvoiceschanged = null;
        attempt();
      };
      // Fallback if onvoiceschanged never fires
      setTimeout(() => {
        try {
          if (!window.speechSynthesis.speaking) attempt();
        } catch (e) {
          console.warn("speechSynthesis.speaking check threw:", e);
          clearTimeout(safetyTimer);
          callEndOnce();
        }
      }, 600);
    }
  } catch (e) {
    console.warn("getVoices() threw:", e);
    clearTimeout(safetyTimer);
    callEndOnce();
  }
}

function speak(text: string, lang: string) {
  speakWithRetry(text, lang, 4);
}

export function announceResult(isOdd: boolean, playerWon: boolean, language: GameLanguage) {
  const lines = VOICE_LINES[language];
  let text: string;
  if (isOdd && playerWon)        text = pick(lines.oddWin);
  else if (isOdd && !playerWon)  text = pick(lines.oddLose);
  else if (!isOdd && playerWon)  text = pick(lines.evenWin);
  else                           text = pick(lines.evenLose);
  speak(text, LANG_CODES[language]);
}

export function announceHiding(language: GameLanguage) {
  speak(pick(VOICE_LINES[language].hiding), LANG_CODES[language]);
}

export function announceGuess(isOdd: boolean, language: GameLanguage) {
  const lines = VOICE_LINES[language];
  speak(isOdd ? pick(lines.guessOdd) : pick(lines.guessEven), LANG_CODES[language]);
}

export function announceWin(_language: GameLanguage) {}
export function announceLose(_language: GameLanguage) {}
