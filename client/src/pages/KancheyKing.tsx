import ModeCard from "@/components/ModeCard";
import { Link, useLocation } from "wouter";
import { useEffect } from "react";

export default function KancheyKing() {
  const [, setLocation] = useLocation();
  // Signed-in players now start from the game Home, which has the game tabs.
  const isPlayer = !!localStorage.getItem("userId");
  useEffect(() => {
    if (isPlayer) setLocation("/", { replace: true });
  }, [isPlayer, setLocation]);
  if (isPlayer) return null;

  return (
    <div className="min-h-screen pt-20 pb-10">
      <div className="container max-w-7xl mx-auto px-5">
        <div className="text-center mb-10">

          {/* Game Logo */}
          <div className="flex justify-center mb-4">
            <img
              src="/kanche-logo.webp"
              alt="Kanche King Logo"
              style={{
                width: 120,
                height: 120,
                borderRadius: 28,
                boxShadow: '0 0 40px rgba(43,211,107,0.55), 0 0 70px rgba(245,184,46,0.25)',
              }}
            />
          </div>

          <h1
            className="text-5xl font-bold bg-gradient-to-r from-[#FFE28A] via-[#F5B82E] to-[#E0A216] bg-clip-text text-transparent mb-3"
            style={{ textShadow: '0 0 30px #FFD700' }}
          >
            Kanche King
          </h1>
          <p className="text-xl text-white/85 mb-8">
            A Collection of Traditional Indian Marble Games
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 max-w-2xl mx-auto">
          <Link href="/modes?game=kali-jotta" className="w-full">
            <ModeCard
              icon="🎯"
              title="Kali Jotta"
              description="The classic marble guessing game. Hide marbles and let your opponent guess if the count is Odd (Kali) or Even (Jotta)."
            />
          </Link>

          {/* Placeholder for future games */}
          <div className="p-6 backdrop-blur-lg bg-white/5 rounded-2xl border-2 border-white/20 opacity-60 cursor-not-allowed">
            <div className="text-center">
              <p className="text-xl text-muted-foreground mb-2">🔜 More Games Coming Soon</p>
              <p className="text-sm text-muted-foreground">New marble games will be added to the Kanche King collection</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
