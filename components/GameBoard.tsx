// Card-table layout. The engine owns turns; presentation never blocks an action.
"use client";
import dynamic from "next/dynamic";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import {
  AlertCircle,
  ArrowRight,
  Ban,
  ChevronLeft,
  ChevronRight,
  Check,
  Play,
  SkipForward,
  Smartphone,
  RotateCw,
  WifiOff,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { getQuickEmoteMeta, HYPE_EMOTES, STANDARD_EMOTES } from "../lib/emotes";
import ReactionEmblem from "./ReactionEmblem";
import ReactionBurst from "./ReactionBurst";
import type { useUnoGame } from "../hooks/useUnoGame";
import type { useUnoOnlineGame } from "../hooks/useUnoOnlineGame";
import type { useUnoLocalLanGame } from "../hooks/useUnoLocalLanGame";
import { getSideColors, type Card } from "../types/card";
import {
  canDeclareUno,
  getCardPlayChoices,
  getCardPlayHint,
  getCardPlayBlockReason,
} from "../lib/gameRules";
import type { PlayOptions } from "../lib/gameActions";
import { describeGameAction } from "../lib/gameActivity";
import { getPlayedCards } from "../lib/cardMotion";
import { getHandSort, saveHandSort, sortHand } from "../lib/handSorting";
import { getHandOverlap, getHandCropMargin } from "../lib/handLayout";
import CardPlayDialog from "./CardPlayDialog";
import { getTableMood } from "../lib/rulePresets";
import {
  areTeammates,
  getPlayerTeam,
  getTeamLabel,
  isTeamGame,
} from "../lib/teams";
import TurnCue from "./TurnCue";
import ActivityFeed from "./ActivityFeed";
import { getPlayerExpression } from "../lib/playerExpression";
import { getAudioSettings, setAudioSettings } from "../lib/audioSettings";
import { usePhonePortrait } from "../hooks/usePhonePortrait";
import { useGamePresentation } from "../hooks/useGamePresentation";
import { useHandNavigation } from "../hooks/useHandNavigation";
import RematchStatus from "./RematchStatus";
import RoundSummary from "./RoundSummary";
import OpponentSeat from "./OpponentSeat";
import { VictoryBurst } from "./GameFeedback";
import TableDirection from "./TableDirection";
import UnoCard from "./UnoCard";
import HandCard from "./HandCard";
import {
  getTableAudioStatus,
  subscribeTableAudio,
  playTableChime,
  primeTableAudioFromUserGesture,
} from "../lib/tableChimes";
import ColorPicker from "./ColorPicker";
import ChoiceDialog from "./ChoiceDialog";
import ProfileMenu, { type ProfileMenuProps } from "./ProfileMenu";
import Modal from "./Modal";
const HowToPlayModal = dynamic(() => import("./HowToPlayModal"), {
  loading: () => null,
});
import { UnoWordmark } from "./ui/PageChrome";
import { NoMercyIcon } from "./icons/NoMercyIcons";
export type GameApi =
  | ReturnType<typeof useUnoGame>
  | ReturnType<typeof useUnoOnlineGame>
  | ReturnType<typeof useUnoLocalLanGame>;
interface Props {
  profileMenuProps?: ProfileMenuProps;
  profileMenu?: ReactNode;
  gameApi: GameApi;
  onReset: () => void;
  onDealAgain: () => boolean | Promise<boolean>;
}
// Reveal in the hand’s horizontal scrollport without scrolling the document.
function revealHandCard(scroller: HTMLElement, card: HTMLElement) {
  const area = scroller.getBoundingClientRect();
  const face = card.getBoundingClientRect();
  const delta =
    face.left < area.left + 18
      ? face.left - area.left - 18
      : face.right > area.right - 18
        ? face.right - area.right + 18
        : 0;
  if (delta) scroller.scrollBy({ left: delta, behavior: "instant" });
}

const VALUES: Record<string, string> = {
  skip: "Skip",
  reverse: "Reverse",
  draw1: "+1",
  draw2: "+2",
  draw4: "+4",
  draw5: "+5",
  flip: "Flip",
  skipEveryone: "Skip everyone",
  wildReverseDraw4: "Wild reverse +4",
  wildDraw6: "Wild +6",
  wildDraw10: "Wild +10",
  wildDrawColor: "Wild draw color",
  wildColorRoulette: "Color roulette",
  wildSkip2: "Skip two",
  wildTargetDraw2: "Targeted +2",
  wildForcedSwap: "Forced swap",
  wild: "Wild",
  wild4: "+4",
  shuffle: "Shuffle hands",
  discardAll: "Discard all",
};
function cardLabel(card: Card): string {
  const value =
    card.value === "wild4" ? "Wild +4" : (VALUES[card.value] ?? card.value);
  return `${card.color === "wild" ? "" : card.color + " "}${value}`;
}
export default function GameBoard({
  gameApi: api,
  onReset,
  onDealAgain,
  profileMenuProps,
  profileMenu,
}: Props) {
  const {
    game,
    localPlayer,
    localPlayerIndex,
    currentPlayer,
    isLocalTurn,
    pendingWild,
    drawnThisTurn,
    canPass,
    canChallenge,
    isAway,
  } = api;
  const phonePortrait = usePhonePortrait();
  const root = useRef<HTMLDivElement>(null);
  const [targetChoice, setTargetChoice] = useState<{
    cardId: string;
    turnCount: number;
    options: PlayOptions;
  } | null>(null);
  const targetOrigin = useRef<HTMLElement | null>(null);
  const [exit, setExit] = useState(false);
  const [help, setHelp] = useState(false);
  const [history, setHistory] = useState(false);
  const [seenLogHead, setSeenLogHead] = useState<string | null>(null);
  const [tableFlipping, setTableFlipping] = useState(false);
  const [unoFlash, setUnoFlash] = useState(false);
  const lastFlipSide = useRef(game?.flipSide);
  const lastUnoKey = useRef<string | null>(null);
  useEffect(() => {
    const action = game?.lastAction;
    if (
      !action ||
      !(
        action.type === "declareUno" ||
        (action.type === "play" && action.declaredUno)
      )
    )
      return;
    const key = `${game?.turnCount}:${action.type}:${action.playerId}`;
    if (lastUnoKey.current === key) return;
    lastUnoKey.current = key;
    const start = setTimeout(() => setUnoFlash(true), 0);
    const stop = setTimeout(() => setUnoFlash(false), 620);
    return () => {
      clearTimeout(start);
      clearTimeout(stop);
    };
  }, [game?.lastAction, game?.turnCount]);
  useEffect(() => {
    const side = game?.flipSide;
    if (side && lastFlipSide.current && side !== lastFlipSide.current) {
      const start = setTimeout(() => setTableFlipping(true), 0);
      const stop = setTimeout(() => setTableFlipping(false), 680);
      lastFlipSide.current = side;
      return () => {
        clearTimeout(start);
        clearTimeout(stop);
      };
    }
    lastFlipSide.current = side;
  }, [game?.flipSide]);
  const tableDialogOpen = help || exit;
  useEffect(() => {
    if (!tableDialogOpen) return;
    const board = root.current;
    return () => {
      queueMicrotask(() => {
        if (
          board?.isConnected &&
          document.activeElement === document.body &&
          !document.querySelector("dialog[open]")
        )
          board
            .querySelector<HTMLButtonElement>(".profile-menu-trigger")
            ?.focus({ preventScroll: true });
      });
    };
  }, [tableDialogOpen]);
  const [sort, setSort] = useState(getHandSort);
  const [startingRematch, setStartingRematch] = useState(false);
  const [returningToLobby, setReturningToLobby] = useState(false);
  const [emoteOpen, setEmoteOpen] = useState(false);
  const emoteBoxRef = useRef<HTMLDivElement>(null);
  const emoteTriggerRef = useRef<HTMLButtonElement>(null);
  const [draggingCard, setDraggingCard] = useState<"lifting" | "ready" | null>(
    null,
  );
  const onDragChange = useCallback(
    (state: "lifting" | "ready" | null) => setDraggingCard(state),
    [],
  );
  const [soundOn, setSoundOn] = useState(() => {
    const audio = getAudioSettings();
    return !audio.muted && audio.chimesEnabled && audio.sfxVolume > 0;
  });
  const audioStatus = useSyncExternalStore(
    subscribeTableAudio,
    getTableAudioStatus,
    () => "locked" as const,
  );
  const [inspectedId, setInspectedId] = useState<string | null>(null);
  const [previewedId, setPreviewedId] = useState<string | null>(null);
  const [playChoice, setPlayChoice] = useState<{
    cardId: string;
    turnCount: number;
    playerIndex: number;
  } | null>(null);
  const [pendingAction, setPendingAction] = useState(false);
  const pendingRef = useRef(false);
  const actionTimeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [handFit, setHandFit] = useState({ overlap: -36, crop: 0 });
  const { rememberOrigin, takeCard } = useGamePresentation(
    game,
    localPlayer?.id,
    root,
    `${sort}:${handFit.overlap}:${handFit.crop}`,
  );
  const online = "room" in api ? api : null;
  const hasWinner = Boolean(game?.winnerId);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const baseTitle =
      document.title.startsWith("Your turn!") ||
      document.title.startsWith("UNO — Back")
        ? "UNO — Your table. Your rules."
        : document.title;
    if (!isLocalTurn || hasWinner) {
      document.title = baseTitle;
      return;
    }
    let interval: number | null = null;
    let flip = false;
    const updateTitle = () => {
      if (!document.hidden) {
        if (interval !== null) {
          window.clearInterval(interval);
          interval = null;
        }
        document.title = baseTitle;
        return;
      }
      if (interval !== null) return;
      flip = false;
      document.title = "Your turn! — UNO";
      interval = window.setInterval(() => {
        flip = !flip;
        document.title = flip ? "UNO — Back to the table" : "Your turn! — UNO";
      }, 1200);
    };
    updateTitle();
    document.addEventListener("visibilitychange", updateTitle);
    return () => {
      document.removeEventListener("visibilitychange", updateTitle);
      if (interval !== null) window.clearInterval(interval);
      document.title = baseTitle;
    };
  }, [isLocalTurn, hasWinner]);
  useEffect(() => {
    if (!emoteOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!emoteBoxRef.current?.contains(event.target as Node)) {
        setEmoteOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setEmoteOpen(false);
        emoteTriggerRef.current?.focus({ preventScroll: true });
      }
    };
    window.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [emoteOpen]);
  const cards = useMemo(
    () => sortHand(localPlayer?.hand ?? [], sort),
    [localPlayer?.hand, sort],
  );
  const cardChoices = useMemo(
    () =>
      new Map(
        cards.map((card) => [
          card.id,
          game ? getCardPlayChoices(game, localPlayerIndex, card) : [],
        ]),
      ),
    [cards, game, localPlayerIndex],
  );
  const handNavigation = useHandNavigation(cards);
  const { hand } = handNavigation;
  const targetCard =
    targetChoice &&
    targetChoice.turnCount === game?.turnCount &&
    isLocalTurn &&
    !game?.winnerId &&
    !pendingWild &&
    !pendingAction &&
    !phonePortrait &&
    (!online || online.connected)
      ? cards.find((card) => card.id === targetChoice.cardId)
      : undefined;
  const previousTarget = useRef(false);
  const targetingId = targetCard?.id;
  useEffect(() => {
    if (targetingId)
      root.current
        ?.querySelector<HTMLButtonElement>("[data-target]")
        ?.focus({ preventScroll: true });
    else if (previousTarget.current) {
      const origin = targetOrigin.current;
      (origin?.isConnected
        ? origin
        : hand.current?.querySelector<HTMLButtonElement>(
            '.uno-card[tabindex="0"]',
          )
      )?.focus({ preventScroll: true });
    }
    previousTarget.current = !!targetingId;
  }, [targetingId, hand]);
  // Fit by overlap only. A larger hand scrolls at the same readable card size.
  useLayoutEffect(() => {
    const scroller = hand.current;
    if (!scroller) return;
    const measure = () => {
      if (!scroller.clientWidth || !scroller.clientHeight) return;
      const style = getComputedStyle(scroller);
      const scale = parseFloat(style.getPropertyValue("--hand-scale")) || 1;
      const available =
        scroller.clientWidth -
        parseFloat(style.paddingLeft) -
        parseFloat(style.paddingRight);
      const face = scroller.querySelector<HTMLElement>(".hand-card .uno-card");
      const fit = {
        overlap: getHandOverlap(available, cards.length, 82 * scale),
        crop: getHandCropMargin(
          cards.length,
          face?.offsetWidth ?? 82 * scale,
          face?.offsetHeight ?? 122 * scale,
          parseFloat(style.getPropertyValue("--hand-fan-depth")) || 0,
          parseFloat(style.getPropertyValue("--hand-fan-rotation")) || 0,
        ),
      };
      setHandFit((prior) =>
        prior.overlap === fit.overlap && prior.crop === fit.crop ? prior : fit,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [cards.length, hand]);
  useEffect(() => {
    const scroller = hand.current;
    if (!scroller) return;
    const reveal = () => {
      const focused = document.activeElement;
      const inspected = inspectedId
        ? scroller.querySelector<HTMLElement>(
            `[data-hand-card="${inspectedId}"] .uno-card`,
          )
        : null;
      const element =
        focused instanceof HTMLElement && scroller.contains(focused)
          ? focused
          : inspected;
      if (element) revealHandCard(scroller, element);
    };
    reveal();
    const observer = new ResizeObserver(reveal);
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [inspectedId, sort, hand]);
  useEffect(() => {
    const timer = setTimeout(() => {
      pendingRef.current = false;
      setPendingAction(false);
    }, 0);
    return () => clearTimeout(timer);
  }, [game, pendingWild]);
  useEffect(() => {
    const clear = setTimeout(() => {
      setInspectedId((current) => (current ? null : current));
    }, 0);
    return () => clearTimeout(clear);
  }, [game?.turnCount, game?.currentPlayerIndex, game?.winnerId]);
  useEffect(() => {
    if (!inspectedId) return;
    const timer = setTimeout(() => setInspectedId(null), 3800);
    return () => clearTimeout(timer);
  }, [inspectedId]);
  useEffect(() => {
    const sync = () => {
      const audio = getAudioSettings();
      setSoundOn(!audio.muted && audio.chimesEnabled && audio.sfxVolume > 0);
    };
    window.addEventListener("uno:audio-settings", sync);
    return () => {
      window.removeEventListener("uno:audio-settings", sync);
      if (actionTimeout.current) clearTimeout(actionTimeout.current);
    };
  }, []);
  const act = useCallback((action: () => void) => {
    if (pendingRef.current) return;
    primeTableAudioFromUserGesture();
    pendingRef.current = true;
    setPendingAction(true);
    action();
    if (actionTimeout.current) clearTimeout(actionTimeout.current);
    actionTimeout.current = setTimeout(() => {
      pendingRef.current = false;
      setPendingAction(false);
    }, 1800);
  }, []);
  const canSayUno = !!(
    game &&
    localPlayer &&
    !game.winnerId &&
    !pendingWild &&
    !pendingAction &&
    (!online || online.connected) &&
    canDeclareUno(game, localPlayerIndex)
  );
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (phonePortrait) return;
      if (event.key === "Escape" && !document.querySelector("dialog[open]")) {
        if (targetCard) {
          event.preventDefault();
          setTargetChoice(null);
        }
        if (inspectedId) event.preventDefault();
        setInspectedId(null);
        return;
      }
      if (
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        document.querySelector("dialog[open]") ||
        !game ||
        game.winnerId ||
        pendingWild ||
        targetCard ||
        pendingRef.current ||
        (online && !online.connected)
      )
        return;
      if (
        (event.target as HTMLElement).closest(
          "input, textarea, select, [contenteditable]",
        )
      )
        return;
      if (
        event.key.toLowerCase() === "d" &&
        isLocalTurn &&
        !drawnThisTurn &&
        !pendingWild
      ) {
        event.preventDefault();
        act(api.drawCard);
      }
      if (event.key.toLowerCase() === "p" && isLocalTurn && canPass) {
        event.preventDefault();
        act(api.pass);
      }
      if (event.key.toLowerCase() === "c" && isLocalTurn && canChallenge) {
        event.preventDefault();
        act(api.challengeWild4);
      }
      if (event.key.toLowerCase() === "u" && canSayUno) {
        event.preventDefault();
        primeTableAudioFromUserGesture();
        api.sayUno(localPlayerIndex);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    act,
    api,
    canChallenge,
    canPass,
    canSayUno,
    drawnThisTurn,
    game,
    inspectedId,
    isLocalTurn,
    localPlayerIndex,
    online,
    pendingWild,
    phonePortrait,
    targetCard,
  ]);
  if (!game || !localPlayer || !currentPlayer) return null;
  const winner = game.players.find((p) => p.id === game.winnerId);
  const opponents = Array.from({ length: game.players.length - 1 }, (_, i) => {
    const index = (localPlayerIndex + i + 1) % game.players.length;
    return { player: game.players[index], index };
  });
  const positions =
    opponents.length === 1
      ? ["seat-top"]
      : opponents.length === 2
        ? ["seat-upper-left", "seat-upper-right"]
        : opponents.length === 3
          ? ["seat-left", "seat-top", "seat-right"]
          : opponents.length === 4
            ? ["seat-left", "seat-upper-left", "seat-upper-right", "seat-right"]
            : [
                "seat-left",
                "seat-upper-left",
                "seat-top",
                "seat-upper-right",
                "seat-right",
              ];
  const playable = cards.filter(
    (card) => (cardChoices.get(card.id)?.length ?? 0) > 0,
  );
  const top = game.discardPile.at(-1);
  const playedCards = getPlayedCards(game);
  const historyCards = game.discardPile.slice(
    -Math.max(3, playedCards.length),
    -1,
  );
  const previewedCard = cards.find((card) => card.id === previewedId);
  const previewHint =
    previewedCard &&
    !pendingAction &&
    !pendingWild &&
    !winner &&
    (!online || online.connected)
      ? getCardPlayHint(game, localPlayerIndex, previewedCard)
      : undefined;
  const drawDisabled =
    !isLocalTurn ||
    drawnThisTurn ||
    !!pendingWild ||
    !!targetCard ||
    !!winner ||
    pendingAction ||
    !!(online && !online.connected);
  const mustDraw =
    isLocalTurn && !drawDisabled && playable.length === 0 && !canChallenge;
  const challengeOffender = game.pendingChallenge
    ? game.players.find(
        (entry) => entry.id === game.pendingChallenge?.offenderId,
      )
    : undefined;
  const teamed = isTeamGame(game);
  const winningTeam =
    winner && teamed ? getPlayerTeam(game.players, winner.id) : null;
  const localWon =
    !!winner &&
    (winner.id === localPlayer.id ||
      (teamed && areTeammates(game.players, winner.id, localPlayer.id)));
  const winnerModalTitle = winner
    ? game.tableScore?.matchWinnerId
      ? localWon
        ? teamed
          ? "Your team wins the match."
          : "You win the match."
        : winningTeam
          ? `${getTeamLabel(winningTeam)} wins the match.`
          : `${winner.name} wins the match.`
      : localWon
        ? teamed
          ? "Your team wins."
          : "You win."
        : winningTeam
          ? `${getTeamLabel(winningTeam)} wins.`
          : `${winner.name} wins.`
    : "";
  const activeColor =
    game.activeColor && game.activeColor !== "wild" ? game.activeColor : "red";
  const turnTitle = winner
    ? `${winner.name} wins!`
    : pendingWild
      ? "Pick your next color"
      : isLocalTurn
        ? canChallenge
          ? `Challenge ${challengeOffender?.name ?? "opponent"}’s +4 or draw ${game.pendingDraw}`
          : game.pendingDraw
            ? `Draw ${game.pendingDraw}${playable.length ? " or stack" : " cards"}`
            : drawnThisTurn
              ? playable.length
                ? "Play a card or pass"
                : "No match this time"
              : playable.length
                ? "Your move."
                : "No match? Take a card."
        : `${currentPlayer.name}’s turn`;
  const commitCard = (card: Card, options: PlayOptions = {}) => {
    if (
      !options.targetPlayerId &&
      ((game.rules.sevenZero && card.value === "7") ||
        card.value === "wildForcedSwap" ||
        card.value === "wildTargetDraw2")
    ) {
      setPlayChoice(null);
      setInspectedId(null);
      targetOrigin.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      setTargetChoice({ cardId: card.id, turnCount: game.turnCount, options });
      return;
    }
    setTargetChoice(null);
    setPlayChoice(null);
    setInspectedId(null);
    primeTableAudioFromUserGesture();
    act(() => api.selectCard(card, options));
  };
  const select = (card: Card, element: HTMLElement) => {
    // Capture before a choice moves focus or a released drag ghost is removed.
    rememberOrigin(card.id, element);
    const choices = cardChoices.get(card.id) ?? [];
    if (card.value === "discardAll" && choices.length) {
      commitCard(card, {
        declareUno: game.rules.mustDeclareUno && choices[0].remaining === 1,
      });
      return;
    }
    if (choices.length > 1 || choices[0]?.cards.length > 1) {
      setPlayChoice({
        cardId: card.id,
        turnCount: game.turnCount,
        playerIndex: game.currentPlayerIndex,
      });
    } else commitCard(card);
  };
  const choiceCard =
    playChoice &&
    !phonePortrait &&
    !pendingWild &&
    !winner &&
    !pendingAction &&
    (!online || online.connected) &&
    playChoice.turnCount === game.turnCount &&
    playChoice.playerIndex === game.currentPlayerIndex
      ? cards.find((card) => card.id === playChoice.cardId)
      : undefined;
  const playChoices = choiceCard ? (cardChoices.get(choiceCard.id) ?? []) : [];
  const selectedCard = cards.find((card) => card.id === inspectedId);
  const canPlaySelected =
    selectedCard &&
    playable.some((card) => card.id === selectedCard.id) &&
    !pendingAction &&
    !pendingWild &&
    !winner &&
    (!online || online.connected);
  const selectedLabel = selectedCard ? cardLabel(selectedCard) : "";
  const blockedReason = selectedCard
    ? getCardPlayBlockReason(game, localPlayerIndex, selectedCard)
    : undefined;
  const showMoveHint = Boolean(
    (online && !online.connected) ||
    blockedReason ||
    (selectedCard && previewHint && !canPlaySelected),
  );
  const moveHint =
    online && !online.connected
      ? "Reconnecting. Your hand is safe."
      : (blockedReason ?? "");
  return (
    <div
      className={`game-page centered-board mood-${getTableMood(game.rules)} seats-${game.players.length} ${phonePortrait ? "needs-landscape" : ""} ${isLocalTurn ? "local-turn" : ""} ${tableFlipping ? "table-flipping" : ""} ${unoFlash ? "table-uno-flash" : ""}`}
      data-flip-side={
        game.rules.gameMode === "flip" ? (game.flipSide ?? "light") : undefined
      }
      ref={root}
      onPointerDownCapture={(event) => {
        if (
          inspectedId &&
          !(event.target as HTMLElement).closest(".hand-card, .move-buttons")
        )
          setInspectedId(null);
      }}
    >
      {phonePortrait && (
        <section
          className="rotate-phone"
          aria-label="Landscape play"
          role="status"
        >
          <div className="rotate-phone-art" aria-hidden="true">
            <Smartphone size={76} strokeWidth={1.5} />
            <RotateCw size={32} />
          </div>
          <h1>Turn your phone.</h1>
          <p>
            {online ? "The online round continues." : "Your round is paused."}
          </p>
          <button className="button secondary" onClick={() => setExit(true)}>
            Leave table
          </button>
        </section>
      )}
      <header className="game-header">
        <button
          className="brand-button"
          aria-label="Leave game"
          onClick={() => setExit(true)}
        >
          <UnoWordmark compact />
        </button>
        <div className="header-actions">
          {online && (
            <span
              className={`online-status-pill ${online.connected ? "is-live" : "is-reconnecting"}`}
              role="status"
            >
              <span className="online-status-dot" aria-hidden="true" />
              <span>
                {online.connected
                  ? "Connected"
                  : online.serverStatus === "waking"
                    ? "Waking…"
                    : "Reconnecting…"}
              </span>
            </span>
          )}
          {online && !winner && (
            <div className="emote-picker-wrap" ref={emoteBoxRef}>
              <button
                ref={emoteTriggerRef}
                type="button"
                className="icon-button emote-trigger"
                aria-label="Quick reactions"
                aria-expanded={emoteOpen}
                aria-haspopup="true"
                onClick={() => setEmoteOpen((open) => !open)}
              >
                <ReactionEmblem kind="nice" size={18} />
                <span className="emote-trigger-dot" aria-hidden="true" />
              </button>
              {online.activeEmotes[localPlayer.id] &&
                (() => {
                  const activeEmote = online.activeEmotes[localPlayer.id];
                  const meta = getQuickEmoteMeta(activeEmote.emote);
                  return (
                    <span
                      key={activeEmote.id}
                      className="local-emote-bubble"
                      data-emote={meta.id}
                      role="status"
                      aria-label={`You reacted ${activeEmote.label}`}
                      style={
                        {
                          "--emote-bg": meta.bg,
                          "--emote-fg": meta.fg,
                        } as CSSProperties
                      }
                    >
                      <ReactionEmblem kind={meta.id} size={14} />
                      <span>{activeEmote.label}</span>
                    </span>
                  );
                })()}
              {emoteOpen && (
                <div
                  className="emote-tray"
                  role="region"
                  aria-label="Quick reactions"
                >
                  <div className="emote-tray-head">
                    <span>Reactions</span>
                    <span className="emote-tray-dots" aria-hidden="true">
                      <i />
                      <i />
                      <i />
                      <i />
                    </span>
                  </div>
                  <div className="emote-tray-section">Hype bursts</div>
                  <div className="emote-grid">
                    {HYPE_EMOTES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="emote-chip is-hype"
                        data-emote={item.id}
                        disabled={!online.connected}
                        style={
                          {
                            "--emote-bg": item.bg,
                            "--emote-fg": item.fg,
                          } as CSSProperties
                        }
                        onClick={() => {
                          setEmoteOpen(false);
                          void online.sendEmote(item.id);
                        }}
                      >
                        <span className="emote-chip-shape" aria-hidden="true">
                          <ReactionEmblem kind={item.id} size={15} />
                        </span>
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                  <div className="emote-tray-section">Quick</div>
                  <div className="emote-grid">
                    {STANDARD_EMOTES.map((item) => (
                      <button
                        key={item.id}
                        type="button"
                        className="emote-chip"
                        data-emote={item.id}
                        disabled={!online.connected}
                        style={
                          {
                            "--emote-bg": item.bg,
                            "--emote-fg": item.fg,
                          } as CSSProperties
                        }
                        onClick={() => {
                          setEmoteOpen(false);
                          void online.sendEmote(item.id);
                        }}
                      >
                        <span className="emote-chip-shape" aria-hidden="true">
                          <ReactionEmblem kind={item.id} size={15} />
                        </span>
                        <span>{item.label}</span>
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    className="emote-mute-btn"
                    aria-pressed={online.emotesMuted}
                    onClick={online.toggleEmotesMuted}
                  >
                    {online.emotesMuted ? "Unmute reactions" : "Mute reactions"}
                  </button>
                </div>
              )}
            </div>
          )}
          {profileMenuProps ? (
            <ProfileMenu
              {...profileMenuProps}
              tableMenu={{
                roomCode: online?.room?.roomId,
                soundOn,
                audioReady: audioStatus === "ready",
                onToggleSound: (intent) => {
                  if (intent === "mute") setAudioSettings({ muted: true });
                  else {
                    const settings = getAudioSettings();
                    setAudioSettings({
                      muted: false,
                      chimesEnabled: true,
                      sfxVolume: settings.sfxVolume || 0.65,
                    });
                    primeTableAudioFromUserGesture();
                    playTableChime("cardPlay");
                  }
                },
                emotesMuted: online ? online.emotesMuted : undefined,
                onToggleEmotesMuted: online?.toggleEmotesMuted,
                sort,
                onSortChange: (order) => {
                  setSort(order);
                  saveHandSort(order);
                },
                onHowToPlay: () => setHelp(true),
                onLeaveTable: () => setExit(true),
              }}
            />
          ) : (
            profileMenu
          )}
        </div>
      </header>
      {online && !online.connected && (
        <div className="reconnect-banner" role="status">
          <span className="reconnect-dot" aria-hidden="true" />
          <span>Reconnecting to your table… Your seat is saved.</span>
        </div>
      )}
      {isAway && !winner && (
        <div className="away-banner" role="status" aria-live="polite">
          <span>You’re away · a bot is playing your hand</span>
          <button
            type="button"
            className="away-resume-btn"
            onClick={() => api.resumeControl()}
          >
            I’m back
          </button>
        </div>
      )}
      {online?.error && (
        <div className="game-error" role="alert">
          <span className="game-error-badge" aria-hidden="true">
            <AlertCircle size={15} />
          </span>
          <span className="game-error-text">{online.error}</span>
          <button
            type="button"
            className="game-error-dismiss"
            aria-label="Dismiss error"
            onClick={online.clearError}
          >
            <X size={14} aria-hidden="true" />
          </button>
        </div>
      )}
      <main className="game-main" data-design-contract="centered-table">
        <section
          className={`playing-table color-${activeColor} seats-${game.players.length} ${draggingCard ? "receiving-card" : ""} ${draggingCard === "ready" ? "drop-ready" : ""}`}
          aria-label="Playing table"
        >
          <div className="card-landing" aria-hidden="true">
            <span>
              {draggingCard === "ready"
                ? "Release to play"
                : draggingCard
                  ? "Slide up to play"
                  : ""}
            </span>
          </div>
          {opponents.map(({ player, index }, i) => (
            <OpponentSeat
              key={player.id}
              player={player}
              playerIndex={index}
              mercyLimit={game.rules.eliminationHandLimit}
              emote={online?.activeEmotes[player.id]}
              targetAction={
                targetCard?.value === "wildTargetDraw2"
                  ? "Give two cards to"
                  : "Swap hands with"
              }
              onTarget={
                targetCard && !player.eliminated
                  ? () =>
                      commitCard(targetCard, {
                        ...targetChoice?.options,
                        targetPlayerId: player.id,
                      })
                  : undefined
              }
              active={game.currentPlayerIndex === index}
              expression={getPlayerExpression(game, player.id)}
              position={positions[i]}
              isTeammate={
                isTeamGame(game) &&
                areTeammates(game.players, localPlayer.id, player.id)
              }
              offline={
                !player.isBot &&
                online?.room?.players.find((p) => p.playerId === player.id)
                  ?.connected === false
              }
              canCatch={
                !targetCard &&
                !localPlayer.eliminated &&
                !player.eliminated &&
                !winner &&
                !pendingWild &&
                !pendingAction &&
                (!online || online.connected) &&
                !player.saidUno &&
                player.hand.length === 1 &&
                game.rules.mustDeclareUno
              }
              onCatch={() => {
                act(() => api.callOut(localPlayerIndex, index));
              }}
            />
          ))}
          <div className="table-center">
            <TableDirection direction={game.direction} />
            <div className="pile-zone">
              <button
                data-draw-pile
                data-must-draw={mustDraw || undefined}
                className={`draw-pile ${game.pendingDraw ? "penalty-deck" : ""} ${!drawDisabled ? "turn-hint" : ""} ${mustDraw ? "must-draw" : ""}`}
                disabled={drawDisabled}
                aria-label={
                  canChallenge
                    ? `Accept ${game.pendingDraw} penalty cards without challenging`
                    : game.pendingDraw
                      ? `Draw ${game.pendingDraw} penalty cards`
                      : "Draw a card"
                }
                aria-keyshortcuts="D"
                onClick={() => act(api.drawCard)}
              >
                <UnoCard
                  card={{ id: "deck", color: "wild", value: "wild" }}
                  faceDown
                  sizeMultiplier={1.25}
                />
                {game.pendingDraw > 0 && (
                  <span className="draw-penalty" aria-hidden="true">
                    +{game.pendingDraw}
                  </span>
                )}
              </button>
            </div>
            <div className="pile-zone">
              <div className="discard-stack">
                <div className="discard-history" aria-hidden="true">
                  {historyCards.map((card, index) => (
                    <span
                      key={card.id}
                      data-discard-card={card.id}
                      style={
                        {
                          "--stack-i": Math.max(
                            0,
                            index - historyCards.length + 2,
                          ),
                          visibility:
                            index < historyCards.length - 2
                              ? "hidden"
                              : undefined,
                        } as CSSProperties
                      }
                    >
                      <UnoCard card={card} sizeMultiplier={1.25} />
                    </span>
                  ))}
                </div>
                <div data-discard-pile className="discard-pile">
                  {top && (
                    <UnoCard key={top.id} card={top} sizeMultiplier={1.25} />
                  )}
                </div>
              </div>
              <span className="sr-only">Last played</span>
              {game.rules.gameMode !== "all_wild" &&
                !game.pendingRoulette &&
                top?.color === "wild" && (
                  <span
                    className="wild-color"
                    aria-label={`Chosen color: ${activeColor}`}
                  >
                    <i aria-hidden="true" />
                    {activeColor}
                  </span>
                )}
            </div>
          </div>
          <div
            className="sr-only"
            role="status"
            aria-live="polite"
            aria-atomic="true"
          >
            {`${describeGameAction(game)} Turn ${game.turnCount}.`}
          </div>
          {online && (
            <div
              className="sr-only"
              role="status"
              aria-live="polite"
              aria-atomic="true"
            >
              {online.log[0] ?? ""}
            </div>
          )}
          {"wildPickerPlayerName" in api &&
            api.wildPickerPlayerName &&
            !pendingWild && (
              <div className="table-waiting">
                {api.wildPickerPlayerName} is choosing a color…
              </div>
            )}
          <div className="sr-only">
            <h1 aria-live="polite" aria-atomic="true">
              {turnTitle}
            </h1>
            <span>
              {game.rules.gameMode === "all_wild"
                ? "Every card is playable without matching a color"
                : `Active color: ${activeColor}`}
            </span>
          </div>
          <ActivityFeed
            open={history}
            onToggle={() => {
              setHistory((wasOpen) => {
                const next = !wasOpen;
                setSeenLogHead(api.log[0] ?? null);
                return next;
              });
            }}
            onClose={() => {
              setHistory(false);
              setSeenLogHead(api.log[0] ?? null);
            }}
            log={api.log}
            game={game}
            localPlayerId={localPlayer.id}
            hasUnread={
              !history &&
              api.log.length > 0 &&
              api.log[0] !== seenLogHead &&
              api.log[0] !== "Game started!"
            }
          />
        </section>
        <section
          className={`hand-section ${isLocalTurn ? "your-turn" : ""} ${canPass || canChallenge || canPlaySelected ? "has-hand-actions" : ""}`}
          aria-label={`Your hand, ${cards.length} ${cards.length === 1 ? "card" : "cards"}`}
          data-seat={localPlayer.id}
          style={{ "--hand-crop-margin": `${handFit.crop}px` } as CSSProperties}
        >
          {canSayUno && <span className="sr-only">You can call UNO.</span>}
          <div className="hand-toolbar">
            {!targetCard &&
              (isLocalTurn ||
                canPlaySelected ||
                canSayUno ||
                localPlayer.saidUno) &&
              !pendingWild &&
              !winner && (
                <div
                  className="move-buttons"
                  role="group"
                  aria-label="Your turn actions"
                >
                  {canSayUno && (
                    <button
                      className="button uno-button uno-ready"
                      aria-keyshortcuts="U"
                      onClick={() => {
                        primeTableAudioFromUserGesture();
                        act(() => api.sayUno(localPlayerIndex));
                      }}
                    >
                      UNO!
                    </button>
                  )}
                  {localPlayer.saidUno && (
                    <span className="uno-called" role="status">
                      <Check size={13} /> UNO called
                    </span>
                  )}
                  {isLocalTurn && canChallenge && (
                    <>
                      <button
                        type="button"
                        className="button challenge-button"
                        disabled={
                          pendingAction || !!(online && !online.connected)
                        }
                        aria-keyshortcuts="C"
                        aria-label={`Challenge ${challengeOffender?.name ?? "opponent"}’s Wild Draw Four`}
                        onClick={() => act(api.challengeWild4)}
                      >
                        <AlertCircle size={15} aria-hidden="true" />
                        Challenge!
                      </button>
                      <button
                        type="button"
                        className="button pass-button secondary"
                        disabled={
                          pendingAction || !!(online && !online.connected)
                        }
                        aria-keyshortcuts="D"
                        onClick={() => act(api.drawCard)}
                      >
                        Accept +{game.pendingDraw}
                      </button>
                    </>
                  )}
                  {isLocalTurn &&
                    (canPass ? (
                      <button
                        className={`button pass-button ${canPlaySelected ? "secondary" : "primary"}`}
                        disabled={
                          pendingAction || !!(online && !online.connected)
                        }
                        aria-keyshortcuts="P"
                        onClick={() => act(api.pass)}
                      >
                        Pass <SkipForward size={16} />
                      </button>
                    ) : null)}
                  {canPlaySelected && (
                    <button
                      className="button primary play-selected"
                      onClick={() => {
                        const element =
                          hand.current?.querySelector<HTMLElement>(
                            `[data-hand-card="${selectedCard.id}"] .uno-card`,
                          );
                        if (element) select(selectedCard, element);
                      }}
                    >
                      <span className="play-card-label">
                        Play {selectedLabel}
                      </span>
                      <Play size={15} fill="currentColor" />
                    </button>
                  )}
                </div>
              )}
            {targetCard && (
              <div
                className="move-buttons target-actions"
                role="group"
                aria-label="Choose a player"
              >
                <button
                  type="button"
                  className="target-cancel"
                  aria-label={
                    targetCard.value === "wildTargetDraw2"
                      ? "Cancel targeted draw"
                      : "Cancel swap"
                  }
                  onClick={() => setTargetChoice(null)}
                >
                  <span>Cancel</span>
                  <X size={14} aria-hidden="true" />
                </button>
              </div>
            )}
            <TurnCue
              targetAction={
                targetCard
                  ? targetCard.value === "wildTargetDraw2"
                    ? "Who draws two?"
                    : "Swap hands with…"
                  : undefined
              }
              game={game}
              local={isLocalTurn}
              choosing={!!pendingWild}
              playableCount={playable.length}
              connected={!online || online.connected}
            />
            <div className="move-dock">
              <div
                className={`move-hint ${showMoveHint ? "" : "sr-only"}`}
                role="status"
              >
                {showMoveHint && (
                  <>
                    <span
                      className={`move-hint-badge ${online && !online.connected ? "is-offline" : "is-blocked"}`}
                      aria-hidden="true"
                    >
                      {online && !online.connected ? (
                        <WifiOff size={14} />
                      ) : (
                        <Ban size={14} />
                      )}
                    </span>
                    <span className="move-hint-body">
                      {selectedCard && selectedLabel && (
                        <strong>{selectedLabel}</strong>
                      )}
                      <small>
                        {moveHint || previewHint?.description || ""}
                      </small>
                    </span>
                    {selectedCard && (
                      <button
                        type="button"
                        className="inspection-dismiss"
                        aria-label="Clear card inspection"
                        onClick={() => setInspectedId(null)}
                      >
                        <X size={14} aria-hidden="true" />
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
          <div
            id={handNavigation.id}
            className="hand-scroll"
            ref={hand}
            role="region"
            aria-label="Cards. Use the left and right arrow keys to browse."
            onKeyDown={(event) => {
              if (
                !["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)
              )
                return;
              const buttons = Array.from(
                event.currentTarget.querySelectorAll<HTMLButtonElement>(
                  "button.uno-card",
                ),
              );
              const index = buttons.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              event.preventDefault();
              setInspectedId(null);
              const next =
                event.key === "Home"
                  ? 0
                  : event.key === "End"
                    ? buttons.length - 1
                    : (index +
                        (event.key === "ArrowRight" ? 1 : -1) +
                        buttons.length) %
                      buttons.length;
              const target = buttons[next];
              if (target) {
                // Keyboard intent reveals the final slot, even during hand reflow.
                target
                  .closest("[data-hand-card]")
                  ?.getAnimations()
                  .forEach((animation) => animation.cancel());
                target.focus({ preventScroll: true });
                revealHandCard(event.currentTarget, target);
              }
            }}
          >
            <div
              className={`hand-cards ${cards.length > 10 ? "large-hand" : ""}`}
              style={
                { "--hand-overlap": `${handFit.overlap}px` } as CSSProperties
              }
            >
              {localPlayer.eliminated && (
                <div className="mercy-knockout-card" role="status">
                  <NoMercyIcon size={32} />
                  <div>
                    <strong>Knocked out by the Mercy Rule</strong>
                    <small>
                      Reached {game.rules.eliminationHandLimit || 25} cards.
                    </small>
                  </div>
                </div>
              )}
              {cards.map((card, i) => {
                // Request locks block interaction without making the whole hand
                // briefly lose/reacquire its legal-card lift and color.
                const legal =
                  (cardChoices.get(card.id)?.length ?? 0) > 0 && !winner;
                const disabled =
                  !!pendingWild ||
                  !!winner ||
                  pendingAction ||
                  !!targetCard ||
                  !!(online && !online.connected);
                return (
                  <HandCard
                    key={card.id}
                    card={card}
                    index={i}
                    count={cards.length}
                    playable={legal}
                    disabled={disabled}
                    selected={inspectedId === card.id}
                    tabIndex={handNavigation.tabStop === card.id ? 0 : -1}
                    onFocus={() => {
                      handNavigation.setFocusedId(card.id);
                      setPreviewedId(card.id);
                      const element = hand.current?.querySelector<HTMLElement>(
                        `[data-hand-card="${card.id}"] .uno-card`,
                      );
                      if (hand.current && element?.matches(":focus-visible"))
                        revealHandCard(hand.current, element);
                    }}
                    onInspect={() =>
                      setInspectedId((id) => (id === card.id ? null : card.id))
                    }
                    onPlay={(element) => select(card, element)}
                    onLift={takeCard}
                    onDragChange={onDragChange}
                    playHint={getCardPlayHint(game, localPlayerIndex, card)}
                    onPreview={setPreviewedId}
                  />
                );
              })}
            </div>
          </div>
          {(handNavigation.edges.before || handNavigation.edges.after) && (
            <div
              className="hand-navigation"
              aria-label="Browse your hand"
              role="group"
            >
              <button
                className="hand-page hand-page-previous"
                aria-label="Show earlier cards"
                aria-controls={handNavigation.id}
                disabled={!handNavigation.edges.before}
                onClick={() => handNavigation.scroll(-1)}
              >
                <ChevronLeft size={24} aria-hidden="true" />
              </button>
              <button
                className="hand-page hand-page-next"
                aria-label="Show more cards"
                aria-controls={handNavigation.id}
                disabled={!handNavigation.edges.after}
                onClick={() => handNavigation.scroll(1)}
              >
                <ChevronRight size={24} aria-hidden="true" />
              </button>
            </div>
          )}
        </section>
      </main>
      {pendingWild && !phonePortrait && (
        <ColorPicker
          playerName={localPlayer.name}
          hand={cards.filter((card) => card.id !== pendingWild.id)}
          colors={getSideColors(game.flipSide)}
          onSelect={(color) => act(() => api.confirmWildColor(color))}
          roulette={!!game.pendingRoulette}
          onCancel={
            game.pendingRoulette
              ? undefined
              : () => {
                  pendingRef.current = false;
                  setPendingAction(false);
                  api.cancelWild();
                }
          }
        />
      )}
      {exit && (
        <ChoiceDialog
          title="Leave the table?"
          description={
            online
              ? "You’ll leave this room. The other players can keep their round going."
              : "This round will end. You can start a fresh one whenever you like."
          }
          actions={[
            {
              label: "Stay and play",
              variant: "secondary",
              onClick: () => setExit(false),
            },
            { label: "Leave table", variant: "primary", onClick: onReset },
          ]}
        />
      )}
      {choiceCard && playChoices.length > 0 && playChoice && (
        <CardPlayDialog
          card={choiceCard}
          choices={playChoices}
          mustDeclareUno={game.rules.mustDeclareUno}
          saidUno={localPlayer.saidUno}
          onClose={() => setPlayChoice(null)}
          onPlay={(lead, options) => commitCard(lead, options)}
        />
      )}
      {help && (
        <HowToPlayModal
          open={help}
          rules={game.rules}
          onClose={() => setHelp(false)}
          inGame={true}
        />
      )}
      <ReactionBurst burst={online?.latestBurst ?? null} />
      {winner && !exit && (
        <Modal
          title={winnerModalTitle}
          className={
            game.tableScore?.completedRounds
              ? "winner-modal has-table-score"
              : "winner-modal"
          }
        >
          {localWon && <VictoryBurst />}
          <div
            className="round-details"
            role="region"
            aria-label="Round results"
            tabIndex={0}
          >
            <RoundSummary game={game} localPlayerId={localPlayer.id} />
            {online?.room && (
              <RematchStatus
                room={online.room}
                playerId={online.playerId}
                starting={startingRematch}
                connected={online.connected}
              />
            )}
          </div>
          <div className="dialog-actions round-actions">
            {!online || online.room?.hostPlayerId === online.playerId ? (
              <button
                className="button primary"
                onClick={async () => {
                  setStartingRematch(true);
                  try {
                    if (!(await onDealAgain())) {
                      toast.error("Couldn’t start the next round. Try again.");
                    }
                  } catch {
                    toast.error("Couldn’t start the next round. Try again.");
                  } finally {
                    setStartingRematch(false);
                  }
                }}
                disabled={
                  startingRematch ||
                  returningToLobby ||
                  (!!online &&
                    (!online.connected ||
                      (online.room?.players.length ?? 0) < 2))
                }
              >
                {startingRematch
                  ? "Dealing cards…"
                  : online && (online.room?.players.length ?? 0) < 2
                    ? "Waiting for a player"
                    : game.tableScore?.matchWinnerId
                      ? "New match"
                      : "One more round"}
                <ArrowRight size={18} />
              </button>
            ) : (
              <button
                className={`button ${online.room?.players.find((p) => p.playerId === online.playerId)?.ready ? "secondary ready-active" : "primary"}`}
                aria-pressed={
                  !!online.room?.players.find(
                    (p) => p.playerId === online.playerId,
                  )?.ready
                }
                aria-label="Ready for the next round"
                onClick={() => act(() => void online.toggleReady())}
                disabled={startingRematch || pendingAction || !online.connected}
              >
                {startingRematch ? "Dealing…" : "Ready"}
                <Check size={17} />
              </button>
            )}
            {online && online.room?.hostPlayerId === online.playerId && (
              <button
                className="button secondary"
                disabled={
                  startingRematch || returningToLobby || !online.connected
                }
                onClick={async () => {
                  setReturningToLobby(true);
                  try {
                    if (!(await online.returnToLobby())) {
                      toast.error("Couldn’t return to the room. Try again.");
                    }
                  } catch {
                    toast.error("Couldn’t return to the room. Try again.");
                  } finally {
                    setReturningToLobby(false);
                  }
                }}
              >
                {returningToLobby ? "Returning to room…" : "Edit table"}
              </button>
            )}
            <button
              className="button secondary"
              disabled={startingRematch || returningToLobby}
              onClick={onReset}
            >
              Back to home
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
