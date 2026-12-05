// Full-screen splash/loading screen shown when the app first opens
// (e.g. right when the Play Store app launches).
//
// It waits for BOTH:
//   1. `minDurationMs` to elapse (keeps the branded splash pacing/feel)
//   2. `isAppReady` to become true (the app has finished its startup checks
//      and the window has fully loaded: images, fonts and so on)
// Whichever finishes later decides when onComplete() fires, so a slow
// connection never drops the player onto a half-loaded screen.
// See App.tsx for how it is wired in before the normal onboarding/home flow.
//
// SplashView is only the picture (no timers). PostLoginSplash.tsx reuses it for
// the short "loading" moment right after a player signs in.
import { useEffect, useState } from "react";

interface SplashScreenProps {
  onComplete: () => void;
  isAppReady: boolean;
  minDurationMs?: number;
}

// Decorative floating marbles (pure CSS, no images): left %, top %, size px, colours, delay s
const MARBLES = [
  { l: 12, t: 14, s: 26, c: "#9dffc0,#17a34a", d: 0 },
  { l: 82, t: 18, s: 20, c: "#ffe9a6,#e0a216", d: 0.6 },
  { l: 70, t: 70, s: 30, c: "#9dffc0,#17a34a", d: 1.1 },
  { l: 18, t: 66, s: 22, c: "#ffe9a6,#e0a216", d: 0.3 },
  { l: 88, t: 46, s: 16, c: "#9dffc0,#17a34a", d: 1.6 },
  { l: 6, t: 40, s: 18, c: "#ffe9a6,#e0a216", d: 0.9 },
];

export function SplashView() {
  return (
    <div
      className="fixed inset-0 z-[9999] flex flex-col items-center justify-center overflow-hidden text-center"
      style={{ background: "#0a0614" }}
      data-testid="screen-splash"
    >
      <div className="kk-backdrop-fill" aria-hidden="true" />

      {MARBLES.map((m, i) => (
        <span
          key={i}
          aria-hidden="true"
          className="kk-float absolute rounded-full"
          style={{
            left: `${m.l}%`,
            top: `${m.t}%`,
            width: m.s,
            height: m.s,
            background: `radial-gradient(circle at 30% 30%, ${m.c})`,
            boxShadow: "0 0 18px rgba(43,211,107,0.35)",
            animationDelay: `${m.d}s`,
          }}
        />
      ))}

      <div className="relative flex flex-col items-center px-6">
        <img
          src="/kanche-logo.webp"
          alt="Kanche King"
          className="kk-pulse"
          style={{
            width: "clamp(120px, 34vw, 180px)",
            height: "clamp(120px, 34vw, 180px)",
            borderRadius: 36,
            boxShadow: "0 0 60px rgba(43,211,107,0.55), 0 10px 30px rgba(0,0,0,0.6)",
          }}
        />
        <h1
          style={{
            marginTop: 22,
            fontSize: "clamp(34px, 9vw, 54px)",
            fontWeight: 800,
            letterSpacing: 1,
            lineHeight: 1.1,
            background: "linear-gradient(180deg,#ffe28a,#f5b82e)",
            WebkitBackgroundClip: "text",
            backgroundClip: "text",
            color: "transparent",
          }}
        >
          KANCHE KING
        </h1>
        <p style={{ marginTop: 6, color: "rgba(255,255,255,0.85)", fontSize: "clamp(13px, 3.6vw, 17px)" }}>
          Kali Jotta &middot; the classic marble game
        </p>
      </div>

      <div className="absolute flex flex-col items-center gap-3" style={{ bottom: "9vh" }}>
        <div className="kk-spinner" role="status" aria-label="Loading" />
        <span style={{ color: "rgba(255,255,255,0.8)", fontSize: 14 }}>Loading...</span>
      </div>
    </div>
  );
}

export default function SplashScreen({ onComplete, isAppReady, minDurationMs = 2500 }: SplashScreenProps) {
  const [minTimeElapsed, setMinTimeElapsed] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setMinTimeElapsed(true), minDurationMs);
    return () => clearTimeout(timer);
  }, [minDurationMs]);

  useEffect(() => {
    if (minTimeElapsed && isAppReady) {
      onComplete();
    }
  }, [minTimeElapsed, isAppReady, onComplete]);

  return <SplashView />;
}
