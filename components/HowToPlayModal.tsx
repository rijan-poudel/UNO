// components/HowToPlayModal.tsx
// Ground-zero tactile, animated UNO table demonstration for new players.
"use client";

import {
  useState,
  useCallback,
  useEffect,
  useRef,
  type CSSProperties,
} from "react";
import {
  ArrowRight,
  ArrowLeft,
  CheckCircle2,
  RotateCw,
  RotateCcw,
  Trophy,
} from "lucide-react";
import Modal from "./Modal";
import UnoCard from "./UnoCard";
import CardSymbolGuide from "./CardSymbolGuide";
import PracticeHand from "./PracticeHand";
import PlayerAvatar from "./PlayerAvatar";
import RulesSummary from "./RulesSummary";
import { defaultRules, type GameRules } from "../types/rules";
import type { Card, CardColor, CardValue } from "../types/card";
import type { PlayerExpression } from "../lib/playerExpression";
import { playTableChime } from "../lib/tableChimes";
import styles from "./HowToPlayModal.module.css";

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
  onPracticeWithBots?: () => void;
  inGame?: boolean;
  rules?: Partial<GameRules>;
}

const TOTAL_STEPS = 5;

// Sample cards for interactive demonstrations
const CARD_MID_RED7: Card = { id: "demo-red-7", color: "red", value: "7" };
const CARD_HAND_RED3: Card = { id: "demo-red-3", color: "red", value: "3" };
const CARD_HAND_BLUE7: Card = { id: "demo-blue-7", color: "blue", value: "7" };
const CARD_HAND_GREEN2: Card = {
  id: "demo-green-2",
  color: "green",
  value: "2",
};

const CARD_MID_YELLOW4: Card = {
  id: "demo-yellow-4",
  color: "yellow",
  value: "4",
};
const CARD_HAND_GREEN9: Card = {
  id: "demo-green-9",
  color: "green",
  value: "9",
};
const CARD_HAND_WILD: Card = {
  id: "demo-wild-card",
  color: "wild",
  value: "wild",
};
const CARD_DREW_YELLOW1: Card = {
  id: "demo-drew-yellow-1",
  color: "yellow",
  value: "1",
};
const CARD_FINAL_RED5: Card = {
  id: "demo-final-red-5",
  color: "red",
  value: "5",
};

type TrickId = "reverse" | "skip" | "draw2" | "wild4";

interface TrickItem {
  id: TrickId;
  card: Card;
  name: string;
  tagline: string;
  desc: string;
  sound: "reverse" | "skip" | "draw2" | "wild4";
}

const TRICK_ITEMS: TrickItem[] = [
  {
    id: "reverse",
    card: { id: "trick-rev", color: "green", value: "reverse" },
    name: "Reverse",
    tagline: "Flips circle backwards",
    desc: "Normally turns go to Cleo. Reverse spins the entire circle backwards, so Alex is forced to play next!",
    sound: "reverse",
  },
  {
    id: "skip",
    card: { id: "trick-skip", color: "blue", value: "skip" },
    name: "Skip",
    tagline: "Blocks the next player",
    desc: "Cleo loses their turn completely! Play jumps right over Cleo straight to Alex.",
    sound: "skip",
  },
  {
    id: "draw2",
    card: { id: "trick-draw2", color: "yellow", value: "draw2" },
    name: "Draw Two (+2)",
    tagline: "Forces 2 penalty cards",
    desc: "Without stacking, Cleo draws 2 cards and misses their turn. Check your table’s draw-stacking rule above.",
    sound: "draw2",
  },
  {
    id: "wild4",
    card: { id: "trick-wild4", color: "wild", value: "wild4" },
    name: "Wild Draw 4 (+4)",
    tagline: "Color choice + 4 cards",
    desc: "Choose the next color. Without stacking, Cleo draws 4 cards and misses their turn.",
    sound: "wild4",
  },
];

