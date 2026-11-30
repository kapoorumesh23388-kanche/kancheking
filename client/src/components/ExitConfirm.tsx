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

// Android app only: pressing the back button on a main screen no longer
// closes the app instantly. It asks "Do you want to exit?" first.
// Elsewhere the back button keeps working as before (go to the previous page).
// Does nothing on the website and in older APK builds without @capacitor/app.

const MAIN_SCREENS = ["/", "/modes"];

export default function ExitConfirm() {
  const [open, setOpen] = useState(false);
  const openRef = useRef(false);
  openRef.current = open;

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
          // Back pressed while the question is showing = answer "stay".
          if (openRef.current) {
            setOpen(false);
            return;
          }
          const onMainScreen = MAIN_SCREENS.includes(window.location.pathname);
          if (!onMainScreen && canGoBack) {
            window.history.back();
          } else {
            setOpen(true);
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

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogContent data-testid="dialog-exit-confirm">
        <AlertDialogHeader>
          <AlertDialogTitle>Exit Kanche King?</AlertDialogTitle>
          <AlertDialogDescription>Do you want to close the app?</AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel data-testid="button-exit-no">No, stay</AlertDialogCancel>
          <AlertDialogAction onClick={exitApp} data-testid="button-exit-yes">
            Yes, exit
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
