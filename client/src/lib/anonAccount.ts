// Play without an email.
// The first time a player taps "Play Now" (after confirming they are 18+), the app creates an
// account on the server (a player id + a friendly name) and keeps the id on the phone.
// Email + date of birth are asked only later, when the player wants to claim a gift or
// redeem points (see pages/ClaimAccount.tsx).

export function isAnonymousAccount(): boolean {
  return localStorage.getItem("isAnonymous") === "true" && !!localStorage.getItem("userId");
}

export async function startAnonymousPlay(): Promise<void> {
  const rand = Math.random().toString(36).slice(2, 10).padEnd(6, "x");
  const userId = `player-${Date.now()}-${rand}`;
  const res = await fetch("/api/account/anon", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(data.error || "Could not start the game. Please try again.");
  }
  const data = await res.json();
  localStorage.setItem("userId", data.userId);
  localStorage.setItem("playerId", data.userId);
  localStorage.setItem("playerDisplayName", data.displayName);
  localStorage.setItem("playerProfileCompleted", "true");
  localStorage.setItem("isAnonymous", "true");
  localStorage.setItem("ageConfirmed18", "true");
  localStorage.removeItem("isGuest");
  window.dispatchEvent(new Event("profileUpdated"));
}

export function markAccountVerified(userId: string, displayName: string) {
  localStorage.setItem("userId", userId);
  localStorage.setItem("playerId", userId);
  localStorage.setItem("playerDisplayName", displayName);
  localStorage.setItem("playerProfileCompleted", "true");
  localStorage.removeItem("isAnonymous");
  window.dispatchEvent(new Event("profileUpdated"));
}
