import { useEffect, useState } from "react";
import { Link } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Helmet } from "react-helmet-async";
import { Gift, Trophy, Clock, CheckCircle2, Circle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import MonthlyWinnersPublic from "@/components/MonthlyWinnersPublic";
import { GIFT_PROGRAM } from "@/lib/giftProgram";

interface Winner {
  id: number;
  weekStart: string;
  weekEnd: string;
  displayName: string;
  playerCode: string;
  gift: string;
  announcedAt: string | null;
}
interface Settings {
  minMinutes: number;
  minDays: number;
  nextDrawAt: string | null;
  contestsActive?: boolean;
}
interface LuckyCurrent {
  settings: Settings;
  week: { start: string; end: string };
  latest: Winner | null;
  past: Winner[];
}
interface Progress {
  days: { date: string; minutes: number; done: boolean; isToday: boolean; isFuture: boolean }[];
  qualifiedDays: number;
  eligible: boolean;
  settings: Settings;
}

const DAY_LABELS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

function formatDate(iso: string | null): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function Countdown({ target }: { target: string }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  const diff = new Date(target).getTime() - now;
  if (diff <= 0) return <span className="text-[#FFE28A] font-bold">Draw happening soon</span>;
  const d = Math.floor(diff / 86_400_000);
  const h = Math.floor((diff % 86_400_000) / 3_600_000);
  const m = Math.floor((diff % 3_600_000) / 60_000);
  return (
    <span className="text-[#FFE28A] font-bold" data-testid="text-countdown">
      {d}d {h}h {m}m
    </span>
  );
}

export default function Winners() {
  const userId = localStorage.getItem("userId");
  const isGuest = localStorage.getItem("isGuest") === "true";
  const signedIn = !!userId && !isGuest;

  const { data, isLoading } = useQuery<LuckyCurrent>({ queryKey: ["/api/lucky/current"] });
  const { data: progress } = useQuery<Progress>({
    queryKey: ["/api/lucky/progress", userId],
    enabled: signedIn,
    refetchInterval: 60_000,
  });

  const settings = data?.settings;
  const latest = data?.latest || null;
  const notStarted = settings?.contestsActive === false;

  return (
    <div className="min-h-screen pt-24 pb-16">
      <Helmet>
        <title>Weekly Lucky Winner — Kanche King</title>
        <meta
          name="description"
          content="Play Kanche King every day and enter the Weekly Lucky Winner draw. Free to enter. See this week's winner and past winners."
        />
      </Helmet>

      <div className="container max-w-3xl mx-auto px-4 space-y-5">
        {/* Header */}
        <div className="text-center">
          <div className="inline-flex items-center justify-center w-16 h-16 rounded-full bg-[#F5B82E]/20 border border-[#F5B82E]/60 mb-3">
            <Gift className="w-8 h-8 text-[#FFE28A]" />
          </div>
          <h1 className="text-3xl md:text-4xl font-bold text-[#FFE28A]" data-testid="heading-winners">
            Weekly Lucky Winner
          </h1>
          <p className="text-white/85 mt-1">Play every day. One lucky player wins a gift every week.</p>
        </div>

        {notStarted && (
          <Card className="border-2 border-[#F5B82E]/60 bg-[#F5B82E]/10" data-testid="card-contests-not-started">
            <CardContent className="py-5 text-center space-y-2">
              <p className="text-lg font-bold text-[#FFE28A]">The winner contests start soon</p>
              <p className="text-white/90 text-sm md:text-base">
                The Weekly Lucky Winner and Monthly Winners contests will start only after Kanche King reaches{" "}
                <b>{GIFT_PROGRAM.milestone} downloads</b> on Google Play. No winners are picked before that.
                Until then, keep playing and earning Reward Points.
              </p>
            </CardContent>
          </Card>
        )}

        {/* This week's winner */}
        {!notStarted && (<>
        <Card className="border-2 border-[#F5B82E]/60 bg-gradient-to-br from-[#F5B82E]/20 to-[#2BD36B]/10">
          <CardHeader className="pb-2">
            <CardTitle className="flex items-center gap-2 text-[#FFE28A]">
              <Trophy className="w-5 h-5" /> Latest winner
            </CardTitle>
          </CardHeader>
          <CardContent>
            {isLoading ? (
              <p className="text-white/70">Loading...</p>
            ) : latest ? (
              <div className="flex items-center gap-4" data-testid="card-latest-winner">
                <div className="w-16 h-16 shrink-0 rounded-full bg-gradient-to-br from-[#2BD36B] to-[#0F7A3A] border-2 border-[#F5B82E] flex items-center justify-center text-2xl font-extrabold text-white">
                  {latest.displayName.charAt(0).toUpperCase()}
                </div>
                <div className="min-w-0">
                  <p className="text-xl font-bold text-white truncate">{latest.displayName}</p>
                  <p className="text-sm text-white/80">
                    Player ID: <span className="font-mono text-[#FFE28A]">{latest.playerCode}</span>
                  </p>
                  <p className="text-white mt-1">
                    🎁 <span className="font-semibold">{latest.gift}</span>
                  </p>
                  <p className="text-xs text-white/65">
                    Week {formatDate(latest.weekStart)} – {formatDate(latest.weekEnd)} · Announced{" "}
                    {formatDate(latest.announcedAt)}
                  </p>
                </div>
              </div>
            ) : (
              <p className="text-white/80">
                The first winner has not been announced yet. Keep playing and you could be next!
              </p>
            )}
          </CardContent>
        </Card>

        {/* Next draw */}
        <Card className="border border-white/20 bg-white/10">
          <CardContent className="py-4 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-white">
              <Clock className="w-5 h-5 text-[#2BD36B]" />
              <span className="font-semibold">Next draw</span>
            </div>
            <div className="text-right">
              {settings?.nextDrawAt ? (
                <>
                  <Countdown target={settings.nextDrawAt} />
                  <p className="text-xs text-white/65">{formatDate(settings.nextDrawAt)}</p>
                </>
              ) : (
                <span className="text-white/85">Every week (date announced here)</span>
              )}
            </div>
          </CardContent>
        </Card>

        {/* Your progress */}
        <Card className="border border-white/20 bg-white/10">
          <CardHeader className="pb-2">
            <CardTitle className="text-white">Your progress this week</CardTitle>
          </CardHeader>
          <CardContent>
            {!signedIn ? (
              <p className="text-white/80">
                Create a free profile or sign in to see your progress and enter the draw.{" "}
                <Link href="/onboarding" className="text-[#FFE28A] underline">
                  Sign in
                </Link>
              </p>
            ) : !progress ? (
              <p className="text-white/70">Loading...</p>
            ) : (
              <div data-testid="card-progress">
                <div className="grid grid-cols-7 gap-1.5 mb-3">
                  {progress.days.map((d, i) => (
                    <div
                      key={d.date}
                      className={`rounded-lg p-1.5 text-center border ${
                        d.done
                          ? "bg-[#2BD36B]/20 border-[#2BD36B]/60"
                          : d.isToday
                            ? "bg-[#F5B82E]/15 border-[#F5B82E]/60"
                            : "bg-black/25 border-white/15"
                      } ${d.isFuture ? "opacity-50" : ""}`}
                    >
                      <p className="text-[11px] text-white/75">{DAY_LABELS[i]}</p>
                      {d.done ? (
                        <CheckCircle2 className="w-5 h-5 mx-auto text-[#2BD36B]" />
                      ) : (
                        <Circle className="w-5 h-5 mx-auto text-white/35" />
                      )}
                      <p className="text-[11px] text-white mt-0.5">{d.minutes}m</p>
                    </div>
                  ))}
                </div>
                <p className="text-sm text-white/90">
                  {progress.qualifiedDays} of {progress.settings.minDays} days done (goal:{" "}
                  {progress.settings.minMinutes} minutes a day).{" "}
                  {progress.eligible ? (
                    <span className="text-[#2BD36B] font-semibold">You are in this week's draw!</span>
                  ) : (
                    <span>Keep playing to get into this week's draw.</span>
                  )}
                </p>
              </div>
            )}
          </CardContent>
        </Card>

        </>)}

        {/* How to enter */}
        <Card className="border border-white/20 bg-white/10">
          <CardHeader className="pb-2">
            <CardTitle className="text-white">How to enter</CardTitle>
          </CardHeader>
          <CardContent>
            <ul className="space-y-2 text-white/90 text-sm md:text-base list-disc list-inside">
              <li>It is free. No purchase or payment is needed.</li>
              <li>You must have a registered profile (not a guest) and be 18 or older.</li>
              <li>
                Play at least <b>{settings?.minMinutes ?? 20} minutes</b> a day on{" "}
                <b>{settings?.minDays ?? 7} {settings?.minDays === 1 ? "day" : "days"}</b> of the week (Monday to
                Sunday, India time).
              </li>
              <li>Only active time on a game screen counts. Leaving the app open or idle does not.</li>
              <li>The winner is picked at random from all players who qualified that week.</li>
              <li>Gifts are goodies or vouchers. Never cash.</li>
              {notStarted && (
                <li>
                  The contest starts after Kanche King reaches <b>{GIFT_PROGRAM.milestone} downloads</b> on Google Play.
                  There are no winners before that.
                </li>
              )}
              <li>
                The winner's name and Player ID are shown on this page.{" "}
                <Link href="/terms" className="text-[#FFE28A] underline">
                  Read the full rules
                </Link>
                .
              </li>
            </ul>
            <p className="text-sm text-white/80 mt-3">
              A player who wins the weekly gift can win again from the next month. Also, every month 3 more players
              win a gift in the Monthly Winners contest below, and the player who is #1 on the{" "}
              <Link href="/leaderboard" className="text-[#FFE28A] underline">
                Leaderboard
              </Link>{" "}
              at the end of every month gets a reward.
            </p>
          </CardContent>
        </Card>

        <MonthlyWinnersPublic />

        {/* Past winners */}
        <Card className="border border-white/20 bg-white/10">
          <CardHeader className="pb-2">
            <CardTitle className="text-white">Past winners</CardTitle>
          </CardHeader>
          <CardContent>
            {data && data.past.length > 0 ? (
              <ul className="divide-y divide-white/10" data-testid="list-past-winners">
                {data.past.map((w) => (
                  <li key={w.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-white font-semibold truncate">{w.displayName}</p>
                      <p className="text-xs text-white/65">
                        <span className="font-mono">{w.playerCode}</span> · {formatDate(w.announcedAt)}
                      </p>
                    </div>
                    <p className="text-sm text-[#FFE28A] text-right">🎁 {w.gift}</p>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-white/75">Past winners will appear here.</p>
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
