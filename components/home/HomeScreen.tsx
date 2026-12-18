// A quiet game title screen: one immediate Play action and room choices.
"use client";
import {
  useId,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { ArrowRight, Info, X } from "lucide-react";
import type { GameRules } from "../../types/rules";
import { getTableMood, matchesPreset } from "../../lib/rulePresets";
import {
  dismissOnboarding,
  getOnboardingDismissed,
  getServerOnboardingDismissed,
  subscribeOnboarding,
} from "../../lib/onboarding";
import {
  getFavoriteProfiles,
  getAllProfiles,
  subscribeRuleProfiles,
  setActiveProfileId,
  getActiveProfileId,
  getRuleProfilesRevision,
  getServerRuleProfilesRevision,
  getRuleSetLabel,
} from "../../lib/customRuleProfiles";
import UnoCard from "../UnoCard";
import type { Card } from "../../types/card";
import type { GameState } from "../../types/game";

interface Props {
  savedGame?: GameState | null;
  onResume?: () => void;
  rules: Partial<GameRules>;
  controls: ReactNode;
  onQuickPlay: () => void;
  onJoin: () => void;
  onCreateRoom: () => void;
  onRulesChange?: (rules: Partial<GameRules>) => void;
}
const CLASSIC_TITLE_CARDS: Card[] = [
  { id: "title-blue", color: "blue", value: "5" },
  { id: "title-green", color: "green", value: "reverse" },
  { id: "title-yellow", color: "yellow", value: "7" },
  { id: "title-red", color: "red", value: "draw2" },
];
const NO_MERCY_TITLE_CARDS: Card[] = [
  { id: "nm-discard", color: "red", value: "discardAll" },
  { id: "nm-skip", color: "green", value: "skipEveryone" },
  { id: "nm-draw4", color: "yellow", value: "draw4" },
  { id: "nm-draw10", color: "wild", value: "wildDraw10" },
];
const ALL_WILD_TITLE_CARDS: Card[] = [
  { id: "wild-base", color: "wild", value: "wild" },
  { id: "wild-skip", color: "wild", value: "skip" },
  { id: "wild-swap", color: "wild", value: "wildForcedSwap" },
  { id: "wild-target", color: "wild", value: "wildTargetDraw2" },
];
const QUICK_START_STEPS = [
  {
    title: "Tap or slide a matching card",
    body: "Match the top discard's color, number, or symbol. No match? Tap the deck to draw.",
  },
  {
    title: "Call UNO at 1 card left",
    body: "Press UNO! (or U on your keyboard) before playing down to 1 card so rivals can't catch you.",
  },
  {
    title: "Play solo bots or private rooms",
    body: "Hit Play for an instant table against smart bots, or create a 6-seat room to invite friends.",
  },
] as const;

export default function HomeScreen(props: Props) {
  const infoId = useId();
  const quickPlayHintId = useId();
  const [onboardingStep, setOnboardingStep] = useState(0);
  const onboardingDismissed = useSyncExternalStore(
    subscribeOnboarding,
    getOnboardingDismissed,
    getServerOnboardingDismissed,
  );
  useSyncExternalStore(
    subscribeRuleProfiles,
    getRuleProfilesRevision,
    getServerRuleProfilesRevision,
  );
  const favorites = getFavoriteProfiles();
  const activeId = getActiveProfileId();
  const profiles = getAllProfiles();
  const activeProfile =
    profiles.find(
      (p) => p.id === activeId && matchesPreset(props.rules, p.rules),
    ) ?? profiles.find((p) => matchesPreset(props.rules, p.rules));
  const currentMode = props.rules.gameMode ?? activeProfile?.rules.gameMode;
  const activeName = activeProfile?.name ?? getRuleSetLabel(props.rules);
  const titleCards =
    currentMode === "no_mercy"
      ? NO_MERCY_TITLE_CARDS
      : currentMode === "all_wild"
        ? ALL_WILD_TITLE_CARDS
        : CLASSIC_TITLE_CARDS;

  return (
    <div
      className={`launch-screen mood-${getTableMood(props.rules)}${props.savedGame ? " has-saved-round" : ""}`}
      data-design-contract="color-play"
    >
      <div className="launch-header">{props.controls}</div>
      <main className="launch-main">
        <div className="launch-heading">
          <h1>
            UNO<span aria-hidden="true">.</span>
          </h1>
          <p>Your table. Your rules.</p>
          <div className="title-card-fan" aria-hidden="true">
            {titleCards.map((card, index) => (
              <span
                key={card.id}
                style={{ "--title-i": index } as CSSProperties}
              >
                <UnoCard card={card} />
              </span>
            ))}
          </div>
        </div>
        <section className="launch-play" aria-label="Choose how to play">
          {props.savedGame && (
            <button className="launch-resume" onClick={props.onResume}>
              <span className="launch-resume-card" aria-hidden="true">
                <UnoCard
                  card={
                    props.savedGame.discardPile[
                      props.savedGame.discardPile.length - 1
                    ]
                  }
                  sizeMultiplier={0.32}
                />
              </span>
              <span>
                <strong>Resume your round</strong>
                <small>
                  {
                    props.savedGame.players.find((player) => !player.isBot)
                      ?.hand.length
                  }{" "}
                  cards in hand · {props.savedGame.players.length} players
                </small>
              </span>
              <ArrowRight size={20} aria-hidden="true" />
            </button>
          )}
          <div className="launch-mode-picker">
            <div
              className="launch-presets"
              role="group"
              aria-label="Choose your game"
            >
              {favorites.map((item) => {
                const isSelected = activeProfile?.id === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={isSelected}
                    className="launch-preset-btn"
                    onClick={() => {
                      setActiveProfileId(item.id);
                      props.onRulesChange?.({
                        ...item.rules,
                        startingHandSize: item.rules.startingHandSize ?? 7,
                        maxPlayers:
                          item.rules.maxPlayers ??
                          (item.rules.gameMode === "no_mercy" ? 6 : 10),
                        botDifficulty: props.rules.botDifficulty ?? "standard",
                      });
                    }}
                  >
                    {item.isOriginal
                      ? item.id === "classic"
                        ? "Classic UNO"
                        : item.id === "no_mercy"
                          ? "No Mercy"
                          : "All Wild"
                      : item.name}
                  </button>
                );
              })}
            </div>
            <button
              type="button"
              className="launch-mode-info"
              popoverTarget={infoId}
              aria-label={`About ${activeName}`}
            >
              <Info size={18} aria-hidden="true" />
            </button>
            <div className="launch-mode-popover" id={infoId} popover="auto">
              <strong>{activeName}</strong>
              <p>{activeProfile?.description ?? "Your saved game rules."}</p>
            </div>
          </div>
          <button
            className="button primary launch-primary"
            aria-describedby={quickPlayHintId}
            onClick={props.onQuickPlay}
          >
            {props.savedGame ? "New round" : "Play"}
          </button>
          <p id={quickPlayHintId} className="launch-path-hint">
            Solo table with bots · {activeName}
          </p>
          <p className="launch-rooms-heading">Or play online with friends</p>
          <div className="launch-rooms">
            <button className="button secondary" onClick={props.onCreateRoom}>
              Create a room
            </button>
            <button className="button secondary" onClick={props.onJoin}>
              Join a room
            </button>
          </div>
          {!onboardingDismissed && (
            <aside
              className="launch-onboarding"
              aria-label="Quick start guide"
            >
              <div className="launch-onboarding-head">
                <span className="launch-onboarding-step">
                  Quick guide · {onboardingStep + 1} of {QUICK_START_STEPS.length}
                </span>
                <button
                  type="button"
                  className="launch-onboarding-skip"
                  aria-label="Skip quick guide"
                  onClick={dismissOnboarding}
                >
                  Skip
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
              <strong className="launch-onboarding-title">
                {QUICK_START_STEPS[onboardingStep].title}
              </strong>
              <p className="launch-onboarding-body">
                {QUICK_START_STEPS[onboardingStep].body}
              </p>
              <div className="launch-onboarding-actions">
                <div className="launch-onboarding-dots" aria-hidden="true">
                  {QUICK_START_STEPS.map((step, i) => (
                    <span
                      key={step.title}
                      className={i === onboardingStep ? "is-active" : undefined}
                    />
                  ))}
                </div>
                {onboardingStep < QUICK_START_STEPS.length - 1 ? (
                  <button
                    type="button"
                    className="launch-onboarding-next"
                    onClick={() => setOnboardingStep((s) => s + 1)}
                  >
                    Next
                    <ArrowRight size={14} aria-hidden="true" />
                  </button>
                ) : (
                  <button
                    type="button"
                    className="launch-onboarding-next"
                    onClick={dismissOnboarding}
                  >
                    Got it
                  </button>
                )}
              </div>
            </aside>
          )}
        </section>
      </main>
    </div>
  );
}
