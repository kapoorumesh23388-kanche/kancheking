// Weekly Lucky Winner
//
//  * The app sends a small "ping" every 30 seconds while a player is actively
//    inside a game screen. The server adds that time to the player's total for
//    today (India time, IST).
//  * A player is ELIGIBLE for a week (Monday-Sunday, IST) when they reached the
//    minimum active minutes on at least the required number of days. Both
//    numbers are set by the admin (default: 20 minutes, 7 days).
//  * The admin presses "Draw", the server picks ONE random eligible player,
//    the admin adds the gift text and announces it. Only announced winners are
//    visible on the public Winners page.
//
// This file creates its own three tables on first use (CREATE TABLE IF NOT
// EXISTS), so no manual database change is needed.

import crypto from "crypto";
import type { Express, Request, Response } from "express";
import { pool } from "./db";
import { storage } from "./storage";

// ---------------------------------------------------------------------------
// Admin token (signed, survives server restarts, expires after 12 hours)
// ---------------------------------------------------------------------------
function tokenSecret(): string {
  return (
    process.env.ADMIN_TOKEN_SECRET ||
    process.env.SESSION_SECRET ||
    crypto.createHash("sha256").update("kk-admin|" + (process.env.DATABASE_URL || "dev")).digest("hex")
  );
}

export function createAdminToken(adminId: string): string {
  const payload = Buffer.from(JSON.stringify({ a: adminId, e: Date.now() + 12 * 60 * 60 * 1000 })).toString("base64url");
  const sig = crypto.createHmac("sha256", tokenSecret()).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}

export function verifyAdminToken(token?: string | string[]): string | null {
  const raw = Array.isArray(token) ? token[0] : token;
  if (!raw || !raw.includes(".")) return null;
  const [payload, sig] = raw.split(".");
  const expected = crypto.createHmac("sha256", tokenSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig || "");
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    if (!data?.a || typeof data.e !== "number" || data.e < Date.now()) return null;
    return String(data.a);
  } catch {
    return null;
  }
}

function requireAdmin(req: Request, res: Response): string | null {
  const adminId = verifyAdminToken(req.headers["x-admin-token"]);
  if (!adminId) {
    res.status(401).json({ error: "Admin login required. Please log in again." });
    return null;
  }
  return adminId;
}

// ---------------------------------------------------------------------------
// Tables
// ---------------------------------------------------------------------------
let tablesReady: Promise<void> | null = null;

