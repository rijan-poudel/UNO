// Native-only offline Wi-Fi / hotspot multiplayer lobby.
// Allows phones to host or join right on a hotspot with zero internet data.
"use client";

import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowRight,
  Check,
  Copy,
  Plus,
  RefreshCw,
  Settings,
  SlidersHorizontal,
  Sparkles,
  Wifi,
  X,
} from "lucide-react";
import { toast } from "sonner";
import type { RoomSnapshot } from "../types/multiplayer";
import type { GameRules } from "../types/rules";
import {
  formatLocalLanJoinUrl,
  type LocalLanHostInfo,
  type LocalLanPeer,
} from "../lib/localLanProtocol";
import type { LocalLanRole } from "../hooks/useUnoLocalLanGame";
import { getRuleSetLabel } from "../lib/customRuleProfiles";
import { getTableMood } from "../lib/rulePresets";
import { getLocalLanPlugin } from "../lib/localLanBridge";
import { playReactionFeedback } from "../lib/reactionSound";
import SetupShell from "./SetupShell";
import { CountBadge, SetupIntro } from "./ui/PageChrome";
import PlayerAvatar from "./PlayerAvatar";
import LocalLanQr from "./LocalLanQr";
import ReactionBurst, { type BurstEvent } from "./ReactionBurst";

interface Props {
  rules: Partial<GameRules>;
  role: LocalLanRole;
  hostInfo: LocalLanHostInfo | null;
  discoveredPeers: LocalLanPeer[];
  discovering: boolean;
  busy: boolean;
  room: RoomSnapshot | null;
  playerId: string | null;
  error: string | null;
  controls?: ReactNode;
  onBack: () => void;
  onOpenRules: () => void;
  onHostTable: () => Promise<boolean>;
  onJoinTable: (addressOrUrl: string) => Promise<boolean>;
  onStartDiscovery: () => Promise<void>;
  onStopDiscovery: () => Promise<void>;
  onLeaveRoom: () => Promise<boolean>;
  onStartGame: () => Promise<boolean>;
  onAddBotSeat: () => Promise<boolean>;
  onKickPlayer: (playerId: string) => Promise<boolean>;
}

