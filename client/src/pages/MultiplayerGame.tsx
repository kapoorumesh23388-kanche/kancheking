import { useState, useEffect, useRef, useCallback } from "react";
import { useParams, useLocation } from "wouter";
import { Card, CardContent } from "@/components/ui/card";
import { Avatar, AvatarImage, AvatarFallback } from "@/components/ui/avatar";
import PlayerBox from "@/components/PlayerBox";
import GuessingPanel from "@/components/GuessingPanel";
import ResultDisplay from "@/components/ResultDisplay";
import MarbleSelector from "@/components/MarbleSelector";
import GameChat from "@/components/GameChat";
import { SpinWheel } from "@/components/SpinWheel";
import { Button } from "@/components/ui/button";
import { MessageCircle, Volume2, VolumeX, ArrowLeft, RotateCcw, Home, Mic, MicOff } from "lucide-react";
import { announceResult, type GameLanguage } from "@/lib/voiceAnnouncer";
import { useVoiceChat } from "@/hooks/useVoiceChat";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { 
  addMarbles, 
  loseMarbles, 
  getTotalMarbles, 
  initializeMarbles,
  recordGameResult,
  setCachedTotals,
  syncWalletFromServer,
} from "@/lib/marbleStorage";
import { apiRequest } from "@/lib/queryClient";
import { useToast } from "@/hooks/use-toast";
import MarbleBattleBottles from "@/components/MarbleBattleBottles";
import { maybeShowInterstitial, showInterstitialAfterWin, showRewardedAd, isAdMobAvailable } from "@/lib/admob";
import {
  initializeDailyRewards,
  updatePlaytime,
  checkAndClaimPlaytimeRewards,
  recordGameRoundActivity,
} from "@/lib/rewardsStorage";

interface ChatMessage {
  id: string;
  sender: string;
  senderName: string;
  type: "text" | "voice";
  content: string;
  timestamp: Date;
  audioUrl?: string;
}

interface PlayerInfo {
  id: string;
  name: string;
  marbles: number;
  profileImage?: string;
  isCreator?: boolean;
}

type GamePhase = "waiting" | "selecting" | "guessing" | "revealing" | "result";

