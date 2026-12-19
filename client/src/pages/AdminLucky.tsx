import { useCallback, useEffect, useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import MonthlyWinnersAdmin from "@/components/MonthlyWinnersAdmin";

interface Eligible {
  userId: string;
  displayName: string;
  email: string;
  playerCode: string;
  totalMinutes: number;
  qualifiedDays: number;
}
interface WinnerRow {
  id: number;
  weekStart: string;
  weekEnd: string;
  displayName: string;
  playerCode: string;
  gift: string;
  status: string;
  announcedAt: string | null;
  email?: string;
  minutesPlayed?: number;
  daysQualified?: number;
}
interface Overview {
  settings: { minMinutes: number; minDays: number; nextDrawAt: string | null };
  weekStart: string;
  weekEnd: string;
  eligible: Eligible[];
  winners: WinnerRow[];
}

// "2026-12-06T14:30:00.000Z" -> value for <input type="datetime-local"> in the admin's own time zone
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export default function AdminLucky() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const token = localStorage.getItem("adminToken") || "";

  const [offset, setOffset] = useState<0 | -1>(0);
  const [data, setData] = useState<Overview | null>(null);
  const [loading, setLoading] = useState(true);
  const [minMinutes, setMinMinutes] = useState("20");
  const [minDays, setMinDays] = useState("7");
  const [nextDraw, setNextDraw] = useState("");
  const [skipRecent, setSkipRecent] = useState(true);
  const [gifts, setGifts] = useState<Record<number, string>>({});

  const call = useCallback(
    async (method: string, url: string, body?: unknown) => {
      const res = await fetch(url, {
        method,
        headers: { "Content-Type": "application/json", "x-admin-token": token },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (res.status === 401) {
        toast({ title: "Please log in again", description: json.error, variant: "destructive" });
        localStorage.removeItem("adminToken");
        setLocation("/admin-login");
        throw new Error("unauthorized");
      }
      if (!res.ok) throw new Error(json.error || "Something went wrong");
      return json;
    },
    [token, toast, setLocation],
  );

  const load = useCallback(async () => {
    try {
      setLoading(true);
      const json: Overview = await call("GET", `/api/admin/lucky?offset=${offset}`);
      setData(json);
      setMinMinutes(String(json.settings.minMinutes));
      setMinDays(String(json.settings.minDays));
      setNextDraw(toLocalInput(json.settings.nextDrawAt));
      setGifts((prev) => {
        const next = { ...prev };
        json.winners.forEach((w) => {
          if (next[w.id] === undefined) next[w.id] = w.gift;
        });
        return next;
      });
    } catch (e: any) {
      if (e.message !== "unauthorized") toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setLoading(false);
    }
  }, [call, offset, toast]);

  useEffect(() => {
    if (!token) {
      setLocation("/admin-login");
      return;
    }
    load();
  }, [load, token, setLocation]);

  const run = async (fn: () => Promise<unknown>, okMessage: string) => {
    try {
      await fn();
      toast({ title: "Done", description: okMessage });
      await load();
    } catch (e: any) {
      if (e.message !== "unauthorized") toast({ title: "Error", description: e.message, variant: "destructive" });
    }
  };

  const saveSettings = () =>
    run(
      () =>
        call("POST", "/api/admin/lucky/settings", {
          minMinutes: Number(minMinutes),
          minDays: Number(minDays),
          nextDrawAt: nextDraw ? new Date(nextDraw).toISOString() : null,
        }),
      "Rules saved. The Winners page shows them now.",
    );

  const draw = () =>
    run(() => call("POST", "/api/admin/lucky/draw", { offset, skipRecent }), "Winner drawn. Add the gift and announce it below.");

  return (
    <div className="min-h-screen pt-24 pb-16">
      <div className="container max-w-4xl mx-auto px-4 space-y-5">
        <div className="flex items-center justify-between gap-3 flex-wrap">
          <h1 className="text-3xl font-bold text-primary">Weekly Lucky Winner</h1>
          <Button variant="outline" onClick={() => setLocation("/admin")} data-testid="button-back-admin">
            Back to Admin
          </Button>
        </div>

        {/* Rules */}
        <Card>
          <CardHeader>
            <CardTitle>Rules (shown to players on the Winners page)</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <label className="text-sm">
                Minutes of play per day
                <Input type="number" min={1} max={600} value={minMinutes} onChange={(e) => setMinMinutes(e.target.value)} data-testid="input-min-minutes" />
              </label>
              <label className="text-sm">
                Days needed in the week (1-7)
                <Input type="number" min={1} max={7} value={minDays} onChange={(e) => setMinDays(e.target.value)} data-testid="input-min-days" />
              </label>
              <label className="text-sm">
                Next draw date and time
                <Input type="datetime-local" value={nextDraw} onChange={(e) => setNextDraw(e.target.value)} data-testid="input-next-draw" />
              </label>
            </div>
            <p className="text-xs text-muted-foreground">
              Weeks run Monday to Sunday (India time). Only active time on a game screen counts. Change the rules
              before a week starts, not in the middle.
            </p>
            <Button onClick={saveSettings} data-testid="button-save-rules">
              Save rules
            </Button>
          </CardContent>
        </Card>

        {/* Draw */}
        <Card>
          <CardHeader>
            <CardTitle>Draw a winner</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <div className="flex flex-wrap items-center gap-3">
              <select
                className="rounded-md border bg-background px-3 py-2 text-sm"
                value={offset}
                onChange={(e) => setOffset(Number(e.target.value) === -1 ? -1 : 0)}
                data-testid="select-week"
              >
                <option value={0}>This week</option>
                <option value={-1}>Last week</option>
              </select>
              <span className="text-sm text-muted-foreground">
                {data ? `${data.weekStart} to ${data.weekEnd}` : ""}
              </span>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={skipRecent} onChange={(e) => setSkipRecent(e.target.checked)} />
              Skip players who already won this month
            </label>
            <Button onClick={draw} disabled={loading || !data || data.eligible.length === 0} data-testid="button-draw">
              Draw random winner ({data ? data.eligible.length : 0} eligible)
            </Button>

            {data && data.eligible.length > 0 && (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="text-left text-muted-foreground">
                      <th className="py-1 pr-3">Name</th>
                      <th className="pr-3">Player ID</th>
                      <th className="pr-3">Email</th>
                      <th className="pr-3">Days</th>
                      <th>Minutes</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.eligible.map((p) => (
                      <tr key={p.userId} className="border-t">
                        <td className="py-1 pr-3">{p.displayName}</td>
                        <td className="pr-3 font-mono">{p.playerCode}</td>
                        <td className="pr-3">{p.email}</td>
                        <td className="pr-3">{p.qualifiedDays}</td>
                        <td>{p.totalMinutes}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </CardContent>
        </Card>

        {/* Winners */}
        <Card>
          <CardHeader>
            <CardTitle>Winners</CardTitle>
          </CardHeader>
          <CardContent className="space-y-4">
            {data && data.winners.length === 0 && <p className="text-muted-foreground">No winners drawn yet.</p>}
            {data?.winners.map((w) => (
              <div key={w.id} className="rounded-lg border p-3 space-y-2" data-testid={`row-winner-${w.id}`}>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {w.displayName} <span className="font-mono text-sm text-muted-foreground">({w.playerCode})</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Week {w.weekStart} to {w.weekEnd} · {w.daysQualified} days · {w.minutesPlayed} min · {w.email}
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
                    data-testid={`input-gift-${w.id}`}
                  />
                  <Button
                    onClick={() =>
                      run(
                        () => call("POST", "/api/admin/lucky/announce", { id: w.id, gift: gifts[w.id] ?? "" }),
                        "Announced. It is now visible on the Winners page.",
                      )
                    }
                    data-testid={`button-announce-${w.id}`}
                  >
                    {w.status === "announced" ? "Update gift" : "Announce"}
                  </Button>
                  <Button
                    variant="destructive"
                    onClick={() => {
                      if (window.confirm("Delete this winner?")) {
                        run(() => call("DELETE", `/api/admin/lucky/winners/${w.id}`), "Deleted.");
                      }
                    }}
                    data-testid={`button-delete-${w.id}`}
                  >
                    Delete
                  </Button>
                </div>
              </div>
            ))}
          </CardContent>
        </Card>

        <MonthlyWinnersAdmin call={call} />
      </div>
    </div>
  );
}
