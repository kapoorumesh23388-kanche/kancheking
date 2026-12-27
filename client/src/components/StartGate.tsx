import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import AgeConfirmDialog from "@/components/AgeConfirmDialog";

// Shown instead of the old email wall when someone without an account opens a game page.
export default function StartGate() {
  const [, setLocation] = useLocation();
  const [open, setOpen] = useState(false);
  return (
    <div className="min-h-screen flex items-center justify-center px-4" data-testid="screen-start-gate">
      <div className="w-full max-w-sm rounded-2xl border border-white/20 bg-black/40 p-6 text-center space-y-4">
        <h1 className="text-2xl font-bold text-[#FFD666]">Kanche King</h1>
        <p className="text-white/85 text-sm">Free to play. No email needed to start.</p>
        <Button className="w-full font-bold bg-gradient-to-r from-[#F5B82E] to-[#2BD36B] text-[#1a1204]" onClick={() => setOpen(true)} data-testid="button-gate-play">
          Play Now
        </Button>
        <button className="text-sm underline text-[#00D9FF]" onClick={() => setLocation("/onboarding")} data-testid="button-gate-login">
          I already have an account (log in with email)
        </button>
      </div>
      <AgeConfirmDialog open={open} onOpenChange={setOpen} onStarted={() => setLocation("/")} />
    </div>
  );
}
