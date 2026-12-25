import { useQuery } from "@tanstack/react-query";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { CalendarDays } from "lucide-react";
import { GIFT_PROGRAM } from "@/lib/giftProgram";

interface MonthlyWinner {
  id: number;
  month: string;
  category: string;
  categoryLabel: string;
  displayName: string;
  playerCode: string;
  wins: number;
  gift: string;
}
interface Current {
  contestsActive?: boolean;
  month: string;
  minWins: number;
  categories: { key: string; label: string }[];
  leaders: Record<string, { displayName: string; playerCode: string; wins: number }[]>;
  winners: MonthlyWinner[];
}
interface Progress {
  minWins: number;
  wins: Record<string, number>;
}

function monthLabel(month: string): string {
  return new Date(`${month}T00:00:00`).toLocaleDateString("en-IN", { month: "long", year: "numeric" });
}

export default function MonthlyWinnersPublic() {
  const userId = localStorage.getItem("userId");
  const isGuest = localStorage.getItem("isGuest") === "true";
  const signedIn = !!userId && !isGuest;

  const { data } = useQuery<Current>({ queryKey: ["/api/lucky/monthly/current"], refetchInterval: 120_000 });
  const { data: progress } = useQuery<Progress>({
    queryKey: ["/api/lucky/monthly/progress", userId],
    enabled: signedIn,
    refetchInterval: 60_000,
  });

  if (!data) return null;
  if (data.contestsActive === false) {
    return (
      <Card className="border-2 border-[#2BD36B]/50 bg-gradient-to-br from-[#2BD36B]/15 to-[#F5B82E]/10" data-testid="card-monthly-not-started">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-[#FFE28A]">
            <CalendarDays className="w-5 h-5" /> Monthly Winners
          </CardTitle>
        </CardHeader>
        <CardContent>
          <p className="text-sm text-white/90">
            Every month 3 players will win a gift, one for each category: Player vs AI, Challenge Friend and Random Players.
            This contest starts after Kanche King reaches {GIFT_PROGRAM.milestone} downloads on Google Play. No winners are picked before that.
          </p>
        </CardContent>
      </Card>
    );
  }

  // Announced winners, grouped by month (newest first).
  const byMonth = new Map<string, MonthlyWinner[]>();
  data.winners.forEach((w) => byMonth.set(w.month, [...(byMonth.get(w.month) || []), w]));

  return (
    <Card className="border-2 border-[#2BD36B]/50 bg-gradient-to-br from-[#2BD36B]/15 to-[#F5B82E]/10" data-testid="card-monthly-winners">
      <CardHeader className="pb-2">
        <CardTitle className="flex items-center gap-2 text-[#FFE28A]">
          <CalendarDays className="w-5 h-5" /> Monthly Winners
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <p className="text-sm text-white/85">
          Every month, 3 players win a gift: the player who wins the most <b>completed</b> games in each category.
          Games left in the middle do not count. You need at least {data.minWins} wins to qualify.
        </p>

        <div className="grid gap-3 sm:grid-cols-3">
          {data.categories.map((c) => (
            <div key={c.key} className="rounded-lg bg-black/25 border border-white/15 p-3">
              <p className="font-semibold text-white">{c.label}</p>
              {signedIn && progress && (
                <p className="text-xs text-[#FFE28A] mb-1" data-testid={`text-my-wins-${c.key}`}>
                  Your wins this month: {progress.wins[c.key] ?? 0}
                </p>
              )}
              {data.leaders[c.key]?.length ? (
                <ol className="text-sm text-white/85 space-y-0.5">
                  {data.leaders[c.key].map((p, i) => (
                    <li key={p.playerCode} className="flex justify-between gap-2">
                      <span className="truncate">
                        {i + 1}. {p.displayName}
                      </span>
                      <span className="text-[#FFE28A]">{p.wins}</span>
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="text-xs text-white/65">No completed wins yet this month.</p>
              )}
            </div>
          ))}
        </div>

        {Array.from(byMonth.entries()).map(([month, list]) => (
          <div key={month} data-testid={`monthly-group-${month}`}>
            <p className="font-semibold text-white mb-1">{monthLabel(month)} winners</p>
            <ul className="divide-y divide-white/10">
              {list.map((w) => (
                <li key={w.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-white font-semibold truncate">{w.displayName}</p>
                    <p className="text-xs text-white/65">
                      {w.categoryLabel} · <span className="font-mono">{w.playerCode}</span> · {w.wins} wins
                    </p>
                  </div>
                  <p className="text-sm text-[#FFE28A] text-right">🎁 {w.gift}</p>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </CardContent>
    </Card>
  );
}
