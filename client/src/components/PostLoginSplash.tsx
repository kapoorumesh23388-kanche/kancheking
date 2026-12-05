import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { SplashView } from "@/components/SplashScreen";

// A short branded "loading" moment (about 2 seconds) right after a player
// signs up or logs in, before the new Home with the game modes appears.
// OnboardingProfile sets the flag; it is read once here and cleared.

export const POST_LOGIN_FLAG = "kk_post_login";

export default function PostLoginSplash() {
  const [location] = useLocation();
  const [show, setShow] = useState(false);

  useEffect(() => {
    if (location !== "/") return;
    let flagged = false;
    try {
      flagged = sessionStorage.getItem(POST_LOGIN_FLAG) === "1";
      if (flagged) sessionStorage.removeItem(POST_LOGIN_FLAG);
    } catch {
      /* storage unavailable: skip the extra splash */
    }
    if (!flagged) return;
    setShow(true);
    const timer = setTimeout(() => setShow(false), 2000);
    return () => clearTimeout(timer);
  }, [location]);

  return show ? <SplashView /> : null;
}
