// AdMob (native Android app only).
//
// The website itself keeps using AdSense. Inside the Capacitor Android app
// (which loads https://kancheking.com in a WebView) we use real AdMob ads via
// the @capacitor-community/admob native plugin. Everything here is a safe
// no-op on the normal website and on older APK builds that don't have the
// plugin yet, so this file can be deployed to Render before the new APK ships.

import { Capacitor } from "@capacitor/core";

// ---------------------------------------------------------------------------
// 1) AD SETTINGS
// ---------------------------------------------------------------------------
// Master switch. Leave false for real ads. Set to true to force Google's
// TEST ads everywhere (handy while you test on your own phone, so you never
// risk clicking a real ad).
export const USE_TEST_ADS = false;

// Real Kanche King ad units (AdMob console -> Apps -> Kancheking -> Ad units).
const REAL_AD_UNITS = {
  banner: "ca-app-pub-1911964390481789/5323520921",
  interstitial: "ca-app-pub-1911964390481789/4817796452",
  rewarded: "ca-app-pub-1911964390481789/6186096321",
};

// Google's public sample IDs (safe for testing, never earn money).
const TEST_AD_UNITS = {
  banner: "ca-app-pub-3940256099942544/6300978111",
  interstitial: "ca-app-pub-3940256099942544/1033173712",
  rewarded: "ca-app-pub-3940256099942544/5224354917",
};

// Old builds (the closed-testing APK) still contain Google's TEST App ID, so
// real ad units must NOT be requested from them. The new production build
// ships with the @capacitor/app plugin and the real App ID together, so the
// presence of that plugin tells us which build we are running in.
function testMode(): boolean {
  if (USE_TEST_ADS) return true;
  try {
    return !Capacitor.isPluginAvailable("App");
  } catch {
    return true;
  }
}

function adUnits() {
  return testMode() ? TEST_AD_UNITS : REAL_AD_UNITS;
}

// Interstitial pacing: never more than one every 3 finished games, and never
// closer than 2 minutes apart. Keeps the game pleasant and policy-safe.
const INTERSTITIAL_EVERY_N_GAMES = 3;
const INTERSTITIAL_MIN_GAP_MS = 2 * 60 * 1000;

// ---------------------------------------------------------------------------
// 2) Plugin loading
// ---------------------------------------------------------------------------
type AdMobModule = typeof import("@capacitor-community/admob");

let modulePromise: Promise<AdMobModule> | null = null;
let initPromise: Promise<boolean> | null = null;

/** True only inside the Android app AND only if this APK includes the plugin. */
export function isAdMobAvailable(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.isPluginAvailable("AdMob");
  } catch {
    return false;
  }
}

function loadModule(): Promise<AdMobModule> {
  if (!modulePromise) modulePromise = import("@capacitor-community/admob");
  return modulePromise;
}

/** Initialise the SDK once (safe to call many times). Resolves false if ads are unavailable. */
export function initAdMob(): Promise<boolean> {
  if (!isAdMobAvailable()) return Promise.resolve(false);
  if (initPromise) return initPromise;

  initPromise = (async () => {
    try {
      const { AdMob, MaxAdContentRating, AdmobConsentStatus } = await loadModule();

      await AdMob.initialize({
        initializeForTesting: testMode(),
        // The game is family-friendly: only show ads suitable for general /
        // parental-guidance audiences.
        maxAdContentRating: MaxAdContentRating.ParentalGuidance,
      });

      // Consent (GDPR / EEA users). For users outside those regions this
      // returns NOT_REQUIRED and no form is shown.
      try {
        const info = await AdMob.requestConsentInfo();
        if (info.isConsentFormAvailable && info.status === AdmobConsentStatus.REQUIRED) {
          await AdMob.showConsentForm();
        }
      } catch (e) {
        console.log("[AdMob] consent step skipped:", e);
      }
      return true;
    } catch (e) {
      console.log("[AdMob] init failed:", e);
      return false;
    }
  })();

  return initPromise;
}

// ---------------------------------------------------------------------------
// 3) Banner
// ---------------------------------------------------------------------------
// Height reserved at the bottom of the page while the native banner is up, so
// it never covers buttons. (Adaptive banner is ~50-60dp on phones.)
export const BANNER_SPACE_PX = 60;

let bannerVisible = false;
let bannerHeightDp = BANNER_SPACE_PX;
let sizeListenerAdded = false;

/**
 * Android 15+ with an OLD app build: the AdMob plugin lifts the banner by the
 * system nav-bar height, so it covers our bottom menu. New builds fix this in
 * MainActivity and announce it with window.KKNative. For old builds we
 * estimate the lift (screen height - page height - ~status bar) so the menu
 * still sits above the banner.
 */
let liftDpCache: number | null = null;
export function getBannerLift(): number {
  if (liftDpCache !== null) return liftDpCache;
  let lift = 0;
  try {
    const native = (window as unknown as { KKNative?: unknown }).KKNative;
    const m = /Android (\d+)/.exec(navigator.userAgent);
    if (!native && m && parseInt(m[1], 10) >= 15) {
      const system = Math.max(0, (window.screen?.height || 0) - window.innerHeight);
      lift = Math.max(0, Math.min(64, Math.round(system - 24)));
    }
  } catch {
    lift = 0;
  }
  liftDpCache = lift;
  return lift;
}

/** Real height of the banner on screen (dp). 0 when no ad is showing. */
export function getBannerHeight(): number {
  return bannerHeightDp;
}

function setBannerHeight(h: number): void {
  bannerHeightDp = h;
  try {
    window.dispatchEvent(new CustomEvent("kk:banner-height", { detail: h }));
  } catch {
    /* ignore */
  }
}

