import { useState } from "react";
import { Link } from "wouter";
import { Volume2, VolumeX, SlidersHorizontal, Lock, MessageSquare, Share2, ChevronRight } from "lucide-react";
import { useLanguage } from "@/lib/LanguageContext";
import { LIVE_GAMES } from "@/lib/games";
import SocialLinks from "@/components/SocialLinks";
import AccountBanners from "@/components/AccountBanners";

// Home screen for signed-in players: the game-style layout from the final mockup.
// Home.tsx keeps all the background logic (music, daily bonus, wallet sync) and
// renders this component for players who are logged in.

interface GameHomeProps {
  playerName: string;
  playerImage: string | null;
  marbles: number;
  points: number;
  isMusicPlaying: boolean;
  onToggleMusic: () => void;
}

const CARD =
  "flex flex-col justify-between items-start h-[112px] md:h-[116px] md:flex-row md:items-center md:justify-start md:gap-5 p-3.5 md:px-6 rounded-[22px] border border-white/25 bg-white/10 backdrop-blur-md text-white text-left transition-all hover:border-[#F5B82E]/80 hover:-translate-y-0.5 cursor-pointer";

function Svg({ children, color }: { children: React.ReactNode; color: string }) {
  return (
    <svg
      width="36"
      height="36"
      className="shrink-0"
      viewBox="0 0 24 24"
      fill="none"
      stroke={color}
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export default function GameHome({ playerName, playerImage, marbles, points, isMusicPlaying, onToggleMusic }: GameHomeProps) {
  const { t } = useLanguage();
  const [tab, setTab] = useState<string>(LIVE_GAMES[0]?.id ?? "more");
  const initial = (playerName || "P").trim().charAt(0).toUpperCase();

  const tabClass = (active: boolean) =>
    `flex-1 h-[38px] md:h-[46px] rounded-[20px] text-[15px] md:text-lg font-bold transition-colors flex items-center justify-center gap-1 ${
      active ? "bg-[#F5B82E] text-[#1a1204]" : "bg-transparent text-white/90"
    }`;

  return (
    <div className="min-h-screen" data-testid="screen-game-home">
      <div className="max-w-[480px] md:max-w-[640px] lg:[zoom:1.3] mx-auto px-3 md:px-6 pt-4 md:pt-10 pb-4 flex flex-col gap-3 md:gap-5">
        <AccountBanners />

        {/* Top bar */}
        <div className="flex items-center gap-2 h-11">
          <Link
            href="/profile"
            aria-label="Open profile"
            className="w-11 h-11 shrink-0 rounded-full overflow-hidden border-2 border-[#F5B82E] bg-gradient-to-br from-[#2BD36B] to-[#0F7A3A] flex items-center justify-center text-xl font-extrabold text-white"
            data-testid="button-open-profile"
          >
            {playerImage ? <img src={playerImage} alt="" className="w-full h-full object-cover" /> : initial}
          </Link>
          <div className="flex items-center gap-1.5 h-[34px] pl-2 pr-1.5 rounded-full bg-black/45 border border-white/20 text-sm font-bold text-white" data-testid="pill-marbles">
            <span className="w-[18px] h-[18px] rounded-full" style={{ background: "radial-gradient(circle at 30% 30%, #9dffc0, #17a34a)" }} />
            {marbles.toLocaleString("en-IN")}
            <Link
              href="/shop"
              aria-label="Get more marbles"
              className="w-[22px] h-[22px] rounded-full bg-[#2BD36B] text-[#06210F] flex items-center justify-center text-base leading-none font-extrabold"
            >
              +
            </Link>
          </div>
          <div className="flex items-center gap-1.5 h-[34px] px-2 rounded-full bg-black/45 border border-white/20 text-sm font-bold text-white" data-testid="pill-points">
            <span className="w-[18px] h-[18px] rounded-full" style={{ background: "radial-gradient(circle at 30% 30%, #ffe9a6, #e0a216)" }} />
            {points.toLocaleString("en-IN")}
          </div>
          <div className="flex-1" />
          <button
            type="button"
            onClick={onToggleMusic}
            aria-label={isMusicPlaying ? "Mute music" : "Play music"}
            className="w-11 h-11 rounded-full bg-black/45 border border-white/20 text-white flex items-center justify-center"
            data-testid="button-toggle-music"
          >
            {isMusicPlaying ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
          </button>
          <button
            type="button"
            onClick={() => window.dispatchEvent(new Event("kk:open-settings"))}
            aria-label="Settings"
            className="w-11 h-11 rounded-full bg-black/45 border border-white/20 text-white flex items-center justify-center"
            data-testid="button-open-settings"
          >
            <SlidersHorizontal className="w-5 h-5" />
          </button>
        </div>

        {/* Hero */}
        <div className="flex flex-col items-center mt-1">
          <img
            src="/kanche-logo.webp"
            alt="Kanche King logo"
            className="w-[118px] h-[118px] md:w-[150px] md:h-[150px] rounded-[28px]"
            style={{ boxShadow: "0 0 60px rgba(43,211,107,0.55), 0 10px 30px rgba(0,0,0,0.6)" }}
          />
          <h1
            className="mt-2 text-[40px] md:text-[60px] leading-[1.1] font-extrabold tracking-wide"
            style={{
              background: "linear-gradient(180deg,#ffe28a,#f5b82e)",
              WebkitBackgroundClip: "text",
              backgroundClip: "text",
              color: "transparent",
            }}
          >
            KANCHE KING
          </h1>
          <p className="text-[13px] md:text-base text-white/85">Kali Jotta &middot; the classic marble game</p>
        </div>

        {/* Game tabs */}
        <div className="flex gap-1.5 rounded-3xl bg-black/40 border border-white/20 p-1" role="tablist" data-testid="game-tabs">
          {LIVE_GAMES.map((g) => (
            <button
              key={g.id}
              type="button"
              role="tab"
              aria-selected={tab === g.id}
              onClick={() => setTab(g.id)}
              className={tabClass(tab === g.id)}
              data-testid={`tab-${g.id}`}
            >
              {g.name}
            </button>
          ))}
          <button
            type="button"
            role="tab"
            aria-selected={tab === "more"}
            onClick={() => setTab("more")}
            className={tabClass(tab === "more")}
            data-testid="tab-more-games"
          >
            More Games
            <span
              className={`ml-1 px-1.5 py-px rounded-[9px] text-[10px] font-extrabold ${
                tab === "more" ? "bg-[#06210F] text-[#2BD36B]" : "bg-[#2BD36B] text-[#06210F]"
              }`}
            >
              SOON
            </span>
          </button>
        </div>

        {tab !== "more" ? (
          <>
            {/* Kali Jotta modes */}
            <div className="grid grid-cols-2 gap-3 md:gap-4">
              <Link href="/game/ai" className={CARD} data-testid="card-mode-play-with-ai">
                <Svg color="#2bd36b">
                  <rect x="5" y="8" width="14" height="10" rx="3" />
                  <path d="M12 8V4" />
                  <circle cx="12" cy="3.5" r="1" />
                  <circle cx="9.5" cy="13" r="1" />
                  <circle cx="14.5" cy="13" r="1" />
                </Svg>
                <div>
                  <b className="block whitespace-nowrap text-[15px] sm:text-[17px] md:text-xl leading-tight">{t("playWithAI")}</b>
                  <span className="text-xs md:text-sm whitespace-nowrap text-white/80">Practice anytime</span>
                </div>
              </Link>

              <Link href="/game/friend" className={CARD} data-testid="card-mode-challenge-friend">
                <Svg color="#f5b82e">
                  <circle cx="9" cy="8" r="3" />
                  <path d="M3 20c0-3 3-5 6-5s6 2 6 5" />
                  <circle cx="17" cy="9" r="2.5" />
                  <path d="M16 14c3 0 5 1.8 5 4.5" />
                </Svg>
                <div>
                  <b className="block whitespace-nowrap text-[15px] sm:text-[17px] md:text-xl leading-tight">{t("friendChallenge")}</b>
                  <span className="text-xs md:text-sm whitespace-nowrap text-white/80">Room code or link</span>
                </div>
              </Link>

              <Link href="/game/random" className={CARD} data-testid="card-mode-random-match">
                <Svg color="#2bd36b">
                  <circle cx="12" cy="12" r="9" />
                  <path d="M3 12h18M12 3c3 3 3 15 0 18M12 3c-3 3-3 15 0 18" />
                </Svg>
                <div>
                  <b className="block whitespace-nowrap text-[15px] sm:text-[17px] md:text-xl leading-tight">{t("randomChallenge")}</b>
                  <span className="text-xs md:text-sm whitespace-nowrap text-white/80">Play online</span>
                </div>
              </Link>

              <Link
                href="/tournament"
                className={`${CARD} !border-[#F5B82E]/75 !bg-gradient-to-br from-[#F5B82E]/30 to-[#2BD36B]/15`}
                data-testid="card-mode-tournament"
              >
                <Svg color="#ffe28a">
                  <path d="M8 4h8v5a4 4 0 0 1-8 0V4zM8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M9 20h6" />
                </Svg>
                <div>
                  <b className="block whitespace-nowrap text-[15px] sm:text-[17px] md:text-xl leading-tight">{t("tournament")}</b>
                  <span className="text-xs md:text-sm whitespace-nowrap text-white/80">2, 4, 8 or 16 players</span>
                </div>
              </Link>
            </div>

            {/* Invite strip */}
            <Link
              href="/profile"
              className="flex items-center gap-2.5 h-[46px] md:h-[56px] px-3.5 md:px-5 rounded-full border border-dashed border-white/40 bg-black/35 text-white text-sm md:text-base"
              data-testid="strip-invite"
            >
              <Share2 className="w-5 h-5 text-[#2BD36B]" />
              <span className="flex-1">
                Invite a friend and get <b className="text-[#2BD36B]">50 marbles</b>
              </span>
              <ChevronRight className="w-[18px] h-[18px]" />
            </Link>
          </>
        ) : (
          <div className="flex flex-col gap-2.5" data-testid="panel-more-games">
            {["Another classic, coming soon", "Stay tuned for updates"].map((line) => (
              <div
                key={line}
                className="flex items-center gap-3.5 h-[84px] px-3.5 rounded-[20px] border border-white/20 bg-white/10 text-white"
              >
                <div className="w-14 h-14 shrink-0 rounded-[14px] bg-gradient-to-br from-white/20 to-white/5 flex items-center justify-center text-white/75">
                  <Lock className="w-6 h-6" />
                </div>
                <div className="flex-1">
                  <div className="text-[17px] font-bold leading-tight">New game</div>
                  <div className="text-xs text-white/80">{line}</div>
                </div>
                <span className="px-2.5 py-0.5 rounded-xl bg-[#F5B82E]/25 border border-[#F5B82E]/60 text-[#FFE28A] text-[11px] font-extrabold">
                  SOON
                </span>
              </div>
            ))}
            <Link
              href="/feedback"
              className="flex items-center gap-2.5 h-14 px-3.5 rounded-[20px] border border-dashed border-white/45 bg-black/35 text-white text-sm"
              data-testid="strip-suggest-game"
            >
              <MessageSquare className="w-5 h-5 text-[#2BD36B]" />
              <span className="flex-1">
                Which game should we add next? <b className="text-[#2BD36B]">Tell us</b>
              </span>
              <ChevronRight className="w-[18px] h-[18px]" />
            </Link>
          </div>
        )}

        {/* Social links (set in Admin panel) */}
        <SocialLinks className="mt-3" />

        {/* Legal links (kept reachable inside the app) */}
        <nav className="flex justify-center gap-6 text-[14px] md:text-base text-white/75 mt-2" aria-label="Legal">
          <Link href="/about">About</Link>
          <Link href="/blog">Blog</Link>
          <Link href="/terms">Terms</Link>
          <Link href="/privacy">Privacy</Link>
        </nav>
        <p className="text-center text-[12px] md:text-sm text-white/55 pb-2" data-testid="text-copyright">
          &copy; {new Date().getFullYear()} Kanche King. All rights reserved.
        </p>
      </div>
    </div>
  );
}
