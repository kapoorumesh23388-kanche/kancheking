import { useState } from "react";
import { useLocation } from "wouter";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { useToast } from "@/hooks/use-toast";
import { markAccountVerified } from "@/lib/anonAccount";

// Verify your account (email OTP + date of birth). Needed only to claim a gift or redeem points.
export default function ClaimAccount() {
  const [, setLocation] = useLocation();
  const { toast } = useToast();
  const userId = localStorage.getItem("userId") || "";
  const [step, setStep] = useState<"email" | "details">("email");
  const [email, setEmail] = useState("");
  const [otp, setOtp] = useState("");
  const [name, setName] = useState(localStorage.getItem("playerDisplayName") || "");
  const [dob, setDob] = useState("");
  const [busy, setBusy] = useState(false);

  const err = (m: string) => toast({ title: "Error", description: m, variant: "destructive" });

  const sendOtp = async () => {
    const e = email.trim().toLowerCase();
    if (!e.includes("@")) return err("Please enter a valid email.");
    setBusy(true);
    try {
      const res = await fetch("/api/auth/send-otp", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email: e }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not send the OTP");
      setStep("details");
      toast({ title: "OTP sent", description: `Check ${e} for the code.` });
    } catch (x: any) {
      err(x.message);
    } finally {
      setBusy(false);
    }
  };

  const submit = async () => {
    if (!otp.trim() || !name.trim() || !dob) return err("Please fill the OTP, your name and your date of birth.");
    setBusy(true);
    try {
      const res = await fetch("/api/account/attach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId, email: email.trim().toLowerCase(), otp: otp.trim(), displayName: name.trim(), dateOfBirth: dob }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not verify");
      markAccountVerified(data.userId, data.displayName);
      toast({
        title: data.existing ? "Welcome back" : "Account verified",
        description: data.existing ? "This email already had an account, so you are now logged into it." : "You can now claim gifts and redeem points.",
      });
      setLocation("/");
    } catch (x: any) {
      err(x.message);
    } finally {
      setBusy(false);
    }
  };

  if (!userId) {
    setLocation("/");
    return null;
  }
  return (
    <div className="min-h-screen flex items-center justify-center px-4" data-testid="screen-claim-account">
      <Card className="w-full max-w-sm bg-black/50 border-white/20">
        <CardHeader>
          <CardTitle className="text-[#FFD666]">Verify your account</CardTitle>
          <p className="text-sm text-white/80">Needed to claim a gift or redeem points. You must be 18 or older.</p>
        </CardHeader>
        <CardContent className="space-y-3">
          {step === "email" ? (
            <>
              <Label htmlFor="claim-email">Email</Label>
              <Input id="claim-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.com" data-testid="input-claim-email" />
              <Button className="w-full" onClick={sendOtp} disabled={busy} data-testid="button-claim-send-otp">{busy ? "Sending..." : "Send OTP"}</Button>
            </>
          ) : (
            <>
              <Label htmlFor="claim-otp">OTP sent to {email}</Label>
              <Input id="claim-otp" inputMode="numeric" value={otp} onChange={(e) => setOtp(e.target.value)} placeholder="6-digit code" data-testid="input-claim-otp" />
              <Label htmlFor="claim-name">Your name</Label>
              <Input id="claim-name" value={name} onChange={(e) => setName(e.target.value)} data-testid="input-claim-name" />
              <Label htmlFor="claim-dob">Date of birth</Label>
              <Input id="claim-dob" type="date" value={dob} onChange={(e) => setDob(e.target.value)} data-testid="input-claim-dob" />
              <Button className="w-full" onClick={submit} disabled={busy} data-testid="button-claim-submit">{busy ? "Verifying..." : "Verify"}</Button>
              <button className="text-xs underline text-[#00D9FF]" onClick={() => setStep("email")}>Change email</button>
            </>
          )}
          <button className="block w-full text-xs text-white/60 pt-1" onClick={() => setLocation("/")} data-testid="button-claim-later">Not now</button>
        </CardContent>
      </Card>
    </div>
  );
}