function ClassicHowToPlayModal({
  open,
  onClose,
  onPracticeWithBots,
  inGame = false,
  rules = defaultRules,
}: HowToPlayModalProps) {
  const [step, setStep] = useState(0);
  const matchingHand = useRef<HTMLDivElement>(null);
  const drawDeck = useRef<HTMLButtonElement>(null);
  const finish = useRef<HTMLButtonElement>(null);

  // Turn Direction & Active Seat
  const [direction, setDirection] = useState<"clockwise" | "counter-clockwise">(
    "clockwise",
  );
  const [activeSeat, setActiveSeat] = useState<"you" | "cleo" | "alex">("you");

  // Step 1: Matching
  const [pileCardStep1, setPileCardStep1] = useState<Card>(CARD_MID_RED7);
  const [playedCardStep1Id, setPlayedCardStep1Id] = useState<string | null>(
    null,
  );
  const [matchStatus, setMatchStatus] = useState<string | null>(null);

  // Step 2: Stuck / Drawing / Wild
  const [pileCardStep2, setPileCardStep2] = useState<Card>(CARD_MID_YELLOW4);
  const [drawPhase, setDrawPhase] = useState<
    "choose" | "wild-color" | "drawn" | "complete"
  >("choose");
  const [drawStatus, setDrawStatus] = useState<string | null>(null);

  // Step 3: Trick Cards Tester
  const [activeTrick, setActiveTrick] = useState<TrickId>("reverse");
  const [trickPileCard, setTrickPileCard] = useState<Card>(TRICK_ITEMS[0].card);
  const [cleoStatus, setCleoStatus] = useState<string | null>(null);

  // Step 4: Calling UNO & Winning
  const [calledUno, setCalledUno] = useState(false);
  const [hasWon, setHasWon] = useState(false);
  useEffect(() => {
    if (hasWon) finish.current?.focus({ preventScroll: true });
  }, [hasWon]);

  // Step change helper
  const changeStep = useCallback((targetStep: number) => {
    const next = Math.max(0, Math.min(targetStep, TOTAL_STEPS - 1));
    setStep(next);
    setCalledUno(false);
    setHasWon(false);
    if (next === 0) {
      setDirection("clockwise");
      setActiveSeat("you");
    } else if (next === 1) {
      setPileCardStep1(CARD_MID_RED7);
      setPlayedCardStep1Id(null);
      setMatchStatus(null);
      setActiveSeat("you");
      setDirection("clockwise");
    } else if (next === 2) {
      setPileCardStep2(CARD_MID_YELLOW4);
      setDrawPhase("choose");
      setDrawStatus(null);
      setActiveSeat("you");
      setDirection("clockwise");
    } else if (next === 3) {
      setActiveTrick("reverse");
      setTrickPileCard(TRICK_ITEMS[0].card);
      setDirection("counter-clockwise");
      setActiveSeat("alex");
      setCleoStatus(null);
    } else if (next === 4) {
      setActiveSeat("you");
      setDirection("clockwise");
    }
  }, []);

  // Step 1: Matching Card Action
  const handlePlayMatchingCard = (card: Card) => {
    if (card.color === pileCardStep1.color) {
      playTableChime("cardPlay");
      setPileCardStep1(card);
      setPlayedCardStep1Id(card.id);
      setActiveSeat("cleo");
      setMatchStatus(
        "Nice! Played Red 3 (matched color Red). Your turn ends, play passes to Cleo.",
      );
    } else if (card.value === pileCardStep1.value) {
      playTableChime("cardPlay");
      setPileCardStep1(card);
      setPlayedCardStep1Id(card.id);
      setActiveSeat("cleo");
      setMatchStatus(
        "Great! Played Blue 7 (matched number 7). Your turn ends, play passes to Cleo.",
      );
    } else {
      setMatchStatus(
        "Cannot play Green 2. It has neither color Red nor number 7.",
      );
    }
  };

  const handleResetStep1 = () => {
    requestAnimationFrame(() =>
      matchingHand.current
        ?.querySelector<HTMLButtonElement>("button")
        ?.focus({ preventScroll: true }),
    );
    setPileCardStep1(CARD_MID_RED7);
    setPlayedCardStep1Id(null);
    setMatchStatus(null);
    setActiveSeat("you");
  };

  // Step 2: Draw from deck
  const handleDrawCard = () => {
    if (drawPhase !== "choose") return;
    playTableChime("draw");
    setDrawPhase("drawn");
    setDrawStatus(
      "You drew Yellow 1. Play this new card, or pass to keep it. You cannot play a card from your earlier hand after drawing.",
    );
  };

  // Step 2: Play drawn card
  const handlePlayDrawnCard = () => {
    if (drawPhase !== "drawn") return;
    playTableChime("cardPlay");
    setPileCardStep2(CARD_DREW_YELLOW1);
    setDrawPhase("complete");
    setActiveSeat("cleo");
    setDrawStatus(
      "Played Yellow 1! Your turn is complete, and play passes to Cleo.",
    );
  };

  // Step 2: Pick wild color
  const handleChooseWildColor = (color: CardColor) => {
    if (drawPhase !== "wild-color") return;
    playTableChime("wild");
    setDrawPhase("complete");
    setPileCardStep2({ id: "wild-played", color: "wild", value: "wild" });
    setActiveSeat("cleo");
    setDrawStatus(`${color.toUpperCase()} is now active. Cleo plays next.`);
  };

  // Step 3: Trigger Trick Card
  const handleSelectTrick = (trick: TrickItem) => {
    playTableChime(trick.sound);
    setActiveTrick(trick.id);
    setTrickPileCard(trick.card);

    if (trick.id === "reverse") {
      setDirection("counter-clockwise");
      setActiveSeat("alex");
      setCleoStatus(null);
    } else if (trick.id === "skip") {
      setDirection("clockwise");
      setActiveSeat("alex");
      setCleoStatus("SKIPPED!");
    } else if (trick.id === "draw2") {
      setDirection("clockwise");
      setActiveSeat("alex");
      setCleoStatus("+2 CARDS!");
    } else if (trick.id === "wild4") {
      setDirection("clockwise");
      setActiveSeat("alex");
      setCleoStatus("+4 CARDS!");
    }
  };

  // Step 4: Call UNO
  const handleDeclareUno = () => {
    playTableChime("uno");
    setCalledUno(true);
  };

  // Step 4: Play final card to win
  const handlePlayFinalWinningCard = () => {
    playTableChime("win");
    setHasWon(true);
  };

  // Dynamic Cleo card count in Step 3
  const cleoCount =
    step === 3
      ? activeTrick === "draw2"
        ? 6
        : activeTrick === "wild4"
          ? 8
          : 4
      : 4;

  // Derived player expressions
  const cleoExpression: PlayerExpression = cleoStatus
    ? "surprised"
    : activeSeat === "cleo"
      ? "happy"
      : "neutral";

  const alexExpression: PlayerExpression =
    activeSeat === "alex" ? "happy" : "neutral";

  const youExpression: PlayerExpression = hasWon
    ? "celebrate"
    : calledUno
      ? "happy"
      : "neutral";

  if (!open) return null;

  return (
    <Modal
      open={open}
      title="How to play"
      onClose={onClose}
      className={styles.modalBackdrop}
    >
      <div className={styles.modalContent}>
        {/* Stepper Dots */}
        <div className={styles.stepper}>
          <div
            className={styles.stepIndicators}
            role="navigation"
            aria-label="Steps"
            onKeyDown={(event) => {
              if (event.altKey || event.ctrlKey || event.metaKey) return;
              if (event.key !== "ArrowRight" && event.key !== "ArrowLeft")
                return;
              const buttons = Array.from(
                event.currentTarget.querySelectorAll("button"),
              );
              const index = buttons.indexOf(event.target as HTMLButtonElement);
              if (index < 0) return;
              event.preventDefault();
              const next = Math.max(
                0,
                Math.min(
                  index + (event.key === "ArrowRight" ? 1 : -1),
                  TOTAL_STEPS - 1,
                ),
              );
              if (next === index) return;
              changeStep(next);
              buttons[next]?.focus();
            }}
          >
            {Array.from({ length: TOTAL_STEPS }).map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Step ${i + 1}`}
                aria-current={i === step ? "step" : undefined}
                className={`${styles.stepDot} ${
                  i === step
                    ? styles.stepDotActive
                    : i < step
                      ? styles.stepDotCompleted
                      : ""
                }`}
                onClick={() => changeStep(i)}
              />
            ))}
          </div>
          <span className={styles.stepCounter}>
            Step {step + 1} of {TOTAL_STEPS}
          </span>
        </div>

        <details className={styles.currentRules}>
          <summary>
            {inGame ? "Rules at this table" : "Rules for your next round"}
          </summary>
          <RulesSummary rules={rules} />
        </details>
        <p className={styles.examplesNote}>
          These practice examples show basic play. Your table’s rules above
          decide how your round works.
        </p>
        {/* Live Table Arena: Authentic Petrol Stage */}
        <div className={styles.tableArena}>
          {/* Top Instruction Cue (matches game TurnCue style) */}
          <div className={styles.instructionBanner}>
            {step === 0 && (
              <div>
                <p className={styles.instructionTitle}>01 · The Whole Game</p>
                <p className={styles.instructionText}>
                  This practice table starts with <strong>7 cards each</strong>.
                  Players take turns in a <strong>circle</strong> putting 1 card
                  onto the pile.{" "}
                  <strong>First person to empty their hand wins!</strong>
                  {rules.scoring === "points" && (
                    <>
                      {" "}
                      Each round’s winner takes the points left in every other
                      hand. First to{" "}
                      <strong>{rules.pointsTarget} points</strong> wins the
                      match.
                    </>
                  )}
                </p>
              </div>
            )}
            {step === 1 && (
              <div>
                <p className={styles.instructionTitle}>
                  02 · The Matching Rule
                </p>
                <p className={styles.instructionText}>
                  Look at the center card. On your turn, play a card matching
                  either the <strong>SAME COLOR</strong> or the{" "}
                  <strong>SAME NUMBER</strong>. Tap a card below!
                </p>
              </div>
            )}
            {step === 2 && (
              <div>
                <p className={styles.instructionTitle}>
                  03 · Stuck? Draw or go Wild
                </p>
                <p className={styles.instructionText}>
                  No match? Tap the <strong>Draw Deck</strong> to take 1 card.
                  Or play a <strong>Wild Card</strong> to switch to any color
                  you choose!
                </p>
              </div>
            )}
            {step === 3 && (
              <div>
                <p className={styles.instructionTitle}>
                  04 · Trick Cards (Reverse &amp; Skip)
                </p>
                <p className={styles.instructionText}>
                  Disrupt your opponents! Tap each card below to see how it
                  affects turn order around the table:
                </p>
              </div>
            )}
            {step === 4 && (
              <div>
                <p className={styles.instructionTitle}>
                  05 · Call &ldquo;UNO!&rdquo; &amp; Win
                </p>
                <p className={styles.instructionText}>
                  &ldquo;Uno&rdquo; is Spanish for <strong>ONE</strong>. When
                  you hold <strong>only 1 card left</strong>, tap the UNO button
                  before anyone catches you!
                </p>
              </div>
            )}
          </div>

          {/* Opponents Row at Top of Table */}
          <div className={styles.opponentsRow}>
            {/* Cleo Seat (Top Left) */}
            <div
              className={`${styles.opponentSeat} ${
                activeSeat === "cleo" ? styles.opponentSeatActive : ""
              }`}
            >
              {/* Face-down cards fan */}
              <div className={styles.opponentCardsFan} aria-hidden="true">
                {Array.from({ length: Math.min(5, cleoCount) }).map((_, i) => (
                  <div
                    key={i}
                    className={styles.opponentMiniCard}
                    style={
                      {
                        "--rot": `${(i - (Math.min(5, cleoCount) - 1) / 2) * 8}deg`,
                      } as CSSProperties
                    }
                  >
                    <UnoCard
                      card={{ id: `c-${i}`, color: "wild", value: "wild" }}
                      faceDown
                      sizeMultiplier={0.46}
                    />
                  </div>
                ))}
              </div>

              {/* Real Game Player Label with Avatar */}
              <div className={styles.seatLabelPill}>
                <PlayerAvatar
                  seed="cleo"
                  avatarId="portrait-1"
                  isBot
                  expression={cleoExpression}
                />
                <div className={styles.seatMeta}>
                  <strong className={styles.seatName}>Cleo</strong>
                  <span className={styles.seatCount}>{cleoCount} cards</span>
                </div>
                {activeSeat === "cleo" && (
                  <span className={styles.activeTurnPill}>Turn</span>
                )}
              </div>

              {/* Status Badge on Cleo (Skip / +2 / +4) */}
              {step === 3 && cleoStatus && (
                <div className={styles.statusPopBadge}>{cleoStatus}</div>
              )}
            </div>

            {/* Center Direction Indicator */}
            <div
              className={`${styles.directionPill} ${
                direction === "counter-clockwise"
                  ? styles.directionPillReversed
                  : ""
              }`}
            >
              {direction === "clockwise" ? (
                <>
                  <RotateCw size={13} className={styles.spinIconCw} />
                  <span>Clockwise (You → Cleo → Alex)</span>
                </>
              ) : (
                <>
                  <RotateCcw size={13} className={styles.spinIconCcw} />
                  <span className={styles.reversedHighlight}>
                    REVERSED! (You → Alex → Cleo)
                  </span>
                </>
              )}
            </div>

            {/* Alex Seat (Top Right) */}
            <div
              className={`${styles.opponentSeat} ${
                activeSeat === "alex" ? styles.opponentSeatActive : ""
              }`}
            >
              {/* Face-down cards fan */}
              <div className={styles.opponentCardsFan} aria-hidden="true">
                <div
                  className={styles.opponentMiniCard}
                  style={{ "--rot": "-8deg" } as CSSProperties}
                >
                  <UnoCard
                    card={{ id: "a1", color: "wild", value: "wild" }}
                    faceDown
                    sizeMultiplier={0.46}
                  />
                </div>
                <div
                  className={styles.opponentMiniCard}
                  style={{ "--rot": "4deg" } as CSSProperties}
                >
                  <UnoCard
                    card={{ id: "a2", color: "wild", value: "wild" }}
                    faceDown
                    sizeMultiplier={0.46}
                  />
                </div>
              </div>

              {/* Real Game Player Label with Avatar */}
              <div className={styles.seatLabelPill}>
                <PlayerAvatar
                  seed="alex"
                  avatarId="portrait-3"
                  isBot
                  expression={alexExpression}
                />
                <div className={styles.seatMeta}>
                  <strong className={styles.seatName}>Alex</strong>
                  <span className={styles.seatCount}>3 cards</span>
                </div>
                {activeSeat === "alex" && (
                  <span className={styles.activeTurnPill}>Turn</span>
                )}
              </div>
            </div>
          </div>

          {/* Center Table (Orbit Track + Draw Deck & Center Discard Pile) */}
          <div className={styles.centerTableWrapper}>
            {/* SVG Orbit Track showing table circulation */}
            <svg
              className={styles.orbitSvg}
              viewBox="0 0 460 160"
              fill="none"
              aria-hidden="true"
            >
              <ellipse
                cx="230"
                cy="80"
                rx="195"
                ry="65"
                className={`${styles.orbitEllipse} ${
                  direction === "counter-clockwise"
                    ? styles.orbitEllipseReversed
                    : ""
                }`}
              />
              {direction === "clockwise" ? (
                <>
                  <path
                    d="M 120 45 L 140 32 L 124 24"
                    className={styles.orbitArrow}
                  />
                  <path
                    d="M 335 24 L 350 32 L 335 45"
                    className={styles.orbitArrow}
                  />
                  <path
                    d="M 245 146 L 225 138 L 245 130"
                    className={styles.orbitArrow}
                  />
                </>
              ) : (
                <>
                  <path
                    d="M 140 45 L 120 32 L 138 24"
                    className={styles.orbitArrowReversed}
                  />
                  <path
                    d="M 350 24 L 335 32 L 350 45"
                    className={styles.orbitArrowReversed}
                  />
                  <path
                    d="M 215 146 L 235 138 L 215 130"
                    className={styles.orbitArrowReversed}
                  />
                </>
              )}
            </svg>

            <div className={styles.centerPiles}>
              {/* Draw Deck */}
              <div className={styles.pileContainer}>
                <span className={styles.pileLabel}>Draw deck</span>
                {step === 2 && drawPhase === "choose" ? (
                  <button
                    type="button"
                    className={styles.deckTapBtn}
                    ref={drawDeck}
                    onClick={handleDrawCard}
                    aria-label="Draw 1 card from deck"
                  >
                    <div className={styles.deckPhysicalStack}>
                      <UnoCard
                        card={{
                          id: "draw-deck-top",
                          color: "wild",
                          value: "wild",
                        }}
                        faceDown
                        sizeMultiplier={0.76}
                      />
                    </div>
                    <span className={styles.deckPulseBadge}>Tap to Draw</span>
                  </button>
                ) : (
                  <div className={styles.deckPhysicalStack}>
                    <UnoCard
                      card={{
                        id: "draw-pile-static",
                        color: "wild",
                        value: "wild",
                      }}
                      faceDown
                      sizeMultiplier={0.76}
                    />
                  </div>
                )}
              </div>

              {/* Discard Pile */}
              <div className={styles.pileContainer}>
                <span className={styles.pileLabel}>Center pile</span>
                <div
                  key={
                    step === 1
                      ? pileCardStep1.id
                      : step === 2
                        ? pileCardStep2.id
                        : step === 3
                          ? trickPileCard.id
                          : step === 4 && hasWon
                            ? CARD_FINAL_RED5.id
                            : "pile-static"
                  }
                  className={styles.discardPileCard}
                >
                  <UnoCard
                    card={
                      step === 1
                        ? pileCardStep1
                        : step === 2
                          ? pileCardStep2
                          : step === 3
                            ? trickPileCard
                            : step === 4 && hasWon
                              ? CARD_FINAL_RED5
                              : CARD_MID_RED7
                    }
                    sizeMultiplier={0.8}
                  />
                </div>
              </div>
            </div>
          </div>

          {/* Player Hand / Interaction Area at Bottom */}
          <div className={styles.playerArea}>
            {/* STEP 0: Whole Game Intro */}
            {step === 0 && (
              <div className={styles.step0Container}>
                <div className={styles.yourSeatRow}>
                  <div className={styles.seatLabelPillActive}>
                    <PlayerAvatar
                      seed="you"
                      avatarId="portrait-0"
                      expression={youExpression}
                    />
                    <div className={styles.seatMeta}>
                      <strong className={styles.seatName}>You</strong>
                      <span className={styles.seatCount}>7 cards (start)</span>
                    </div>
                    <span className={styles.activeTurnPill}>Your Turn</span>
                  </div>
                </div>

                <div className={styles.fannedHandRow}>
                  {[1, 2, 3, 4, 5, 6, 7].map((num, i) => (
                    <div
                      key={num}
                      style={{
                        margin: "0 -8px",
                        transform: `rotate(${(i - 3) * 4}deg) translateY(${Math.abs(i - 3) * 2}px)`,
                      }}
                    >
                      <UnoCard
                        card={{
                          id: `p0-${num}`,
                          color: i % 2 === 0 ? "red" : "blue",
                          value: String(num) as CardValue,
                        }}
                        sizeMultiplier={0.68}
                      />
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* STEP 1: Matching Color or Number */}
            {step === 1 && (
              <div className={styles.stepInteractiveContainer}>
                <div className={styles.handHeaderRow}>
                  <span className={styles.playerLabel}>
                    {playedCardStep1Id
                      ? "Card played into center pile!"
                      : "Your hand · Tap a matching card:"}
                  </span>
                  {playedCardStep1Id && (
                    <button
                      type="button"
                      className={styles.resetHandBtn}
                      onClick={handleResetStep1}
                      autoFocus
                    >
                      <RotateCcw size={12} />
                      Reset Hand
                    </button>
                  )}
                </div>

                <div className={styles.playerHandRow} ref={matchingHand}>
                  {playedCardStep1Id !== CARD_HAND_RED3.id && (
                    <button
                      type="button"
                      className={styles.handCardBtn}
                      onClick={() => handlePlayMatchingCard(CARD_HAND_RED3)}
                      disabled={playedCardStep1Id !== null}
                    >
                      <UnoCard
                        card={CARD_HAND_RED3}
                        sizeMultiplier={0.76}
                        isPlayable={playedCardStep1Id === null}
                      />
                      <span
                        className={`${styles.cardHintTag} ${styles.cardHintColor}`}
                      >
                        Same Color (Red)
                      </span>
                    </button>
                  )}

                  {playedCardStep1Id !== CARD_HAND_BLUE7.id && (
                    <button
                      type="button"
                      className={styles.handCardBtn}
                      onClick={() => handlePlayMatchingCard(CARD_HAND_BLUE7)}
                      disabled={playedCardStep1Id !== null}
                    >
                      <UnoCard
                        card={CARD_HAND_BLUE7}
                        sizeMultiplier={0.76}
                        isPlayable={playedCardStep1Id === null}
                      />
                      <span
                        className={`${styles.cardHintTag} ${styles.cardHintNumber}`}
                      >
                        Same Number (7)
                      </span>
                    </button>
                  )}

                  <button
                    type="button"
                    className={styles.handCardBtn}
                    onClick={() => handlePlayMatchingCard(CARD_HAND_GREEN2)}
                    disabled={playedCardStep1Id !== null}
                  >
                    <UnoCard
                      card={CARD_HAND_GREEN2}
                      sizeMultiplier={0.76}
                      disabled
                    />
                    <span
                      className={`${styles.cardHintTag} ${styles.cardHintDisabled}`}
                    >
                      No match
                    </span>
                  </button>
                </div>

                {matchStatus && (
                  <div className={styles.feedbackBanner} role="status">
                    <span>{matchStatus}</span>
                  </div>
                )}
              </div>
            )}

            {/* STEP 2: Stuck? Draw or Wild */}
            {step === 2 && (
              <div className={styles.stepInteractiveContainer}>
                {drawPhase === "choose" ? (
                  <>
                    <span className={styles.playerLabel}>
                      No match for Yellow 4! Draw a card or drop a Wild:
                    </span>
                    <div className={styles.playerHandRow}>
                      <button
                        type="button"
                        className={styles.handCardBtn}
                        onClick={() => {
                          setDrawPhase("wild-color");
                          setDrawStatus(
                            "Choose a color to finish playing your Wild.",
                          );
                        }}
                      >
                        <UnoCard
                          card={CARD_HAND_WILD}
                          sizeMultiplier={0.76}
                          isPlayable
                        />
                        <span
                          className={`${styles.cardHintTag} ${styles.cardHintWild}`}
                        >
                          Play Wild Card
                        </span>
                      </button>

                      <button
                        type="button"
                        className={styles.handCardBtn}
                        disabled
                      >
                        <UnoCard
                          card={CARD_HAND_GREEN9}
                          sizeMultiplier={0.76}
                          disabled
                        />
                        <span
                          className={`${styles.cardHintTag} ${styles.cardHintDisabled}`}
                        >
                          Green 9 (No match)
                        </span>
                      </button>
                    </div>
                  </>
                ) : drawPhase === "drawn" ? (
                  <div className={styles.drawnCardActionRow}>
                    <button
                      type="button"
                      className={styles.handCardBtn}
                      onClick={handlePlayDrawnCard}
                      autoFocus
                    >
                      <UnoCard
                        card={CARD_DREW_YELLOW1}
                        sizeMultiplier={0.78}
                        isPlayable
                      />
                      <span
                        className={`${styles.cardHintTag} ${styles.cardHintNumber}`}
                      >
                        Tap to play Yellow 1!
                      </span>
                    </button>
                    <button
                      type="button"
                      className={styles.resetHandBtn}
                      onClick={() => {
                        if (drawPhase !== "drawn") return;
                        setDrawPhase("complete");
                        setActiveSeat("cleo");
                        setDrawStatus(
                          "You kept Yellow 1 and passed. Cleo plays next.",
                        );
                      }}
                    >
                      Pass
                    </button>
                  </div>
                ) : drawPhase === "wild-color" ? (
                  <div className={styles.wildChoiceRow}>
                    <span className={styles.playerLabel}>
                      Choose next color:
                    </span>
                    <div
                      className={styles.colorPickerRow}
                      role="group"
                      aria-label="Choose the Wild color"
                    >
                      <button
                        type="button"
                        className={`${styles.colorDisc} ${styles.colorDiscRed}`}
                        onClick={() => handleChooseWildColor("red")}
                        aria-label="Red"
                        autoFocus
                      />
                      <button
                        type="button"
                        className={`${styles.colorDisc} ${styles.colorDiscYellow}`}
                        onClick={() => handleChooseWildColor("yellow")}
                        aria-label="Yellow"
                      />
                      <button
                        type="button"
                        className={`${styles.colorDisc} ${styles.colorDiscGreen}`}
                        onClick={() => handleChooseWildColor("green")}
                        aria-label="Green"
                      />
                      <button
                        type="button"
                        className={`${styles.colorDisc} ${styles.colorDiscBlue}`}
                        onClick={() => handleChooseWildColor("blue")}
                        aria-label="Blue"
                      />
                    </div>
                  </div>
                ) : null}

                {drawPhase === "complete" && (
                  <button
                    type="button"
                    className={styles.resetHandBtn}
                    onClick={() => {
                      changeStep(2);
                      requestAnimationFrame(() =>
                        drawDeck.current?.focus({ preventScroll: true }),
                      );
                    }}
                    autoFocus
                  >
                    <RotateCcw size={12} />
                    Try again
                  </button>
                )}
                {drawStatus && (
                  <div className={styles.feedbackBanner} role="status">
                    <span>{drawStatus}</span>
                  </div>
                )}
              </div>
            )}

            {/* STEP 3: Trick Cards Tester */}
            {step === 3 && (
              <div className={styles.stepTrickContainer}>
                <div className={styles.trickCardsGrid}>
                  {TRICK_ITEMS.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className={`${styles.trickCardBox} ${
                        activeTrick === item.id ? styles.trickCardBoxActive : ""
                      }`}
                      onClick={() => handleSelectTrick(item)}
                    >
                      <UnoCard card={item.card} sizeMultiplier={0.58} />
                      <span className={styles.trickCardName}>{item.name}</span>
                      <span className={styles.trickCardTagline}>
                        {item.tagline}
                      </span>
                    </button>
                  ))}
                </div>

                {/* Selected trick live explanation */}
                <div className={styles.trickDetailBanner}>
                  {TRICK_ITEMS.find((t) => t.id === activeTrick)?.desc}
                </div>
              </div>
            )}

            {/* STEP 4: Calling UNO & Winning */}
            {step === 4 && (
              <div className={styles.stepUnoContainer}>
                {!calledUno ? (
                  <div className={styles.unoActionBox}>
                    <div className={styles.yourSeatRow}>
                      <div className={styles.seatLabelPillActive}>
                        <PlayerAvatar
                          seed="you"
                          avatarId="portrait-0"
                          expression="thinking"
                        />
                        <div className={styles.seatMeta}>
                          <strong className={styles.seatName}>You</strong>
                          <span className={styles.seatCount}>1 card left!</span>
                        </div>
                      </div>
                    </div>

                    <div
                      style={{
                        display: "flex",
                        justifyContent: "center",
                        margin: "4px 0",
                      }}
                    >
                      <UnoCard card={CARD_FINAL_RED5} sizeMultiplier={0.74} />
                    </div>
                    <button
                      type="button"
                      className="button primary"
                      onClick={handleDeclareUno}
                    >
                      CALL UNO!
                    </button>
                  </div>
                ) : !hasWon ? (
                  <div className={styles.unoActionBox}>
                    <div className={styles.unoSuccessBanner} role="status">
                      <CheckCircle2 size={18} className={styles.successIcon} />
                      <span>UNO CALLED! Protected from penalty!</span>
                    </div>

                    <p className={styles.unoSuccessSubtext}>
                      Now tap your last card to play it and win the round!
                    </p>

                    <button
                      type="button"
                      className={styles.handCardBtn}
                      onClick={handlePlayFinalWinningCard}
                    >
                      <UnoCard
                        card={CARD_FINAL_RED5}
                        sizeMultiplier={0.78}
                        isPlayable
                      />
                      <span
                        className={`${styles.cardHintTag} ${styles.cardHintWinning}`}
                      >
                        Play final card to Win!
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className={styles.readyLaunchScreen}>
                    <div className={styles.victoryBanner} role="status">
                      <Trophy size={24} className={styles.trophyIcon} />
                      <span>YOU WIN! CONGRATULATIONS!</span>
                    </div>

                    {!inGame && onPracticeWithBots && (
                      <button
                        type="button"
                        className="button primary"
                        onClick={onPracticeWithBots}
                      >
                        Play with bots
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </div>
      {/* Footer Navigation Controls */}
      <div className={styles.footer}>
        <button
          type="button"
          className={styles.btnNavBack}
          onClick={() => changeStep(step - 1)}
          disabled={step === 0}
        >
          <ArrowLeft size={14} style={{ marginRight: 4 }} />
          Back
        </button>

        {step < TOTAL_STEPS - 1 ? (
          <button
            type="button"
            className={styles.btnNavNext}
            onClick={() => changeStep(step + 1)}
          >
            Next
            <ArrowRight size={16} />
          </button>
        ) : (
          <button
            type="button"
            ref={finish}
            className={styles.btnNavDone}
            onClick={onClose}
          >
            {inGame ? "Back to table" : "Done"}
          </button>
        )}
      </div>
    </Modal>
  );
}

export default function HowToPlayModal(props: HowToPlayModalProps) {
  const mode = props.rules?.gameMode ?? "classic";
  if (mode === "classic") return <ClassicHowToPlayModal {...props} />;
  if (mode === "flip") {
    return (
      <Modal
        open={props.open}
        title="How to play UNO Flip"
        onClose={props.onClose}
        className="settings-modal friend-picker-modal"
      >
        <div className="settings-panel">
          <p>
            Every card has two sides: the <strong>Light Side</strong> (red,
            yellow, green, blue) and the tougher <strong>Dark Side</strong>{" "}
            (pink, teal, orange, purple).
          </p>
          <p>
            Play a <strong>Flip</strong> card to turn every hand and pile over
            to the opposite side at once. Dark Side specials include{" "}
            <strong>Draw Five</strong>, <strong>Skip Everyone</strong>, and{" "}
            <strong>Wild Draw Color</strong> — pick a color and the next player
            keeps drawing until they hit it.
          </p>
          <details className={styles.currentRules}>
            <summary>
              {props.inGame
                ? "Rules at this table"
                : "Rules for your next round"}
            </summary>
            <RulesSummary rules={props.rules ?? {}} includeBots />
          </details>
        </div>
        <div className="modal-footer">
          <button className="button primary" onClick={props.onClose}>
            Done
          </button>
        </div>
      </Modal>
    );
  }
  const mercy = mode === "no_mercy";
  return (
    <Modal
      open={props.open}
      title="How to play"
      onClose={props.onClose}
      className="settings-modal friend-picker-modal"
    >
      <div className="settings-panel">
        <p>
          {mercy
            ? "Match a color, number or symbol."
            : "Play any card. No color matching or color choice."}
        </p>
        <CardSymbolGuide mode={mercy ? "no_mercy" : "all_wild"} />
        <PracticeHand mode={mercy ? "no_mercy" : "all_wild"} />
        <details className={styles.currentRules}>
          <summary>
            {props.inGame ? "Rules at this table" : "Rules for your next round"}
          </summary>
          <RulesSummary rules={props.rules ?? {}} includeBots />
        </details>
        <a
          className="settings-link"
          href={
            mercy
              ? "https://service.mattel.com/instruction_sheets/HVW18-Eng.pdf"
              : "https://service.mattel.com/instruction-sheets/files/HHL33_UNO%20All%20Wild%5BEnglish%20%28non-US%29%20_%20French%20_%20German%20_%20Dutch%20_%20Italian%20_%20Spanish%20_%20Portuguese%5D%5B7LA%5DPDF.pdf"
          }
          target="_blank"
          rel="noreferrer"
        >
          Mattel instruction sheet <ArrowRight size={16} />
        </a>
      </div>
      <div className="modal-footer">
        <button className="button primary" onClick={props.onClose}>
          Done
        </button>
      </div>
    </Modal>
  );
}
