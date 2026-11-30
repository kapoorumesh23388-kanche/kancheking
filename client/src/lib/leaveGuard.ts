// Shared helpers for "Leave this game?" confirmation.
// Used by the header back arrow (website and app) and by ExitConfirm
// (Android hardware back button).

export const LEAVE_GAME_EVENT = "kk:leave-game";

/** True on screens where a round can be in progress (AI game, multiplayer, tournament match). */
export function isInGamePath(path: string): boolean {
  return path === "/game/ai" || path.startsWith("/multiplayer-game/");
}

/**
 * Asks the player "Leave this game?". `proceed` runs only if they confirm.
 * The dialog itself lives in ExitConfirm.tsx.
 */
export function requestLeave(proceed: () => void): void {
  window.dispatchEvent(new CustomEvent(LEAVE_GAME_EVENT, { detail: { proceed } }));
}