export async function showBanner(): Promise<void> {
  if (!(await initAdMob())) return;
  if (bannerVisible) return;
  try {
    const { AdMob, BannerAdSize, BannerAdPosition, BannerAdPluginEvents } = await loadModule();
    if (!sizeListenerAdded) {
      sizeListenerAdded = true;
      await AdMob.addListener(BannerAdPluginEvents.SizeChanged, (info: { height: number }) => {
        setBannerHeight(info && info.height > 0 ? info.height : 0);
      });
    }
    await AdMob.showBanner({
      adId: adUnits().banner,
      adSize: BannerAdSize.ADAPTIVE_BANNER,
      position: BannerAdPosition.BOTTOM_CENTER,
      margin: 0,
      isTesting: testMode(),
    });
    bannerVisible = true;
  } catch (e) {
    console.log("[AdMob] banner failed:", e);
  }
}

export async function removeBanner(): Promise<void> {
  if (!bannerVisible) return;
  bannerVisible = false;
  try {
    const { AdMob } = await loadModule();
    await AdMob.removeBanner();
    setBannerHeight(BANNER_SPACE_PX);
  } catch (e) {
    console.log("[AdMob] removeBanner failed:", e);
  }
}

// ---------------------------------------------------------------------------
// 4) Interstitial (between games)
// ---------------------------------------------------------------------------
let interstitialReady = false;

// Counters are kept in localStorage because the game does full page reloads
// (e.g. the Home button), which would reset plain variables every time.
function readNum(key: string): number {
  try {
    return Number(localStorage.getItem(key)) || 0;
  } catch {
    return 0;
  }
}
function writeNum(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* ignore */
  }
}
const K_GAMES = "admob_games_since_interstitial";
const K_LAST = "admob_last_interstitial_at";

async function prepareInterstitial(): Promise<void> {
  if (interstitialReady || !(await initAdMob())) return;
  try {
    const { AdMob } = await loadModule();
    await AdMob.prepareInterstitial({ adId: adUnits().interstitial, isTesting: testMode() });
    interstitialReady = true;
  } catch (e) {
    console.log("[AdMob] prepareInterstitial failed:", e);
  }
}

/** Call once at app start so the first interstitial is already loaded. */
export function preloadInterstitial(): void {
  void prepareInterstitial();
}

/**
 * Call when a game/round finishes (e.g. on "Play Again"). Shows an interstitial
 * only every Nth call and only if enough time has passed. Never throws, never
 * blocks the game for more than the ad itself.
 */
export async function maybeShowInterstitial(): Promise<void> {
  if (!isAdMobAvailable()) return;

  const games = readNum(K_GAMES) + 1;
  writeNum(K_GAMES, games);
  if (games < INTERSTITIAL_EVERY_N_GAMES) {
    void prepareInterstitial();
    return;
  }
  if (Date.now() - readNum(K_LAST) < INTERSTITIAL_MIN_GAP_MS) return;

  if (!interstitialReady) await prepareInterstitial();
  if (!interstitialReady) return;

  try {
    const { AdMob } = await loadModule();
    interstitialReady = false;
    writeNum(K_GAMES, 0);
    writeNum(K_LAST, Date.now());
    await AdMob.showInterstitial();
  } catch (e) {
    console.log("[AdMob] showInterstitial failed:", e);
  } finally {
    void prepareInterstitial(); // load the next one in the background
  }
}

/**
 * Shown automatically right after the player closes the spin wheel (a full game was just won).
 * This is a normal interstitial at a natural break, so no button is needed. It is shown at most
 * once a minute and shares the "last shown" clock with maybeShowInterstitial(), so a player
 * never gets two ads back to back. Never throws.
 */
const AFTER_WIN_MIN_GAP_MS = 60_000;
export async function showInterstitialAfterWin(): Promise<void> {
  if (!isAdMobAvailable()) return;
  if (Date.now() - readNum(K_LAST) < AFTER_WIN_MIN_GAP_MS) return;
  if (!interstitialReady) await prepareInterstitial();
  if (!interstitialReady) return;
  try {
    const { AdMob } = await loadModule();
    interstitialReady = false;
    writeNum(K_GAMES, 0);
    writeNum(K_LAST, Date.now());
    await AdMob.showInterstitial();
  } catch (e) {
    console.log("[AdMob] showInterstitialAfterWin failed:", e);
  } finally {
    void prepareInterstitial();
  }
}

// ---------------------------------------------------------------------------
// 5) Rewarded video (Shop -> Watch Ads)
// ---------------------------------------------------------------------------
export type RewardedResult = "rewarded" | "not_completed" | "unavailable";

/**
 * Loads and plays one rewarded video.
 *  - "rewarded"      -> user watched it fully, safe to give the reward
 *  - "not_completed" -> user closed it early
 *  - "unavailable"   -> no ad could be loaded/shown (no fill, offline, web)
 */
export async function showRewardedAd(): Promise<RewardedResult> {
  if (!(await initAdMob())) return "unavailable";

  const { AdMob, RewardAdPluginEvents } = await loadModule();
  const handles: Array<{ remove: () => Promise<void> }> = [];
  let earned = false;

  try {
    handles.push(
      await AdMob.addListener(RewardAdPluginEvents.Rewarded, () => {
        earned = true;
      }),
    );

    await AdMob.prepareRewardVideoAd({ adId: adUnits().rewarded, isTesting: testMode() });

    // showRewardVideoAd resolves when the ad is finished / dismissed.
    await AdMob.showRewardVideoAd();
    return earned ? "rewarded" : "not_completed";
  } catch (e) {
    console.log("[AdMob] rewarded failed:", e);
    return earned ? "rewarded" : "unavailable";
  } finally {
    for (const h of handles) {
      try {
        await h.remove();
      } catch {
        /* ignore */
      }
    }
  }
}
