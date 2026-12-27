import { useState } from "react";
import { Link } from "wouter";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { startAnonymousPlay } from "@/lib/anonAccount";

// "Play Now": one tap to confirm 18+ and start, no email needed.
export default function AgeConfirmDialog({
  open,
  onOpenChange,
  onStarted,
}: {
  open: boolean;
  onOpenChange: (v: boolean) => void;
  onStarted?: () => void;
}) {
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const go = async () => {
    setBusy(true);
    setError("");
    try {
      await startAnonymousPlay();
      onOpenChange(false);
      onStarted?.();
    } catch (e: any) {
      setError(e?.message || "Could not start the game. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-sm" data-testid="dialog-age-confirm">
        <DialogHeader>
          <DialogTitle>Play Kanche King now</DialogTitle>
          <DialogDescription>No email needed to start. You can add it later to save your account and claim gifts.</DialogDescription>
        </DialogHeader>
        <label className="flex items-start gap-3 text-sm cursor-pointer">
          <Checkbox checked={checked} onCheckedChange={(v) => setChecked(v === true)} data-testid="checkbox-age-18" />
          <span>
            I am 18 years or older and I agree to the{" "}
            <Link href="/terms" className="underline text-[#00D9FF]">Terms</Link> and{" "}
            <Link href="/privacy" className="underline text-[#00D9FF]">Privacy Policy</Link>.
          </span>
        </label>
        {error && <p className="text-sm text-red-400" data-testid="text-anon-error">{error}</p>}
        <Button onClick={go} disabled={!checked || busy} className="w-full font-bold" data-testid="button-confirm-play">
          {busy ? "Starting..." : "Play Now"}
        </Button>
      </DialogContent>
    </Dialog>
  );
}
