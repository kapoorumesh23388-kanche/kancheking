import { Link } from "wouter";
import { HelpCircle, MessageSquare } from "lucide-react";
import { Button } from "@/components/ui/button";
import { OPEN_TOUR_EVENT } from "@/components/WelcomeTour";

/** Profile section: replay the tour and send feedback. */
export default function HelpFeedbackCard() {
  return (
    <div className="p-4 sm:p-6 rounded-lg border-2 border-primary/30 bg-primary/5" data-testid="card-help-feedback">
      <h3 className="text-xl font-bold text-primary mb-1">Help &amp; Feedback</h3>
      <p className="text-sm text-muted-foreground mb-4">
        New to Kali Jotta? Replay the quick tour. Found a bug or have an idea? Tell us.
      </p>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-3">
        <Button
          type="button"
          variant="outline"
          className="flex items-center justify-center gap-2"
          onClick={() => window.dispatchEvent(new Event(OPEN_TOUR_EVENT))}
          data-testid="button-replay-tour"
        >
          <HelpCircle className="w-4 h-4" /> How to play (tour)
        </Button>
        <Link href="/feedback">
          <Button
            type="button"
            className="w-full flex items-center justify-center gap-2"
            data-testid="button-send-feedback"
          >
            <MessageSquare className="w-4 h-4" /> Send feedback
          </Button>
        </Link>
      </div>
    </div>
  );
}
