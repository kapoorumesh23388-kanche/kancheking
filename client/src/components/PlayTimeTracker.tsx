import { useEffect, useRef } from "react";
import { useLocation } from "wouter";
import { isInGamePath } from "@/lib/leaveGuard";

// Counts ACTIVE play time for the Weekly Lucky Winner program.
// While a signed-in (non-guest) player is on a game screen, the tab is visible
// and they touched the screen in the last 2 minutes, a small ping goes to the
// server every 30 seconds. Idle screens, background tabs and other pages do not count.

const PING_EVERY_MS = 30_000;
const IDLE_AFTER_MS = 120_000;

export default function PlayTimeTracker() {
  const [location] = useLocation();
  const lastTouch = useRef(Date.now());

  useEffect(() => {
    const bump = () => {
      lastTouch.current = Date.now();
    };
    const events = ["pointerdown", "keydown", "touchstart", "scroll"] as const;
    events.forEach((e) => window.addEventListener(e, bump, { passive: true }));
    return () => events.forEach((e) => window.removeEventListener(e, bump));
  }, []);

  useEffect(() => {
    if (!isInGamePath(location)) return;

    const send = () => {
      const userId = localStorage.getItem("userId");
      if (!userId || localStorage.getItem("isGuest") === "true") return;
      if (document.visibilityState !== "visible") return;
      if (Date.now() - lastTouch.current > IDLE_AFTER_MS) return;
      fetch("/api/play-time/ping", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId }),
        keepalive: true,
      }).catch(() => {});
    };

    send();
    const timer = setInterval(send, PING_EVERY_MS);
    return () => clearInterval(timer);
  }, [location]);

  return null;
}