export default function MultiplayerGame() {
  const { roomCode } = useParams<{ roomCode: string }>();
  const [, setLocation] = useLocation();
  const { toast } = useToast();

  // Same playtime-reward system as the AI game — points only accrue
  // while real rounds are actually completing (see recordGameRoundActivity
  // calls below), not just from having this page open.
  useEffect(() => {
    initializeDailyRewards();
    const interval = setInterval(() => {
      updatePlaytime();
      const playtimeReward = checkAndClaimPlaytimeRewards();
      if (playtimeReward.claimed) {
        toast({
          title: "Playtime Reward!",
          description: `+${playtimeReward.points} points for active gameplay!`,
        });
      }
    }, 60000);
    return () => clearInterval(interval);
  }, [toast]);
  
  const playerId = localStorage.getItem("playerId") || `player_${Date.now()}`;
  const playerName = localStorage.getItem("playerDisplayName") || `Player_${playerId.slice(-6)}`;
  const profileImage = localStorage.getItem("playerProfileImageUpdate") || "";
  
  // Tournament matches are played with the 250-marble entry fee as the
  // stake — NOT the player's live wallet balance (which is already near
  // zero right after that fee was deducted at entry). Using the wallet
  // balance here was causing tournament matches to end instantly, since
  // both players effectively started with ~0 marbles to play with.
  const isTournamentRoom = roomCode?.startsWith("TOUR_");
  const TOURNAMENT_STAKE = 250;

  const [phase, setPhase] = useState<GamePhase>("waiting");
  const [myMarbles, setMyMarbles] = useState(() => {
    if (isTournamentRoom) return TOURNAMENT_STAKE;
    initializeMarbles();
    return getTotalMarbles();
  });

  useEffect(() => {
    if (isTournamentRoom) return; // stake is fixed, never synced from wallet
    const uid = localStorage.getItem("userId");
    if (uid) {
      syncWalletFromServer(uid).then((wallet) => {
        if (wallet) setMyMarbles(wallet.marbles);
      });
    }
  }, []);

  const [opponentMarbles, setOpponentMarbles] = useState(150);
  const [opponentName, setOpponentName] = useState("Waiting...");
  const [opponentImage, setOpponentImage] = useState<string | null>(null);
  const [isHider, setIsHider] = useState(true);
  const [selectedMarbleIds, setSelectedMarbleIds] = useState<number[]>([]);
  const [isChatOpen, setIsChatOpen] = useState(false);
  const [isMusicEnabled, setIsMusicEnabled] = useState(true);
  const [gameResult, setGameResult] = useState<{
    won: boolean;
    change: number;
    details: string;
    pointsEarned: number;
  } | null>(null);
  const [opponentConnected, setOpponentConnected] = useState(false);
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [opponentHiddenCount, setOpponentHiddenCount] = useState(0);
  const [lastBet, setLastBet] = useState(10);
  const [opponentBet, setOpponentBet] = useState<{ bet: number; guess: string } | null>(null);
  // Increments every new round — used as a React `key` on GuessingPanel so
  // its bet input always resets to the default instead of carrying over
  // whatever amount was typed in a previous round.
  const [roundNumber, setRoundNumber] = useState(0);
  const [roundPoints, setRoundPoints] = useState(0);
  const [countdown, setCountdown] = useState<number | null>(null);
  
  const wsRef = useRef<WebSocket | null>(null);
  const countdownRef = useRef<NodeJS.Timeout | null>(null);
  const nextHiderRef = useRef<string | null>(null);
  const fallbackTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  // Guards against the server double-broadcasting the same round_result
  // event (seen in server logs as two identical consecutive [BROADCAST]
  // lines) — without this, a duplicate message re-runs the marble/points
  // update and re-grants a spin-wheel try for a single real win.
  const lastRoundResultAtRef = useRef<number>(0);
  const [showCelebration, setShowCelebration] = useState(false);
  const [showSpinWheel, setShowSpinWheel] = useState(false);
  // "You lost" screen (Android app only): offers an OPTIONAL rewarded ad for +25 marbles.
  const [showLossDialog, setShowLossDialog] = useState(false);
  const [lossBusy, setLossBusy] = useState(false);
  const sawResultRef = useRef(false);

  // Drives the marble bottle transfer animation — a new triggerKey (via
  // Date.now()) plays it once per round result; transferAnim is cleared
  // by the component's onComplete callback once the animation finishes.
  const [transferAnim, setTransferAnim] = useState<{ triggerKey: number; won: boolean; amount: number } | null>(null);

  // Tracks the opponent's playerId (not just name/marbles) purely so the
  // voice chat hook can deterministically decide which side creates the
  // WebRTC offer (caller) vs waits for one (callee).
  const opponentIdRef = useRef<string | null>(null);
  const [opponentIdForVoice, setOpponentIdForVoice] = useState<string | null>(null);

  const sendVoiceSignal = useCallback((message: any) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({ ...message, roomCode, playerId }));
    }
  }, [roomCode, playerId]);

  const {
    isMuted: isMicMuted,
    toggleMute: toggleMic,
    handleSignalMessage: handleVoiceSignal,
    remoteAudioRef,
    callStatus: voiceCallStatus,
  } = useVoiceChat({
    enabled: opponentConnected,
    playerId,
    opponentId: opponentIdForVoice,
    sendSignal: sendVoiceSignal,
  });

  // Auto-duck the background music while the voice call is actually
  // connected, so it doesn't drown out the opponent's voice. Restores
  // it automatically once the call disconnects/fails, respecting
  // whatever the user's own music on/off toggle was set to.
  useEffect(() => {
    if (!audioRef.current) return;
    if (voiceCallStatus === "connected") {
      audioRef.current.pause();
    } else if (isMusicEnabled) {
      audioRef.current.play().catch(err => console.log("Audio resume error:", err));
    }
  }, [voiceCallStatus, isMusicEnabled]);

  // Initialize background music
  useEffect(() => {
    const audio = new Audio();
    audio.loop = true;
    audio.volume = 0.3;
    audio.src = "https://www.soundhelix.com/examples/mp3/SoundHelix-Song-1.mp3";
    audioRef.current = audio;
    
    if (isMusicEnabled) {
      audio.play().catch(err => console.log("Audio autoplay prevented:", err));
    }

    return () => {
      audio.pause();
      audio.currentTime = 0;
    };
  }, []);

  // Toggle music
  useEffect(() => {
    if (audioRef.current) {
      if (isMusicEnabled) {
        audioRef.current.play().catch(err => console.log("Audio play error:", err));
      } else {
        audioRef.current.pause();
      }
    }
  }, [isMusicEnabled]);

  // The player ran out of marbles after really playing: show the comeback offer (never a forced ad).
  useEffect(() => {
    if (gameResult) sawResultRef.current = true;
  }, [gameResult]);
  useEffect(() => {
    if (
      myMarbles <= 0 && sawResultRef.current && opponentConnected && !showCelebration &&
      !showLossDialog && !roomCode?.startsWith("TOUR_") && isAdMobAvailable()
    ) {
      setShowLossDialog(true);
    }
  }, [myMarbles, opponentConnected, showCelebration, showLossDialog, roomCode]);

  const watchComebackAd = async () => {
    setLossBusy(true);
    try {
      const result = await showRewardedAd();
      if (result === "unavailable") {
        toast({ title: "No ad available right now", description: "Please try again in a little while." });
        return;
      }
      if (result !== "rewarded") {
        toast({ title: "Ad closed early", description: "Watch the full ad to get the marbles.", variant: "destructive" });
        return;
      }
      const uid = localStorage.getItem("userId") || playerId;
      const res = await fetch("/api/ads/comeback", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ userId: uid }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not add the marbles");
      setMyMarbles(data.marbles);
      setShowLossDialog(false);
      toast({ title: `+${data.marblesAwarded} marbles`, description: "Good luck on the comeback!" });
    } catch (e: any) {
      toast({ title: "Error", description: e?.message || "Could not add the marbles", variant: "destructive" });
    } finally {
      setLossBusy(false);
    }
  };

  // Show celebration when opponent loses all marbles
  useEffect(() => {
    if (opponentMarbles <= 0 && opponentConnected && !showCelebration) {
      setShowCelebration(true);

      // A COMPLETE game was just won (opponent has no marbles left). This is
      // what the Monthly Winners contest counts; games left halfway never get here.
      if (!roomCode?.startsWith("TOUR_")) {
        const uid = localStorage.getItem("userId") || playerId;
        fetch("/api/game-complete", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            userId: uid,
            mode: window.location.pathname.includes("random") ? "random" : "friend",
            roomCode,
            opponentId: opponentIdRef.current,
          }),
        }).catch(() => {});
      }

      // If this room is a tournament bracket match (roomCode format
      // "TOUR_<tournamentId>_R<round>_M<matchNum>"), this is the exact
      // moment the match is actually decided — record it so the bracket
      // advances to the next round. Without this call, the tournament
      // would never progress past this match.
      if (roomCode?.startsWith("TOUR_")) {
        // This call is what actually advances the tournament bracket —
        // if it silently fails just once (e.g. the free-tier server was
        // spun down and the first request times out), the tournament
        // gets permanently stuck with no visible error to the player.
        // Retry a few times with backoff before giving up.
        const settleTournamentResult = async (attempt = 1): Promise<void> => {
          try {
            await apiRequest("POST", `/api/tournament/match/by-room/${roomCode}/result`, {
              winnerId: playerId,
              winnerName: playerName,
              player1Score: myMarbles,
              player2Score: opponentMarbles,
            });
          } catch (err) {
            if (attempt < 4) {
              console.error(`Tournament settlement attempt ${attempt} failed, retrying...`, err);
              setTimeout(() => settleTournamentResult(attempt + 1), attempt * 2000);
            } else {
              console.error("Tournament settlement failed after 4 attempts:", err);
            }
          }
        };
        settleTournamentResult();
      }
    }
  }, [opponentMarbles, opponentConnected, showCelebration]);

  // Connect to WebSocket with auto-reconnection
  useEffect(() => {
    if (!roomCode) return;
    
    let reconnectAttempts = 0;
    const MAX_RECONNECT_ATTEMPTS = 8;
    const RECONNECT_DELAY = 1000;
    let reconnectTimeout: NodeJS.Timeout | null = null;
    let isUnmounting = false;
    
    const connect = () => {
      if (isUnmounting) return;
      
      const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
      const wsUrl = `${protocol}//${window.location.host}/ws`;
      
      try {
        const ws = new WebSocket(wsUrl);
        wsRef.current = ws;
        
        ws.onopen = () => {
          console.log("Game WebSocket connected");
          reconnectAttempts = 0; // Reset on successful connection
          // Join the room with full player info
          ws.send(JSON.stringify({
            type: "join",
            roomCode,
            playerId,
            data: {
              playerName,
              marbles: myMarbles,
              profileImage,
            }
          }));
        };
        
        ws.onmessage = (event) => {
          try {
            const message = JSON.parse(event.data);
            console.log("Game received:", message);
            handleGameMessage(message);
          } catch (e) {
            console.error("Parse error:", e);
          }
        };
        
        ws.onclose = () => {
          console.log("Game WebSocket disconnected");
          // Auto-reconnect if not intentionally closing
          if (!isUnmounting && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
            reconnectAttempts++;
            console.log(`Reconnecting in ${RECONNECT_DELAY}ms (attempt ${reconnectAttempts}/${MAX_RECONNECT_ATTEMPTS})`);
            reconnectTimeout = setTimeout(connect, RECONNECT_DELAY);
          }
        };
        
        ws.onerror = (err) => {
          console.error("Game WebSocket error:", err);
        };
      } catch (error) {
        console.error("Failed to connect:", error);
        // Retry connection
        if (!isUnmounting && reconnectAttempts < MAX_RECONNECT_ATTEMPTS) {
          reconnectAttempts++;
          reconnectTimeout = setTimeout(connect, RECONNECT_DELAY);
        }
      }
    };
    
    connect();
    
    return () => {
      isUnmounting = true;
      if (reconnectTimeout) {
        clearTimeout(reconnectTimeout);
      }
      if (wsRef.current) {
        wsRef.current.close();
        wsRef.current = null;
      }
    };
  }, [roomCode]);

  // PERIODIC SYNC: Request game state every 4 seconds to recover from missed messages
  useEffect(() => {
    if (!roomCode || !opponentConnected) return;
    
    const syncInterval = setInterval(() => {
      if (wsRef.current?.readyState === WebSocket.OPEN) {
        wsRef.current.send(JSON.stringify({
          type: "request_sync",
          roomCode,
          playerId,
          data: {}
        }));
        console.log("[SYNC] Requested game state sync");
      }
    }, 4000);
    
    return () => clearInterval(syncInterval);
  }, [roomCode, playerId, opponentConnected]);

  const handleGameMessage = useCallback((message: any) => {
    switch (message.type) {
      case "player_joined":
        if (message.data.allPlayers) {
          // Find opponent from all players
          const opponent = message.data.allPlayers.find((p: PlayerInfo) => p.id !== playerId);
          if (opponent) {
            setOpponentName(opponent.name);
            setOpponentMarbles(opponent.marbles);
            setOpponentImage(opponent.profileImage || null);
            setOpponentConnected(true);
            opponentIdRef.current = opponent.id;
            setOpponentIdForVoice(opponent.id);
          }
        } else if (message.playerId !== playerId) {
          setOpponentName(message.data.playerName);
          setOpponentMarbles(message.data.marbles);
          setOpponentImage(message.data.profileImage || null);
          setOpponentConnected(true);
          opponentIdRef.current = message.playerId;
          setOpponentIdForVoice(message.playerId);
        }
        
        if (message.data.playerCount >= 2) {
          setPhase("selecting");
        }
        break;
        
      case "game_start":
        setPhase("selecting");
        setIsHider(message.data.currentHider === playerId);
        
        // Set opponent info from players array
        const opponentInfo = message.data.players.find((p: PlayerInfo) => p.id !== playerId);
        if (opponentInfo) {
          setOpponentName(opponentInfo.name);
          setOpponentMarbles(opponentInfo.marbles);
          setOpponentImage(opponentInfo.profileImage || null);
          setOpponentConnected(true);
          opponentIdRef.current = opponentInfo.id;
          setOpponentIdForVoice(opponentInfo.id);
        }
        break;
        
      case "room_ready":
        setPhase("selecting");
        const opponent = message.data.players.find((p: PlayerInfo) => p.id !== playerId);
        if (opponent) {
          setOpponentName(opponent.name);
          setOpponentMarbles(opponent.marbles);
          setOpponentImage(opponent.profileImage || null);
          setOpponentConnected(true);
          opponentIdRef.current = opponent.id;
          setOpponentIdForVoice(opponent.id);
        }
        break;

      case "voice_offer":
      case "voice_answer":
      case "voice_ice_candidate":
        handleVoiceSignal(message);
        break;
        
      case "game_state_update":
        if (message.data.phase === "guessing" && message.data.hiddenBy !== playerId) {
          // Opponent hid marbles, now I need to guess
          setPhase("guessing");
          setIsHider(false);
        }
        break;
        
      case "round_result":
        // A duplicate broadcast of the same round_result arriving within
        // 1.5s is discarded here — processing it a second time would
        // double-apply the marble/points change and re-grant a second
        // spin-wheel try for what is really a single win.
        const now = Date.now();
        if (now - lastRoundResultAtRef.current < 1500) {
          console.warn("[ROUND_RESULT] Duplicate/near-duplicate message ignored (arrived", now - lastRoundResultAtRef.current, "ms after the last one)");
          break;
        }
        lastRoundResultAtRef.current = now;

        const iAmGuesser = message.data.guesser.id === playerId;
        const won = iAmGuesser ? message.data.won : !message.data.won;
        const change = message.data.bet;
        
        console.log(`[ROUND_RESULT] I am ${iAmGuesser ? 'guesser' : 'hider'}, won: ${won}`);

        // Play the bottle-to-bottle marble transfer animation for this round.
        setTransferAnim({ triggerKey: Date.now(), won, amount: change });
        
        // Optimistic local update — will be overwritten by server's
        // confirmed balance once the /api/game-points response arrives.
        if (won) {
          setMyMarbles(prev => prev + change);
          setOpponentMarbles(iAmGuesser ? message.data.hider.marbles : message.data.guesser.marbles);
        } else {
          setMyMarbles(prev => Math.max(0, prev - change));
          setOpponentMarbles(iAmGuesser ? message.data.hider.marbles : message.data.guesser.marbles);
        }
        
        // Record game result for stats (local streak/daily tracking only)
        recordGameResult(won);
        // A real round just completed between both players — counts as
        // genuine gameplay for playtime-reward purposes
        recordGameRoundActivity();
        
        // +5 points on win, -5 points on lose
        const pointChange = won ? 5 : -5;
        setRoundPoints(prev => prev + pointChange);
        
        // Tournament matches settle exclusively through the dedicated
        // /api/tournament/match/by-room/.../result call (fired when the
        // match actually ends, below) — the normal per-round game-points
        // call is skipped here entirely for tournament rooms. Otherwise
        // it would (a) overwrite the fixed 250-marble tournament stake
        // with the player's real (already-near-zero, post-entry-fee)
        // wallet balance, and (b) touch the real wallet/voucher system
        // with numbers that don't belong to the tournament's own economy.
        if (!isTournamentRoom) {
          // Send points AND marbles change to server — this is the ONLY
          // place that actually changes the database balance now, so
          // Home/Profile/GameHeader always show the same, correct number.
          const userId = localStorage.getItem("userId") || playerId;
          const gameMode = window.location.pathname.includes("random") ? "random" : "friend";
          apiRequest("POST", "/api/game-points", {
            userId,
            points: pointChange,
            gameType: gameMode,
            opponent: opponentName,
            won,
            opponentType: "player", // PvP match
            marblesDelta: won ? change : -change,
          })
            .then((res: any) => res.json?.() ?? res)
            .then((data: any) => {
              if (typeof data.marbles === "number") {
                setMyMarbles(data.marbles);
                setCachedTotals(data.marbles, data.points);
              }
              if (data.voucherClaim) {
                toast({
                  title: "🎁 You won a voucher!",
                  description: `${data.voucherClaim.brandName} — check Shop > Redeem Voucher to claim it.`,
                });
              }
            })
            .catch((err: any) => console.error("Failed to record game points:", err));
        }
        
        // Different messages for hider vs guesser
        let resultDetails = "";
        if (iAmGuesser) {
          resultDetails = won 
            ? `You guessed correctly! Hidden: ${message.data.hiddenCount}` 
            : `Wrong guess! Hidden: ${message.data.hiddenCount}`;
        } else {
          resultDetails = won 
            ? `Opponent guessed wrong! You kept ${change} marbles!` 
            : `Opponent guessed correctly! Hidden: ${message.data.hiddenCount}`;
        }
        
        setGameResult({
          won,
          change,
          details: resultDetails,
          pointsEarned: pointChange,
        });
        setPhase("result");

        // Voice announcement in player's language
        setTimeout(() => {
          const lang = (localStorage.getItem("gameLanguage") as GameLanguage) || "hi";
          const isOdd = message.data.hiddenCount % 2 !== 0;
          announceResult(isOdd, won, lang);
        }, 600);
        
        toast({
          title: won ? "+5 Points!" : "-5 Points",
          description: won ? "You won this round!" : "Better luck next round!",
          variant: won ? "default" : "destructive",
        });
        
        // Store nextHider for auto-restart mechanism
        nextHiderRef.current = message.data.nextHider;
        console.log(`[ROUND_RESULT] Next hider will be: ${message.data.nextHider}`);
        
        // Clear any existing timeouts/intervals
        if (countdownRef.current) {
          clearInterval(countdownRef.current);
          countdownRef.current = null;
        }
        if (fallbackTimeoutRef.current) {
          clearTimeout(fallbackTimeoutRef.current);
          fallbackTimeoutRef.current = null;
        }
        
        // Start countdown for visual feedback (3 seconds)
        setCountdown(3);
        countdownRef.current = setInterval(() => {
          setCountdown(prev => {
            if (prev === null || prev <= 1) {
              if (countdownRef.current) {
                clearInterval(countdownRef.current);
                countdownRef.current = null;
              }
              return null;
            }
            return prev - 1;
          });
        }, 1000);
        
        // CLIENT-SIDE AUTO-RESTART (SAFETY NET ONLY): the server broadcasts
        // its own "new_round" ~3s after a result and that's the primary,
        // authoritative transition (see "new_round" case below, which
        // cancels this timeout the moment it arrives). This timer used to
        // fire at 3.5s — racing the server's 3s broadcast by a margin too
        // thin on a slow connection — which could leave the room's
        // game_state.currentHider a round ahead of what the client
        // rendered, and the next game_action would then hit a room whose
        // server-side phase didn't match. Firing later (6.5s) means this
        // only ever kicks in when the server's message genuinely never
        // arrived.
        fallbackTimeoutRef.current = setTimeout(() => {
          const nextHider = nextHiderRef.current;
          console.log(`[AUTO-RESTART CLIENT] Starting new round, nextHider: ${nextHider}, playerId: ${playerId}`);
          
          if (nextHider) {
            // Clear state and start new round
            if (countdownRef.current) {
              clearInterval(countdownRef.current);
              countdownRef.current = null;
            }
            setCountdown(null);
            setPhase("selecting");
            setIsHider(nextHider === playerId);
            setSelectedMarbleIds([]);
            setGameResult(null);
            setOpponentBet(null); // Clear opponent bet for new round
            setRoundNumber(n => n + 1); // Force GuessingPanel to reset its bet input
            nextHiderRef.current = null;
            console.log(`[AUTO-RESTART CLIENT] Transitioned to selecting phase, isHider: ${nextHider === playerId}`);
          } else {
            console.log(`[AUTO-RESTART CLIENT] No nextHider found, staying in result phase`);
          }
        }, 6500); // safety net only — server's new_round normally arrives ~3s in
        break;
        
      case "new_round":
        console.log(`[NEW_ROUND] Starting new round, hider: ${message.data.currentHider}, I am: ${playerId}`);
        // Clear countdown if still running
        if (countdownRef.current) {
          clearInterval(countdownRef.current);
          countdownRef.current = null;
        }
        // Clear fallback timeout since we received the new_round
        if (fallbackTimeoutRef.current) {
          clearTimeout(fallbackTimeoutRef.current);
          fallbackTimeoutRef.current = null;
        }
        nextHiderRef.current = null; // Clear since we're starting new round
        setCountdown(null);
        setPhase("selecting");
        setIsHider(message.data.currentHider === playerId);
        setSelectedMarbleIds([]);
        setGameResult(null);
        setOpponentBet(null); // Clear opponent bet for new round
        setRoundNumber(n => n + 1); // Force GuessingPanel to reset its bet input
        break;
        
      case "marble_update":
        if (message.data.playerId !== playerId) {
          setOpponentMarbles(message.data.marbles);
        }
        break;
        
      case "player_left":
        if (message.data.playerId !== playerId) {
          toast({
            title: "Opponent Left",
            description: "Your opponent has disconnected",
            variant: "destructive",
          });
          setOpponentConnected(false);
        }
        break;
        
      case "opponent_bet":
        // Show opponent's bet to the hider
        if (message.playerId !== playerId) {
          setOpponentBet({ bet: message.data.bet, guess: message.data.guess });
          console.log(`[OPPONENT_BET] ${opponentName} bet ${message.data.bet} marbles on ${message.data.guess}`);
        }
        break;
        
      case "chat":
        const chatMessage: ChatMessage = {
          id: Date.now().toString(),
          sender: message.playerId,
          senderName: message.data.senderName,
          type: message.data.messageType,
          content: message.data.content,
          timestamp: new Date(),
          audioUrl: message.data.messageType === "voice" ? message.data.content : undefined,
        };
        setChatMessages(prev => [...prev, chatMessage]);
        // Increment unread count if chat is closed and message is from opponent
        if (message.playerId !== playerId) {
          setUnreadCount(prev => prev + 1);
        }
        break;
        
      case "room_not_found":
        // Server lost track of our room (e.g. a stale WebSocket ref after
        // a reconnect race). Re-send join on the same socket to re-register
        // ourselves — this is what used to require a manual page refresh
        // and looked like "the game disconnected after one round".
        console.log("[ROOM_NOT_FOUND] Re-joining room to recover:", roomCode);
        if (wsRef.current?.readyState === WebSocket.OPEN) {
          wsRef.current.send(JSON.stringify({
            type: "join",
            roomCode,
            playerId,
            data: { playerName, marbles: myMarbles, profileImage }
          }));
        }
        break;

      case "game_sync":
        // Sync game state on (re)connection - critical for round transitions
        console.log(`[GAME_SYNC] Syncing state: phase=${message.data.phase}, hider=${message.data.currentHider}, current phase=${phase}`);
        
        // Only sync if server says we should be in selecting phase and we're stuck in result
        if (message.data.phase === "selecting" && phase === "result") {
          console.log("[GAME_SYNC] Recovering from stuck result phase - transitioning to selecting");
          setPhase("selecting");
          setIsHider(message.data.currentHider === playerId);
          setSelectedMarbleIds([]);
          setGameResult(null);
          setCountdown(null);
        } else if (message.data.phase && message.data.phase !== "waiting" && phase === "waiting") {
          // Initial sync on connection
          setPhase(message.data.phase);
          setIsHider(message.data.currentHider === playerId);
        }
        
        // Sync opponent info
        const syncOpponent = message.data.players?.find((p: PlayerInfo) => p.id !== playerId);
        if (syncOpponent) {
          setOpponentName(syncOpponent.name);
          setOpponentMarbles(syncOpponent.marbles);
          setOpponentImage(syncOpponent.profileImage || null);
          setOpponentConnected(true);
        }
        
        // If both players are in room and game can start
        if (message.data.players?.length >= 2) {
          setOpponentConnected(true);
          if (message.data.phase === "waiting" && phase === "waiting") {
            setPhase("selecting");
          }
        }
        break;
    }
  }, [playerId, toast, phase, roomCode, myMarbles, playerName, profileImage]);

  const sendGameAction = useCallback((action: string, data: any) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "game_action",
        roomCode,
        playerId,
        data: { action, ...data }
      }));
    }
  }, [roomCode, playerId]);

  const handleConfirmSelection = () => {
    setPhase("guessing");
    // Send hidden marble count to server
    sendGameAction("hide_marbles", { count: selectedMarbleIds.length });
    
    // Also update my marbles on server
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "marble_update",
        roomCode,
        playerId,
        data: { marbles: myMarbles }
      }));
    }
  };

  const handleGuess = (guess: string, bet: number) => {
    setLastBet(bet);
    sendGameAction("guess", { guess, bet });
  };

  const handlePlayAgain = () => {
    sendGameAction("play_again", {});
    setPhase("selecting");
    setSelectedMarbleIds([]);
    setGameResult(null);
  };

  const sendChatMessage = useCallback((msg: { type: "text" | "voice"; content: string; duration?: number }) => {
    if (wsRef.current && wsRef.current.readyState === WebSocket.OPEN) {
      wsRef.current.send(JSON.stringify({
        type: "chat",
        roomCode,
        playerId,
        data: {
          messageType: msg.type,
          content: msg.content,
          duration: msg.duration || 0,
          senderName: playerName,
        }
      }));
      
      // Add to local state immediately
      const userMessage: ChatMessage = {
        id: Date.now().toString(),
        sender: playerId,
        senderName: playerName,
        type: msg.type,
        content: msg.type === "text" ? msg.content : `Voice message (${msg.duration}s)`,
        timestamp: new Date(),
        audioUrl: msg.type === "voice" ? msg.content : undefined,
      };
      setChatMessages(prev => [...prev, userMessage]);
    }
  }, [roomCode, playerId, playerName]);

  if (!roomCode) {
    return (
      <div className="min-h-screen pt-24 pb-10 bg-gradient-to-b from-black via-blue-950 to-black flex items-center justify-center">
        <Card className="bg-red-500/20 border-red-500/30 max-w-md w-full mx-5">
          <CardContent className="p-6 text-center">
            <p className="text-red-400 font-bold mb-4">Invalid room code</p>
            <Button onClick={() => setLocation("/modes")} className="w-full">
              Back to Game Modes
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  if (!opponentConnected) {
    return (
      <div className="min-h-screen pt-24 pb-10 bg-gradient-to-b from-black via-blue-950 to-black flex items-center justify-center">
        <Card className="bg-gradient-to-b from-white/10 to-white/5 border-2 border-primary/40 max-w-md w-full mx-5">
          <CardContent className="p-8 text-center space-y-6">
            <h2 className="text-2xl font-bold text-primary">Waiting for Opponent</h2>
            <div className="flex items-center justify-center">
              <div className="w-16 h-16 bg-primary/20 rounded-full animate-spin border-4 border-primary border-t-transparent" />
            </div>
            <p className="text-muted-foreground text-sm">Room: {roomCode}</p>
            <p className="text-xs text-muted-foreground">Share this code with your friend!</p>
            <Button variant="outline" onClick={() => setLocation("/modes")}>
              <ArrowLeft className="w-4 h-4 mr-2" /> Cancel
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <div className="min-h-screen pt-24 pb-10 bg-gradient-to-b from-black via-blue-950 to-black">
      {/* Music Toggle */}
      <div className="fixed top-24 right-5 z-30 flex gap-2">
        <Button
          size="icon"
          variant="outline"
          className="rounded-full bg-primary/20 text-primary hover:bg-primary/40 border-primary/50"
          onClick={() => setIsMusicEnabled(!isMusicEnabled)}
          data-testid="button-music-toggle"
        >
          {isMusicEnabled ? <Volume2 className="w-5 h-5" /> : <VolumeX className="w-5 h-5" />}
        </Button>
        <Button
          size="icon"
          variant="outline"
          className={`rounded-full border-primary/50 ${
            isMicMuted
              ? "bg-red-500/20 text-red-400 hover:bg-red-500/40"
              : "bg-primary/20 text-primary hover:bg-primary/40"
          }`}
          onClick={toggleMic}
          data-testid="button-mic-toggle"
          title={isMicMuted ? "Unmute your mic" : "Mute your mic"}
        >
          {isMicMuted ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
        </Button>
        {/* Remote opponent's voice audio — not visible, just plays sound */}
        <audio ref={remoteAudioRef} autoPlay style={{ display: "none" }} />
        <Button
          size="icon"
          variant="outline"
          className="rounded-full bg-primary/20 text-primary hover:bg-primary/40 border-primary/50 relative"
          onClick={() => {
            setIsChatOpen(!isChatOpen);
            if (!isChatOpen) {
              setUnreadCount(0);
            }
          }}
          data-testid="button-open-chat"
        >
          <MessageCircle className="w-5 h-5" />
          {unreadCount > 0 && !isChatOpen && (
            <span className="absolute -top-1 -right-1 bg-red-500 text-white text-xs rounded-full w-5 h-5 flex items-center justify-center animate-pulse">
              {unreadCount > 9 ? "9+" : unreadCount}
            </span>
          )}
        </Button>
      </div>

      <div className="container max-w-7xl mx-auto px-5">
        {/* Points earned/lost this session */}
        {roundPoints !== 0 && (
          <div className="text-center mb-4">
            <span className={`px-4 py-2 rounded-full text-sm font-bold ${
              roundPoints > 0 
                ? "bg-green-500/20 text-green-400" 
                : "bg-red-500/20 text-red-400"
            }`}>
              {roundPoints > 0 ? `+${roundPoints}` : roundPoints} Points This Session
            </span>
          </div>
        )}
        
        {/* Player boxes */}
        <div className="mb-8">
          <div className="grid grid-cols-3 gap-4 items-center">
            {/* My info */}
            <div className="text-center">
              <Card className="bg-gradient-to-b from-green-500/20 to-green-500/5 border-2 border-green-500/40 p-4">
                <div className="flex flex-col items-center gap-2">
                  <Avatar className="w-16 h-16 border-2 border-green-400">
                    <AvatarImage src={profileImage} />
                    <AvatarFallback className="bg-green-500/30 text-white text-xl">
                      {playerName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <p className="font-bold text-white">{playerName}</p>
                  <p className="text-2xl font-black text-[#FFD700]" data-testid="text-my-marbles">
                    {myMarbles}
                  </p>
                  <p className="text-xs text-green-400">YOU {isHider ? "(Hiding)" : "(Guessing)"}</p>
                </div>
              </Card>
            </div>
            
            {/* VS + persistent marble bottles, animating on each round result */}
            <div className="text-center">
              <MarbleBattleBottles
                myMarbles={myMarbles}
                opponentMarbles={opponentMarbles}
                transferSignal={transferAnim}
                onTransferComplete={() => setTransferAnim(null)}
              />
              <p className="text-sm text-muted-foreground mt-2 uppercase tracking-widest font-bold">Battle</p>
            </div>
            
            {/* Opponent info */}
            <div className="text-center">
              <Card className="bg-gradient-to-b from-red-500/20 to-red-500/5 border-2 border-red-500/40 p-4">
                <div className="flex flex-col items-center gap-2">
                  <Avatar className="w-16 h-16 border-2 border-red-400">
                    <AvatarImage src={opponentImage || ""} />
                    <AvatarFallback className="bg-red-500/30 text-white text-xl">
                      {opponentName.charAt(0).toUpperCase()}
                    </AvatarFallback>
                  </Avatar>
                  <p className="font-bold text-white">{opponentName}</p>
                  <p className="text-2xl font-black text-[#FFD700]" data-testid="text-opponent-marbles">
                    {opponentMarbles}
                  </p>
                  <p className="text-xs text-red-400">OPPONENT {!isHider ? "(Hiding)" : "(Guessing)"}</p>
                </div>
              </Card>
            </div>
          </div>
        </div>

        <Card className="bg-gradient-to-b from-white/10 to-white/5 border-2 border-primary/40 shadow-2xl backdrop-blur-sm mb-6">
          <CardContent className="p-8">
            {phase === "waiting" && (
              <div className="text-center py-12">
                <div className="w-16 h-16 bg-primary/20 rounded-full animate-spin border-4 border-primary border-t-transparent mx-auto mb-4" />
                <p className="text-muted-foreground">Waiting for game to start...</p>
              </div>
            )}
            
            {phase === "selecting" && isHider && (
              <div className="space-y-6 text-center">
                <h3 className="text-2xl font-bold text-primary">Your Turn to Hide!</h3>
                <p className="text-muted-foreground">Select marbles (1-20) to hide in your fist</p>
                <MarbleSelector
                  selectedMarbleIds={selectedMarbleIds}
                  onToggleMarble={(id) => setSelectedMarbleIds(prev => 
                    prev.includes(id) ? prev.filter(m => m !== id) : prev.length < 20 ? [...prev, id] : prev
                  )}
                  onClearAll={() => setSelectedMarbleIds([])}
                  maxMarbles={20}
                />
                <Button
                  className="w-full bg-gradient-to-r from-primary to-[#FFA500] hover:from-primary/80 hover:to-[#FFA500]/80 text-primary-foreground py-6 text-xl font-bold"
                  onClick={handleConfirmSelection}
                  disabled={selectedMarbleIds.length === 0}
                  data-testid="button-confirm-selection"
                >
                  Hide Marbles ({selectedMarbleIds.length} selected)
                </Button>
              </div>
            )}
            
            {phase === "selecting" && !isHider && (
              <div className="text-center py-12">
                <div className="w-16 h-16 bg-primary/20 rounded-full animate-pulse border-4 border-primary mx-auto mb-4" />
                <h3 className="text-xl font-bold text-primary mb-2">Opponent is Hiding...</h3>
                <p className="text-muted-foreground">Wait for {opponentName} to hide their marbles</p>
              </div>
            )}

            {phase === "guessing" && !isHider && (
              <div className="space-y-6">
                <h3 className="text-2xl font-bold text-primary text-center">Your Turn to Guess!</h3>
                <p className="text-muted-foreground text-center">{opponentName} has hidden marbles. Guess if it's Odd or Even!</p>
                <GuessingPanel
                  key={roundNumber}
                  maxBet={myMarbles}
                  onGuess={handleGuess}
                />
              </div>
            )}
            
            {phase === "guessing" && isHider && (
              <div className="text-center py-12">
                <div className="w-16 h-16 bg-primary/20 rounded-full animate-pulse border-4 border-primary mx-auto mb-4" />
                <h3 className="text-xl font-bold text-primary mb-2">Waiting for Guess...</h3>
                <p className="text-muted-foreground">{opponentName} is guessing your hidden marbles</p>
                <p className="text-sm text-primary mt-4">You hid: {selectedMarbleIds.length} marbles</p>
                
                {opponentBet && (
                  <div className="mt-6 p-4 rounded-lg bg-[#E91E8C]/20 border-2 border-[#E91E8C]/40 inline-block">
                    <p className="text-sm text-muted-foreground">Opponent's Bet</p>
                    <p className="text-2xl font-bold text-[#E91E8C]" data-testid="text-opponent-bet">
                      {opponentBet.bet} marbles on {opponentBet.guess === "kali" ? "Kali (Odd)" : "Jhota (Even)"}
                    </p>
                  </div>
                )}
              </div>
            )}

            {phase === "result" && gameResult && (
              <div className="text-center space-y-6">
                <div className={`border-4 shadow-2xl rounded-2xl p-8 ${
                  gameResult.won
                    ? "bg-gradient-to-br from-[#00FF88]/20 via-primary/10 to-transparent border-[#00FF88]/60"
                    : "bg-gradient-to-br from-red-500/20 via-primary/5 to-transparent border-red-500/60"
                }`}>
                  <div className="text-7xl mb-4 animate-bounce">
                    {gameResult.won ? "🎉" : "😢"}
                  </div>
                  <h2 className={`text-3xl font-bold mb-4 ${gameResult.won ? "text-[#00FF88]" : "text-red-400"}`}>
                    {gameResult.won ? "YOU WON!" : "YOU LOST!"}
                  </h2>
                  <div className={`text-5xl font-bold mb-4 ${gameResult.won ? "text-[#00FF88]" : "text-red-400"}`}>
                    {gameResult.won ? "+" : "-"}{Math.abs(gameResult.change)} 💎
                  </div>
                  <p className="text-lg text-muted-foreground mb-4">{gameResult.details}</p>
                  <div className={`inline-block px-6 py-3 rounded-full ${
                    gameResult.won 
                      ? "bg-green-500/20 text-green-400" 
                      : "bg-red-500/20 text-red-400"
                  }`}>
                    <p className="font-bold">
                      {gameResult.won ? "+5 Points Earned!" : "-5 Points Lost"}
                    </p>
                  </div>
                </div>
                <div className="flex flex-col items-center justify-center gap-3 mt-6">
                  <div className="relative">
                    <div className="w-20 h-20 rounded-full bg-primary/20 flex items-center justify-center border-4 border-primary animate-pulse">
                      <span className="text-4xl font-black text-primary">
                        {countdown !== null ? countdown : "..."}
                      </span>
                    </div>
                  </div>
                  <p className="text-muted-foreground font-medium">
                    {countdown !== null 
                      ? `Next round in ${countdown} second${countdown !== 1 ? 's' : ''}...`
                      : 'Starting next round...'}
                  </p>
                </div>
              </div>
            )}
          </CardContent>
        </Card>
        
        {/* Back button */}
        <div className="flex justify-center">
          <Button 
            variant="ghost" 
            onClick={() => setLocation("/modes")}
            className="gap-2"
          >
            <ArrowLeft className="w-4 h-4" /> Leave Game
          </Button>
        </div>
      </div>

      {/* You lost - optional comeback offer */}
      <Dialog open={showLossDialog} onOpenChange={setShowLossDialog}>
        <DialogContent className="max-w-sm" data-testid="dialog-you-lost">
          <DialogHeader>
            <DialogTitle>You ran out of marbles</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-muted-foreground">Watch a short ad to get +25 marbles and jump back into the game.</p>
          <Button className="w-full font-bold" onClick={watchComebackAd} disabled={lossBusy} data-testid="button-comeback-ad">
            {lossBusy ? "Loading ad..." : "Watch ad: +25 marbles"}
          </Button>
          <Button variant="outline" className="w-full" onClick={() => { setShowLossDialog(false); setLocation("/modes"); }} data-testid="button-comeback-no">
            No thanks
          </Button>
        </DialogContent>
      </Dialog>

      {/* Celebration Dialog - Opponent Defeated */}
      <Dialog open={showCelebration} onOpenChange={setShowCelebration}>
        <DialogContent className="bg-gradient-to-b from-primary/30 to-black border-4 border-primary max-w-md">
          <DialogHeader>
            <DialogTitle className="text-center">
              <div className="space-y-4">
                <div className="text-7xl animate-bounce">🎉</div>
                <h2 className="text-4xl font-black text-transparent bg-clip-text bg-gradient-to-r from-[#FFD700] to-[#FFA500]">
                  VICTORY!
                </h2>
              </div>
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-6 py-4 text-center">
            <div className="text-6xl animate-pulse">👑</div>
            <p className="text-2xl font-bold text-[#00FF88]">
              {opponentName} DEFEATED!
            </p>
            <p className="text-lg text-foreground">
              You've won all their marbles! 
            </p>
            <Button
              className="w-full bg-gradient-to-r from-[#FFD700] to-[#FFA500] hover:opacity-90 text-black font-bold py-6 text-xl animate-pulse"
              onClick={() => {
                setShowCelebration(false);
                setShowSpinWheel(true);
              }}
              data-testid="button-spin-prize"
            >
              🎰 Spin to Win Bonus Prize!
            </Button>
            <div className="grid grid-cols-2 gap-4">
              <Button
                className="bg-gradient-to-r from-[#00D9FF] to-[#00FF88] hover:opacity-90 text-black font-bold py-6 text-lg"
                onClick={() => {
                  // Native AdMob interstitial (every 3rd game, Android app only)
                  void maybeShowInterstitial();
                  setShowCelebration(false);
                  setOpponentMarbles(150);
                  setPhase("selecting");
                  setSelectedMarbleIds([]);
                  setGameResult(null);
                }}
                data-testid="button-play-again"
              >
                <RotateCcw className="w-5 h-5 mr-2" />
                Play Again
              </Button>
              <Button
                variant="outline"
                className="border-primary text-primary font-bold py-6 text-lg"
                onClick={() => {
                  setShowCelebration(false);
                  setLocation("/modes");
                }}
                data-testid="button-victory-home"
              >
                <Home className="w-5 h-5 mr-2" />
                Home
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* Victory Spin Wheel */}
      <SpinWheel
        isOpen={showSpinWheel}
        userId={playerId}
        onClose={async () => {
          setShowSpinWheel(false);
          void showInterstitialAfterWin();
          setOpponentMarbles(150);
          setPhase("selecting");
          setSelectedMarbleIds([]);
          setGameResult(null);
          const uid = localStorage.getItem("userId");
          if (uid) {
            const wallet = await syncWalletFromServer(uid);
            if (wallet) setMyMarbles(wallet.marbles);
          } else {
            setMyMarbles(getTotalMarbles());
          }
        }}
        onPrizeWon={(prize) => {
          if (prize.type !== "none") {
            toast({
              title: "Prize Won!",
              description: `You won ${prize.name}! Claim it to add it to your account.`,
            });
          }
        }}
      />

      <GameChat
        isOpen={isChatOpen}
        onClose={() => setIsChatOpen(false)}
        currentPlayerId={playerId}
        currentPlayerName={playerName}
        messages={chatMessages}
        onSendMessage={sendChatMessage}
      />
    </div>
  );
}
