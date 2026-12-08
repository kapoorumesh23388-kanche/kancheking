import { useEffect, useState } from "react";
import { showBanner, removeBanner, isAdMobAvailable, getBannerHeight, getBannerLift } from "@/lib/admob";

/**
 * Shows the native AdMob banner at the bottom while the calling page is
 * mounted and removes it when leaving. Does nothing on the website.
 * Returns the bottom space (px) the page should reserve for the banner:
 * the real banner height once it is known, 0 if no ad could be loaded.
 */
export function useAdMobBanner(enabled: boolean = true): number {
  const [height, setHeight] = useState<number>(() => getBannerHeight());

  useEffect(() => {
    if (!enabled || !isAdMobAvailable()) return;
    const onSize = (e: Event) => setHeight((e as CustomEvent<number>).detail);
    window.addEventListener("kk:banner-height", onSize);
    void showBanner();
    return () => {
      window.removeEventListener("kk:banner-height", onSize);
      void removeBanner();
    };
  }, [enabled]);

  return enabled && isAdMobAvailable() && height > 0 ? height + getBannerLift() : 0;
}
