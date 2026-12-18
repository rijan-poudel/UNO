// Unified top-right entry point for identity, friends, preferences, and in-game table controls.
"use client";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
  Copy,
  HelpCircle,
  LogOut,
  MessageSquare,
  Settings,
  UserRound,
  Users,
  Volume2,
  VolumeX,
} from "lucide-react";
import { toast } from "sonner";
import { getPlayerAvatar, subscribePlayerAvatar } from "../lib/playerAvatars";
import { getPlayerName, subscribePlayerName } from "../lib/playerNames";
import PlayerAvatar from "./PlayerAvatar";

export interface ProfileTableMenuProps {
  roomCode?: string;
  soundOn: boolean;
  audioReady: boolean;
  onToggleSound: (intent: "mute" | "enable") => void;
  emotesMuted?: boolean;
  onToggleEmotesMuted?: () => void;
  sort: "color" | "number" | "original";
  onSortChange: (sort: "color" | "number" | "original") => void;
  onHowToPlay: () => void;
  onLeaveTable: () => void;
}

export interface ProfileMenuProps {
  onOpenProfile: () => void;
  onOpenFriends: () => void;
  onOpenSettings: () => void;
  notificationCount?: number;
  tableMenu?: ProfileTableMenuProps;
}

export default function ProfileMenu({
  onOpenProfile,
  onOpenFriends,
  onOpenSettings,
  notificationCount = 0,
  tableMenu,
}: ProfileMenuProps) {
  const id = useId();
  const ref = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const soundIntent = useRef<"enable" | "mute" | null>(null);
  const [copiedRoomCode, setCopiedRoomCode] = useState(false);
  const [manualRoomCode, setManualRoomCode] = useState(false);

  const avatar = useSyncExternalStore(
    subscribePlayerAvatar,
    getPlayerAvatar,
    () => "initials" as const,
  );
  const name = useSyncExternalStore(
    subscribePlayerName,
    getPlayerName,
    () => "Player",
  );

  useEffect(() => {
    if (!tableMenu) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.repeat ||
        event.ctrlKey ||
        event.altKey ||
        event.metaKey ||
        document.querySelector("dialog[open]") ||
        (event.target as HTMLElement)?.closest(
          "input, textarea, select, [contenteditable]",
        )
      ) {
        return;
      }
      if (event.key.toLowerCase() === "m") {
        event.preventDefault();
        ref.current?.togglePopover();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tableMenu]);

  const open = (action: () => void) => {
    ref.current?.hidePopover();
    trigger.current?.focus({ preventScroll: true });
    action();
  };

  return (
    <div className="profile-menu">
      <button
        ref={trigger}
        type="button"
        className="profile-menu-trigger"
        popoverTarget={id}
        aria-label={
          notificationCount
            ? `Open profile menu, ${notificationCount} new`
            : tableMenu
              ? "Open profile and table menu"
              : "Open profile menu"
        }
      >
        <PlayerAvatar
          seed="profile"
          avatarId={avatar}
          name={name}
          bgColor="#FF5A36"
        />
        {notificationCount > 0 && (
          <span className="profile-menu-badge" aria-hidden="true">
            {notificationCount > 9 ? "9+" : notificationCount}
          </span>
        )}
      </button>
      <div popover="auto" id={id} ref={ref} className="profile-popover">
        <div className="profile-popover-identity">
          <PlayerAvatar
            seed="profile"
            avatarId={avatar}
            name={name}
            bgColor="#FF5A36"
          />
          <div className="profile-popover-user">
            <strong>{name}</strong>
            {tableMenu?.roomCode && (
              <button
                type="button"
                className="profile-room-copy"
                onClick={async () => {
                  const roomCode = tableMenu.roomCode;
                  if (!roomCode) return;
                  try {
                    await navigator.clipboard.writeText(roomCode);
                    toast.success("Room code copied.");
                    setCopiedRoomCode(true);
                    setManualRoomCode(false);
                    setTimeout(() => setCopiedRoomCode(false), 2000);
                  } catch {
                    toast.error("Couldn’t copy room code automatically.");
                    setManualRoomCode(true);
                  }
                }}
              >
                <Copy size={12} aria-hidden="true" />
                <span>
                  {copiedRoomCode
                    ? `Copied ${tableMenu.roomCode}`
                    : tableMenu.roomCode}
                </span>
              </button>
            )}
          </div>
        </div>
        {manualRoomCode && tableMenu?.roomCode && (
          <div
            className="manual-copy-box"
            role="region"
            aria-label="Manual copy room code"
          >
            <input
              type="text"
              readOnly
              value={tableMenu.roomCode}
              aria-label="Room code"
              autoFocus
              onFocus={(e) => e.target.select()}
              className="manual-copy-input"
            />
          </div>
        )}
        {tableMenu && (
          <div className="profile-table-controls" aria-label="Table controls">
            <button
              type="button"
              className="profile-menu-row"
              aria-label={
                tableMenu.soundOn && tableMenu.audioReady
                  ? "Turn sound off"
                  : "Enable sound"
              }
              aria-pressed={tableMenu.soundOn && tableMenu.audioReady}
              onPointerDown={() => {
                soundIntent.current =
                  tableMenu.soundOn && tableMenu.audioReady ? "mute" : "enable";
              }}
              onKeyDown={(event) => {
                if (event.key === "Enter" || event.key === " ")
                  soundIntent.current =
                    tableMenu.soundOn && tableMenu.audioReady
                      ? "mute"
                      : "enable";
              }}
              onClick={() => {
                const intent =
                  soundIntent.current ??
                  (tableMenu.soundOn && tableMenu.audioReady
                    ? "mute"
                    : "enable");
                soundIntent.current = null;
                tableMenu.onToggleSound(intent);
              }}
            >
              {tableMenu.soundOn && tableMenu.audioReady ? (
                <Volume2 size={17} aria-hidden="true" />
              ) : (
                <VolumeX size={17} aria-hidden="true" />
              )}
              <span>Sound</span>
              <b
                className={`profile-status-pill ${tableMenu.soundOn && tableMenu.audioReady ? "is-on" : ""}`}
              >
                {tableMenu.soundOn && tableMenu.audioReady ? "On" : "Off"}
              </b>
            </button>
            {tableMenu.onToggleEmotesMuted && (
              <button
                type="button"
                className="profile-menu-row"
                aria-label={
                  tableMenu.emotesMuted
                    ? "Enable reactions"
                    : "Mute reactions"
                }
                aria-pressed={!tableMenu.emotesMuted}
                onClick={tableMenu.onToggleEmotesMuted}
              >
                <MessageSquare size={17} aria-hidden="true" />
                <span>Reactions</span>
                <b
                  className={`profile-status-pill ${!tableMenu.emotesMuted ? "is-on" : ""}`}
                >
                  {tableMenu.emotesMuted ? "Off" : "On"}
                </b>
              </button>
            )}
            <div className="profile-sort-row" role="group" aria-label="Sort hand">
              <span>Sort</span>
              <div className="profile-sort-pills">
                {(
                  [
                    { id: "color", label: "Color" },
                    { id: "number", label: "Num" },
                    { id: "original", label: "Deal" },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    aria-pressed={tableMenu.sort === opt.id}
                    onClick={() => tableMenu.onSortChange(opt.id)}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
        <nav aria-label="Your account">
          <button type="button" onClick={() => open(onOpenProfile)}>
            <UserRound size={17} aria-hidden="true" />
            <span>Edit profile</span>
          </button>
          <button type="button" onClick={() => open(onOpenFriends)}>
            <Users size={17} aria-hidden="true" />
            <span>Friends</span>
            {notificationCount > 0 && (
              <span className="count-badge">{notificationCount}</span>
            )}
          </button>
          <button type="button" onClick={() => open(onOpenSettings)}>
            <Settings size={17} aria-hidden="true" />
            <span>Game settings</span>
          </button>
          {tableMenu && (
            <button
              type="button"
              onClick={() => open(tableMenu.onHowToPlay)}
            >
              <HelpCircle size={17} aria-hidden="true" />
              <span>How to play</span>
            </button>
          )}
          {tableMenu && (
            <button
              type="button"
              className="profile-leave-row"
              onClick={() => open(tableMenu.onLeaveTable)}
            >
              <LogOut size={17} aria-hidden="true" />
              <span>Leave table</span>
            </button>
          )}
        </nav>
      </div>
    </div>
  );
}
