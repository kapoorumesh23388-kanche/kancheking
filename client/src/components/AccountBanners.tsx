import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { isAnonymousAccount } from "@/lib/anonAccount";

// Two small banners for the home screen:
//  1. "You won!": the player has an announced weekly/monthly win but has not verified yet.
//  2. "Save your account": a gentle, dismissible reminder for email-less accounts.
export default function AccountBanners() {
  const [, refresh] = useState(0);
  const userId = localStorage.getItem("userId");
  const { data } = useQuery<{ wins: { kind: string; when: string; label?: string; gift: string }[]; verified: boolean }>({
    queryKey: ["/api/lucky/my-wins", userId],
    enabled: !!userId,
    refetchInterval: 5 * 60 * 1000,
  });
  if (!userId) return null;

  if (data && data.wins.length > 0 && !data.verified) {
    return (
      <div className="rounded-xl border-2 border-[#F5B82E] bg-[#F5B82E]/15 p-3 text-center" data-testid="banner-claim-win">
        <p className="font-bold text-[#FFE28A]">🎉 You won! Claim your gift</p>
        <p className="text-xs text-white/85 mt-1">Verify your email and date of birth to claim it. Please do it within 7 days.</p>
        <Link href="/claim" className="inline-block mt-2 rounded-lg bg-[#F5B82E] px-4 py-1.5 text-sm font-bold text-[#1a1204]" data-testid="link-claim-win">
          Claim now
        </Link>
      </div>
    );
  }

  const dismissedAt = Number(localStorage.getItem("saveBannerDismissedAt") || 0);
  if (isAnonymousAccount() && Date.now() - dismissedAt > 24 * 3600 * 1000) {
    return (
      <div className="rounded-xl border border-[#00D9FF]/40 bg-[#00D9FF]/10 p-3 flex items-center gap-3" data-testid="banner-save-account">
        <p className="text-xs text-white/90 flex-1">Save your account (free) so you never lose your progress and can claim gifts.</p>
        <Link href="/claim" className="rounded-lg bg-[#00D9FF] px-3 py-1.5 text-xs font-bold text-black" data-testid="link-save-account">Save</Link>
        <button
          className="text-white/60 text-lg leading-none"
          aria-label="Dismiss"
          onClick={() => { localStorage.setItem("saveBannerDismissedAt", String(Date.now())); refresh((n) => n + 1); }}
        >
          ×
        </button>
      </div>
    );
  }
  return null;
}
