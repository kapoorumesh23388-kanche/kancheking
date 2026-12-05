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
}

async function getSettings(): Promise<Settings> {
  await ensureTables();
  const r = await pool.query("SELECT min_minutes, min_days, next_draw_at FROM lucky_settings WHERE id = 1");
  const row = r.rows[0];
  return {
    minMinutes: row.min_minutes,
    minDays: row.min_days,
    nextDrawAt: row.next_draw_at ? new Date(row.next_draw_at).toISOString() : null,
  };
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
// Routes
// ---------------------------------------------------------------------------
export function registerLuckyRoutes(app: Express): void {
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
        settings,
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
      res.json({ weekStart, days, qualifiedDays, eligible: qualifiedDays >= settings.minDays, settings });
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

      const eligible = await getEligible(weekStart, settings);
      const past = await pool.query(
        `SELECT user_id, week_start::text AS week_start FROM lucky_winners
          WHERE week_start >= ($1::date - 28)`,
        [weekStart],
      );
      const sameWeek = new Set(past.rows.filter((p: any) => p.week_start === weekStart).map((p: any) => p.user_id));
      const recent = new Set(past.rows.map((p: any) => p.user_id));
      const pool2 = eligible.filter((p) => !sameWeek.has(p.userId) && (!skipRecent || !recent.has(p.userId)));

      if (pool2.length === 0) {
        return res.status(400).json({
          error:
            eligible.length === 0
              ? "No player has qualified for that week yet."
              : "Every qualified player has already won recently. Untick the 'skip recent winners' option to include them.",
        });
      }
      const pick = pool2[crypto.randomInt(pool2.length)];
      const ins = await pool.query(
        `INSERT INTO lucky_winners (week_start, user_id, display_name, player_code, minutes_played, days_qualified, status)
         VALUES ($1::date, $2, $3, $4, $5, $6, 'draft') RETURNING id`,
        [weekStart, pick.userId, pick.displayName, pick.playerCode, pick.totalMinutes, pick.qualifiedDays],
      );
      res.json({ ok: true, id: ins.rows[0].id, pickedFrom: pool2.length, winner: pick });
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
