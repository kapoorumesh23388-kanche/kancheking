// The ONE game sound: a looping background track for the whole app.
// On/Off = speaker icon on Home or the Game Sound switch in Settings.
// Volume = Settings slider. Everything else (effects, voice) is removed.

const TRACK = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3";

let audio: HTMLAudioElement | null = null;
let suspended = false; // temporary pause (e.g. recording a voice message)
let armed = false;

const isOn = () => localStorage.getItem("musicEnabled") !== "false";
const volumeLevel = () => {
  const v = parseInt(localStorage.getItem("volume") ?? "70", 10);
  return (isNaN(v) ? 70 : Math.max(0, Math.min(100, v))) / 100 * 0.45;
};

function el(): HTMLAudioElement {
  if (!audio) {
    audio = new Audio(TRACK);
    audio.loop = true;
  }
  audio.volume = volumeLevel();
  return audio;
}

function emit() {
  window.dispatchEvent(new Event("kk:sound-change"));
}

function sync() {
  const a = el();
  if (isOn() && !suspended) a.play().catch(() => {});
  else a.pause();
}

export function isMainSoundOn(): boolean {
  return isOn();
}

export function setMainSoundOn(on: boolean) {
  localStorage.setItem("musicEnabled", String(on));
  sync();
  emit();
}

// Voice announcements have their own On/Off (separate from the music).
export function isVoiceOn(): boolean {
  return localStorage.getItem("voiceEnabled") !== "false";
}

export function setVoiceOn(on: boolean) {
  localStorage.setItem("voiceEnabled", String(on));
  emit();
}

export function toggleMainSound() {
  setMainSoundOn(!isOn());
}

export function setMainVolume(percent: number) {
  localStorage.setItem("volume", String(percent));
  if (audio) audio.volume = volumeLevel();
}

export function setMainSoundSuspended(value: boolean) {
  suspended = value;
  sync();
}

/** Call once at app start. Browsers/WebView need a first tap before audio can play. */
export function initMainSound() {
  if (armed) return;
  armed = true;
  const start = () => {
    if (!isOn() || suspended) return;
    el()
      .play()
      .then(() => {
        document.removeEventListener("pointerdown", start);
        document.removeEventListener("touchstart", start);
        document.removeEventListener("click", start);
      })
      .catch(() => {});
  };
  document.addEventListener("pointerdown", start);
  document.addEventListener("touchstart", start);
  document.addEventListener("click", start);
  document.addEventListener("visibilitychange", () => {
    if (document.hidden) audio?.pause();
    else sync();
  });
}
