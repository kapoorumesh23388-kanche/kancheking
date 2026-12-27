import { initMainSound } from "@/lib/mainSound";
import { useEffect, useState } from "react";
import { Switch, Route, useLocation } from "wouter";
import { queryClient } from "./lib/queryClient";
import { QueryClientProvider } from "@tanstack/react-query";
import { HelmetProvider } from "react-helmet-async";
import { Toaster } from "@/components/ui/toaster";
import { TooltipProvider } from "@/components/ui/tooltip";
import { LanguageProvider } from "@/lib/LanguageContext";
import GameHeader from "@/components/GameHeader";
import ChallengePopup from "@/components/ChallengePopup";
import { usePresence } from "@/hooks/usePresence";
import Home from "@/pages/Home";
import OnboardingProfile from "@/pages/OnboardingProfile";
import KancheyKing from "@/pages/KancheyKing";
import ModeSelection from "@/pages/ModeSelection";
import GameModes from "@/pages/GameModes";
import GamePlay from "@/pages/GamePlay";
import ChallengeFriend from "@/pages/ChallengeFriend";
import ChallengeRandom from "@/pages/ChallengeRandom";
import MultiplayerGame from "@/pages/MultiplayerGame";
import Feedback from "@/pages/Feedback";
import Support from "@/pages/Support";
import LeaderboardPage from "@/pages/LeaderboardPage";
import Shop from "@/pages/Shop";
import Admin from "@/pages/Admin";
import AdminLogin from "@/pages/AdminLoginOTP";
import Tournament from "@/pages/Tournament";
import Profile from "@/pages/Profile";
import PrivacyPolicy from "@/pages/PrivacyPolicy";
import TermsAndConditions from "@/pages/TermsAndConditions";
import About from "@/pages/About";
import BlogPage from "@/pages/BlogPage";
import BlogPost from "@/pages/BlogPost";
import NotFound from "@/pages/not-found";
import SplashScreen from "@/components/SplashScreen";
import JoinInvite from "@/pages/JoinInvite";
import { initAdMob, preloadInterstitial } from "@/lib/admob";
import { initAppLinks } from "@/lib/appLinks";
import WelcomeTour from "@/components/WelcomeTour";
import ExitConfirm from "@/components/ExitConfirm";
import PlayTimeTracker from "@/components/PlayTimeTracker";
import BottomNav from "@/components/BottomNav";
import PostLoginSplash from "@/components/PostLoginSplash";
import Winners from "@/pages/Winners";
import AdminLucky from "@/pages/AdminLucky";
import GameBackdrop from "@/components/GameBackdrop";
import StartGate from "@/components/StartGate";
import ClaimAccount from "@/pages/ClaimAccount";

// Paths that must be reachable WITHOUT the email-OTP onboarding wall.
// Google's AdSense reviewer/crawler visits these as a logged-out visitor —
// if they hit the onboarding screen instead of real content, AdSense
// rejects the site. Keep this list in sync with what AdSense needs to see.
// Paths that must be reachable WITHOUT the email-OTP onboarding wall.
// Google's AdSense reviewer/crawler visits these as a logged-out visitor —
// if they hit the onboarding screen instead of real content, AdSense
// rejects the site. Keep this list in sync with what AdSense needs to see.
// "/" is included because it's the page most likely to be crawled first —
// without it, every anonymous visit (crawler or a genuinely new player)
// was replaced by the bare signup wall instead of the actual homepage.
const PUBLIC_PATHS = ["/", "/about", "/blog", "/terms", "/privacy", "/join", "/winners", "/onboarding"];

function isPublicPath(path: string): boolean {
  // exact match ("/blog") or nested match ("/blog/some-post-id")
  return PUBLIC_PATHS.some((p) => path === p || path.startsWith(`${p}/`));
}

function Router({ needsOnboarding }: { needsOnboarding: boolean }) {
  const [location] = useLocation();

  // Redirect to onboarding if needed (except for public/whitelisted pages)
  // Nobody is forced to sign up with an email any more: they get "Play Now" (18+ tap) or can log in.
  if (needsOnboarding && !isPublicPath(location)) {
    return <StartGate />;
  }

  return (
    <Switch>
      <Route path="/" component={Home} />
      <Route path="/onboarding" component={OnboardingProfile} />
      <Route path="/claim" component={ClaimAccount} />
      <Route path="/join" component={JoinInvite} />
      <Route path="/winners" component={Winners} />
      <Route path="/admin/lucky" component={AdminLucky} />
      <Route path="/kanchey-king" component={KancheyKing} />
      <Route path="/modes" component={ModeSelection} />
      <Route path="/game-modes" component={GameModes} />
      <Route path="/game/friend" component={ChallengeFriend} />
      <Route path="/game/friend-join" component={ChallengeFriend} />
      <Route path="/challenge-friend" component={ChallengeFriend} />
      <Route path="/game/random" component={ChallengeRandom} />
      <Route path="/challenge-random" component={ChallengeRandom} />
      <Route path="/game/:mode" component={GamePlay} />
      <Route path="/multiplayer-game/:roomCode" component={MultiplayerGame} />
      <Route path="/feedback" component={Feedback} />
      <Route path="/support" component={Support} />
      <Route path="/leaderboard" component={LeaderboardPage} />
      <Route path="/shop" component={Shop} />
      <Route path="/adminrights" component={AdminLogin} />
      <Route path="/admin" component={Admin} />
      <Route path="/tournament" component={Tournament} />
      <Route path="/profile" component={Profile} />
      <Route path="/privacy" component={PrivacyPolicy} />
      <Route path="/terms" component={TermsAndConditions} />
      <Route path="/about" component={About} />
      <Route path="/blog" component={BlogPage} />
      <Route path="/blog/:id" component={BlogPost} />
      <Route component={NotFound} />
    </Switch>
  );
}

