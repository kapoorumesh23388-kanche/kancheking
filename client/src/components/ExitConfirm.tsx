import { useEffect, useRef, useState } from "react";
import { Capacitor } from "@capacitor/core";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { LEAVE_GAME_EVENT, isInGamePath } from "@/lib/leaveGuard";

// Two confirmations live here:
//
// 1) "Leave this game?"  - while a round can be in progress (AI game,
//    multiplayer, tournament match). Shown when the player taps the header
//    back arrow (website and app) or presses the Android back button.
//
// 2) "Exit Kanche King?" - Android app only: pressing Back on a main screen
//    no longer closes the app instantly.
//
// On other screens the Android back button goes to the previous page as before.
// The Android part does nothing on the website and in older APK builds
// without the @capacitor/app plugin.

const MAIN_SCREENS = ["/", "/modes"];

type Mode = "exit" | "leave" | null;

export default function ExitConfirm() {
  const [mode, setMode] = useState<Mode>(null);
  const modeRef = useRef<Mode>(null);
  modeRef.current = mode;
  const proceedRef = useRef<(() => void) | null>(null);

  // Header back arrow (website and app) asks before leaving a live game.
  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent).detail as { proceed?: () => void } | undefined;
      proceedRef.current = detail?.proceed ?? null;
      setMode("leave");
    };
    window.addEventListener(LEAVE_GAME_EVENT, handler);
    return () => window.removeEventListener(LEAVE_GAME_EVENT, handler);
  }, []);

  // Android hardware back button.
  useEffect(() => {
    try {
      if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable("App")) return;
    } catch {
      return;
    }
    let removeListener: () => void = () => {};
    let cancelled = false;

    import("@capacitor/app")
      .then(async ({ App }) => {
        const handle = await App.addListener("backButton", ({ canGoBack }) => {
          // Back pressed while a question is showing = answer "stay".
          if (modeRef.current) {
            setMode(null);
            return;
          }
          const path = window.location.pathname;
          if (isInGamePath(path)) {
            proceedRef.current = () => window.history.back();
            setMode("leave");
          } else if (MAIN_SCREENS.includes(path) || !canGoBack) {
            // Settings > "Ask before exit" can turn this question off.
            if (localStorage.getItem("exitPromptEnabled") === "false") {
              void exitApp();
            } else {
              setMode("exit");
            }
          } else {
            window.history.back();
          }
        });
        if (cancelled) {
          void handle.remove();
        } else {
          removeListener = () => void handle.remove();
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      removeListener();
    };
  }, []);

  const exitApp = async () => {
    try {
      const { App } = await import("@capacitor/app");
      await App.exitApp();
    } catch {
      /* ignore */
    }
  };

  const confirm = () => {
    if (modeRef.current === "exit") {
      void exitApp();
    } else {
      const proceed = proceedRef.current;
      proceedRef.current = null;
      proceed?.();
    }
  };

  const leaving = mode === "leave";

  return (
    <AlertDialog open={mode !== null} onOpenChange={(open) => !open && setMode(null)}>
      <AlertDialogContent data-testid={leaving ? "dialog-leave-game" : "dialog-exit-confirm"}>
        <AlertDialogHeader>
          <AlertDialogTitle>{leaving ? "Leave this game?" : "Exit Kanche King?"}</AlertDialogTitle>
          <AlertDialogDescription>
            {leaving
              ? "Are you sure you want to leave? The current round will end."
              : "Do you want to close the app?"}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-exit-no">
            {leaving ? "Keep playing" : "No, stay"}
          </AlertDialogCancel>
          <AlertDialogAction onClick={confirm} data-testid="button-exit-yes">
            {leaving ? "Leave" : "Yes, exit"}
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
