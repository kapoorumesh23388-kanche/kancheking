import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Dialog, DialogContent, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";

// Short guided tour for new players. It opens by itself the first time a
// player reaches the mode list, can be skipped at any step, and can be
// replayed from Profile -> Help & Feedback.

const SEEN_KEY = "kk_tour_seen_v1";
export const OPEN_TOUR_EVENT = "kk:open-tour";

interface TourStep {
  icon: string;
  title: string;
  lines: string[];
}

const STEPS: TourStep[] = [
  {
    icon: "🎯",
    title: "Welcome to Kanche King!",
    lines: [
      "The classic Indian marble game Kali Jotta, now on your phone.",
      "Take a 30-second tour to learn how it works. You can skip it any time.",
    ],
  },
  {
    icon: "✊",
    title: "How a round works",
    lines: [
      "The Hider secretly holds 1 to 20 marbles in a closed fist.",
      "The Guesser calls Kali (odd count) or Jotta (even count) and bets some marbles.",
      "Guess right and you win the bet. Guess wrong and the Hider keeps it.",
      "Once you place a bet it is locked, so think before you tap!",
    ],
  },
  {
    icon: "🎮",
    title: "Pick your mode",
    lines: [
      "Play with AI to practice anytime.",
      "Challenge a Friend with a room code or an invite link.",
      "Random Match pairs you with a player online.",
      "Tournaments: choose 2, 4, 8 or 16 players and compete for the prize pool.",
    ],
  },
  {
    icon: "🏆",
    title: "Marbles and points",
    lines: [
      "Every game is played with marbles.",
      "Win tournaments to earn points and redeem them in the Shop.",
      "Out of marbles? Watch a short ad in the Shop to get more.",
    ],
  },
  {
    icon: "🎙️",
    title: "Play together",
    lines: [
      "Invite friends with your link. You both get bonus marbles after their first game.",
      "Voice chat is on during multiplayer matches. Tap the mic button to mute yourself.",
    ],
  },
];

export default function WelcomeTour({ needsOnboarding }: { needsOnboarding: boolean }) {
  const [location] = useLocation();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState(0);

  // First visit to the mode list.
  useEffect(() => {
    const isPlayerHome = location === "/" && !!localStorage.getItem("userId");
    if (needsOnboarding || (location !== "/modes" && !isPlayerHome)) return;
    let seen = false;
    try {
      seen = localStorage.getItem(SEEN_KEY) === "1";
    } catch {
      /* storage unavailable: show the tour once per session instead */
    }
    if (!seen) {
      setStep(0);
      setOpen(true);
    }
  }, [location, needsOnboarding]);

  // Replay from the Profile page.
  useEffect(() => {
    const handler = () => {
      setStep(0);
      setOpen(true);
    };
    window.addEventListener(OPEN_TOUR_EVENT, handler);
    return () => window.removeEventListener(OPEN_TOUR_EVENT, handler);
  }, []);

  const finish = () => {
    setOpen(false);
    try {
      localStorage.setItem(SEEN_KEY, "1");
    } catch {
      /* ignore */
    }
  };

  const current = STEPS[step];
  const isLast = step === STEPS.length - 1;

  return (
    <Dialog open={open} onOpenChange={(value) => (value ? setOpen(true) : finish())}>
      <DialogContent className="max-w-md" data-testid="dialog-welcome-tour">
        <div className="text-center space-y-3 pt-2">
          <div className="text-5xl" aria-hidden="true">{current.icon}</div>
          <DialogTitle className="text-2xl font-bold text-primary">{current.title}</DialogTitle>
          <DialogDescription asChild>
            <ul className="text-left text-sm sm:text-base text-muted-foreground space-y-2 list-disc list-inside">
              {current.lines.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          </DialogDescription>
        </div>

        <div className="flex justify-center gap-2 py-2" aria-label={`Step ${step + 1} of ${STEPS.length}`}>
          {STEPS.map((_, i) => (
            <span
              key={i}
              className={`h-2 rounded-full transition-all ${i === step ? "w-6 bg-primary" : "w-2 bg-primary/30"}`}
            />
          ))}
        </div>

        <div className="flex items-center justify-between gap-2">
          <Button variant="ghost" onClick={finish} data-testid="button-tour-skip">
            Skip
          </Button>
          <div className="flex gap-2">
            {step > 0 && (
              <Button variant="outline" onClick={() => setStep(step - 1)} data-testid="button-tour-back">
                Back
              </Button>
            )}
            <Button
              onClick={() => (isLast ? finish() : setStep(step + 1))}
              data-testid="button-tour-next"
            >
              {isLast ? "Let\x27s play!" : "Next"}
            </Button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