function AppContent({ needsOnboarding }: { needsOnboarding: boolean }) {
  useEffect(() => {
    initMainSound();
  }, []);
  const { pendingChallenge, respondToChallenge } = usePresence();

  // AdMob (Android app only — no-op on the website / older APKs).
  useEffect(() => {
    initAdMob().then((ok) => {
      if (ok) preloadInterstitial();
    });
  }, []);
  const [location, navigate] = useLocation();

  // Invite links opened in the installed Android app (App Links).
  useEffect(() => {
    let stop: () => void = () => {};
    initAppLinks(navigate).then((remove) => {
      stop = remove;
    });
    return () => stop();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Signed-in players see the new game Home at "/", which has its own top bar.
  const onGameHome = location === "/" && !needsOnboarding && !!localStorage.getItem("userId");

  // Show the header even for logged-out visitors, as long as they're on
  // a public path — otherwise a crawler landing on /blog sees a bare page.
  const showHeader = !needsOnboarding || isPublicPath(location);

  return (
    <>
      <GameBackdrop />
      {showHeader && <GameHeader hideBar={onGameHome} />}
      <Toaster />
      <WelcomeTour needsOnboarding={needsOnboarding} />
      <ExitConfirm />
      <PlayTimeTracker />
      <PostLoginSplash />
      <Router needsOnboarding={needsOnboarding} />
      <BottomNav />
      <ChallengePopup
        challenge={pendingChallenge}
        onAccept={() => respondToChallenge(true)}
        onDecline={() => respondToChallenge(false)}
      />
    </>
  );
}

function App() {
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [showSplash, setShowSplash] = useState(true);
  // App is only "ready" once (a) the onboarding/session check below has run
  // AND (b) the browser has fully finished loading (images, fonts, etc).
  // SplashScreen uses this instead of relying purely on a fixed timer, so
  // players on slow connections don't get dropped onto a half-loaded app.
  const [onboardingChecked, setOnboardingChecked] = useState(false);
  const [windowLoaded, setWindowLoaded] = useState(
    typeof document !== "undefined" && document.readyState === "complete"
  );
  const appReady = onboardingChecked && windowLoaded;

  useEffect(() => {
    if (windowLoaded) return;
    const handleLoad = () => setWindowLoaded(true);
    window.addEventListener("load", handleLoad);
    return () => window.removeEventListener("load", handleLoad);
  }, [windowLoaded]);

  useEffect(() => {
    const userId = localStorage.getItem("userId");
    const profileCompleted = localStorage.getItem("playerProfileCompleted");
    const profileName = localStorage.getItem("playerDisplayName");
    const isGuest = localStorage.getItem("isGuest") === "true";

    // Guest mode (Play as Guest, AI-only, no account) skips onboarding
    // entirely — there's nothing to verify since nothing is saved.
    if (isGuest) {
      setNeedsOnboarding(false);
      setOnboardingChecked(true);
      return;
    }

    // If there's no verified account yet (no userId from OTP signup/login),
    // or profile/name isn't set, send the player to the Email OTP onboarding flow.
    // NOTE: We intentionally do NOT generate a random guest userId or call
    // /api/user/init here anymore — doing so used to create empty "ghost"
    // user rows in the database (no display name) for every visitor who
    // never completed signup. Real accounts are now only created when a
    // player verifies their email OTP (see OnboardingProfile.tsx).
    if (!userId || (profileCompleted !== "true" && !profileName)) {
      setNeedsOnboarding(true);
    } else {
      setNeedsOnboarding(false);
    }
    setOnboardingChecked(true);

    const handleProfileUpdated = () => {
      setNeedsOnboarding(false);
    };

    window.addEventListener("profileUpdated", handleProfileUpdated);
    return () => window.removeEventListener("profileUpdated", handleProfileUpdated);
  }, []);

  return (
    <HelmetProvider>
      <QueryClientProvider client={queryClient}>
        <LanguageProvider>
          <TooltipProvider>
            {showSplash ? (
              <SplashScreen
                onComplete={() => setShowSplash(false)}
                isAppReady={appReady}
              />
            ) : (
              <AppContent needsOnboarding={needsOnboarding} />
            )}
          </TooltipProvider>
        </LanguageProvider>
      </QueryClientProvider>
    </HelmetProvider>
  );
}

export default App;
