import { useEffect, useState } from "react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { apiRequest } from "@/lib/queryClient";

export default function SocialLinksAdmin() {
  const { toast } = useToast();
  const [instagram, setInstagram] = useState("");
  const [youtube, setYoutube] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    fetch("/api/settings/social")
      .then((r) => r.json())
      .then((d) => {
        setInstagram(d.instagram || "");
        setYoutube(d.youtube || "");
      })
      .catch(() => {});
  }, []);

  const save = async () => {
    setSaving(true);
    try {
      const res = await apiRequest("POST", "/api/admin/settings/social", {
        instagram: instagram.trim(),
        youtube: youtube.trim(),
        adminId: localStorage.getItem("userId"),
      });
      if (!res.ok) throw new Error("failed");
      try {
        localStorage.setItem("socialInstagram", instagram.trim());
        localStorage.setItem("socialYoutube", youtube.trim());
      } catch {
        /* ignore */
      }
      toast({ title: "Saved", description: "Social links updated for everyone." });
    } catch (e: any) {
      const denied = String(e?.message || "").startsWith("403");
      toast({
        title: "Error",
        description: denied
          ? "Admin access nahi mila. Is browser mein admin player account se login karke dobara try karo."
          : "Could not save social links.",
        variant: "destructive",
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="mb-8 bg-gradient-to-b from-white/10 to-white/5 border-2 border-primary/40">
      <CardHeader>
        <CardTitle>Social Links (Home footer)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        <Input
          placeholder="Instagram link (https://instagram.com/...)"
          value={instagram}
          onChange={(e) => setInstagram(e.target.value)}
          data-testid="input-social-instagram"
        />
        <Input
          placeholder="YouTube link (https://youtube.com/@...)"
          value={youtube}
          onChange={(e) => setYoutube(e.target.value)}
          data-testid="input-social-youtube"
        />
        <Button onClick={save} disabled={saving} data-testid="button-save-social">
          {saving ? "Saving..." : "Save links"}
        </Button>
      </CardContent>
    </Card>
  );
}
