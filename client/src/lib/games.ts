// The games shown as tabs on the Home screen.
//
// To add a new game later:
//   1. Build its screens/routes.
//   2. Add an entry below with live: true.
//   3. It appears as a tab next to "Kali Jotta" on Home (see pages/GameHome.tsx),
//      and "More Games" keeps showing "Coming soon" for the rest.
export interface GameInfo {
  id: string;
  name: string;
  live: boolean;
}

export const GAMES: GameInfo[] = [{ id: "kali-jotta", name: "Kali Jotta", live: true }];

export const LIVE_GAMES = GAMES.filter((g) => g.live);
