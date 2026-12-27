import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";

type Call = (method: string, url: string, body?: unknown) => Promise<any>;

interface Row {
  userId: string;
  displayName: string;
  email: string;
  playerCode: string;
  wins: number;
}
interface MonthlyWinner {
  id: number;
  month: string;
  category: string;
  categoryLabel: string;
  displayName: string;
  playerCode: string;
  wins: number;
  gift: string;
  status: string;
  email?: string;
}
interface Overview {
  month: string;
  settings: {
    autoWeekly: boolean;
    autoMonthly: boolean;
    minMonthlyWins: number;
    lastAutoNote: string | null;
    lastAutoAt: string | null;
    contestsActive: boolean;
    contestsStartedAt: string | null;
  };
  categories: { key: string; label: string }[];
  standings: Record<string, Row[]>;
  winners: MonthlyWinner[];
}

export default function MonthlyWinnersAdmin({ call }: { call: Call }) {
  const { toast } = useToast();
  const [offset, setOffset] = useState<0 | -1>(-1);
  const [data, setData] = useState<Overview | null>(null);
  const [autoWeekly, setAutoWeekly] = useState(true);
  const [autoMonthly, setAutoMonthly] = useState(true);
  const [minWins, setMinWins] = useState("5");
  const [contestsActive, setContestsActive] = useState(false);
  const [gifts, setGifts] = useState<Record<number, string>>({});

  const load = useCallback(async () => {
    try {
      const json: Overview = await call("GET", `/api/admin/lucky/monthly?offset=${offset}`);
      setData(json);
      setAutoWeekly(json.settings.autoWeekly);
      setAutoMonthly(json.settings.autoMonthly);
      setMinWins(String(json.settings.minMonthlyWins));
      setContestsActive(json.settings.contestsActive);
      setGifts((prev) => {
        const next = { ...prev };
        json.winners.forEach((w) => {
          if (next[w.id] === undefined) next[w.id] = w.gift;
        });
        return next;
      });
    } catch (e: any) {
      if (e.message !== "unauthorized") toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  }, [call, offset, toast]);

  useEffect(() => {
    load();
  }, [load]);

  const run = async (fn: () => Promise<any>, okMessage: string) => {
    try {
      const result = await fn();
      toast({ title: "Done", description: result?.notes ? result.notes.join(" | ") : okMessage });
      await load();
    } catch (e: any) {
      if (e.message !== "unauthorized") toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  return (
    <>
      <Card>
        <CardHeader>
          <CardTitle>Contest switch and automatic draws</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <div className="rounded-lg border border-yellow-500/50 bg-yellow-500/10 p-3 space-y-2">
            <p className="font-semibold">
              Weekly and Monthly Winner contests are{" "}
              <span className={data?.settings.contestsActive ? "text-green-400" : "text-yellow-300"}>
                {data?.settings.contestsActive ? `LIVE (since ${data.settings.contestsStartedAt})` : "NOT STARTED"}
              </span>
            </p>
            <p className="text-xs text-muted-foreground">
              Keep this OFF until Kanche King has 10,000 downloads on Google Play. While it is off, nothing is drawn
              automatically and no winner can be announced. When you switch it on, only weeks and months that begin
              on or after that day count.
            </p>
            <Button
              variant={data?.settings.contestsActive ? "destructive" : "default"}
              onClick={() => {
                const turnOn = !data?.settings.contestsActive;
                if (turnOn && !window.confirm("Start the contests now? Only do this after 10,000 downloads.")) return;
                run(() => call("POST", "/api/admin/lucky/contest-status", { active: turnOn }), turnOn ? "Contests are now LIVE." : "Contests switched OFF.");
              }}
              data-testid="button-contest-switch"
            >
              {data?.settings.contestsActive ? "Switch contests OFF" : "Start the contests (after 10,000 downloads)"}
            </Button>
          </div>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoWeekly} onChange={(e) => setAutoWeekly(e.target.checked)} data-testid="check-auto-weekly" />
            Weekly winner: draw automatically every Monday 10:00 AM (India time) for the week that just ended
          </label>
          <label className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={autoMonthly} onChange={(e) => setAutoMonthly(e.target.checked)} data-testid="check-auto-monthly" />
            Monthly winners: pick automatically on the 1st of every month, 10:00 AM, for the month that just ended
          </label>
          <label className="text-sm block max-w-xs">
            Minimum completed wins to qualify for a monthly prize
            <Input type="number" min={1} value={minWins} onChange={(e) => setMinWins(e.target.value)} data-testid="input-min-monthly-wins" />
          </label>
          <Button
            onClick={() =>
              run(
                () => call("POST", "/api/admin/lucky/auto-settings", { autoWeekly, autoMonthly, minMonthlyWins: Number(minWins) }),
                "Automatic draw settings saved.",
              )
            }
            data-testid="button-save-auto"
          >
            Save
          </Button>
          <p className="text-xs text-muted-foreground">
            Automatic draws only create a <b>draft</b>. Nothing is public until you write the gift and press Announce.
            {data?.settings.lastAutoNote ? ` Last automatic run: ${data.settings.lastAutoNote}` : " No automatic run has happened yet."}
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Monthly winners (3 categories)</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex flex-wrap items-center gap-3">
            <select
              className="rounded-md border bg-background px-3 py-2 text-sm"
              value={offset}
              onChange={(e) => setOffset(Number(e.target.value) === -1 ? -1 : 0)}
              data-testid="select-month"
            >
              <option value={-1}>Last month</option>
              <option value={0}>This month (so far)</option>
            </select>
            <span className="text-sm text-muted-foreground">{data ? data.month.slice(0, 7) : ""}</span>
            <Button
              onClick={() => run(() => call("POST", "/api/admin/lucky/monthly/draw", { offset }), "Monthly winners drawn.")}
              data-testid="button-draw-monthly"
            >
              Draw monthly winners
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Only completed games count (a game left in the middle never counts). Most wins in the month wins the
            category; a tie is settled randomly. One player can win only one category per month. There is no
            limit on how many games a player wins against the same opponent.
          </p>

          {data?.categories.map((c) => (
            <div key={c.key}>
              <p className="font-semibold mb-1">{c.label} - top players</p>
              {data.standings[c.key]?.length ? (
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted-foreground">
                      <th className="py-1 pr-3">Name</th>
                      <th className="pr-3">Player ID</th>
                      <th className="pr-3">Email</th>
                      <th>Wins</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.standings[c.key].map((p) => (
                      <tr key={p.userId} className="border-t">
                        <td className="py-1 pr-3">{p.displayName}</td>
                        <td className="pr-3 font-mono">{p.playerCode}</td>
                        <td className="pr-3">{p.email}</td>
                        <td>{p.wins}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <p className="text-sm text-muted-foreground">No completed wins yet.</p>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Monthly winners list</CardTitle>
        </CardHeader>
        <CardContent className="space-y-4">
          {data && data.winners.length === 0 && <p className="text-muted-foreground">No monthly winners drawn yet.</p>}
          {data?.winners.map((w) => (
            <div key={w.id} className="rounded-lg border p-3 space-y-2" data-testid={`row-monthly-${w.id}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="font-semibold">
                    {w.displayName} <span className="font-mono text-sm text-muted-foreground">({w.playerCode})</span>
                  </p>
                  <p className="text-xs text-muted-foreground">
                    {w.month.slice(0, 7)} · {w.categoryLabel} · {w.wins} wins · {w.email}
                  </p>
                </div>
                <span
                  className={`text-xs px-2 py-1 rounded-full ${
                    w.status === "announced" ? "bg-green-600/30 text-green-300" : "bg-yellow-600/30 text-yellow-200"
                  }`}
                >
                  {w.status === "announced" ? "Announced" : "Draft (not public)"}
                </span>
              </div>
              <div className="flex flex-wrap gap-2">
                <Input
                  className="flex-1 min-w-[220px]"
                  placeholder="Gift (goodies or voucher, no cash)"
                  value={gifts[w.id] ?? ""}
                  onChange={(e) => setGifts((g) => ({ ...g, [w.id]: e.target.value }))}
                  data-testid={`input-monthly-gift-${w.id}`}
                />
                <Button
                  onClick={() =>
                    run(
                      () => call("POST", "/api/admin/lucky/monthly/announce", { id: w.id, gift: gifts[w.id] ?? "" }),
                      "Announced. It is now visible on the Winners page.",
                    )
                  }
                  data-testid={`button-monthly-announce-${w.id}`}
                >
                  {w.status === "announced" ? "Update gift" : "Announce"}
                </Button>
                <Button
                  variant="destructive"
                  onClick={() => {
                    if (window.confirm("Delete this monthly winner?")) {
                      run(() => call("DELETE", `/api/admin/lucky/monthly/winners/${w.id}`), "Deleted.");
                    }
                  }}
                  data-testid={`button-monthly-delete-${w.id}`}
                >
                  Delete
                </Button>
              </div>
            </div>
          ))}
        </CardContent>
      </Card>
    </>
  );
}
