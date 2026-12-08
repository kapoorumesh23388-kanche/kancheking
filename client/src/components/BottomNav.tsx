import { useEffect } from "react";
import { Link, useLocation } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Home, BarChart3, Gift, ShoppingBag } from "lucide-react";
import { useAdMobBanner } from "@/hooks/useAdMobBanner";

// Bottom menu for signed-in players: Home, Rank, Winners, Shop.
// Shown only on those four screens. Inside the Android app the AdMob banner
// sits at the very bottom and this menu sits just above it.

const NAV_PATHS = ["/", "/leaderboard", "/winners", "/shop"];
const NAV_HEIGHT = 64;
const SEEN_KEY = "kk_winner_seen";

const ITEMS = [
  { href: "/", label: "Home", Icon: Home },
  { href: "/leaderboard", label: "Rank", Icon: BarChart3 },
  { href: "/winners", label: "Winners", Icon: Gift },
  { href: "/shop", label: "Shop", Icon: ShoppingBag },
];

export default function BottomNav() {
  const [location] = useLocation();
  const userId = localStorage.getItem("userId");
  const visible = !!userId && NAV_PATHS.includes(location);

  // Banner ad only while the menu is on screen (returns 0 on the website).
  const bannerSpace = useAdMobBanner(visible);

  // Red dot on "Winners" when a new winner has been announced.
  const { data } = useQuery<{ latest: { id: number } | null }>({
    queryKey: ["/api/lucky/current"],
    enabled: visible,
    staleTime: 5 * 60 * 1000,
  });
  const latestId = data?.latest?.id;

  useEffect(() => {
    if (location === "/winners" && latestId) {
      try {
        localStorage.setItem(SEEN_KEY, String(latestId));
      } catch {
        /* ignore */
      }
    }
  }, [location, latestId]);

  if (!visible) return null;

  let seen = "";
  try {
    seen = localStorage.getItem(SEEN_KEY) || "";
  } catch {
    /* ignore */
  }
  const showDot = !!latestId && String(latestId) !== seen && location !== "/winners";

  return (
    <>
      {/* Spacer so page content is never hidden behind the fixed menu */}
      <div aria-hidden="true" style={{ height: NAV_HEIGHT + bannerSpace }} />
      <nav
        aria-label="Main"
        className="fixed left-0 right-0 z-40 flex items-center border-t border-white/15 bg-[#080C0A]/85 backdrop-blur-md"
        style={{ bottom: bannerSpace, height: NAV_HEIGHT }}
        data-testid="bottom-nav"
      >
        <div className="mx-auto w-full max-w-[480px] md:max-w-[640px] flex items-center px-2">
          {ITEMS.map(({ href, label, Icon }) => {
            const active = location === href;
            return (
              <Link
                key={href}
                href={href}
                className={`relative flex-1 min-h-[56px] flex flex-col items-center justify-center gap-0.5 text-[12px] md:text-sm ${
                  active ? "text-[#F5B82E] font-bold" : "text-white/75"
                }`}
                aria-current={active ? "page" : undefined}
                data-testid={`nav-${label.toLowerCase()}`}
              >
                <Icon className="w-6 h-6" />
                {label}
                {label === "Winners" && showDot && (
                  <span
                    className="absolute top-1.5 left-[calc(50%+8px)] w-[9px] h-[9px] rounded-full bg-[#FF4D6D] border-[1.5px] border-[#080C0A]"
                    data-testid="dot-new-winner"
                  />
                )}
              </Link>
            );
          })}
        </div>
      </nav>
    </>
  );
}