export default function LocalLanLobby(props: Props) {
  const {
    room,
    role,
    hostInfo,
    discoveredPeers,
    discovering,
    busy,
    playerId,
    error,
    onStartDiscovery,
    onStopDiscovery,
  } = props;
  const [address, setAddress] = useState("");
  const [selectedHost, setSelectedHost] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [previewBurst, setPreviewBurst] = useState<BurstEvent | null>(null);

  const triggerPreview = () => {
    const id = `preview-${Date.now()}`;
    playReactionFeedback("sevenCrore");
    setPreviewBurst({ id, emote: "sevenCrore", playerName: "7 CRORE" });
    window.setTimeout(() => {
      setPreviewBurst((current) => (current?.id === id ? null : current));
    }, 2500);
  };

  const openHotspot = () => {
    const plugin = getLocalLanPlugin();
    if (!plugin) return;
    void plugin.openHotspotSettings().catch(() => {});
  };

  const activeHost =
    selectedHost &&
    hostInfo?.addresses.some((item) => item.address === selectedHost)
      ? selectedHost
      : (hostInfo?.host ?? "");
  const activeJoinUrl = hostInfo
    ? formatLocalLanJoinUrl(activeHost, hostInfo.port, hostInfo.roomId)
    : "";

  const isHost = room ? room.hostPlayerId === playerId : role === "host";
  const publishedRules = room?.rules ?? props.rules;

  // Scan automatically while browsing the entry screen.
  useEffect(() => {
    if (room) {
      void onStopDiscovery();
      return;
    }
    void onStartDiscovery();
    return () => {
      void onStopDiscovery();
    };
  }, [onStartDiscovery, onStopDiscovery, room]);

  const copyAddress = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      toast.success("Local address copied");
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.info(`Share this address: ${value}`);
    }
  };

  if (room) {
    const canStart = isHost && room.players.length >= 2;
    return (
      <SetupShell
        className={`mood-${getTableMood(publishedRules)}`}
        subtitle={isHost ? "Local hotspot table" : `Joined ${room.roomId}`}
        controls={props.controls}
        footer={
          isHost ? (
            <button
              type="button"
              className="button primary lan-deal-btn"
              disabled={!canStart}
              onClick={() => void props.onStartGame()}
            >
              {canStart ? "Deal round" : "Add a player or bot to start"}
              <ArrowRight size={18} aria-hidden="true" />
            </button>
          ) : (
            <p className="lan-waiting" role="status">
              Waiting for the host to deal…
            </p>
          )
        }
      >
        <div className="lan-lobby-panel">
          <SetupIntro
            title={isHost ? "Local hotspot table" : `Joined ${room.roomId}`}
            description={
              isHost
                ? "Friends on your hotspot or Wi-Fi can join with no internet."
                : "Connected locally over Wi-Fi / hotspot."
            }
            onBack={() => {
              void props.onLeaveRoom();
            }}
          />

          {isHost && hostInfo && (
            <section
              className="lan-share-card"
              aria-label="Invite nearby phones"
            >
              <LocalLanQr
                value={activeJoinUrl}
                size={168}
                label={`QR code for local table ${hostInfo.roomId}`}
              />
              <div className="lan-share-meta">
                <span className="lan-pill">
                  <Wifi size={14} aria-hidden="true" />
                  Offline LAN · Room {hostInfo.roomId}
                </span>
                <strong className="lan-address">
                  {activeHost}:{hostInfo.port}
                </strong>
                {hostInfo.addresses.length > 1 && (
                  <div
                    className="lan-addr-chips"
                    role="group"
                    aria-label="Network address"
                  >
                    {hostInfo.addresses.map((entry) => (
                      <button
                        key={`${entry.interfaceName}-${entry.address}`}
                        type="button"
                        className={`lan-addr-chip${entry.address === activeHost ? " is-active" : ""}`}
                        onClick={() => setSelectedHost(entry.address)}
                      >
                        {entry.isHotspot ? "Hotspot" : "Wi-Fi"} ·{" "}
                        {entry.address}
                      </button>
                    ))}
                  </div>
                )}
                <p className="lan-hint">
                  Scan with any phone’s camera to jump straight in, or open UNO
                  → Offline hotspot and tap this table.
                </p>
                <div className="lan-share-actions">
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={() =>
                      void copyAddress(`${activeHost}:${hostInfo.port}`)
                    }
                  >
                    {copied ? <Check size={16} /> : <Copy size={16} />}
                    {copied ? "Copied" : "Copy address"}
                  </button>
                  <button
                    type="button"
                    className="button secondary small"
                    onClick={triggerPreview}
                  >
                    <Sparkles size={15} aria-hidden="true" />
                    Test 7 CRORE!
                  </button>
                </div>
              </div>
            </section>
          )}

          <section className="lan-seats-card" aria-label="Players at table">
            <header className="lan-section-header">
              <h2>Players</h2>
              <CountBadge
                current={room.players.length}
                total={publishedRules.maxPlayers ?? 10}
              />
            </header>
            <ul className="lan-seat-list">
              {room.players.map((player) => (
                <li key={player.playerId} className="lan-seat-row">
                  <PlayerAvatar
                    seed={player.playerId}
                    name={player.name}
                    avatarId={player.avatarId}
                    isBot={player.isBot}
                  />
                  <span className="lan-seat-name">
                    {player.name}
                    {player.playerId === room.hostPlayerId && (
                      <small className="lan-tag">Host</small>
                    )}
                    {player.isBot && <small className="lan-tag">Bot</small>}
                    {!player.isBot && !player.connected && (
                      <small className="lan-tag offline">Reconnecting</small>
                    )}
                  </span>
                  {isHost && player.playerId !== room.hostPlayerId && (
                    <button
                      type="button"
                      className="icon-button"
                      aria-label={`Remove ${player.name}`}
                      onClick={() => void props.onKickPlayer(player.playerId)}
                    >
                      <X size={16} aria-hidden="true" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <div className="lan-rules-row">
            <button
              type="button"
              className="button secondary"
              onClick={props.onOpenRules}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              {getRuleSetLabel(publishedRules)}
            </button>
            {isHost && (
              <button
                type="button"
                className="button secondary"
                onClick={() => void props.onAddBotSeat()}
              >
                <Plus size={16} aria-hidden="true" />
                Add bot
              </button>
            )}
          </div>

          {error && (
            <p className="lan-error" role="alert">
              {error}
            </p>
          )}
        </div>
        <ReactionBurst burst={previewBurst} />
      </SetupShell>
    );
  }

  return (
    <SetupShell
      className={`mood-${getTableMood(props.rules)}`}
      subtitle="Offline hotspot play"
      controls={props.controls}
      footer={null}
    >
      <div className="lan-lobby-panel">
        <SetupIntro
          title="Offline hotspot play"
          description="Turn on one phone’s hotspot (or join the same Wi-Fi). Zero mobile data or internet needed."
          onBack={props.onBack}
        />

        <section className="lan-card">
          <div className="lan-section-header">
            <h2>Host a local table</h2>
            <span className="lan-pill">
              <Wifi size={14} aria-hidden="true" />
              Android &amp; iPhone
            </span>
          </div>
          <p className="lan-hint">
            Keep your hotspot or Wi-Fi on. Your phone runs the round directly
            and friends connect straight to you.
          </p>
          <button
            type="button"
            className="button primary"
            disabled={busy}
            onClick={() => void props.onHostTable()}
          >
            {busy ? "Starting local table…" : "Host table"}
            <ArrowRight size={18} aria-hidden="true" />
          </button>
          <div className="lan-share-actions">
            <button
              type="button"
              className="button secondary small"
              onClick={openHotspot}
            >
              <Settings size={15} aria-hidden="true" />
              Hotspot settings
            </button>
            <button
              type="button"
              className="button secondary small"
              onClick={triggerPreview}
            >
              <Sparkles size={15} aria-hidden="true" />
              Preview 7 CRORE!
            </button>
          </div>
        </section>

        <section className="lan-card">
          <div className="lan-section-header">
            <h2>Nearby tables</h2>
            <button
              type="button"
              className="button secondary small"
              disabled={busy}
              onClick={() => void onStartDiscovery()}
            >
              <RefreshCw
                size={14}
                className={discovering ? "lan-spin" : undefined}
                aria-hidden="true"
              />
              {discovering ? "Scanning" : "Scan"}
            </button>
          </div>

          {discoveredPeers.length > 0 ? (
            <ul className="lan-peer-list">
              {discoveredPeers.map((peer) => (
                <li key={peer.id}>
                  <button
                    type="button"
                    className="lan-peer-btn"
                    disabled={busy}
                    onClick={() =>
                      void props.onJoinTable(
                        peer.roomId
                          ? `uno-lan://${peer.host}:${peer.port}/${peer.roomId}`
                          : `${peer.host}:${peer.port}`,
                      )
                    }
                  >
                    <Wifi size={16} aria-hidden="true" />
                    <span>
                      <strong>{peer.name}</strong>
                      <small>
                        {peer.host}:{peer.port}
                        {peer.roomId ? ` · ${peer.roomId}` : ""}
                      </small>
                    </span>
                    <ArrowRight size={16} aria-hidden="true" />
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <p className="lan-empty">
              No tables detected automatically yet. You can also type the host
              phone’s address below.
            </p>
          )}

          <form
            className="lan-join-form"
            onSubmit={(event) => {
              event.preventDefault();
              void props.onJoinTable(address);
            }}
          >
            <label htmlFor="lan-address-input" className="sr-only">
              Host IP address and port
            </label>
            <input
              id="lan-address-input"
              type="text"
              inputMode="url"
              autoCapitalize="none"
              autoCorrect="off"
              placeholder="e.g. 192.168.43.1:8787"
              value={address}
              onChange={(event) => setAddress(event.target.value)}
            />
            <button
              type="submit"
              className="button secondary"
              disabled={busy || !address.trim()}
            >
              Join
            </button>
          </form>
        </section>

        {error && (
          <p className="lan-error" role="alert">
            {error}
          </p>
        )}
      </div>
      <ReactionBurst burst={previewBurst} />
    </SetupShell>
  );
}
