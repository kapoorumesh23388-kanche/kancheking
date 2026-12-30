import type { Express } from "express";
import { createServer, type Server } from "http";
import { WebSocketServer } from "ws";
import { storage } from "./storage";
import { generateOTP, sendLoginOTPEmail, verifyLoginOTP, sendAdminNotificationEmail, sendRedeemOTPEmail, verifyRedeemOTP, sendVoucherEmail } from "./emailService";
import { pickAffiliatedOffer } from "./cuelinksClient";
import { handleNewConnection } from "./ws-manager";
import { registerLuckyRoutes, createAdminToken, verifyAdminToken } from "./lucky";

export async function registerRoutes(app: Express): Promise<Server> {
  // --- Brand Vouchers: shared helper ---
  // Called whenever a player earns a voucher (AI win streak, Challenge
  // Friend win, Random Player win, or Tournament win). Picks a live
  // Cuelinks coupon/offer for an Indian merchant, converts its landing
  // URL into a tracked affiliate link, and stores it as "unclaimed" — it
  // just sits in Shop > Redeem Voucher until the player taps Redeem,
  // which is what actually starts the 7-day countdown. Never throws — a
  // voucher-granting failure should never break the underlying game-win
  // response.
  async function grantVoucher(userId: string, triggerType: string): Promise<any | null> {
    try {
      const user = await storage.getUser(userId);
      if (!user) {
        console.error(`[grantVoucher] Skipped for ${userId} (${triggerType}) — user not found`);
        return null;
      }

      const picked = await pickAffiliatedOffer(userId);
      if (!picked) {
        console.error(`[grantVoucher] No affiliated live offer available for ${userId} (${triggerType}) — voucher not granted, player should be told to try again`);
        return null;
      }
      const { offer, trackedLink } = picked;

      const claim = await storage.createVoucherClaim({
        userId,
        triggerType,
        brandName: offer.brandName,
        discountLabel: offer.title,
        voucherCode: offer.code,
        discountPercent: offer.discountPercent,
        minSpend: offer.minSpend,
        trackedLink,
        deliveredToEmail: user.email || null,
        status: "unclaimed",
        claimWindowSeconds: 7 * 24 * 60 * 60, // 7 days, counted from redemption not creation
        expiresAt: null,
        claimedAt: null,
      } as any);

      return claim;
    } catch (err) {
      console.error(`[grantVoucher] error for ${userId} (${triggerType}):`, err);
      return null;
    }
  }


  app.get("/api/catalog", async (req, res) => {
    try {
      const items = await storage.getCatalogItems();
      res.json(items);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch catalog" });
    }
  });

  app.post("/api/catalog", async (req, res) => {
    try {
      const { name, description, pointsCost, imageUrl } = req.body;
      const item = await storage.addCatalogItem({
        name,
        description,
        pointsCost,
        imageUrl,
      });
      res.json(item);
    } catch (error) {
      res.status(500).json({ error: "Failed to add catalog item" });
    }
  });

  app.delete("/api/catalog/:id", async (req, res) => {
    try {
      const { id } = req.params;
      await storage.deleteCatalogItem(id);
      res.json({ success: true, message: "Catalog item deleted" });
    } catch (error) {
      res.status(500).json({ error: "Failed to delete catalog item" });
    }
  });

  // Update catalog item
  app.put("/api/catalog/:id", async (req, res) => {
    try {
      const { id } = req.params;
      const { name, description, pointsCost, imageUrl } = req.body;
      
      const updatedItem = await storage.updateCatalogItem(id, {
        name,
        description,
        pointsCost,
        imageUrl,
      });
      
      if (!updatedItem) {
        return res.status(404).json({ error: "Catalog item not found" });
      }
      
      res.json(updatedItem);
    } catch (error) {
      res.status(500).json({ error: "Failed to update catalog item" });
    }
  });

  app.post("/api/marbles/purchase", async (_req, res) => {
    // Disabled: marbles cannot be bought. This route used to add marbles without any payment check.
    res.status(410).json({ error: "Marble purchases are not available." });
  });

  app.post("/api/tournament/check-eligibility", async (req, res) => {
    try {
      const { userId } = req.body;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const earnedMarbles = user.earnedMarbles || 0;
      const isEligible = earnedMarbles >= 2500;

      res.json({
        eligible: isEligible,
        earnedMarbles,
        required: 2500,
        message: isEligible ? "You can enter tournament" : `You need ${2500 - earnedMarbles} more marbles to enter tournament`,
      });
    } catch (error) {
      console.error("Tournament eligibility check error:", error);
      res.status(500).json({ error: "Failed to check tournament eligibility" });
    }
  });

  app.post("/api/tournament/entry", async (req, res) => {
    try {
      const { userId } = req.body;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const earnedMarbles = user.earnedMarbles || 0;
      if (earnedMarbles < 2500) {
        return res.status(403).json({ 
          error: "Insufficient tournament-eligible marbles",
          message: `You need ${2500 - earnedMarbles} more marbles earned from friends, random players, or purchases to enter tournament`
        });
      }

      // Tournament entry successful - no marble deduction
      // 2500 earned marbles is just an entry barrier to motivate players
      res.json({
        success: true,
        message: "Tournament entry successful! Good luck!",
        marbles: user.marbles,
        earnedMarbles: user.earnedMarbles,
      });
    } catch (error) {
      console.error("Tournament entry error:", error);
      res.status(500).json({ error: "Failed to enter tournament" });
    }
  });

  // Retired: the old endpoint paid the referrer +50 on EVERY call, so anyone
  // could farm marbles by repeating it. Referral bonuses are now paid
  // automatically, exactly once, after the friend's first game (see
  // rewardReferralIfDue below).
  app.post("/api/referral/validate", (_req, res) => {
    res.status(410).json({ error: "Referral bonuses are now automatic after your friend's first game." });
  });

  // ---------------------------------------------------------------------
  // Referral rewards (website link -> signup -> first game)
  // ---------------------------------------------------------------------
  const REFERRER_BONUS = 50;     // marbles for the player who invited
  const FRIEND_BONUS = 25;       // marbles for the new player
  const REFERRAL_MONTHLY_CAP = 20; // rewarded referrals per inviter per month

  // gmail ignores dots and "+tag", so a@gmail.com / a.b+1@gmail.com are
  // the same inbox. Normalise so people can't refer their own aliases.
  function normalizeEmail(email: string): string {
    const [localRaw, domainRaw] = email.toLowerCase().trim().split("@");
    if (!localRaw || !domainRaw) return email.toLowerCase().trim();
    if (domainRaw === "gmail.com" || domainRaw === "googlemail.com") {
      return `${localRaw.split("+")[0].replace(/\./g, "")}@gmail.com`;
    }
    return `${localRaw}@${domainRaw}`;
  }

  // Pays the referral bonus once, the first time a referred player finishes
  // a game. Safe to call on every game result: it does nothing unless the
  // player has a pending referral, and the claim step is atomic.
  async function rewardReferralIfDue(userId: string): Promise<void> {
    try {
      const user = await storage.getUser(userId);
      const ref = user?.referredBy;
      if (!user || !ref || ref.startsWith("paid:") || ref.startsWith("capped:")) return;

      const referrer = await storage.getUser(ref);
      if (!referrer || referrer.id === user.id) return;

      const referred = await storage.getReferredUsers(referrer.id);
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const paidThisMonth = referred.filter(
        (u) => u.referredBy === `paid:${referrer.id}` && u.createdAt && new Date(u.createdAt) >= monthStart,
      ).length;
      const capped = paidThisMonth >= REFERRAL_MONTHLY_CAP;

      const claimed = await storage.claimReferralReward(user.id, ref, capped ? `capped:${ref}` : `paid:${ref}`);
      if (!claimed) return; // another request already paid this referral

      // Normal marbles only. Never earnedMarbles: those feed tournament
      // eligibility and voucher rewards, which referrals must not unlock.
      await storage.adjustWallet(user.id, FRIEND_BONUS, 0);
      await storage.recordTransaction({
        userId: user.id,
        amount: FRIEND_BONUS,
        type: "referral",
        description: "Welcome bonus for joining through a friend's invite",
        transactionId: null,
      });
      if (!capped) {
        await storage.adjustWallet(referrer.id, REFERRER_BONUS, 0);
        await storage.recordTransaction({
          userId: referrer.id,
          amount: REFERRER_BONUS,
          type: "referral",
          description: `Referral bonus: ${user.displayName || "a friend"} played their first game`,
          transactionId: null,
        });
      }
    } catch (error) {
      console.error("[referral] reward failed:", error);
    }
  }

  // Android App Links: Google checks this file to confirm that the Kanche
  // King app is allowed to open kancheking.com/join links. The fingerprints
  // are the SHA-256 values from Play Console -> App integrity (App signing
  // key AND upload key, comma separated). They can also be set without a
  // code change through the ANDROID_CERT_SHA256 environment variable.
  const ANDROID_CERT_SHA256 = (process.env.ANDROID_CERT_SHA256 || "REPLACE_WITH_PLAY_APP_SIGNING_SHA256")
    .split(",")
    .map((v) => v.trim())
    .filter(Boolean);
  app.get("/.well-known/assetlinks.json", (_req, res) => {
    res.setHeader("Cache-Control", "public, max-age=3600");
    res.json([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: "com.kancheking.app",
          sha256_cert_fingerprints: ANDROID_CERT_SHA256,
        },
      },
    ]);
  });

  // Name of the player behind an invite link (shown on the /join page).
  app.get("/api/referral/inviter/:code", async (req, res) => {
    try {
      const inviter = await storage.getUserByReferralCode(req.params.code);
      if (!inviter) return res.status(404).json({ error: "Invite not found" });
      res.json({ displayName: inviter.displayName || null });
    } catch (error) {
      res.status(500).json({ error: "Failed to look up invite" });
    }
  });

  // Invite section on the Profile page.
  app.get("/api/referral/stats/:userId", async (req, res) => {
    try {
      const user = await storage.getUser(req.params.userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      const referralCode = user.referralCode || (await storage.ensureReferralCode(user.id));

      const referred = await storage.getReferredUsers(user.id);
      const rewardedUsers = referred.filter((u) => u.referredBy === `paid:${user.id}`);
      const pending = referred.filter((u) => u.referredBy === user.id).length;
      const monthStart = new Date();
      monthStart.setDate(1);
      monthStart.setHours(0, 0, 0, 0);
      const rewardedThisMonth = rewardedUsers.filter(
        (u) => u.createdAt && new Date(u.createdAt) >= monthStart,
      ).length;

      res.json({
        referralCode,
        joined: referred.length,
        rewarded: rewardedUsers.length,
        pending,
        marblesEarned: rewardedUsers.length * REFERRER_BONUS,
        referrerBonus: REFERRER_BONUS,
        friendBonus: FRIEND_BONUS,
        monthlyCap: REFERRAL_MONTHLY_CAP,
        remainingThisMonth: Math.max(0, REFERRAL_MONTHLY_CAP - rewardedThisMonth),
      });
    } catch (error) {
      console.error("Referral stats error:", error);
      res.status(500).json({ error: "Failed to load referral stats" });
    }
  });

  // Record game result (player vs player) - ADDS earnedMarbles ONLY for player wins, NOT for AI
  app.post("/api/game-points", async (req, res) => {
    try {
      const { userId, points, gameType, opponent, won, opponentType, marblesDelta } = req.body;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // A referred friend's first finished game pays out the referral bonus.
      // Done before the wallet update below so the marbles returned to the
      // app already include it.
      await rewardReferralIfDue(userId);

      const newGamesPlayed = user.gamesPlayed + 1;
      const newGamesWon = won ? user.gamesWon + 1 : user.gamesWon;

      // Single source of truth: apply BOTH points and marbles change atomically here.
      const delta = typeof marblesDelta === "number" ? marblesDelta : 0;
      const updatedUser = await storage.adjustWallet(userId, delta, points || 0);
      await storage.updateUserStats(userId, { gamesWon: newGamesWon, gamesPlayed: newGamesPlayed });

      // If this was a PvP match (friend or random opponent — never AI),
      // pvp_win_marbles now moves in real time just like the real marbles
      // balance does: up on a win, down on a loss, by the same delta.
      // Previously this only ever increased on a win and never moved on a
      // loss, which let it drift away from what the player actually has
      // riding on PvP performance.
      let voucherClaim = null;
      if (opponentType && opponentType !== "ai") {
        console.log(`[game-points] PvP match — userId=${userId} gameType=${gameType} opponentType=${opponentType} won=${won} delta=${delta}`);
        await storage.addPvpWinMarbles(userId, delta);

        if (won) {
          const wonAmount = Math.max(0, delta);
          // Track earned marbles for tournament eligibility ONLY — the real
          // wallet `marbles` balance was already incremented by `delta` via
          // adjustWallet() above in this same request. Calling
          // addEarnedMarbles() here used to ALSO add wonAmount to `marbles`
          // a second time, silently double-crediting every PvP win (e.g. a
          // 10-marble bet win credited +20 instead of +10 on the winner's
          // own balance). incrementEarnedMarblesOnly() updates only the
          // earnedMarbles counter, leaving `marbles` untouched here.
          await storage.incrementEarnedMarblesOnly(userId, wonAmount);

          // Fully defeating a player opponent unlocks one spin-wheel try —
          // gated server-side so it can't be replayed for the same win.
          await storage.setSpinAvailable(userId, true);

          // Brand voucher: every Challenge Friend / Random Player win earns
          // one. NOTE: opponentType is always "player" for PvP matches —
          // MultiplayerGame.tsx doesn't distinguish friend vs random there.
          // The friend/random distinction actually comes through in
          // `gameType`, set client-side from the URL path.
          if (gameType === "friend") {
            voucherClaim = await grantVoucher(userId, "challenge_friend_win");
          } else if (gameType === "random") {
            voucherClaim = await grantVoucher(userId, "random_player_win");
          } else {
            console.error(`[game-points] Unrecognized gameType "${gameType}" for a PvP win — no voucher trigger matched`);
          }
        }
      }

      await storage.addGamePoints({
        userId,
        points,
        gameType,
        opponent: opponent || null,
        won,
      });

      const finalUser = await storage.getUser(userId);
      res.json({
        points: finalUser?.points ?? 0,
        marbles: finalUser?.marbles ?? 0,
        success: true,
        voucherClaim,
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to record game points" });
    }
  });

  // Single generic endpoint for any other marbles/points change (ads reward,
  // points->marbles shop conversion, daily/playtime/referral bonuses, etc.)
  // This — together with adjustWallet in storage.ts — is now the ONLY path
  // that changes a player's wallet, so the database is always the source
  // of truth and every screen (Home, Profile, GameHeader) shows the same number.
  app.post("/api/wallet/adjust", async (req, res) => {
    try {
      const { userId, marblesDelta, pointsDelta, reason } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });

      const updated = await storage.adjustWallet(
        userId,
        typeof marblesDelta === "number" ? marblesDelta : 0,
        typeof pointsDelta === "number" ? pointsDelta : 0
      );
      if (!updated) return res.status(404).json({ error: "User not found" });

      res.json({ success: true, marbles: updated.marbles, points: updated.points, reason });
    } catch (error) {
      console.error("Wallet adjust error:", error);
      res.status(500).json({ error: "Failed to adjust wallet" });
    }
  });

  // Watch-Ads-for-Marbles: each of the 4 packs can only be claimed ONCE
  // PER CALENDAR DAY per player. Enforced server-side so it can't be
  // bypassed by clearing the browser cache/localStorage.
  const AD_PACKS_SERVER: Record<string, number> = {
    ad1: 15,
    ad2: 40,
    ad3: 75,
    ad4: 170,
  };

  function todayDateString(): string {
    return new Date().toISOString().split("T")[0];
  }

  app.get("/api/ads/status/:userId", async (req, res) => {
    try {
      const today = todayDateString();
      const claimed: Record<string, boolean> = {};
      for (const packId of Object.keys(AD_PACKS_SERVER)) {
        claimed[packId] = await storage.hasClaimedAdToday(req.params.userId, packId, today);
      }
      res.json({ success: true, claimed, date: today });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch ad claim status" });
    }
  });

  app.post("/api/ads/claim", async (req, res) => {
    try {
      const { userId, packId } = req.body;
      if (!userId || !packId || !(packId in AD_PACKS_SERVER)) {
        return res.status(400).json({ error: "Invalid request" });
      }

      const today = todayDateString();
      const alreadyClaimed = await storage.hasClaimedAdToday(userId, packId, today);
      if (alreadyClaimed) {
        return res.status(400).json({ error: "You've already claimed this ad reward today. Come back tomorrow!" });
      }

      const marblesAwarded = AD_PACKS_SERVER[packId];
      await storage.recordAdClaim(userId, packId, today, marblesAwarded);
      const updated = await storage.adjustWallet(userId, marblesAwarded, 0);
      if (!updated) return res.status(404).json({ error: "User not found" });

      res.json({ success: true, marbles: updated.marbles, marblesAwarded });
    } catch (error) {
      console.error("Ad claim error:", error);
      res.status(500).json({ error: "Failed to claim ad reward" });
    }
  });

  // PvP "comeback" bonus: after losing all marbles a player may watch a rewarded ad for +25 marbles.
  // At most 5 a day per player (enforced here, so clearing the phone's data does not bypass it).
  app.post("/api/ads/comeback", async (req, res) => {
    try {
      const userId = String(req.body?.userId || "");
      if (!userId) return res.status(400).json({ error: "Invalid request" });
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      const today = todayDateString();
      let slot: string | null = null;
      for (let i = 1; i <= 5; i++) {
        if (!(await storage.hasClaimedAdToday(userId, `comeback${i}`, today))) { slot = `comeback${i}`; break; }
      }
      if (!slot) return res.status(400).json({ error: "You have used all your comeback bonuses for today. Come back tomorrow!" });
      const marblesAwarded = 25;
      await storage.recordAdClaim(userId, slot, today, marblesAwarded);
      const updated = await storage.adjustWallet(userId, marblesAwarded, 0);
      if (!updated) return res.status(404).json({ error: "User not found" });
      res.json({ success: true, marbles: updated.marbles, marblesAwarded });
    } catch (error) {
      console.error("Comeback ad error:", error);
      res.status(500).json({ error: "Failed to add the comeback bonus" });
    }
  });

  // --- Tournament: shared helper ---
  // Shuffles all registered participants and creates round-1 matches.
  // Called both from the manual /start endpoint and automatically from
  // /api/tournament/join once a window fills up to its player cap.
  async function startTournamentBracket(tournamentId: string): Promise<void> {
    const participants = await storage.getTournamentParticipants(tournamentId);
    if (participants.length < 2) return;

    const shuffled = [...participants].sort(() => Math.random() - 0.5);
    for (let i = 0; i < shuffled.length; i += 2) {
      const player1 = shuffled[i];
      const player2 = shuffled[i + 1];
      const roomCode = `TOUR_${tournamentId}_R1_M${Math.floor(i / 2) + 1}`;
      // Bye handling: with an odd number of players remaining in a round
      // (unavoidable in a 10-player bracket — 5 -> 3 -> 2 -> 1), the last
      // player has no opponent. Previously the match was created with
      // status "bye" but no winnerId, so the next round's pairing carried
      // a null player forward and the bracket silently got stuck. Now the
      // bye player is immediately recorded as the winner of their "match".
      await storage.createTournamentMatch({
        tournamentId,
        roundNumber: 1,
        matchNumber: Math.floor(i / 2) + 1,
        player1Id: player1.playerId,
        player1Name: player1.playerName,
        player2Id: player2?.playerId || null,
        player2Name: player2?.playerName || null,
        roomCode,
        status: player2 ? "ready" : "bye",
        winnerId: player2 ? null : player1.playerId,
        winnerName: player2 ? null : player1.playerName,
        completedAt: player2 ? null : new Date(),
      });
    }
    await storage.updateTournamentStatus(tournamentId, "in_progress");
  }

  // Pays out the tournament winner: full accumulated prize pool as
  // marbles, a flat 2500-point bonus, and a brand voucher. Shared by both
  // the manual /api/tournament/winner endpoint and automatic bracket
  // completion in /api/tournament/match/:matchId/result, so a winner gets
  // paid no matter which path declared them the champion.
  async function payoutTournamentWinner(windowId: string, userId: string): Promise<void> {
    const windows = await storage.getTournamentWindows();
    const window = windows.find(w => w.id === windowId);
    const prizePoolMarbles = window?.prizePool || 0;
    // Points scale with the tier, same as the marble prize — a 250 tier
    // pays 2,500 points, a 1,500 tier pays 15,000 points. Previously this
    // was a flat 2500 for every tier regardless of stake.
    // New rule: points = entry fee x opponents beaten, i.e. the prize pool
    // minus the winner's own stake (2 players @250 -> 250 points,
    // 10 players @250 -> 9 x 250 = 2,250 points).
    const WINNER_POINTS_BONUS = Math.max(0, prizePoolMarbles - (window?.entryFee || 0));

    await storage.adjustWallet(userId, prizePoolMarbles, WINNER_POINTS_BONUS);
    // Winning a tournament is a PvP win too — same as a friend-challenge or
    // random-player win, it should count toward the PvP Win Marbles
    // eligibility/leaderboard counter. Previously this only happened for
    // normal 1v1 wins (see /api/game-points), so a tournament champion's
    // eligible-marbles count never moved even though they'd just won
    // hundreds/thousands of marbles from real opponents.
    await storage.addPvpWinMarbles(userId, prizePoolMarbles);
    if (window) {
      await storage.setTournamentWinnerReward(window.id, userId, prizePoolMarbles);
    }
    await storage.recordTransaction({
      userId,
      amount: prizePoolMarbles,
      type: "tournament_winning_marbles",
      description: `Tournament Win - ${prizePoolMarbles} marbles (prize pool) + ${WINNER_POINTS_BONUS} points`,
      transactionId: null,
    });
    await grantVoucher(userId, "tournament_win");
  }

  // The set of tournament entry-fee tiers players can choose from. Each
  // tier runs its own independent 10-player windows in parallel (a 250
  // window filling up has no effect on the 1000 window, etc).
  const TOURNAMENT_TIERS = [250, 500, 750, 1000, 1500];
  // Players choose how many people the tournament has. Powers of two keep
  // the bracket clean (no byes).
  const TOURNAMENT_SIZES = [2, 4, 8, 16];

  app.get("/api/tournament/windows", async (req, res) => {
    try {
      // Guarantee at least one open window exists for EVERY tier before
      // listing — this is what actually creates "Window 1" for each tier
      // in the database the first time anyone loads the Tournament page,
      // instead of the page showing cards with no real row behind them.
      for (const tier of TOURNAMENT_TIERS) {
        for (const size of TOURNAMENT_SIZES) {
          await storage.getActiveTournamentWindow(tier, size);
        }
      }
      const dbWindows = await storage.getTournamentWindows();

      // Tournament.tsx expects { windows: [{ id, tournamentId, players,
      // status: "Open"|"Waiting", pointPool, winnerReward }] } — quite
      // different field names/shapes from the DB row (playerCount,
      // prizePool, status: "waiting", no winnerReward at all). Map them
      // here so the page always gets what it's actually reading.
      // Previously this only ever produced "Open" or "Waiting" — once a
      // window filled up and moved to "active"/"in_progress"/"completed"
      // in the DB, it fell through to the `else` branch and displayed
      // "Waiting" forever, even mid-tournament. Map every real DB status
      // to its own display value instead.
      const windows = dbWindows.map((w) => {
        let status: string;
        if (w.status === "completed") status = "Completed";
        else if (w.status === "in_progress" || w.status === "active") status = "In Progress";
        else status = w.playerCount < w.maxPlayers ? "Open" : "Waiting";

        return {
          id: w.id,
          tournamentId: w.id,
          players: w.playerCount,
          status,
          entryFee: w.entryFee,
          pointPool: w.prizePool,
          winnerReward: w.entryFee * w.maxPlayers, // scales per tier, matches the marble prize pool
          maxPlayers: w.maxPlayers,
          // Bonus points = entry fee x opponents beaten (the winner's own
          // stake does not count as a beaten opponent).
          winnerPoints: w.entryFee * (w.maxPlayers - 1),
        };
      });

      res.json({ windows });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch tournament windows" });
    }
  });

  app.post("/api/tournament/join", async (req, res) => {
    try {
      const { userId, entryFee, maxPlayers } = req.body;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const ENTRY_FEE = TOURNAMENT_TIERS.includes(entryFee) ? entryFee : 250;
      // Older app screens do not send a size — they keep the legacy 10.
      const SIZE = TOURNAMENT_SIZES.includes(maxPlayers) ? maxPlayers : 10;

      // No eligibility gate anymore — any player can enter any tier they
      // can afford. The only requirement is having enough spendable
      // `marbles` balance to cover the stake for the chosen tier.
      if ((user.marbles || 0) < ENTRY_FEE) {
        return res.status(400).json({
          error: `Insufficient marble balance to enter. You need ${ENTRY_FEE} marbles available to stake as your entry.`,
          marblesAvailable: user.marbles || 0,
          requiredMarbles: ENTRY_FEE,
          message: `You need ${ENTRY_FEE - (user.marbles || 0)} more marbles to enter this tournament`
        });
      }

      // Get (or auto-create) the currently open window for this specific
      // tier. Using getActiveTournamentWindow() instead of a manual find()
      // over getTournamentWindows() — the plain list was coming back empty
      // when no window row existed yet, silently failing to match.
      const window = await storage.getActiveTournamentWindow(ENTRY_FEE, SIZE);
      if (!window) {
        return res.status(404).json({ error: "Tournament window not found. Please refresh and try again." });
      }

      // The same player must never fill two seats of one window (in a
      // 2-player tournament they would end up playing themselves).
      const existingParticipants = await storage.getTournamentParticipants(window.id);
      if (existingParticipants.some((p) => p.playerId === userId)) {
        return res.status(400).json({
          error: "You are already in this tournament. Wait for the other players to join.",
          message: "You are already in this tournament. Wait for the other players to join.",
        });
      }
      // Lock the entry stake out of the spendable balance.
      const updatedUser = await storage.adjustWallet(userId, -ENTRY_FEE, 0);

      await storage.recordTransaction({
        userId,
        amount: -ENTRY_FEE,
        type: "tournament_entry",
        description: `Tournament entry fee (${ENTRY_FEE} marbles)`,
        transactionId: null,
      });

      await storage.updateTournamentPlayerCount(window.id, window.playerCount + 1);
      await storage.addToPrizePool(window.id, ENTRY_FEE);

      // Register this player as a tournament participant — without this,
      // the bracket system has no record of who's actually in the
      // tournament and can never generate matches for them.
      await storage.addTournamentParticipant({
        tournamentId: window.id,
        playerId: userId,
        playerName: user.displayName || user.username,
        profileImage: user.profileImage || null,
        seed: window.playerCount + 1,
        status: "active",
        eliminatedInRound: null,
      });

      // If this join fills the window, kick off round 1 automatically —
      // players shouldn't be left waiting indefinitely for someone to
      // manually start the bracket.
      const newPlayerCount = window.playerCount + 1;
      if (newPlayerCount >= window.maxPlayers) {
        await startTournamentBracket(window.id);
      }

      res.json({ 
        success: true, 
        marbles: updatedUser?.marbles ?? 0,
        tournamentId: window.id,
        windowId: window.id,
        message: `Tournament entry confirmed. ${ENTRY_FEE} marbles deducted.`
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to join tournament" });
    }
  });

  // Leave a tournament window that has not started yet and get the full
  // entry fee back. Only possible while the window is still "waiting".
  app.post("/api/tournament/leave", async (req, res) => {
    try {
      const { userId, windowId } = req.body;
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      const windows = await storage.getTournamentWindows();
      const window = windows.find((w) => w.id === windowId);
      if (!window) {
        return res.status(404).json({ error: "Tournament not found" });
      }
      if (window.status !== "waiting") {
        return res.status(400).json({ error: "This tournament has already started, so the entry fee cannot be refunded." });
      }
      const participants = await storage.getTournamentParticipants(window.id);
      if (!participants.some((p) => p.playerId === userId)) {
        return res.status(400).json({ error: "You are not in this tournament." });
      }
      // Remove the seat first so a double-tap can never refund twice.
      await storage.removeTournamentParticipant(window.id, userId);
      await storage.updateTournamentPlayerCount(window.id, Math.max(0, window.playerCount - 1));
      await storage.addToPrizePool(window.id, -window.entryFee);
      const updatedUser = await storage.adjustWallet(userId, window.entryFee, 0);
      await storage.recordTransaction({
        userId,
        amount: window.entryFee,
        type: "tournament_refund",
        description: `Tournament entry refunded (${window.entryFee} marbles)`,
        transactionId: null,
      });
      res.json({
        success: true,
        marbles: updatedUser?.marbles ?? 0,
        refunded: window.entryFee,
        message: `You left the tournament. ${window.entryFee} marbles refunded.`,
      });
    } catch (error) {
      console.error("Failed to leave tournament:", error);
      res.status(500).json({ error: "Failed to leave tournament" });
    }
  });

  app.post("/api/tournament/winner", async (req, res) => {
    try {
      const { userId, windowId } = req.body;

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      const windows = await storage.getTournamentWindows();
      const window = windows.find(w => w.id === windowId || w.id === String(windowId));
      const prizePoolMarbles = window?.prizePool || 0;
      // Points scale with the tier, same as the marble prize (see the same
      // fix in payoutTournamentWinner above).
      // Same rule as the automatic payout: entry fee x opponents beaten.
      const WINNER_POINTS_BONUS = Math.max(0, prizePoolMarbles - (window?.entryFee || 0));

      // Winner gets the FULL prize pool (accumulated entry fees from every
      // participant) as real marbles, PLUS matching points — both
      // credited directly to the database balance.
      const updatedUser = await storage.adjustWallet(userId, prizePoolMarbles, WINNER_POINTS_BONUS);

      if (window) {
        await storage.setTournamentWinnerReward(window.id, userId, prizePoolMarbles);
      }

      await storage.recordTransaction({
        userId,
        amount: prizePoolMarbles,
        type: "tournament_winning_marbles",
        description: `Tournament Win - ${prizePoolMarbles} marbles (prize pool) + ${WINNER_POINTS_BONUS} points`,
        transactionId: null,
      });

      // Brand voucher: every tournament win earns one
      const voucherClaim = await grantVoucher(userId, "tournament_win");

      res.json({ 
        success: true, 
        marbles: updatedUser?.marbles ?? 0,
        points: updatedUser?.points ?? 0,
        marblesAwarded: prizePoolMarbles,
        pointsAwarded: WINNER_POINTS_BONUS,
        voucherClaim,
        message: `🏆 Tournament Win! ${prizePoolMarbles} marbles + ${WINNER_POINTS_BONUS} points awarded.`
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to record tournament win" });
    }
  });

  // Convert Tournament Winnings to Points (Run after tournament ends)
  app.post("/api/tournament/convert-winnings", async (req, res) => {
    try {
      const { userId, windowId } = req.body;
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      if (!user.tournamentWinnings || user.tournamentWinnings <= 0) {
        return res.status(400).json({ 
          error: "No tournament winnings to convert",
          tournamentWinnings: user.tournamentWinnings || 0
        });
      }

      const marblesWonAmount = user.tournamentWinnings;
      const pointsToAward = 100000; // 250,000 marbles = 1 lakh (100,000) points
      
      // Remove temporary marbles from account
      const newMarbles = user.marbles - marblesWonAmount;
      const newTournamentWinnings = 0;
      const newPoints = user.points + pointsToAward;
      
      await storage.updateUserMarbles(userId, newMarbles);
      await storage.updateUserPoints(userId, newPoints);

      await storage.addGamePoints({
        userId,
        points: pointsToAward,
        gameType: "tournament_conversion",
        opponent: null,
        won: true,
      });

      await storage.recordTransaction({
        userId,
        amount: pointsToAward,
        type: "tournament_conversion",
        description: `Tournament Winnings Converted: ${marblesWonAmount} marbles → ${pointsToAward} redeemable points`,
        transactionId: null,
      });

      res.json({ 
        success: true, 
        message: "✅ Tournament winnings converted to redeemable points!",
        marblesConverted: marblesWonAmount,
        conversionRate: "250,000 marbles = 1 lakh (100,000) points",
        pointsAwarded: pointsToAward,
        marbles: newMarbles,
        tournamentWinnings: newTournamentWinnings,
        points: newPoints,
        details: "You can now redeem 1 lakh points in the Shop for exclusive items"
      });
    } catch (error) {
      res.status(500).json({ error: "Failed to convert tournament winnings" });
    }
  });

  // Tournament Bracket Management
  app.get("/api/tournament/:tournamentId/bracket", async (req, res) => {
    try {
      const { tournamentId } = req.params;
      const matches = await storage.getTournamentMatches(tournamentId);
      const participants = await storage.getTournamentParticipants(tournamentId);
      
      res.json({ 
        success: true, 
        matches,
        participants,
        totalRounds: Math.ceil(Math.log2(participants.length || 1))
      });
    } catch (error) {
      console.error("Failed to fetch tournament bracket:", error);
      res.status(500).json({ error: "Failed to fetch tournament bracket" });
    }
  });

  app.get("/api/tournament/:tournamentId/my-match", async (req, res) => {
    try {
      const { tournamentId } = req.params;
      const { playerId } = req.query;
      
      if (!playerId) {
        return res.status(400).json({ error: "Player ID required" });
      }

      const matches = await storage.getTournamentMatches(tournamentId);
      const myMatch = matches.find(m => 
        (m.player1Id === playerId || m.player2Id === playerId) && 
        m.status !== "completed"
      );

      if (!myMatch) {
        return res.json({ 
          success: true, 
          match: null,
          message: "No active match found"
        });
      }

      res.json({ 
        success: true, 
        match: myMatch
      });
    } catch (error) {
      console.error("Failed to fetch player match:", error);
      res.status(500).json({ error: "Failed to fetch player match" });
    }
  });

  app.post("/api/tournament/:tournamentId/start", async (req, res) => {
    try {
      const { tournamentId } = req.params;
      
      const participants = await storage.getTournamentParticipants(tournamentId);
      
      if (participants.length < 2) {
        return res.status(400).json({ 
          error: "Not enough participants",
          participantCount: participants.length
        });
      }

      await startTournamentBracket(tournamentId);
      const matches = await storage.getTournamentMatches(tournamentId);

      res.json({ 
        success: true,
        matches: matches.filter(m => m.roundNumber === 1),
        message: "Tournament started! First round matches created."
      });
    } catch (error) {
      console.error("Failed to start tournament:", error);
      res.status(500).json({ error: "Failed to start tournament" });
    }
  });

  // Shared core: records a tournament match's result, and if that was the
  // last match of its round, either declares the champion (single winner
  // left) or auto-creates the next round's matches. Used by both the
  // direct matchId route and the roomCode route (which MultiplayerGame.tsx
  // calls once a tournament-room game actually finishes).
  async function settleTournamentMatchResult(matchId: string, winnerId: string, winnerName: string, player1Score: number, player2Score: number): Promise<any> {
    await storage.updateTournamentMatch(matchId, {
      winnerId,
      winnerName,
      player1Score,
      player2Score,
      status: "completed",
      completedAt: new Date()
    });

    const match = await storage.getTournamentMatch(matchId);
    if (!match) {
      return { status: 404, body: { error: "Match not found" } };
    }

    const allMatches = await storage.getTournamentMatches(match.tournamentId);
    const roundMatches = allMatches.filter(m => m.roundNumber === match.roundNumber);
    const allComplete = roundMatches.every(m => m.status === "completed" || m.status === "bye");

    if (!allComplete) {
      return { status: 200, body: { success: true, message: "Match result recorded. Waiting for other matches." } };
    }

    const winners = roundMatches.map(m => ({ id: m.winnerId, name: m.winnerName }));

    if (winners.length === 1) {
      await storage.updateTournamentStatus(match.tournamentId, "completed");
      await storage.setTournamentWinner(match.tournamentId, winnerId, winnerName);
      // This was the missing piece — the winner was being declared but
      // never actually paid: prize pool marbles, 2500 points, and a
      // brand voucher all happen here.
      await payoutTournamentWinner(match.tournamentId, winnerId);
      return {
        status: 200,
        body: { success: true, tournamentComplete: true, winnerId, winnerName, message: "Tournament complete! Winner declared and paid out." }
      };
    }

    const nextRound = match.roundNumber + 1;
    for (let i = 0; i < winners.length; i += 2) {
      const p1 = winners[i];
      const p2 = winners[i + 1];
      const roomCode = `TOUR_${match.tournamentId}_R${nextRound}_M${Math.floor(i / 2) + 1}`;
      // Same bye fix as round 1 (see startTournamentBracket): auto-advance
      // a bye player as the immediate winner of their placeholder match so
      // the bracket doesn't stall waiting for a match that can never be
      // played.
      await storage.createTournamentMatch({
        tournamentId: match.tournamentId,
        roundNumber: nextRound,
        matchNumber: Math.floor(i / 2) + 1,
        player1Id: p1.id,
        player1Name: p1.name,
        player2Id: p2?.id || null,
        player2Name: p2?.name || null,
        roomCode,
        status: p2 ? "ready" : "bye",
        winnerId: p2 ? null : p1.id,
        winnerName: p2 ? null : p1.name,
        completedAt: p2 ? null : new Date(),
      });
    }

    return { status: 200, body: { success: true, nextRoundCreated: true, nextRound, message: `Round ${nextRound} matches created!` } };
  }

  app.post("/api/tournament/match/:matchId/result", async (req, res) => {
    try {
      const { matchId } = req.params;
      const { winnerId, winnerName, player1Score, player2Score } = req.body;
      const result = await settleTournamentMatchResult(matchId, winnerId, winnerName, player1Score, player2Score);
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Failed to record match result:", error);
      res.status(500).json({ error: "Failed to record match result" });
    }
  });

  // Called by MultiplayerGame.tsx when a live game room turns out to be a
  // tournament match (roomCode starts with "TOUR_") — the game itself
  // only knows its roomCode, not the tournament_matches row id, so this
  // looks that up first. This is the missing link that actually advances
  // the bracket; without it, tournament rounds never progress past round 1.
  app.post("/api/tournament/match/by-room/:roomCode/result", async (req, res) => {
    try {
      const { roomCode } = req.params;
      const { winnerId, winnerName, player1Score, player2Score } = req.body;
      const match = await storage.getTournamentMatchByRoomCode(roomCode);
      if (!match) {
        return res.status(404).json({ error: "No tournament match found for this room" });
      }
      const result = await settleTournamentMatchResult(match.id, winnerId, winnerName, player1Score, player2Score);
      res.status(result.status).json(result.body);
    } catch (error) {
      console.error("Failed to record match result by room:", error);
      res.status(500).json({ error: "Failed to record match result" });
    }
  });

  // Step 1: send an OTP to the player's email before letting them redeem
  app.post("/api/otp/send", async (req, res) => {
    try {
      const { email, userId } = req.body;
      if (!email || !email.includes("@")) {
        return res.status(400).json({ error: "Valid email required" });
      }
      if (!userId) {
        return res.status(400).json({ error: "userId required" });
      }

      const otp = generateOTP();
      const sent = await sendRedeemOTPEmail(email.trim().toLowerCase(), otp);
      if (!sent) {
        return res.status(500).json({ error: "Failed to send OTP. Try again." });
      }

      res.json({ success: true, message: "OTP sent" });
    } catch (error) {
      console.error("Redeem OTP send error:", error);
      res.status(500).json({ error: "Failed to send OTP" });
    }
  });

  // Step 2: verify the OTP and, if correct, actually perform the
  // redemption (deduct points, record transaction, notify admin)
  app.post("/api/otp/verify-redeem", async (req, res) => {
    try {
      const { email, otp, userId, itemId } = req.body;
      if (!email || !otp || !userId || !itemId) {
        return res.status(400).json({ error: "Missing required fields" });
      }

      const isValid = verifyRedeemOTP(email.trim().toLowerCase(), otp);
      if (!isValid) {
        return res.status(400).json({ error: "Invalid or expired OTP" });
      }

      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });

      const items = await storage.getCatalogItems();
      const item = items.find(i => i.id === itemId);
      if (!item) return res.status(404).json({ error: "Item not found" });

      if (user.points < item.pointsCost) {
        return res.status(400).json({ error: "Insufficient points" });
      }

      const newPoints = user.points - item.pointsCost;
      await storage.updateUserPoints(userId, newPoints);

      await storage.recordTransaction({
        userId,
        amount: -item.pointsCost,
        type: "catalog_redemption",
        description: `Redeemed: ${item.name} (OTP verified: ${email})`,
        transactionId: null,
      });

      // Notify admin — don't block the response on this
      sendAdminNotificationEmail(
        "🎁 New Redemption Request (OTP Verified)",
        `
          <p><strong>Player:</strong> ${user.displayName || user.username}</p>
          <p><strong>Item:</strong> ${item.name}</p>
          <p><strong>Points Spent:</strong> ${item.pointsCost}</p>
          <p><strong>Verified Email:</strong> ${email}</p>
          <p><strong>Player Contact:</strong> ${user.email || "N/A"} ${user.phone ? `— ${user.phone}` : ""}</p>
          <p style="color:#facc15;">⚠️ Please arrange delivery/fulfillment for this reward.</p>
        `
      ).catch(() => {});

      res.json({ success: true, points: newPoints, item: item.name });
    } catch (error) {
      console.error("Verify-redeem error:", error);
      res.status(500).json({ error: "Failed to redeem item" });
    }
  });

  // Multiplayer Routes
  app.post("/api/room/create", async (req, res) => {
    try {
      const { userId } = req.body;
      const room = await storage.createGameRoom(userId, "friend");
      res.json(room);
    } catch (error) {
      res.status(500).json({ error: "Failed to create room" });
    }
  });

  app.get("/api/room/:roomCode", async (req, res) => {
    try {
      const { roomCode } = req.params;
      const room = await storage.getGameRoom(roomCode);
      if (!room) {
        return res.status(404).json({ error: "Room not found" });
      }
      res.json(room);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch room" });
    }
  });

  app.post("/api/room/join", async (req, res) => {
    try {
      const { roomCode, userId } = req.body;
      const room = await storage.joinGameRoom(roomCode, userId);
      if (!room) {
        return res.status(404).json({ error: "Room not available" });
      }
      res.json(room);
    } catch (error) {
      res.status(500).json({ error: "Failed to join room" });
    }
  });

  app.post("/api/match/queue", async (req, res) => {
    try {
      const { userId, username, marbles } = req.body;
      await storage.addToMatchQueue(userId, username, marbles);
      res.json({ success: true, message: "Added to match queue" });
    } catch (error) {
      res.status(500).json({ error: "Failed to join match queue" });
    }
  });

  app.post("/api/match/find", async (req, res) => {
    try {
      const { userId } = req.body;
      const match = await storage.findMatchingPlayer(userId);
      if (match) {
        res.json(match);
      } else {
        res.json({ roomCode: null, waiting: true });
      }
    } catch (error) {
      res.status(500).json({ error: "Failed to find match" });
    }
  });

  app.post("/api/match/leave", async (req, res) => {
    try {
      const { userId } = req.body;
      await storage.removeFromMatchQueue(userId);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to leave match queue" });
    }
  });

  // Feedback Collection
  app.post("/api/feedback", async (req, res) => {
    try {
      const { userId, name, email, phone, subject, message, type = "feedback" } = req.body;
      
      if (!message) {
        return res.status(400).json({ error: "Message is required" });
      }

      const submission = await storage.addFeedbackSubmission({
        userId: userId || null,
        name: name || null,
        email: email || null,
        phone: phone || null,
        subject: subject || null,
        message,
        type,
        status: "pending"
      });

      console.log(`${type} received:`, submission);

      // Notify admin — don't block the response on this
      sendAdminNotificationEmail(
        type === "support" ? "🆘 New Support Request" : "💬 New Feedback Received",
        `
          <p><strong>Type:</strong> ${type}</p>
          <p><strong>From:</strong> ${name || "Anonymous"} ${email ? `(${email})` : ""} ${phone ? `— ${phone}` : ""}</p>
          <p><strong>Subject:</strong> ${subject || "N/A"}</p>
          <p><strong>Message:</strong></p>
          <div style="background:#2d1b69;border-radius:8px;padding:15px;margin-top:8px;">${message}</div>
        `
      ).catch(() => {});

      res.json({ success: true, submission });
    } catch (error) {
      res.status(500).json({ error: "Failed to submit feedback" });
    }
  });

  app.get("/api/feedback", async (req, res) => {
    try {
      const submissions = await storage.getFeedbackSubmissions();
      res.json(submissions);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch feedback" });
    }
  });

  // Initialize or Get User
  app.post("/api/user/init", async (req, res) => {
    try {
      const { userId, username } = req.body;
      
      if (!userId) {
        return res.status(400).json({ error: "User ID required" });
      }

      let user = await storage.getUser(userId);
      
      // Create user if doesn't exist
      if (!user) {
        user = await storage.createUser(
          { username: username || userId, password: "guest" },
          undefined
        );
        // Update ID to match the provided userId
        user.id = userId;
      }

      res.json(user);
    } catch (error) {
      console.error("User init error:", error);
      res.status(500).json({ error: "Failed to initialize user" });
    }
  });

  // Get User by ID
  app.get("/api/user/:userId", async (req, res) => {
    try {
      const { userId } = req.params;
      let user = await storage.getUser(userId);
      
      // Create user if doesn't exist
      if (!user) {
        user = await storage.createUser(
          { username: userId, password: "guest" },
          undefined,
          userId
        );
      }

      res.json(user);
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch user" });
    }
  });

  // Update User Onboarding Data (save ad preferences to database)
  app.post("/api/user/:userId/onboarding", async (req, res) => {
    try {
      const { userId } = req.params;
      const { displayName, dateOfBirth, adPreferences, isAgeVerified } = req.body;
      
      // Get or create user first
      let user = await storage.getUser(userId);
      if (!user) {
        user = await storage.createUser(
          { username: userId, password: "guest" },
          undefined,
          userId
        );
      }
      
      // Update with onboarding data
      const updatedUser = await storage.updateUserOnboarding(userId, {
        displayName,
        dateOfBirth,
        adPreferences,
        isAgeVerified
      });
      
      console.log(`User ${userId} onboarding saved:`, { displayName, dateOfBirth, adPreferences });
      
      res.json({ success: true, user: updatedUser });
    } catch (error) {
      console.error("Onboarding save error:", error);
      res.status(500).json({ error: "Failed to save onboarding data" });
    }
  });

  // Check if user is admin
  app.get("/api/user/:userId/is-admin", async (req, res) => {
    try {
      const { userId } = req.params;
      const user = await storage.getUser(userId);
      
      if (!user) {
        return res.json({ isAdmin: false });
      }
      
      res.json({ isAdmin: user.isAdmin || false });
    } catch (error) {
      console.error("Admin check error:", error);
      res.json({ isAdmin: false });
    }
  });

  // Public: site-wide social links shown in the footer. Previously this
  // endpoint didn't exist at all, so Home.tsx's fetch("/api/settings/social")
  // silently 404'd for every player — the icons only ever appeared on
  // browsers that already had a stale localStorage value cached from
  // before, which is why new players never saw them.
  app.get("/api/settings/social", async (req, res) => {
    try {
      const instagram = await storage.getAppSetting("socialInstagram");
      const youtube = await storage.getAppSetting("socialYoutube");
      res.json({ instagram: instagram || "", youtube: youtube || "" });
    } catch (error) {
      res.status(500).json({ error: "Failed to fetch social settings" });
    }
  });

  app.post("/api/admin/settings/social", async (req, res) => {
    try {
      const tokenAdmin = verifyAdminToken(req.headers['x-admin-token']);
      const userId = (req.body?.adminId || req.headers['x-user-id']) as string;
      const isAdmin = !!tokenAdmin || (await checkAdminAuth(userId));
      if (!isAdmin) {
        return res.status(403).json({ error: "Access denied. Admin privileges required." });
      }
      const { instagram, youtube } = req.body;
      if (typeof instagram === "string") await storage.setAppSetting("socialInstagram", instagram);
      if (typeof youtube === "string") await storage.setAppSetting("socialYoutube", youtube);
      res.json({ success: true });
    } catch (error) {
      res.status(500).json({ error: "Failed to update social settings" });
    }
  });

  // Helper function to check admin status for protected routes
  const checkAdminAuth = async (userId: string): Promise<boolean> => {
    if (!userId) return false;
    const user = await storage.getUser(userId);
    return user?.isAdmin || false;
  };

  // Admin: Get all users with ad preferences for analytics
  app.get("/api/admin/users", async (req, res) => {
    try {
      // Check admin authorization
      const userId = req.headers['x-user-id'] as string;
      if (userId) {
        const isAdmin = await checkAdminAuth(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Access denied. Admin privileges required." });
        }
      }
      
      const allUsers = await storage.getAllUsers();
      
      // Format user data for admin view
      const usersData = allUsers.map(u => ({
        id: u.id,
        displayName: u.displayName || u.username,
        dateOfBirth: u.dateOfBirth,
        age: u.dateOfBirth ? Math.floor((Date.now() - new Date(u.dateOfBirth).getTime()) / (365.25 * 24 * 60 * 60 * 1000)) : null,
        adPreferences: u.adPreferences || [],
        isAgeVerified: u.isAgeVerified,
        marbles: u.marbles,
        gamesPlayed: u.gamesPlayed,
        gamesWon: u.gamesWon,
        createdAt: u.createdAt,
        lastActiveAt: u.lastActiveAt
      }));
      
      // Calculate ad preference stats
      const adPreferenceStats: Record<string, number> = {};
      allUsers.forEach(u => {
        if (u.adPreferences) {
          u.adPreferences.forEach(pref => {
            adPreferenceStats[pref] = (adPreferenceStats[pref] || 0) + 1;
          });
        }
      });
      
      // Age demographics
      const ageDemographics = {
        under15: usersData.filter(u => u.age !== null && u.age < 15).length,
        age15to18: usersData.filter(u => u.age !== null && u.age >= 15 && u.age < 18).length,
        age18to25: usersData.filter(u => u.age !== null && u.age >= 18 && u.age <= 25).length,
        above25: usersData.filter(u => u.age !== null && u.age > 25).length,
        unknown: usersData.filter(u => u.age === null).length
      };
      
      res.json({
        success: true,
        totalUsers: usersData.length,
        users: usersData,
        adPreferenceStats,
        ageDemographics
      });
    } catch (error) {
      console.error("Admin users fetch error:", error);
      res.status(500).json({ error: "Failed to fetch users" });
    }
  });

  // Admin: Get engagement analytics (playtime, ads, earnings)
  app.get("/api/admin/engagement-analytics", async (req, res) => {
    try {
      // Check admin authorization
      const userId = req.headers['x-user-id'] as string;
      if (userId) {
        const isAdmin = await checkAdminAuth(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Access denied. Admin privileges required." });
        }
      }
      
      const analytics = await storage.getEngagementAnalytics();
      res.json({ success: true, ...analytics });
    } catch (error) {
      console.error("Engagement analytics fetch error:", error);
      res.status(500).json({ error: "Failed to fetch engagement analytics" });
    }
  });

  // Start game session tracking
  app.post("/api/session/start", async (req, res) => {
    try {
      const { userId, gameType } = req.body;
      if (!userId || !gameType) {
        return res.status(400).json({ error: "userId and gameType required" });
      }
      const result = await storage.startGameSession(userId, gameType);
      res.json({ success: true, ...result });
    } catch (error) {
      console.error("Session start error:", error);
      res.status(500).json({ error: "Failed to start session" });
    }
  });

  // End game session tracking
  app.post("/api/session/end", async (req, res) => {
    try {
      const { sessionId, gamesPlayed, gamesWon, marblesWon, marblesLost } = req.body;
      if (!sessionId) {
        return res.status(400).json({ error: "sessionId required" });
      }
      await storage.endGameSession(sessionId, {
        gamesPlayed: gamesPlayed || 0,
        gamesWon: gamesWon || 0,
        marblesWon: marblesWon || 0,
        marblesLost: marblesLost || 0,
      });
      res.json({ success: true });
    } catch (error) {
      console.error("Session end error:", error);
      res.status(500).json({ error: "Failed to end session" });
    }
  });

  // Record ad impression
  app.post("/api/ads/impression", async (req, res) => {
    try {
      const { userId, adType, adCategory, revenueAmount } = req.body;
      if (!userId || !adType) {
        return res.status(400).json({ error: "userId and adType required" });
      }
      await storage.recordAdImpression(userId, adType, adCategory || null, revenueAmount || 0);
      res.json({ success: true });
    } catch (error) {
      console.error("Ad impression error:", error);
      res.status(500).json({ error: "Failed to record ad impression" });
    }
  });

  // Record ad click
  app.post("/api/ads/click", async (req, res) => {
    try {
      const { impressionId } = req.body;
      if (!impressionId) {
        return res.status(400).json({ error: "impressionId required" });
      }
      await storage.recordAdClick(impressionId);
      res.json({ success: true });
    } catch (error) {
      console.error("Ad click error:", error);
      res.status(500).json({ error: "Failed to record ad click" });
    }
  });

  // Get user's daily stats
  app.get("/api/user/:userId/daily-stats/:date", async (req, res) => {
    try {
      const { userId, date } = req.params;
      const stats = await storage.getDailyUserStats(userId, date);
      res.json({ success: true, stats: stats || null });
    } catch (error) {
      console.error("Daily stats fetch error:", error);
      res.status(500).json({ error: "Failed to fetch daily stats" });
    }
  });

  // Get Leaderboard - Ranked purely by PvP Win Marbles, top 20, no eligibility filter
  app.get("/api/leaderboard", async (req, res) => {
    try {
      const { type = "global", userId } = req.query;

      // Get all users from database
      const allUsers = await storage.getAllUsers();

      // Sort by PvP Win Marbles first; when tied (common right now since this
      // is a newly-added counter), break ties by total games won, then games
      // played — so a brand-new zero-activity account can never outrank an
      // established player just due to arbitrary database ordering.
      const fullSorted = allUsers
        .map(u => ({
          id: u.id,
          name: u.displayName || u.username || "Player",
          avatar: u.profileImage || "",
          marbles: u.pvpWinMarbles || 0,
          gamesWon: u.gamesWon || 0,
          gamesPlayed: u.gamesPlayed || 0,
          winRate: u.gamesPlayed > 0 ? Math.round((u.gamesWon / u.gamesPlayed) * 100) : 0,
          points: u.points || 0,
        }))
        .sort((a, b) =>
          b.marbles - a.marbles ||
          b.gamesWon - a.gamesWon ||
          b.gamesPlayed - a.gamesPlayed
        )
        .map((entry, index) => ({ ...entry, rank: index + 1 }));

      // Top 20 only for display
      const leaderboard = fullSorted.slice(0, 20);

      // Find the requesting player's own rank & marbles, even if outside top 20
      let yourRank = 0;
      let yourMarbles = 0;
      if (userId) {
        const found = fullSorted.find(e => e.id === userId);
        if (found) {
          yourRank = found.rank;
          yourMarbles = found.marbles;
        }
      }

      res.json({ success: true, leaderboard, type, yourRank, yourMarbles });
    } catch (error) {
      console.error("Leaderboard fetch error:", error);
      res.status(500).json({ error: "Failed to fetch leaderboard" });
    }
  });

  // Update User Profile
  app.post("/api/profile/update", async (req, res) => {
    try {
      const { userId, displayName, profileImage, gender } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "User ID required" });
      }

      let user = await storage.getUser(userId);
      
      // Create user if doesn't exist
      if (!user) {
        user = await storage.createUser(
          { username: userId, password: "guest" },
          undefined,
          userId
        );
      }

      const updatedUser = await storage.updateUserProfile(userId, {
        displayName: displayName || undefined,
        profileImage: profileImage || undefined,
        gender: gender || undefined,
      });

      res.json({
        success: true,
        message: "Profile updated successfully",
        user: updatedUser,
      });
    } catch (error) {
      console.error("Profile update error:", error);
      res.status(500).json({ error: "Failed to update profile" });
    }
  });

  // AI defeat endpoint - does NOT add to earned marbles (only player vs player wins count)
  app.post("/api/ai-defeat", async (req, res) => {
    try {
      const { userId } = req.body;

      if (!userId) {
        return res.status(400).json({ error: "User ID required" });
      }

      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }

      // Increment AI wins but DO NOT add to earnedMarbles
      const updatedUser = await storage.incrementAiWins(userId);

      res.json({
        success: true,
        message: "AI defeat recorded (no earned marbles from AI)",
        aiWins: updatedUser?.aiWins || 0,
        earnedMarbles: updatedUser?.earnedMarbles || 0,
      });
    } catch (error) {
      console.error("AI defeat error:", error);
      res.status(500).json({ error: "Failed to record AI defeat" });
    }
  });

  // Called ONCE when a player fully defeats their AI opponent (its
  // marbles reach 0) — NOT on every round win. Permanently raises this
  // player's persistent AI difficulty for their next match: first
  // defeat +50 (150->200), every defeat after that +100.
  app.post("/api/ai-opponent/level-up", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });

      const newAiLevel = await storage.increaseAiOpponentLevel(userId);

      // Fully defeating the AI unlocks one spin-wheel try too.
      await storage.setSpinAvailable(userId, true);

      // Brand voucher: every 3rd AI win in a calendar day earns one (3rd,
      // 6th, 9th, 12th win...). This is a daily cumulative count, not a
      // consecutive streak — losing a match does NOT reset it, only a new
      // day does (see incrementDailyAiWins in storage.ts).
      const dailyWins = await storage.incrementDailyAiWins(userId);
      let voucherClaim = null;
      if (dailyWins > 0 && dailyWins % 3 === 0) {
        voucherClaim = await grantVoucher(userId, "ai_streak");
      }

      res.json({ success: true, newAiLevel, aiWinsToday: dailyWins, voucherClaim });
    } catch (error) {
      console.error("AI level-up error:", error);
      res.status(500).json({ error: "Failed to level up AI opponent" });
    }
  });

  // Called when the AI defeats the PLAYER (player's marbles hit 0) — the
  // AI's ending marbles (whatever it absorbed) directly carry over as its
  // starting point next time, just like a real opponent would keep its
  // winnings. No formula here, unlike the level-up-on-defeat endpoint above.
  app.post("/api/ai-opponent/carry-over", async (req, res) => {
    try {
      const { userId, aiEndingMarbles } = req.body;
      if (!userId || typeof aiEndingMarbles !== "number") {
        return res.status(400).json({ error: "userId and aiEndingMarbles required" });
      }

      const newAiLevel = await storage.setAiOpponentLevel(userId, aiEndingMarbles);
      // Note: the AI-win voucher counter is now a daily cumulative count
      // (see incrementDailyAiWins), not a consecutive streak — a loss to
      // the AI no longer resets voucher progress, so nothing to reset here.
      res.json({ success: true, newAiLevel });
    } catch (error) {
      console.error("AI carry-over error:", error);
      res.status(500).json({ error: "Failed to carry over AI level" });
    }
  });

  // Weekly Lucky Winner (play-time tracking, draw, admin endpoints)
  registerLuckyRoutes(app);

  app.post("/api/admin/login", async (req, res) => {
    try {
      const { adminId, password } = req.body;

      if (!adminId || !password) {
        return res.status(400).json({ error: "Admin ID and password required" });
      }

      const admin = await storage.getAdminByIdAndPassword(adminId, password);
      if (!admin) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      const token = createAdminToken(adminId);
      res.json({ success: true, token, adminId });
    } catch (error) {
      console.error("Admin login error:", error);
      res.status(500).json({ error: "Login failed" });
    }
  });

  app.post("/api/admin/change-password", async (req, res) => {
    try {
      const { token, oldPassword, newPassword, userId } = req.body;
      
      if (!token) {
        return res.status(401).json({ error: "Unauthorized" });
      }

      // Check if user has admin privileges
      if (userId) {
        const isAdmin = await checkAdminAuth(userId);
        if (!isAdmin) {
          return res.status(403).json({ error: "Access denied. Admin privileges required." });
        }
      }

      const adminId = "admin";

      if (!oldPassword || !newPassword) {
        return res.status(400).json({ error: "Old and new passwords required" });
      }

      const success = await storage.updateAdminPassword(adminId, oldPassword, newPassword);
      if (!success) {
        return res.status(401).json({ error: "Incorrect old password" });
      }

      res.json({ success: true, message: "Password updated successfully" });
    } catch (error) {
      console.error("Password change error:", error);
      res.status(500).json({ error: "Failed to change password" });
    }
  });
  
  // Set user as admin (requires master secret key for security)
  app.post("/api/admin/set-admin", async (req, res) => {
    try {
      const { userId, secretKey } = req.body;
      
      // Use a simple master key for setting admin (should be set via environment variable in production)
      const MASTER_ADMIN_KEY = process.env.ADMIN_MASTER_KEY || "kancheyking_admin_2024";
      
      if (secretKey !== MASTER_ADMIN_KEY) {
        return res.status(403).json({ error: "Invalid secret key" });
      }
      
      if (!userId) {
        return res.status(400).json({ error: "userId required" });
      }
      
      const user = await storage.getUser(userId);
      if (!user) {
        return res.status(404).json({ error: "User not found" });
      }
      
      await storage.setUserAsAdmin(userId, true);
      
      res.json({ success: true, message: `User ${userId} is now an admin` });
    } catch (error) {
      console.error("Set admin error:", error);
      res.status(500).json({ error: "Failed to set admin" });
    }
  });

  app.post("/api/admin/setup-phone", async (req, res) => {
    try {
      const { token, phoneNumber } = req.body;
      
      if (!token || !phoneNumber) {
        return res.status(400).json({ error: "Token and phone number required" });
      }

      const adminId = "admin";
      await storage.updateAdminPhone(adminId, phoneNumber);
      
      res.json({ success: true, message: "Phone number saved for OTP" });
    } catch (error) {
      console.error("Setup phone error:", error);
      res.status(500).json({ error: "Failed to save phone number" });
    }
  });

  app.post("/api/admin/send-otp", async (req, res) => {
    try {
      const { adminId, password } = req.body;

      if (!adminId || !password) {
        return res.status(400).json({ error: "Admin ID and password required" });
      }

      // TEMPORARY DEBUG — remove once login is confirmed working.
      console.log(`[ADMIN_DEBUG] Received adminId=${JSON.stringify(adminId)} passwordLen=${password.length}`);
      console.log(`[ADMIN_DEBUG] DB host in use: ${process.env.DATABASE_URL?.split('@')[1]?.split('/')[0]}`);

      const admin = await storage.getAdminByIdAndPassword(adminId, password);
      console.log(`[ADMIN_DEBUG] Lookup result: ${admin ? `FOUND (adminId=${admin.adminId})` : "NOT FOUND"}`);

      if (!admin) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      let phoneNumber = await storage.getAdminPhone(adminId);
      if (!phoneNumber) {
        // Default to admin phone
        phoneNumber = "9211979518";
        await storage.updateAdminPhone(adminId, phoneNumber);
      }

      // Twilio Verify manages its own OTP internally — we don't generate
      // or store one ourselves. sendOTPViaTwilio triggers Twilio to text
      // the code directly; verification later checks with Twilio too.
      const { sendOTPViaTwilio } = await import('./twilioClient');
      const sent = await sendOTPViaTwilio(phoneNumber);

      if (!sent) {
        return res.status(500).json({ error: "Failed to send OTP" });
      }

      res.json({ 
        success: true, 
        message: "OTP sent to your phone",
        phoneNumber: phoneNumber.slice(-4),
      });
    } catch (error) {
      console.error("Send OTP error:", error);
      res.status(500).json({ error: "Failed to send OTP" });
    }
  });

  app.post("/api/admin/verify-otp", async (req, res) => {
    try {
      const { adminId, otp } = req.body;

      if (!adminId || !otp) {
        return res.status(400).json({ error: "Admin ID and OTP required" });
      }

      let phoneNumber = await storage.getAdminPhone(adminId);
      if (!phoneNumber) {
        return res.status(400).json({ error: "No phone on file for this admin" });
      }

      // Verify against Twilio directly — this is the same service that
      // actually generated and sent the code, so it's the only source
      // of truth for whether this code is correct.
      const { verifyOTPViaTwilio } = await import('./twilioClient');
      const isValid = await verifyOTPViaTwilio(phoneNumber, otp);
      if (!isValid) {
        return res.status(401).json({ error: "Invalid OTP" });
      }

      const token = createAdminToken(adminId);
      res.json({ success: true, token, adminId });
    } catch (error) {
      console.error("Verify OTP error:", error);
      res.status(500).json({ error: "Failed to verify OTP" });
    }
  });

  // Email-based admin login, added as an alternative to the phone/Twilio
  // flow above — Twilio's trial credit ran out and a paid plan isn't
  // wanted right now, so email (via Resend, already used for player
  // login) covers admin login without that dependency.
  app.post("/api/admin/send-otp-email", async (req, res) => {
    try {
      const { adminId, password } = req.body;

      if (!adminId || !password) {
        return res.status(400).json({ error: "Admin ID and password required" });
      }

      const admin = await storage.getAdminByIdAndPassword(adminId, password);
      if (!admin) {
        return res.status(401).json({ error: "Invalid credentials" });
      }

      let email = await storage.getAdminEmail(adminId);
      if (!email) {
        // Default admin notification inbox, same one used elsewhere for
        // admin-facing emails (feedback/support notifications etc).
        email = "kancheking.kalijhota@gmail.com";
        await storage.updateAdminEmail(adminId, email);
      }

      const { generateOTP, sendAdminOTPEmail } = await import('./emailService');
      const otp = generateOTP();
      const sent = await sendAdminOTPEmail(email, otp);

      if (!sent) {
        return res.status(500).json({ error: "Failed to send OTP" });
      }

      res.json({
        success: true,
        message: "OTP sent to your email",
        email: email.replace(/^(.{2}).+(@.+)$/, "$1***$2"),
      });
    } catch (error) {
      console.error("Send admin email OTP error:", error);
      res.status(500).json({ error: "Failed to send OTP" });
    }
  });

  app.post("/api/admin/verify-otp-email", async (req, res) => {
    try {
      const { adminId, otp } = req.body;

      if (!adminId || !otp) {
        return res.status(400).json({ error: "Admin ID and OTP required" });
      }

      const email = await storage.getAdminEmail(adminId);
      if (!email) {
        return res.status(400).json({ error: "No email on file for this admin" });
      }

      const { verifyAdminOTP } = await import('./emailService');
      const isValid = verifyAdminOTP(email, otp);
      if (!isValid) {
        return res.status(401).json({ error: "Invalid OTP" });
      }

      const token = createAdminToken(adminId);
      res.json({ success: true, token, adminId });
    } catch (error) {
      console.error("Verify admin email OTP error:", error);
      res.status(500).json({ error: "Failed to verify OTP" });
    }
  });

  // Tournament entry validation endpoint
  // Tournament allows: EARNED (player wins) + PURCHASED marbles (NOT AI wins or ads)
  app.post("/api/tournament/can-enter", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });
      
      const user = await storage.getUser(userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      
      const earnedFromPlayers = user.earnedMarbles || 0;
      const purchasedMarbles = user.purchasedMarbles || 0;
      const validMarblesForTournament = earnedFromPlayers + purchasedMarbles;
      const canEnter = validMarblesForTournament >= 2500;
      
      res.json({
        success: true,
        canEnter,
        message: canEnter 
          ? "You can enter the tournament!" 
          : `Need ${2500 - validMarblesForTournament} more marbles (from player wins or purchases)`,
        earnedMarblesFromPlayers: earnedFromPlayers,
        purchasedMarbles: purchasedMarbles,
        totalValidMarbles: validMarblesForTournament,
        aiWins: user.aiWins || 0,
        requiredMarbles: 2500,
        note: "Tournament requires 2500 marbles from earned (player wins) + purchased (AI wins and ad rewards don't count)",
      });
    } catch (error) {
      console.error("Tournament entry check error:", error);
      res.status(500).json({ error: "Failed to check tournament eligibility" });
    }
  });

  // Game room endpoints for multiplayer
  app.post("/api/game-room/create", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });
      
      const room = await storage.createGameRoom(userId, "friend");
      const user = await storage.getUser(userId);
      
      res.json({
        success: true,
        roomCode: room.roomCode,
        player1: { id: userId, marbles: user?.marbles || 0, name: user?.displayName || "You" }
      });
    } catch (error) {
      console.error("Game room creation error:", error);
      res.status(500).json({ error: "Failed to create room" });
    }
  });

  app.post("/api/game-room/join", async (req, res) => {
    try {
      const { roomCode, userId } = req.body;
      if (!roomCode || !userId) return res.status(400).json({ error: "roomCode and userId required" });
      
      const room = await storage.joinGameRoom(roomCode, userId);
      if (!room) return res.status(400).json({ error: "Room not found or already has 2 players" });
      
      const user = await storage.getUser(userId);
      const player1 = await storage.getUser(room.player1Id || "");
      
      res.json({
        success: true,
        room,
        player1: { id: room.player1Id, marbles: player1?.marbles || 0, name: player1?.displayName || "Player 1" },
        player2: { id: userId, marbles: user?.marbles || 0, name: user?.displayName || "You" }
      });
    } catch (error) {
      console.error("Game room join error:", error);
      res.status(500).json({ error: "Failed to join room" });
    }
  });

  app.post("/api/game-room/find-random", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });
      
      const user = await storage.getUser(userId);
      if (!user) {
        // Create user if doesn't exist
        const newUser = await storage.createUser(
          { username: userId, password: "guest" },
          undefined,
          userId
        );
        
        // Try to find match
        const match = await storage.findMatchingPlayer(userId);
        if (match) {
          res.json({
            success: true,
            matchFound: true,
            roomCode: match.roomCode,
            opponent: {
              id: match.player.id,
              marbles: match.player.marbles,
              name: match.player.displayName || `Player_${Math.floor(Math.random() * 10000)}`
            }
          });
        } else {
          await storage.addToMatchQueue(userId, newUser.displayName || newUser.username, newUser.marbles || 0);
          res.json({
            success: true,
            matchFound: false,
            queued: true,
            message: "Added to match queue. Waiting for opponent..."
          });
        }
      } else {
        // Try to find existing match
        const match = await storage.findMatchingPlayer(userId);
        
        if (match) {
          // Match found
          res.json({
            success: true,
            matchFound: true,
            roomCode: match.roomCode,
            opponent: {
              id: match.player.id,
              marbles: match.player.marbles,
              name: match.player.displayName || `Player_${Math.floor(Math.random() * 10000)}`
            }
          });
        } else {
          // Add to queue and wait
          await storage.addToMatchQueue(userId, user.displayName || user.username, user.marbles || 0);
          res.json({
            success: true,
            matchFound: false,
            queued: true,
            message: "Added to match queue. Waiting for opponent..."
          });
        }
      }
    } catch (error) {
      console.error("Random match error:", error);
      res.status(500).json({ error: "Failed to find match" });
    }
  });

  app.post("/api/match-queue/add", async (req, res) => {
    try {
      const { userId, username, marbles, profileImage, gender } = req.body;
      if (!userId || !username) return res.status(400).json({ error: "userId and username required" });
      
      await storage.addToMatchQueue(userId, username, marbles || 0);
      console.log(`[MATCH QUEUE] Added ${username} (${userId}) with ${marbles} marbles`);
      res.json({ success: true });
    } catch (error) {
      console.error("Add to queue error:", error);
      res.status(500).json({ error: "Failed to add to queue" });
    }
  });

  app.post("/api/match-queue/list", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });

      // Get all queue entries except current user
      const allUsers = await storage.getUsersInMatchQueue();
      const players = allUsers
        .filter(p => p.userId !== userId)
        .map(p => ({
          id: p.userId,
          name: p.username,
          marbles: p.marbles,
        }));

      console.log(`[MATCH QUEUE LIST] Total players: ${allUsers.length}, Available for ${userId}: ${players.length}`);
      res.json({ success: true, players });
    } catch (error) {
      console.error("List queue error:", error);
      res.status(500).json({ error: "Failed to list queue" });
    }
  });

  app.post("/api/game-room/challenge", async (req, res) => {
    try {
      const { player1Id, player2Id } = req.body;
      if (!player1Id || !player2Id) return res.status(400).json({ error: "Both player IDs required" });

      const room = await storage.createGameRoom(player1Id, "random");
      await storage.joinGameRoom(room.roomCode, player2Id);

      // Remove both players from queue
      await storage.removeFromMatchQueue(player1Id);
      await storage.removeFromMatchQueue(player2Id);

      res.json({
        success: true,
        roomCode: room.roomCode,
        message: "Game room created and players matched",
      });
    } catch (error) {
      console.error("Challenge error:", error);
      res.status(500).json({ error: "Failed to create challenge" });
    }
  });

  app.post("/api/match-queue/remove", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });
      
      await storage.removeFromMatchQueue(userId);
      console.log(`[MATCH QUEUE] Removed ${userId}`);
      res.json({ success: true });
    } catch (error) {
      console.error("Remove from queue error:", error);
      res.status(500).json({ error: "Failed to remove from queue" });
    }
  });

  // Debug endpoint to check current queue state
  app.get("/api/match-queue/debug", async (_req, res) => {
    try {
      const allUsers = await storage.getUsersInMatchQueue();
      console.log(`[MATCH QUEUE DEBUG] Current queue:`, allUsers);
      res.json({ 
        success: true, 
        totalPlayers: allUsers.length,
        players: allUsers 
      });
    } catch (error) {
      console.error("Debug queue error:", error);
      res.status(500).json({ error: "Failed to get queue debug info" });
    }
  });

  app.get("/api/game-room/:roomCode", async (req, res) => {
    try {
      const { roomCode } = req.params;
      const room = await storage.getGameRoom(roomCode);
      
      if (!room) return res.status(404).json({ error: "Room not found" });
      
      const player1 = await storage.getUser(room.player1Id || "");
      const player2 = await storage.getUser(room.player2Id || "");
      
      res.json({
        room,
        players: {
          player1: player1 ? { id: player1.id, name: player1.displayName || player1.username, marbles: player1.marbles } : null,
          player2: player2 ? { id: player2.id, name: player2.displayName || player2.username, marbles: player2.marbles } : null
        }
      });
    } catch (error) {
      console.error("Get room error:", error);
      res.status(500).json({ error: "Failed to get room" });
    }
  });

  // Provides short-lived TURN/STUN credentials for the in-match voice
  // chat feature (WebRTC), used as a fallback when two players can't
  // establish a direct connection (e.g. both on mobile data behind
  // carrier NAT). Never hardcode TURN credentials in client code — they
  // must be short-lived and fetched per-session like this, or anyone
  // could use the relay for unrelated traffic.
  app.get("/api/turn-credentials", async (req, res) => {
    try {
      const { getTurnCredentials } = await import('./twilioClient');
      const iceServers = await getTurnCredentials();
      res.json({ iceServers: iceServers || [] });
    } catch (error) {
      console.error("TURN credentials error:", error);
      res.json({ iceServers: [] });
    }
  });

  const httpServer = createServer(app);

  // Setup WebSocket server for real-time chat and game messages
  // Handle WebSocket upgrades on /ws path
  httpServer.on("upgrade", (request, socket, head) => {
    if (request.url === "/ws") {
      const wss = new WebSocketServer({ noServer: true });
      wss.handleUpgrade(request, socket, head, (ws) => {
        handleNewConnection(ws);
      });
    } else {
      socket.destroy();
    }
  });


  // ─── Auth: Mobile — Send Login/Register OTP via Twilio Verify ──────────────
  // Reuses the same Twilio Verify service already wired for admin login —
  // Twilio manages the OTP itself, we just trigger send/verify.
  app.post("/api/auth/mobile/send-otp", async (req, res) => {
    try {
      const { phone } = req.body;
      const phoneDigits = (phone || "").replace(/\D/g, "");
      if (!phoneDigits || phoneDigits.length < 10) {
        return res.status(400).json({ error: "Valid mobile number required" });
      }
      const { sendOTPViaTwilio } = await import('./twilioClient');
      const sent = await sendOTPViaTwilio(phoneDigits);
      if (!sent) return res.status(500).json({ error: "Failed to send OTP" });
      res.json({ success: true, message: "OTP sent to your mobile" });
    } catch (error) {
      console.error("Mobile send OTP error:", error);
      res.status(500).json({ error: "Failed to send OTP" });
    }
  });

  // ─── Auth: Mobile — Verify OTP and Login/Register ───────────────────────────
  app.post("/api/auth/mobile/verify-otp", async (req, res) => {
    try {
      const { phone, otp } = req.body;
      const phoneDigits = (phone || "").replace(/\D/g, "");
      if (!phoneDigits || !otp) {
        return res.status(400).json({ error: "Mobile number and OTP required" });
      }

      const { verifyOTPViaTwilio } = await import('./twilioClient');
      const isValid = await verifyOTPViaTwilio(phoneDigits, otp);
      if (!isValid) {
        return res.status(400).json({ error: "Invalid or expired OTP" });
      }

      const user = await storage.getUserByPhone(phoneDigits);
      if (user) {
        res.json({
          success: true,
          isNewUser: false,
          userId: user.id,
          displayName: user.displayName || user.username,
          message: "Login successful"
        });
      } else {
        // New user — do NOT create the DB record yet, same pattern as
        // email signup: account is only created once the profile step
        // (display name + DOB) is submitted.
        res.json({
          success: true,
          isNewUser: true,
          phone: phoneDigits,
          message: "OTP verified — please complete your profile"
        });
      }
    } catch (error) {
      console.error("Mobile verify OTP error:", error);
      res.status(500).json({ error: "Failed to verify OTP" });
    }
  });

  // ------------------------------------------------------------------
  // Play without an email: a player gets an account (id + display name) the moment they tap
  // "Play Now" and confirm they are 18+. Email + date of birth are asked later, only when they
  // want to claim a gift or redeem points (see /api/account/attach).
  // ------------------------------------------------------------------
  const anonRate = new Map<string, { n: number; t: number }>();
  app.post("/api/account/anon", async (req, res) => {
    try {
      const ip = String((req.headers["x-forwarded-for"] as string) || req.socket.remoteAddress || "x").split(",")[0].trim();
      const now = Date.now();
      const rec = anonRate.get(ip);
      if (rec && now - rec.t < 3600_000) {
        if (rec.n >= 15) return res.status(429).json({ error: "Too many new players from this network. Please try again later." });
        rec.n++;
      } else {
        anonRate.set(ip, { n: 1, t: now });
      }
      const userId = String(req.body?.userId || "");
      if (!/^player-\d{10,15}-[a-z0-9]{5,12}$/.test(userId)) return res.status(400).json({ error: "Invalid player id" });
      let user: any = await storage.getUser(userId);
      if (!user) user = await storage.createUser({ username: userId, password: "guest" } as any, undefined, userId);
      let name = String(user.displayName || "").trim();
      if (!name) {
        name = `Player${1000 + Math.floor(Math.random() * 9000)}`;
        await storage.updateUserProfile(userId, { displayName: name } as any);
      }
      res.json({ success: true, userId, displayName: name });
    } catch (error) {
      console.error("Anonymous account error:", error);
      res.status(500).json({ error: "Could not start the game. Please try again." });
    }
  });

  // Attach a verified email + date of birth (18+) to an existing (email-less) account.
  app.post("/api/account/attach", async (req, res) => {
    try {
      const { userId, email, otp, displayName, dateOfBirth, gender } = req.body || {};
      if (!userId || !email || !otp || !displayName || !dateOfBirth) {
        return res.status(400).json({ error: "Name, email, OTP and date of birth are required" });
      }
      const user: any = await storage.getUser(String(userId));
      if (!user) return res.status(404).json({ error: "Player not found" });
      const dob = new Date(dateOfBirth);
      if (isNaN(dob.getTime())) return res.status(400).json({ error: "Invalid date of birth" });
      const today = new Date();
      let age = today.getFullYear() - dob.getFullYear();
      const md = today.getMonth() - dob.getMonth();
      if (md < 0 || (md === 0 && today.getDate() < dob.getDate())) age--;
      if (age < 18) return res.status(403).json({ error: "You must be 18 or older to claim gifts or redeem points." });
      const emailKey = String(email).trim().toLowerCase();
      if (!verifyLoginOTP(emailKey, String(otp))) return res.status(400).json({ error: "Invalid or expired OTP" });
      const existing: any = await storage.getUserByEmail(emailKey);
      if (existing && existing.id !== userId) {
        // That email already has an account: move this device to it.
        return res.json({ success: true, existing: true, userId: existing.id, displayName: existing.displayName || existing.username });
      }
      const name = String(displayName).trim().slice(0, 40);
      await storage.updateUserProfile(String(userId), { email: emailKey, displayName: name, gender: gender || user.gender || "boy" } as any);
      await storage.updateUserOnboarding(String(userId), { displayName: name, dateOfBirth, isAgeVerified: true } as any);
      res.json({ success: true, existing: false, userId, displayName: name });
    } catch (error) {
      console.error("Attach account error:", error);
      res.status(500).json({ error: "Could not verify. Please try again." });
    }
  });

  // Complete signup for a brand-new player logging in via mobile number.
  // Mirrors /api/auth/complete-signup but keyed on phone instead of email.
  app.post("/api/auth/mobile/complete-signup", async (req, res) => {
    try {
      const { phone, displayName, gender, dateOfBirth } = req.body;
      const phoneDigits = (phone || "").replace(/\D/g, "");
      if (!phoneDigits) {
        return res.status(400).json({ error: "Mobile number required" });
      }
      if (!displayName || !displayName.trim()) {
        return res.status(400).json({ error: "Display name required" });
      }
      if (!dateOfBirth) {
        return res.status(400).json({ error: "Date of birth required" });
      }

      const MIN_AGE = 18;
      const birthDate = new Date(dateOfBirth);
      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const monthDiff = today.getMonth() - birthDate.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) age--;

      if (isNaN(age) || age < MIN_AGE) {
        return res.status(403).json({
          error: `Kanche King is only available to players aged ${MIN_AGE} and above. We're not able to create an account for you.`
        });
      }

      const existing = await storage.getUserByPhone(phoneDigits);
      if (existing) {
        return res.json({
          success: true,
          isNewUser: false,
          userId: existing.id,
          displayName: existing.displayName || existing.username,
          message: "Account already exists — logged in"
        });
      }

      const newUserId = `player-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const isAgeVerified = true; // guaranteed true here — under-18 already rejected above

      await storage.createUser(
        { username: newUserId, password: "guest" },
        undefined,
        newUserId
      );

      await storage.updateUserProfile(newUserId, {
        phone: phoneDigits,
        displayName: displayName.trim(),
        gender: gender || "boy",
      });

      if (dateOfBirth) {
        await storage.updateUserOnboarding(newUserId, {
          displayName: displayName.trim(),
          dateOfBirth,
          isAgeVerified,
        });
      }

      res.json({
        success: true,
        isNewUser: true,
        userId: newUserId,
        displayName: displayName.trim(),
        message: "Account created"
      });
    } catch (error) {
      console.error("Mobile complete signup error:", error);
      res.status(500).json({ error: "Failed to create account" });
    }
  });

  // ─── Auth: Send Login/Register OTP ──────────────────────────────────────────
  app.post("/api/auth/send-otp", async (req, res) => {
    try {
      const { email } = req.body;
      if (!email || !email.includes("@")) {
        return res.status(400).json({ error: "Valid email required" });
      }
      const otp = generateOTP();
      const sent = await sendLoginOTPEmail(email.toLowerCase().trim(), otp);
      if (!sent) return res.status(500).json({ error: "Failed to send OTP" });
      res.json({ success: true, message: "OTP sent to your email" });
    } catch (error) {
      console.error("Send OTP error:", error);
      res.status(500).json({ error: "Failed to send OTP" });
    }
  });

  // ─── Auth: Verify OTP and Login/Register ────────────────────────────────────
  app.post("/api/auth/verify-otp", async (req, res) => {
    try {
      const { email, otp, displayName, gender, dateOfBirth } = req.body;
      if (!email || !otp) {
        return res.status(400).json({ error: "Email and OTP required" });
      }

      const emailKey = email.toLowerCase().trim();
      const isValid = verifyLoginOTP(emailKey, otp);
      if (!isValid) {
        return res.status(400).json({ error: "Invalid or expired OTP" });
      }

      // Check if user already exists with this email
      let user = await storage.getUserByEmail(emailKey);

      if (user) {
        // Existing user - login
        res.json({
          success: true,
          isNewUser: false,
          userId: user.id,
          displayName: user.displayName || user.username,
          message: "Login successful"
        });
      } else {
        // New user - do NOT create the DB record yet. We only create the
        // account once the player has also provided their display name
        // (see /api/auth/complete-signup), so a nameless/incomplete account
        // can never exist in the database.
        res.json({
          success: true,
          isNewUser: true,
          email: emailKey,
          message: "OTP verified — please complete your profile"
        });
      }
    } catch (error) {
      console.error("Verify OTP error:", error);
      res.status(500).json({ error: "Failed to verify OTP" });
    }
  });

  // Complete signup for a brand-new player: creates the user record ONLY
  // once we have their email AND display name together, so there is never
  // a moment where an account exists without a name.
  app.post("/api/auth/complete-signup", async (req, res) => {
    try {
      const { email, displayName, gender, dateOfBirth, referralCode } = req.body;
      if (!email) {
        return res.status(400).json({ error: "Email required" });
      }
      if (!displayName || !displayName.trim()) {
        return res.status(400).json({ error: "Display name required" });
      }
      if (!dateOfBirth) {
        return res.status(400).json({ error: "Date of birth required" });
      }

      // Kanche King requires players to be 18+. We recalculate age here
      // from the date of birth ourselves rather than trusting a client-sent
      // "age" number, so this can't be bypassed by editing the request.
      const MIN_AGE = 18;
      const birthDate = new Date(dateOfBirth);
      const today = new Date();
      let age = today.getFullYear() - birthDate.getFullYear();
      const monthDiff = today.getMonth() - birthDate.getMonth();
      if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birthDate.getDate())) age--;

      if (isNaN(age) || age < MIN_AGE) {
        return res.status(403).json({
          error: `Kanche King is only available to players aged ${MIN_AGE} and above. We're not able to create an account for you.`
        });
      }

      const emailKey = email.toLowerCase().trim();

      // Safety check: if this email somehow already has an account
      // (e.g. duplicate/retry request), log them in instead of duplicating.
      const existing = await storage.getUserByEmail(emailKey);
      if (existing) {
        return res.json({
          success: true,
          isNewUser: false,
          userId: existing.id,
          displayName: existing.displayName || existing.username,
          message: "Account already exists — logged in"
        });
      }

      const newUserId = `player-${Date.now()}-${Math.random().toString(36).slice(2, 9)}`;
      const isAgeVerified = true; // guaranteed true here — we already rejected anyone under 18 above

      await storage.createUser(
        { username: newUserId, password: "guest" },
        undefined,
        newUserId
      );

      await storage.updateUserProfile(newUserId, {
        email: emailKey,
        displayName: displayName.trim(),
        gender: gender || "boy",
      });

      if (dateOfBirth) {
        await storage.updateUserOnboarding(newUserId, {
          displayName: displayName.trim(),
          dateOfBirth,
          isAgeVerified,
        });
      }

      // Invited through a friend's link? Remember who invited them. The
      // bonus itself is paid later, after their first game (see
      // rewardReferralIfDue). Never blocks or fails the signup.
      if (referralCode && typeof referralCode === "string") {
        try {
          const referrer = await storage.getUserByReferralCode(referralCode.trim());
          const sameInbox = referrer?.email && normalizeEmail(referrer.email) === normalizeEmail(emailKey);
          if (referrer && referrer.id !== newUserId && !sameInbox) {
            await storage.setReferredBy(newUserId, referrer.id);
          }
        } catch (refError) {
          console.error("[referral] could not attach referral:", refError);
        }
      }

      res.json({
        success: true,
        isNewUser: true,
        userId: newUserId,
        displayName: displayName.trim(),
        message: "Account created successfully"
      });
    } catch (error) {
      console.error("Complete signup error:", error);
      res.status(500).json({ error: "Failed to complete signup" });
    }
  });

  // Spin Wheel: check (without consuming) whether a spin is currently available
  app.get("/api/spin/available/:userId", async (req, res) => {
    try {
      const user = await storage.getUser(req.params.userId);
      if (!user) return res.status(404).json({ error: "User not found" });
      res.json({ success: true, available: !!(user as any).hasSpinAvailable });
    } catch (error) {
      res.status(500).json({ error: "Failed to check spin availability" });
    }
  });

  // Spin Wheel: record a won prize as PENDING (not yet credited)
  app.post("/api/spin/win", async (req, res) => {
    try {
      const { userId, prizeName, prizeType, prizeValue } = req.body;
      if (!userId || !prizeName || !prizeType || prizeValue === undefined) {
        return res.status(400).json({ error: "Missing fields" });
      }

      // Server-side gate — a spin is only allowed once per genuine
      // "fully defeated an opponent" event (set by /api/ai-opponent/level-up
      // or a Challenge Friend / Random Player win in /api/game-points).
      // This atomically checks-and-clears the flag, so refreshing the
      // wheel screen or replaying this call can't award repeat spins.
      const canSpin = await storage.consumeSpinAvailable(userId);
      if (!canSpin) {
        return res.status(403).json({ error: "No spin available — fully defeat an opponent (AI or player) to earn a spin." });
      }

      if (prizeType !== "marbles" && prizeType !== "points") {
        // "Better luck next time" or any non-creditable prize — nothing to store
        return res.json({ success: true, reward: null });
      }
      const reward = await storage.createSpinReward(userId, prizeName, prizeType, prizeValue);
      res.json({ success: true, reward });
    } catch (error) {
      console.error("Spin win error:", error);
      res.status(500).json({ error: "Failed to record spin win" });
    }
  });

  // Spin Wheel: get all unclaimed rewards for a player
  app.get("/api/spin/pending/:userId", async (req, res) => {
    try {
      const rewards = await storage.getPendingSpinRewards(req.params.userId);
      res.json({ success: true, rewards });
    } catch (error) {
      console.error("Get pending spin rewards error:", error);
      res.status(500).json({ error: "Failed to fetch pending rewards" });
    }
  });

  // Spin Wheel: claim a pending reward — actually credits marbles/points now
  app.post("/api/spin/claim/:rewardId", async (req, res) => {
    try {
      const { userId } = req.body;
      if (!userId) return res.status(400).json({ error: "userId required" });

      const result = await storage.claimSpinReward(req.params.rewardId, userId);
      if (!result) {
        return res.status(400).json({ error: "Reward not found, already claimed, or does not belong to you" });
      }
      res.json({ success: true, reward: result.reward, user: result.user });
    } catch (error) {
      console.error("Claim spin reward error:", error);
      res.status(500).json({ error: "Failed to claim reward" });
    }
  });

  // --- Blog ---
  async function isAdminUser(userId?: string): Promise<boolean> {
    if (!userId) return false;
    const user = await storage.getUser(userId);
    return !!user?.isAdmin;
  }

  app.get("/api/blog", async (req, res) => {
    try {
      const lang = (req.query.lang as string) === "hi" ? "hi" : "en";
      const posts = await storage.getPublishedBlogPosts();
      const summaries = posts.map(p => {
        const hasHindi = !!(p.titleHi && p.bodyHi);
        const useHindi = lang === "hi" && hasHindi;
        return {
          id: p.id,
          category: p.category,
          coverColor: p.coverColor,
          readTimeMinutes: p.readTimeMinutes,
          publishedAt: p.createdAt,
          title: useHindi ? p.titleHi : p.titleEn,
          excerpt: useHindi ? p.excerptHi : p.excerptEn,
          isTranslated: lang === "en" ? true : hasHindi,
          likesCount: p.likesCount || 0,
          dislikesCount: p.dislikesCount || 0,
        };
      });
      res.json({ success: true, posts: summaries });
    } catch (error) {
      console.error("Blog list error:", error);
      res.status(500).json({ error: "Failed to fetch stories" });
    }
  });

  app.get("/api/blog/:id", async (req, res) => {
    try {
      const lang = (req.query.lang as string) === "hi" ? "hi" : "en";
      const viewerId = req.query.userId as string | undefined;
      const p = await storage.getBlogPost(req.params.id);
      if (!p || !p.isPublished) return res.status(404).json({ error: "Story not found" });

      const hasHindi = !!(p.titleHi && p.bodyHi);
      const useHindi = lang === "hi" && hasHindi;

      let userReaction: string | null = null;
      if (viewerId) {
        const existing = await storage.getUserBlogReaction(p.id, viewerId);
        userReaction = existing?.reaction || null;
      }

      res.json({
        success: true,
        post: {
          id: p.id,
          category: p.category,
          coverColor: p.coverColor,
          readTimeMinutes: p.readTimeMinutes,
          publishedAt: p.createdAt,
          title: useHindi ? p.titleHi : p.titleEn,
          body: useHindi ? p.bodyHi : p.bodyEn,
          isTranslated: lang === "en" ? true : hasHindi,
          likesCount: p.likesCount || 0,
          dislikesCount: p.dislikesCount || 0,
          userReaction,
        },
      });
    } catch (error) {
      console.error("Blog detail error:", error);
      res.status(500).json({ error: "Failed to fetch story" });
    }
  });

  app.post("/api/blog/:id/react", async (req, res) => {
    try {
      const { userId, reaction } = req.body;
      if (!userId || (reaction !== "like" && reaction !== "dislike")) {
        return res.status(400).json({ error: "Invalid request" });
      }
      const updated = await storage.setBlogReaction(req.params.id, userId, reaction);
      if (!updated) return res.status(404).json({ error: "Story not found" });

      const current = await storage.getUserBlogReaction(req.params.id, userId);
      res.json({
        success: true,
        likesCount: updated.likesCount,
        dislikesCount: updated.dislikesCount,
        userReaction: current?.reaction || null,
      });
    } catch (error) {
      console.error("Blog reaction error:", error);
      res.status(500).json({ error: "Failed to update reaction" });
    }
  });

  app.get("/api/admin/blog", async (req, res) => {
    try {
      const posts = await storage.getAllBlogPostsAdmin();
      const formatted = posts.map(p => ({
        id: p.id,
        category: p.category,
        coverColor: p.coverColor,
        readTimeMinutes: p.readTimeMinutes,
        submittedByName: p.submittedByName || "",
        submittedByEmail: p.submittedByEmail || "",
        likesCount: p.likesCount || 0,
        dislikesCount: p.dislikesCount || 0,
        languages: [
          ...(p.titleEn ? ["en"] : []),
          ...(p.titleHi ? ["hi"] : []),
        ],
        content: {
          en: { title: p.titleEn || "", excerpt: p.excerptEn || "", body: p.bodyEn || "" },
          ...(p.titleHi ? { hi: { title: p.titleHi, excerpt: p.excerptHi || "", body: p.bodyHi || "" } } : {}),
        },
      }));
      res.json({ success: true, posts: formatted });
    } catch (error) {
      console.error("Admin blog list error:", error);
      res.status(500).json({ error: "Failed to fetch stories" });
    }
  });

  app.post("/api/admin/blog", async (req, res) => {
    try {
      const { adminId, category, coverColor, readTimeMinutes, content, submittedByName, submittedByEmail } = req.body;
      if (!(await isAdminUser(adminId))) return res.status(403).json({ error: "Admin access required" });
      if (!content?.en?.title || !content?.en?.body) {
        return res.status(400).json({ error: "English title and story are required" });
      }

      const post = await storage.createBlogPost({
        category: category || "Childhood Stories",
        coverColor: coverColor || "#00D9FF",
        readTimeMinutes: readTimeMinutes || 6,
        titleEn: content.en.title,
        excerptEn: content.en.excerpt || "",
        bodyEn: content.en.body,
        titleHi: content.hi?.title || null,
        excerptHi: content.hi?.excerpt || null,
        bodyHi: content.hi?.body || null,
        submittedByName: submittedByName || null,
        submittedByEmail: submittedByEmail || null,
        isPublished: true,
      });
      res.json({ success: true, post });
    } catch (error) {
      console.error("Create blog post error:", error);
      res.status(500).json({ error: "Failed to publish story" });
    }
  });

  app.put("/api/admin/blog/:id", async (req, res) => {
    try {
      const { adminId, category, coverColor, readTimeMinutes, content, submittedByName, submittedByEmail } = req.body;
      if (!(await isAdminUser(adminId))) return res.status(403).json({ error: "Admin access required" });

      const post = await storage.updateBlogPost(req.params.id, {
        category,
        coverColor,
        readTimeMinutes,
        titleEn: content?.en?.title,
        excerptEn: content?.en?.excerpt,
        bodyEn: content?.en?.body,
        titleHi: content?.hi?.title || null,
        excerptHi: content?.hi?.excerpt || null,
        bodyHi: content?.hi?.body || null,
        submittedByName: submittedByName || null,
        submittedByEmail: submittedByEmail || null,
      });
      if (!post) return res.status(404).json({ error: "Story not found" });
      res.json({ success: true, post });
    } catch (error) {
      console.error("Update blog post error:", error);
      res.status(500).json({ error: "Failed to update story" });
    }
  });

  app.delete("/api/admin/blog/:id", async (req, res) => {
    try {
      const { adminId } = req.body;
      if (!(await isAdminUser(adminId))) return res.status(403).json({ error: "Admin access required" });

      await storage.deleteBlogPost(req.params.id);
      res.json({ success: true });
    } catch (error) {
      console.error("Delete blog post error:", error);
      res.status(500).json({ error: "Failed to delete story" });
    }
  });

  // --- Brand Vouchers: player-facing endpoints ---
  // Player taps "Redeem" in Shop > Redeem Voucher — this is what actually
  // starts the 7-day countdown and reveals the code/link. Idempotent: if
  // it's already active, just return it as-is (e.g. reopening later).
  app.post("/api/vouchers/claim/:claimId", async (req, res) => {
    try {
      const { userId } = req.body;
      const claim = await storage.getVoucherClaim(req.params.claimId);
      if (!claim || claim.userId !== userId) {
        return res.status(404).json({ error: "Voucher claim not found" });
      }
      if (claim.status === "active") {
        return res.json({ success: true, claim }); // already redeemed — idempotent
      }

      const expiresAt = new Date(Date.now() + (claim.claimWindowSeconds || 604800) * 1000);
      const updated = await storage.activateVoucherClaim(claim.id, expiresAt);

      const user = await storage.getUser(userId);
      if (user?.email && updated) {
        sendVoucherEmail(user.email, updated.brandName, updated.discountLabel, updated.trackedLink, updated.claimWindowSeconds).catch(() => {});
      }

      res.json({ success: true, claim: updated });
    } catch (error) {
      console.error("Voucher claim error:", error);
      res.status(500).json({ error: "Failed to redeem voucher" });
    }
  });

  // Player's voucher list for Shop > Redeem Voucher. Any "active" voucher
  // whose 7-day window has passed is deleted first, so it simply
  // disappears from the list rather than lingering as "expired".
  app.get("/api/vouchers/my/:userId", async (req, res) => {
    try {
      await storage.deleteExpiredVoucherClaims(req.params.userId);
      const claims = await storage.getUserVoucherClaims(req.params.userId);
      res.json({ success: true, claims });
    } catch (error) {
      console.error("Get my vouchers error:", error);
      res.status(500).json({ error: "Failed to fetch your vouchers" });
    }
  });

  return httpServer;
}