function ensureTables(): Promise<void> {
  if (!tablesReady) {
    tablesReady = (async () => {
      await pool.query(`CREATE TABLE IF NOT EXISTS daily_play (
        user_id varchar NOT NULL,
        play_date date NOT NULL,
        seconds integer NOT NULL DEFAULT 0,
        last_ping timestamptz,
        PRIMARY KEY (user_id, play_date)
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS lucky_winners (
        id serial PRIMARY KEY,
        week_start date NOT NULL,
        user_id varchar NOT NULL,
        display_name text NOT NULL,
        player_code text NOT NULL,
        gift text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'draft',
        minutes_played integer NOT NULL DEFAULT 0,
        days_qualified integer NOT NULL DEFAULT 0,
        announced_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
      await pool.query(`CREATE TABLE IF NOT EXISTS lucky_settings (
        id integer PRIMARY KEY DEFAULT 1,
        min_minutes integer NOT NULL DEFAULT 20,
        min_days integer NOT NULL DEFAULT 7,
        next_draw_at timestamptz
      )`);
      await pool.query(`INSERT INTO lucky_settings (id) VALUES (1) ON CONFLICT (id) DO NOTHING`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS auto_weekly boolean NOT NULL DEFAULT true`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS auto_monthly boolean NOT NULL DEFAULT true`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS min_monthly_wins integer NOT NULL DEFAULT 5`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS last_auto_week date`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS last_auto_month date`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS last_auto_note text`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS last_auto_at timestamptz`);
      // Contests (weekly + monthly winners) stay OFF until the admin switches them on (after 10,000 downloads).
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS contests_active boolean NOT NULL DEFAULT false`);
      await pool.query(`ALTER TABLE lucky_settings ADD COLUMN IF NOT EXISTS contests_started_at date`);
      await pool.query(`CREATE TABLE IF NOT EXISTS monthly_game_wins (
        id serial PRIMARY KEY,
        user_id varchar NOT NULL,
        category text NOT NULL,
        opponent_id varchar,
        win_month date NOT NULL,
        created_at timestamptz NOT NULL DEFAULT now()
      )`);
      await pool.query(
        `CREATE INDEX IF NOT EXISTS monthly_game_wins_idx ON monthly_game_wins (win_month, category, user_id)`,
      );
      await pool.query(`CREATE TABLE IF NOT EXISTS monthly_winners (
        id serial PRIMARY KEY,
        month date NOT NULL,
        category text NOT NULL,
        user_id varchar NOT NULL,
        display_name text NOT NULL,
        player_code text NOT NULL,
        wins integer NOT NULL DEFAULT 0,
        gift text NOT NULL DEFAULT '',
        status text NOT NULL DEFAULT 'draft',
        announced_at timestamptz,
        created_at timestamptz NOT NULL DEFAULT now(),
        UNIQUE (month, category)
      )`);
      // First time only: start the automatic draws from the NEXT Monday / NEXT 1st,
      // so deploying this never surprises the admin with an instant draft.
      await pool.query(
        `UPDATE lucky_settings SET last_auto_week = $1::date, last_auto_month = $2::date
          WHERE id = 1 AND last_auto_week IS NULL AND last_auto_month IS NULL`,
        [weekStartString(), monthStartString()],
      );
    })().catch((error) => {
      tablesReady = null;
      throw error;
    });
  }
  return tablesReady;
}

// ---------------------------------------------------------------------------
// Dates (India time)
// ---------------------------------------------------------------------------
const IST_MS = 5.5 * 60 * 60 * 1000;

export function istDateString(d = new Date()): string {
  return new Date(d.getTime() + IST_MS).toISOString().slice(0, 10);
}

/** Monday of the week that contains `d`, in IST, as YYYY-MM-DD. */
export function weekStartString(d = new Date()): string {
  const t = new Date(d.getTime() + IST_MS);
  const dow = (t.getUTCDay() + 6) % 7; // Monday = 0
  t.setUTCDate(t.getUTCDate() - dow);
  return t.toISOString().slice(0, 10);
}

function addDays(dateStr: string, n: number): string {
  const t = new Date(`${dateStr}T00:00:00Z`);
  t.setUTCDate(t.getUTCDate() + n);
  return t.toISOString().slice(0, 10);
}

/** First day of the IST calendar month that contains `d`, as YYYY-MM-01. */
export function monthStartString(d = new Date()): string {
  return istDateString(d).slice(0, 7) + "-01";
}

function prevMonthStart(monthStart: string): string {
  const t = new Date(`${monthStart}T00:00:00Z`);
  t.setUTCMonth(t.getUTCMonth() - 1);
  return t.toISOString().slice(0, 10);
}

/** Short public ID shown next to the winner's name. */
function playerCode(userId: string): string {
  return "KK" + userId.replace(/-/g, "").slice(-6).toUpperCase();
}

// ---------------------------------------------------------------------------
// Data helpers
// ---------------------------------------------------------------------------
interface Settings {
  minMinutes: number;
  minDays: number;
  nextDrawAt: string | null;
  autoWeekly: boolean;
  autoMonthly: boolean;
  minMonthlyWins: number;
  lastAutoNote: string | null;
  lastAutoAt: string | null;
  contestsActive: boolean;
  contestsStartedAt: string | null;
}

async function getSettings(): Promise<Settings> {
  await ensureTables();
  const r = await pool.query(
    `SELECT min_minutes, min_days, next_draw_at, auto_weekly, auto_monthly, min_monthly_wins,
            last_auto_note, last_auto_at, contests_active, contests_started_at::text AS contests_started_at
       FROM lucky_settings WHERE id = 1`,
  );
  const row = r.rows[0];
  return {
    minMinutes: row.min_minutes,
    minDays: row.min_days,
    nextDrawAt: row.next_draw_at ? new Date(row.next_draw_at).toISOString() : null,
    autoWeekly: row.auto_weekly,
    autoMonthly: row.auto_monthly,
    minMonthlyWins: row.min_monthly_wins,
    lastAutoNote: row.last_auto_note || null,
    lastAutoAt: row.last_auto_at ? new Date(row.last_auto_at).toISOString() : null,
    contestsActive: !!row.contests_active,
    contestsStartedAt: row.contests_started_at || null,
  };
}

/** What the public Winners page may see (no admin-only fields). */
function publicSettings(s: Settings) {
  return { minMinutes: s.minMinutes, minDays: s.minDays, nextDrawAt: s.nextDrawAt, minMonthlyWins: s.minMonthlyWins, contestsActive: s.contestsActive };
}

async function getEligible(weekStart: string, s: Settings) {
  const r = await pool.query(
    `SELECT d.user_id, SUM(d.seconds)::int AS seconds,
            COUNT(*) FILTER (WHERE d.seconds >= $2::int * 60)::int AS days,
            u.display_name, u.email
       FROM daily_play d
       LEFT JOIN users u ON u.id = d.user_id
      WHERE d.play_date BETWEEN $1::date AND ($1::date + 6)
      GROUP BY d.user_id, u.display_name, u.email
     HAVING COUNT(*) FILTER (WHERE d.seconds >= $2::int * 60) >= $3::int
      ORDER BY seconds DESC`,
    [weekStart, s.minMinutes, s.minDays],
  );
  return r.rows.map((row: any) => ({
    userId: row.user_id as string,
    displayName: (row.display_name as string) || "Player",
    email: (row.email as string) || "",
    playerCode: playerCode(row.user_id),
    totalMinutes: Math.floor(row.seconds / 60),
    qualifiedDays: row.days as number,
  }));
}

function mapWinner(row: any, includePrivate: boolean) {
  return {
    id: row.id as number,
    weekStart: row.week_start as string,
    weekEnd: addDays(row.week_start as string, 6),
    displayName: row.display_name as string,
    playerCode: row.player_code as string,
    gift: row.gift as string,
    status: row.status as string,
    announcedAt: row.announced_at ? new Date(row.announced_at).toISOString() : null,
    ...(includePrivate
      ? {
          userId: row.user_id as string,
          email: (row.email as string) || "",
          minutesPlayed: row.minutes_played as number,
          daysQualified: row.days_qualified as number,
          createdAt: new Date(row.created_at).toISOString(),
        }
      : {}),
  };
}

const WINNER_COLUMNS = `w.id, w.week_start::text AS week_start, w.user_id, w.display_name, w.player_code, w.gift,
  w.status, w.minutes_played, w.days_qualified, w.announced_at, w.created_at`;

// ---------------------------------------------------------------------------
// Weekly draw (shared by the admin button and the automatic scheduler)
// ---------------------------------------------------------------------------
type WeeklyResult =
  | { ok: true; id: number; pickedFrom: number; winner: { userId: string; displayName: string; playerCode: string } }
  | { ok: false; error: string };

/**
 * Draws one random eligible player for the week starting `weekStart` and saves
 * it as a DRAFT. A player who already won in the same calendar month (month of
 * the week's Monday) is skipped; from the 1st of the next month they are
 * eligible again.
 */
async function pickWeeklyWinner(weekStart: string, settings: Settings, skipRecent: boolean): Promise<WeeklyResult> {
  const eligible = await getEligible(weekStart, settings);
  const past = await pool.query(
    `SELECT user_id, week_start::text AS week_start FROM lucky_winners
      WHERE date_trunc('month', week_start) = date_trunc('month', $1::date)`,
    [weekStart],
  );
  const sameWeek = new Set(past.rows.filter((p: any) => p.week_start === weekStart).map((p: any) => p.user_id));
  const thisMonth = new Set(past.rows.map((p: any) => p.user_id));
  const candidates = eligible.filter((p) => !sameWeek.has(p.userId) && (!skipRecent || !thisMonth.has(p.userId)));

  if (candidates.length === 0) {
    return {
      ok: false,
      error:
        eligible.length === 0
          ? "No player has qualified for that week yet."
          : "Every qualified player has already won this month. Untick the 'skip winners of this month' option to include them.",
    };
  }
  const pick = candidates[crypto.randomInt(candidates.length)];
  const ins = await pool.query(
    `INSERT INTO lucky_winners (week_start, user_id, display_name, player_code, minutes_played, days_qualified, status)
     VALUES ($1::date, $2, $3, $4, $5, $6, 'draft') RETURNING id`,
    [weekStart, pick.userId, pick.displayName, pick.playerCode, pick.totalMinutes, pick.qualifiedDays],
  );
  return {
    ok: true,
    id: ins.rows[0].id,
    pickedFrom: candidates.length,
    winner: { userId: pick.userId, displayName: pick.displayName, playerCode: pick.playerCode },
  };
}

// ---------------------------------------------------------------------------
// Monthly winners: 3 categories, one winner each (most COMPLETED games won)
// ---------------------------------------------------------------------------
const CATEGORIES = ["ai", "friend", "random"] as const;
type Category = (typeof CATEGORIES)[number];
const CATEGORY_LABEL: Record<Category, string> = {
  ai: "Player vs AI",
  friend: "Challenge Friend",
  random: "Random Players",
};
/** A single player cannot record two completed games closer together than this. */
const MIN_SECONDS_BETWEEN_GAMES = 45;

function isCategory(v: unknown): v is Category {
  return typeof v === "string" && (CATEGORIES as readonly string[]).includes(v);
}

async function monthlyStandings(month: string, category: Category) {
  const r = await pool.query(
    `SELECT w.user_id, COUNT(*)::int AS wins, MIN(w.created_at) AS first_at, u.display_name, u.email
       FROM monthly_game_wins w
       LEFT JOIN users u ON u.id = w.user_id
      WHERE w.win_month = $1::date AND w.category = $2
      GROUP BY w.user_id, u.display_name, u.email
      ORDER BY wins DESC, first_at ASC`,
    [month, category],
  );
  return r.rows.map((row: any) => ({
    userId: row.user_id as string,
    displayName: (row.display_name as string) || "Player",
    email: (row.email as string) || "",
    playerCode: playerCode(row.user_id),
    wins: row.wins as number,
  }));
}

/**
 * Creates DRAFT winners for every category of `month` that has none yet.
 * Winner = most completed games won; a tie is settled by a random pick among
 * the tied players. One player can win only one category per month (the next
 * best player gets the other one). Needs at least `minMonthlyWins` wins.
 */
async function runMonthlyDraw(month: string, settings: Settings): Promise<{ created: number; notes: string[] }> {
  const existing = await pool.query(`SELECT category, user_id FROM monthly_winners WHERE month = $1::date`, [month]);
  const doneCategories = new Set<string>(existing.rows.map((r: any) => r.category));
  const taken = new Set<string>(existing.rows.map((r: any) => r.user_id));
  const notes: string[] = [];
  let created = 0;

  for (const cat of CATEGORIES) {
    const label = CATEGORY_LABEL[cat];
    if (doneCategories.has(cat)) {
      notes.push(`${label}: already drawn`);
      continue;
    }
    const rows = (await monthlyStandings(month, cat)).filter(
      (r) => !taken.has(r.userId) && r.wins >= settings.minMonthlyWins,
    );
    if (rows.length === 0) {
      notes.push(`${label}: nobody reached ${settings.minMonthlyWins} wins`);
      continue;
    }
    const top = rows[0].wins;
    const tied = rows.filter((r) => r.wins === top);
    const pick = tied[crypto.randomInt(tied.length)];
    const ins = await pool.query(
      `INSERT INTO monthly_winners (month, category, user_id, display_name, player_code, wins, status)
       VALUES ($1::date, $2, $3, $4, $5, $6, 'draft')
       ON CONFLICT (month, category) DO NOTHING RETURNING id`,
      [month, cat, pick.userId, pick.displayName, pick.playerCode, pick.wins],
    );
    if (ins.rowCount) {
      created++;
      taken.add(pick.userId);
      notes.push(`${label}: ${pick.displayName} (${pick.wins} wins${tied.length > 1 ? ", tie broken randomly" : ""})`);
    }
  }
  return { created, notes };
}

// ---------------------------------------------------------------------------
// Automatic draws (checked every 15 minutes; also catches up after a restart)
// ---------------------------------------------------------------------------
const AUTO_HOUR_IST = 10; // draws happen at/after 10:00 India time
let schedulerStarted = false;

async function saveAutoNote(note: string) {
  console.log("[lucky] auto:", note);
  await pool.query(`UPDATE lucky_settings SET last_auto_note = $1, last_auto_at = now() WHERE id = 1`, [note]);
}

async function runScheduledDraws() {
  try {
    await ensureTables();
    const s = await getSettings();
    const hh = String(AUTO_HOUR_IST).padStart(2, "0");

    // Weekly: from Monday 10:00 IST, draw for the week that just ended (once).
    const thisWeek = weekStartString();
    if (s.contestsActive && s.contestsStartedAt && s.autoWeekly && Date.now() >= Date.parse(`${thisWeek}T${hh}:00:00+05:30`)) {
      const claim = await pool.query(
        `UPDATE lucky_settings SET last_auto_week = $1::date
          WHERE id = 1 AND (last_auto_week IS NULL OR last_auto_week < $1::date) RETURNING id`,
        [thisWeek],
      );
      if (claim.rowCount) {
        const lastWeek = addDays(thisWeek, -7);
        if (lastWeek < (s.contestsStartedAt as string)) {
          await saveAutoNote(`Weekly (${lastWeek}): this week began before the contest started (${s.contestsStartedAt}), so no draw.`);
        } else {
        const exists = await pool.query(`SELECT 1 FROM lucky_winners WHERE week_start = $1::date LIMIT 1`, [lastWeek]);
        if (exists.rowCount) {
          await saveAutoNote(`Weekly (${lastWeek}): a winner already existed, nothing drawn.`);
        } else {
          const r = await pickWeeklyWinner(lastWeek, s, true);
          await saveAutoNote(
            r.ok
              ? `Weekly (${lastWeek}): drafted ${r.winner.displayName}. Add the gift and Announce.`
              : `Weekly (${lastWeek}): ${r.error}`,
          );
        }
        }
      }
    }

    // Monthly: from the 1st 10:00 IST, draw for the month that just ended (once).
    const thisMonth = monthStartString();
    if (s.contestsActive && s.contestsStartedAt && s.autoMonthly && Date.now() >= Date.parse(`${thisMonth}T${hh}:00:00+05:30`)) {
      const claim = await pool.query(
        `UPDATE lucky_settings SET last_auto_month = $1::date
          WHERE id = 1 AND (last_auto_month IS NULL OR last_auto_month < $1::date) RETURNING id`,
        [thisMonth],
      );
      if (claim.rowCount) {
        const lastMonth = prevMonthStart(thisMonth);
        if (lastMonth < (s.contestsStartedAt as string)) {
          await saveAutoNote(`Monthly (${lastMonth.slice(0, 7)}): this month began before the contest started (${s.contestsStartedAt}), so no draw.`);
        } else {
          const r = await runMonthlyDraw(lastMonth, s);
          await saveAutoNote(`Monthly (${lastMonth.slice(0, 7)}): ${r.created} drafted. ${r.notes.join(" | ")}`);
        }
      }
    }
  } catch (error) {
    console.error("[lucky] scheduled draw failed:", error);
  }
}

function startScheduler() {
  if (schedulerStarted) return;
  schedulerStarted = true;
  const first = setTimeout(runScheduledDraws, 60 * 1000);
  const timer = setInterval(runScheduledDraws, 15 * 60 * 1000);
  (first as any).unref?.();
  (timer as any).unref?.();
}

// ---------------------------------------------------------------------------
// Routes
// ---------------------------------------------------------------------------
export function registerLuckyRoutes(app: Express): void {
  registerMonthlyRoutes(app);
  startScheduler();

  // --- Player app: "I am playing right now" ping (every ~30 seconds) -------
  app.post("/api/play-time/ping", async (req, res) => {
    try {
      const userId = String(req.body?.userId || "");
      if (!userId) return res.status(400).json({ error: "userId required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      await ensureTables();
      // Adds the time since the previous ping (a gap of more than 75 seconds
      // counts as a fresh session and adds only 30 seconds).
      const r = await pool.query(
        `INSERT INTO daily_play (user_id, play_date, seconds, last_ping)
         VALUES ($1, $2::date, 0, now())
         ON CONFLICT (user_id, play_date) DO UPDATE SET
           seconds = daily_play.seconds + CASE
             WHEN EXTRACT(EPOCH FROM (now() - COALESCE(daily_play.last_ping, now()))) <= 75
             THEN EXTRACT(EPOCH FROM (now() - COALESCE(daily_play.last_ping, now())))::int
             ELSE 30 END,
           last_ping = now()
         RETURNING seconds`,
        [userId, istDateString()],
      );
      res.json({ ok: true, seconds: r.rows[0].seconds });
    } catch (error) {
      console.error("[lucky] ping failed:", error);
      res.status(500).json({ error: "Failed to record play time" });
    }
  });

  // --- Public: settings, latest winner and past winners --------------------
  app.get("/api/lucky/current", async (_req, res) => {
    try {
      const settings = await getSettings();
      const weekStart = weekStartString();
      const r = await pool.query(
        `SELECT ${WINNER_COLUMNS} FROM lucky_winners w
          WHERE w.status = 'announced' ORDER BY w.announced_at DESC LIMIT 13`,
      );
      const winners = r.rows.map((row: any) => mapWinner(row, false));
      res.json({
        settings: publicSettings(settings),
        week: { start: weekStart, end: addDays(weekStart, 6) },
        latest: winners[0] || null,
        past: winners.slice(1),
      });
    } catch (error) {
      console.error("[lucky] current failed:", error);
      res.status(500).json({ error: "Failed to load winners" });
    }
  });

  // --- Public: one player's progress this week -----------------------------
  app.get("/api/lucky/progress/:userId", async (req, res) => {
    try {
      const settings = await getSettings();
      const weekStart = weekStartString();
      const r = await pool.query(
        `SELECT play_date::text AS d, seconds FROM daily_play
          WHERE user_id = $1 AND play_date BETWEEN $2::date AND ($2::date + 6)`,
        [req.params.userId, weekStart],
      );
      const byDate = new Map<string, number>(r.rows.map((row: any) => [row.d as string, row.seconds as number]));
      const today = istDateString();
      const days = Array.from({ length: 7 }, (_, i) => {
        const date = addDays(weekStart, i);
        const minutes = Math.floor((byDate.get(date) || 0) / 60);
        return { date, minutes, done: minutes >= settings.minMinutes, isToday: date === today, isFuture: date > today };
      });
      const qualifiedDays = days.filter((d) => d.done).length;
      res.json({ weekStart, days, qualifiedDays, eligible: qualifiedDays >= settings.minDays, settings: publicSettings(settings) });
    } catch (error) {
      console.error("[lucky] progress failed:", error);
      res.status(500).json({ error: "Failed to load progress" });
    }
  });

  // --- Admin: overview (settings, eligible players, all winners) -----------
  app.get("/api/admin/lucky", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      const settings = await getSettings();
      const offset = req.query.offset === "-1" ? -1 : 0;
      const weekStart = addDays(weekStartString(), offset * 7);
      const eligible = await getEligible(weekStart, settings);
      const r = await pool.query(
        `SELECT ${WINNER_COLUMNS}, u.email FROM lucky_winners w
           LEFT JOIN users u ON u.id = w.user_id
          ORDER BY w.created_at DESC LIMIT 50`,
      );
      res.json({
        settings,
        weekStart,
        weekEnd: addDays(weekStart, 6),
        eligible,
        winners: r.rows.map((row: any) => mapWinner(row, true)),
      });
    } catch (error) {
      console.error("[lucky] admin overview failed:", error);
      res.status(500).json({ error: "Failed to load lucky winner data" });
    }
  });

  app.post("/api/admin/lucky/settings", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      const minMinutes = Math.round(Number(req.body?.minMinutes));
      const minDays = Math.round(Number(req.body?.minDays));
      if (!(minMinutes >= 1 && minMinutes <= 600) || !(minDays >= 1 && minDays <= 7)) {
        return res.status(400).json({ error: "Minutes must be 1-600 and days must be 1-7." });
      }
      const nextDrawAt = req.body?.nextDrawAt ? new Date(req.body.nextDrawAt) : null;
      if (nextDrawAt && isNaN(nextDrawAt.getTime())) {
        return res.status(400).json({ error: "Invalid draw date." });
      }
      await pool.query("UPDATE lucky_settings SET min_minutes = $1, min_days = $2, next_draw_at = $3 WHERE id = 1", [
        minMinutes,
        minDays,
        nextDrawAt,
      ]);
      res.json({ ok: true, settings: await getSettings() });
    } catch (error) {
      console.error("[lucky] settings failed:", error);
      res.status(500).json({ error: "Failed to save settings" });
    }
  });

  // --- Admin: random draw (creates a DRAFT; nothing is public yet) ---------
  app.post("/api/admin/lucky/draw", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      const settings = await getSettings();
      const offset = req.body?.offset === -1 ? -1 : 0;
      const weekStart = addDays(weekStartString(), offset * 7);
      const skipRecent = req.body?.skipRecent !== false;
      const result = await pickWeeklyWinner(weekStart, settings, skipRecent);
      if (!result.ok) return res.status(400).json({ error: result.error });
      res.json({ ok: true, id: result.id, pickedFrom: result.pickedFrom, winner: result.winner });
    } catch (error) {
      console.error("[lucky] draw failed:", error);
      res.status(500).json({ error: "Failed to draw a winner" });
    }
  });

  // --- Admin: announce (makes the winner public) ----------------------------
  app.post("/api/admin/lucky/announce", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      if (!(await getSettings()).contestsActive) return res.status(400).json({ error: "The contests have not started yet. Turn them on first (only after 10,000 downloads)." });
      const id = Number(req.body?.id);
      const gift = String(req.body?.gift || "").trim().slice(0, 200);
      if (!id) return res.status(400).json({ error: "Winner id required" });
      if (!gift) return res.status(400).json({ error: "Please write the gift (goodies or voucher, no cash)." });
      const r = await pool.query(
        "UPDATE lucky_winners SET gift = $2, status = 'announced', announced_at = now() WHERE id = $1 RETURNING id",
        [id, gift],
      );
      if (r.rowCount === 0) return res.status(404).json({ error: "Winner not found" });
      res.json({ ok: true });
    } catch (error) {
      console.error("[lucky] announce failed:", error);
      res.status(500).json({ error: "Failed to announce winner" });
    }
  });

  app.delete("/api/admin/lucky/winners/:id", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      await pool.query("DELETE FROM lucky_winners WHERE id = $1", [Number(req.params.id)]);
      res.json({ ok: true });
    } catch (error) {
      console.error("[lucky] delete failed:", error);
      res.status(500).json({ error: "Failed to delete winner" });
    }
  });
}

// ---------------------------------------------------------------------------
// Monthly winners: routes
// ---------------------------------------------------------------------------
function mapMonthly(row: any, includePrivate: boolean) {
  return {
    id: row.id as number,
    month: row.month as string,
    category: row.category as string,
    categoryLabel: CATEGORY_LABEL[row.category as Category] || (row.category as string),
    displayName: row.display_name as string,
    playerCode: row.player_code as string,
    wins: row.wins as number,
    gift: row.gift as string,
    status: row.status as string,
    announcedAt: row.announced_at ? new Date(row.announced_at).toISOString() : null,
    ...(includePrivate ? { userId: row.user_id as string, email: (row.email as string) || "" } : {}),
  };
}

const MONTHLY_COLUMNS = `m.id, m.month::text AS month, m.category, m.user_id, m.display_name, m.player_code,
  m.wins, m.gift, m.status, m.announced_at`;

function registerMonthlyRoutes(app: Express): void {
  // --- Player app: a game was COMPLETED and won (opponent's marbles reached 0)
  // Games left in the middle never call this, so they never count.
  app.post("/api/game-complete", async (req, res) => {
    try {
      const userId = String(req.body?.userId || "");
      const mode = req.body?.mode;
      if (!userId || !isCategory(mode)) return res.status(400).json({ error: "userId and a valid mode are required" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      await ensureTables();

      const recent = await pool.query(
        `SELECT 1 FROM monthly_game_wins WHERE user_id = $1 AND created_at > now() - ($2::int * interval '1 second') LIMIT 1`,
        [userId, MIN_SECONDS_BETWEEN_GAMES],
      );
      if (recent.rowCount) return res.json({ ok: true, counted: false, reason: "too_fast" });

      let opponentId: string | null = null;
      if (mode !== "ai") {
        const roomCode = String(req.body?.roomCode || "");
        if (!roomCode || roomCode.startsWith("TOUR_")) return res.json({ ok: true, counted: false, reason: "not_counted_room" });
        const room = await storage.getGameRoom(roomCode);
        if (room) {
          if (room.player1Id !== userId && room.player2Id !== userId) {
            return res.json({ ok: true, counted: false, reason: "not_in_room" });
          }
          opponentId = (room.player1Id === userId ? room.player2Id : room.player1Id) || null;
        }
        if (!opponentId) opponentId = String(req.body?.opponentId || "") || null;
        if (!opponentId || opponentId === userId) return res.json({ ok: true, counted: false, reason: "no_opponent" });
        const opp = await storage.getUser(opponentId);
        if (!opp) return res.json({ ok: true, counted: false, reason: "no_opponent" });
      }

      await pool.query(
        `INSERT INTO monthly_game_wins (user_id, category, opponent_id, win_month) VALUES ($1, $2, $3, $4::date)`,
        [userId, mode, opponentId, monthStartString()],
      );
      res.json({ ok: true, counted: true });
    } catch (error) {
      console.error("[lucky] game-complete failed:", error);
      res.status(500).json({ error: "Failed to record completed game" });
    }
  });

  // --- Public: this month's top players + announced monthly winners --------
  app.get("/api/lucky/monthly/current", async (_req, res) => {
    try {
      const settings = await getSettings();
      const month = monthStartString();
      const leaders: Record<string, { displayName: string; playerCode: string; wins: number }[]> = {};
      for (const cat of CATEGORIES) {
        const rows = await monthlyStandings(month, cat);
        leaders[cat] = rows.slice(0, 3).map((r) => ({ displayName: r.displayName, playerCode: r.playerCode, wins: r.wins }));
      }
      const w = await pool.query(
        `SELECT ${MONTHLY_COLUMNS} FROM monthly_winners m
          WHERE m.status = 'announced' ORDER BY m.month DESC, m.category ASC LIMIT 18`,
      );
      res.json({
        month,
        contestsActive: settings.contestsActive,
        minWins: settings.minMonthlyWins,
        categories: CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABEL[c] })),
        leaders,
        winners: w.rows.map((row: any) => mapMonthly(row, false)),
      });
    } catch (error) {
      console.error("[lucky] monthly current failed:", error);
      res.status(500).json({ error: "Failed to load monthly winners" });
    }
  });

  // --- Public: has this player won something (weekly or monthly) that is announced? ---
  app.get("/api/lucky/my-wins/:userId", async (req, res) => {
    try {
      await ensureTables();
      const uid = String(req.params.userId || "");
      const wk = await pool.query(
        `SELECT week_start::text AS week_start, gift FROM lucky_winners
          WHERE user_id = $1 AND status = 'announced' ORDER BY week_start DESC LIMIT 20`, [uid]);
      const mo = await pool.query(
        `SELECT month::text AS month, category, gift FROM monthly_winners
          WHERE user_id = $1 AND status = 'announced' ORDER BY month DESC LIMIT 20`, [uid]);
      const u: any = await storage.getUser(uid);
      res.json({
        wins: [
          ...wk.rows.map((r: any) => ({ kind: "weekly", when: r.week_start, gift: r.gift })),
          ...mo.rows.map((r: any) => ({ kind: "monthly", when: r.month, label: CATEGORY_LABEL[r.category as Category] || r.category, gift: r.gift })),
        ],
        verified: !!(u && u.email && u.isAgeVerified),
      });
    } catch (error) {
      console.error("[lucky] my-wins failed:", error);
      res.status(500).json({ error: "Failed to load wins" });
    }
  });

  // --- Public: one player's counted wins this month -------------------------
  app.get("/api/lucky/monthly/progress/:userId", async (req, res) => {
    try {
      const settings = await getSettings();
      const month = monthStartString();
      const r = await pool.query(
        `SELECT category, COUNT(*)::int AS wins FROM monthly_game_wins
          WHERE user_id = $1 AND win_month = $2::date GROUP BY category`,
        [req.params.userId, month],
      );
      const wins: Record<string, number> = { ai: 0, friend: 0, random: 0 };
      r.rows.forEach((row: any) => (wins[row.category] = row.wins));
      res.json({ month, minWins: settings.minMonthlyWins, wins });
    } catch (error) {
      console.error("[lucky] monthly progress failed:", error);
      res.status(500).json({ error: "Failed to load progress" });
    }
  });

  // --- Admin ------------------------------------------------------------------
  app.get("/api/admin/lucky/monthly", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      const settings = await getSettings();
      const offset = req.query.offset === "-1" ? -1 : 0;
      const month = offset === -1 ? prevMonthStart(monthStartString()) : monthStartString();
      const standings: Record<string, any[]> = {};
      for (const cat of CATEGORIES) standings[cat] = (await monthlyStandings(month, cat)).slice(0, 10);
      const w = await pool.query(
        `SELECT ${MONTHLY_COLUMNS}, u.email FROM monthly_winners m
           LEFT JOIN users u ON u.id = m.user_id
          ORDER BY m.month DESC, m.category ASC LIMIT 30`,
      );
      res.json({
        month,
        settings: {
          autoWeekly: settings.autoWeekly,
          autoMonthly: settings.autoMonthly,
          minMonthlyWins: settings.minMonthlyWins,
          lastAutoNote: settings.lastAutoNote,
          lastAutoAt: settings.lastAutoAt,
          contestsActive: settings.contestsActive,
          contestsStartedAt: settings.contestsStartedAt,
        },
        categories: CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABEL[c] })),
        standings,
        winners: w.rows.map((row: any) => mapMonthly(row, true)),
      });
    } catch (error) {
      console.error("[lucky] admin monthly failed:", error);
      res.status(500).json({ error: "Failed to load monthly data" });
    }
  });

  app.post("/api/admin/lucky/contest-status", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      const active = req.body?.active === true;
      const cur = await getSettings();
      if (active && !cur.contestsActive) {
        // Going live: only weeks/months that BEGIN on or after today count.
        await pool.query(`UPDATE lucky_settings SET contests_active = true, contests_started_at = $1::date WHERE id = 1`, [istDateString()]);
      } else if (!active) {
        await pool.query(`UPDATE lucky_settings SET contests_active = false WHERE id = 1`);
      }
      res.json({ ok: true, settings: await getSettings() });
    } catch (error) {
      console.error("[lucky] contest-status failed:", error);
      res.status(500).json({ error: "Failed to change the contest status" });
    }
  });

  // --- Admin: find a player and give them marbles (goes through the server so its cache stays correct) ---
  app.get("/api/admin/players/find", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      const q = String(req.query.q || "").trim();
      if (q.length < 2) return res.json({ players: [] });
      const like = `%${q}%`;
      const r = await pool.query(
        `SELECT id, display_name, username, email, marbles, points, games_played, created_at
           FROM users WHERE id = $1 OR display_name ILIKE $2 OR username ILIKE $2 OR email ILIKE $2
          ORDER BY created_at DESC LIMIT 15`,
        [q, like],
      );
      res.json({
        players: r.rows.map((u: any) => ({
          id: u.id, displayName: u.display_name || u.username, email: u.email || "", marbles: u.marbles,
          points: u.points, gamesPlayed: u.games_played, createdAt: u.created_at, playerCode: playerCode(u.id),
        })),
      });
    } catch (error) {
      console.error("[admin] find player failed:", error);
      res.status(500).json({ error: "Search failed" });
    }
  });

  app.post("/api/admin/players/grant-marbles", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      const userId = String(req.body?.userId || "");
      const amount = Math.round(Number(req.body?.amount));
      const note = String(req.body?.note || "").trim().slice(0, 200);
      if (!userId) return res.status(400).json({ error: "Choose a player first" });
      if (!(amount >= 1 && amount <= 100000)) return res.status(400).json({ error: "Amount must be between 1 and 100,000" });
      const before: any = await storage.getUser(userId);
      if (!before) return res.status(404).json({ error: "Player not found" });
      const updated: any = await storage.adjustWallet(userId, amount, 0);
      if (!updated) return res.status(500).json({ error: "Could not update the wallet" });
      try {
        await pool.query(
          `INSERT INTO marble_transactions (user_id, amount, type, description) VALUES ($1, $2, 'admin_grant', $3)`,
          [userId, amount, note || "Added by admin"],
        );
      } catch (logError) {
        console.error("[admin] marble log failed (the marbles were still added):", logError);
      }
      res.json({ ok: true, name: updated.displayName || updated.username, before: before.marbles, after: updated.marbles });
    } catch (error) {
      console.error("[admin] grant marbles failed:", error);
      res.status(500).json({ error: "Could not add the marbles" });
    }
  });

  app.post("/api/admin/lucky/auto-settings", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      const cur = await getSettings();
      const autoWeekly = typeof req.body?.autoWeekly === "boolean" ? req.body.autoWeekly : cur.autoWeekly;
      const autoMonthly = typeof req.body?.autoMonthly === "boolean" ? req.body.autoMonthly : cur.autoMonthly;
      const minWins = req.body?.minMonthlyWins === undefined ? cur.minMonthlyWins : Math.round(Number(req.body.minMonthlyWins));
      if (!(minWins >= 1 && minWins <= 1000)) return res.status(400).json({ error: "Minimum wins must be 1-1000." });
      await pool.query(`UPDATE lucky_settings SET auto_weekly = $1, auto_monthly = $2, min_monthly_wins = $3 WHERE id = 1`, [
        autoWeekly,
        autoMonthly,
        minWins,
      ]);
      res.json({ ok: true });
    } catch (error) {
      console.error("[lucky] auto-settings failed:", error);
      res.status(500).json({ error: "Failed to save settings" });
    }
  });

  app.post("/api/admin/lucky/monthly/draw", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      const settings = await getSettings();
      const month = req.body?.offset === -1 ? prevMonthStart(monthStartString()) : monthStartString();
      const result = await runMonthlyDraw(month, settings);
      res.json({ ok: true, ...result });
    } catch (error) {
      console.error("[lucky] monthly draw failed:", error);
      res.status(500).json({ error: "Failed to draw monthly winners" });
    }
  });

  app.post("/api/admin/lucky/monthly/announce", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      if (!(await getSettings()).contestsActive) return res.status(400).json({ error: "The contests have not started yet. Turn them on first (only after 10,000 downloads)." });
      const id = Number(req.body?.id);
      const gift = String(req.body?.gift || "").trim().slice(0, 200);
      if (!id) return res.status(400).json({ error: "Winner id required" });
      if (!gift) return res.status(400).json({ error: "Please write the gift (goodies or voucher, no cash)." });
      const r = await pool.query(
        "UPDATE monthly_winners SET gift = $2, status = 'announced', announced_at = COALESCE(announced_at, now()) WHERE id = $1 RETURNING id",
        [id, gift],
      );
      if (r.rowCount === 0) return res.status(404).json({ error: "Winner not found" });
      res.json({ ok: true });
    } catch (error) {
      console.error("[lucky] monthly announce failed:", error);
      res.status(500).json({ error: "Failed to announce winner" });
    }
  });

  app.delete("/api/admin/lucky/monthly/winners/:id", async (req, res) => {
    try {
      if (!requireAdmin(req, res)) return;
      await ensureTables();
      await pool.query("DELETE FROM monthly_winners WHERE id = $1", [Number(req.params.id)]);
      res.json({ ok: true });
    } catch (error) {
      console.error("[lucky] monthly delete failed:", error);
      res.status(500).json({ error: "Failed to delete winner" });
    }
  });
}
