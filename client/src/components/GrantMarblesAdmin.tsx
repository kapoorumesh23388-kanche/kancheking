import { useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";

interface Found { id: string; displayName: string; email: string; marbles: number; points: number; gamesPlayed: number; playerCode: string }

// Admin only: find a player and add marbles to their account (logged in marble_transactions).
export default function GrantMarblesAdmin() {
  const { toast } = useToast();
  const [q, setQ] = useState("");
  const [players, setPlayers] = useState<Found[]>([]);
  const [chosen, setChosen] = useState<Found | null>(null);
  const [amount, setAmount] = useState("25000");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const headers = () => ({ "Content-Type": "application/json", "x-admin-token": localStorage.getItem("adminToken") || "" });

  const search = async () => {
    setBusy(true);
    try {
      const res = await fetch(`/api/admin/players/find?q=${encodeURIComponent(q.trim())}`, { headers: headers() });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Search failed");
      setPlayers(data.players);
      setChosen(null);
      if (data.players.length === 0) toast({ title: "No player found" });
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  const grant = async () => {
    if (!chosen) return;
    const n = Number(amount);
    if (!window.confirm(`Add ${n.toLocaleString()} marbles to ${chosen.displayName} (${chosen.playerCode})?`)) return;
    setBusy(true);
    try {
      const res = await fetch("/api/admin/players/grant-marbles", { method: "POST", headers: headers(), body: JSON.stringify({ userId: chosen.id, amount: n, note }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add marbles");
      toast({ title: "Marbles added", description: `${data.name}: ${data.before} -> ${data.after}` });
      setChosen({ ...chosen, marbles: data.after });
      setPlayers((ps) => ps.map((p) => (p.id === chosen.id ? { ...p, marbles: data.after } : p)));
    } catch (e: any) {
      toast({ title: "Error", description: e.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card className="mb-8 bg-gradient-to-b from-white/10 to-white/5 border-2 border-primary/40">
      <CardHeader><CardTitle>Add marbles to a player</CardTitle></CardHeader>
      <CardContent className="space-y-3">
        <div className="flex gap-2">
          <Input placeholder="Name, email or player id" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.key === "Enter" && search()} data-testid="input-find-player" />
          <Button onClick={search} disabled={busy || q.trim().length < 2} data-testid="button-find-player">Find</Button>
        </div>
        {players.map((p) => (
          <button key={p.id} onClick={() => setChosen(p)} data-testid={`row-player-${p.id}`}
            className={`w-full text-left rounded-lg border p-3 text-sm ${chosen?.id === p.id ? "border-primary bg-primary/10" : "border-white/20"}`}>
            <div className="font-semibold">{p.displayName} <span className="font-mono text-xs text-muted-foreground">({p.playerCode})</span></div>
            <div className="text-xs text-muted-foreground">{p.email || "no email"} | {p.marbles.toLocaleString()} marbles | {p.points.toLocaleString()} points | {p.gamesPlayed} games</div>
          </button>
        ))}
        {chosen && (
          <div className="space-y-2 rounded-lg border border-primary/40 p-3">
            <p className="text-sm">Selected: <b>{chosen.displayName}</b> (now {chosen.marbles.toLocaleString()} marbles)</p>
            <Input type="number" min={1} max={100000} value={amount} onChange={(e) => setAmount(e.target.value)} data-testid="input-grant-amount" />
            <Input placeholder="Reason (saved in the log)" value={note} onChange={(e) => setNote(e.target.value)} data-testid="input-grant-note" />
            <Button onClick={grant} disabled={busy} data-testid="button-grant-marbles">Add marbles</Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
