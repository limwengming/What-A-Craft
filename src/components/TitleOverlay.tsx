import React, { useEffect, useMemo, useState } from 'react';
import { Download, Lock, Play, RefreshCw, Shield, Trash2, Unlock, Users, Wifi } from 'lucide-react';
import { DIFFICULTIES, Difficulty, DIFFICULTY_META, GameMode, getDifficultyLabel } from '../game/blocks';
import { MpRoomInfo, MpSavedWorldInfo, validateWsUrl } from '../game/multiplayerClient';
import { sanitizePlayerName, WorldListItem } from '../game/storage';
import { EngineSettings } from '../game/VoxelEngine';
import { getWorldTypeLabel, WORLD_TYPE_OPTIONS, WorldType } from '../game/world';
import { OptionsPanel } from './OptionsPanel';

type TitleSubView = 'main' | 'singleplayer' | 'create' | 'multiplayer' | 'mp_create' | 'options' | 'quit';
type MpTab = 'active' | 'saved';

const SPLASH_TEXTS = [
  'Now on Mobile!',
  'What a Craft indeed!',
  '100% Procedural!',
  'Torches Light the Dark!',
  'Doors, Stairs & Shears!',
  'Greedy Meshed 60 FPS!',
  'Multiplayer Ready!',
  '5 World Generators!',
];

interface TitleOverlayProps {
  worlds: WorldListItem[];
  settings: EngineSettings;
  dirtBg: string;
  isFullscreen: boolean;
  isTransitioning?: boolean;
  playerName: string;
  mpRooms: MpRoomInfo[];
  mpSavedWorlds: MpSavedWorldInfo[];
  mpConnected: boolean;
  mpPingMs: number | null;
  mpAdminConfigured: boolean;
  mpError: string | null;
  onPlayerNameChange: (name: string) => void;
  onRefreshMpRooms: (wsUrl?: string) => void;
  onClaimMpAdmin: (secret: string) => Promise<{ ok: boolean; message: string }>;
  onCreateMpRoom: (opts: {
    name: string;
    seed: string;
    worldType?: WorldType;
    gameMode: GameMode;
    difficulty?: Difficulty;
    maxPlayers: number;
    isPrivate?: boolean;
    joinPassword?: string;
    adminSecret: string;
  }) => Promise<MpRoomInfo>;
  onJoinMpRoom: (opts: {
    roomId: string;
    playerName: string;
    joinPassword?: string;
    adminSecret?: string;
    wsUrl?: string;
  }) => void;
  onWakeMpWorld: (
    roomId: string,
    adminSecret: string,
  ) => Promise<{ ok: boolean; room?: MpRoomInfo; message: string }>;
  onExportMpWorld: (
    roomId: string,
    adminSecret: string,
  ) => Promise<{ ok: boolean; filename?: string; data?: unknown; message: string }>;
  onDeleteMpWorld: (roomId: string, adminSecret: string) => Promise<{ ok: boolean; message: string }>;
  onClearMpError: () => void;
  onPlayWorld: (worldId: string) => void;
  onCreateWorld: (opts: {
    name: string;
    seed: string;
    gameMode: GameMode;
    worldType?: WorldType;
    difficulty?: Difficulty;
  }) => void;
  onDeleteWorld: (worldId: string) => void;
  onQuickPlay: () => void;
  onUpdateSettings: (partial: Partial<EngineSettings>) => void;
  onToggleFullscreen: () => void;
  onOpenHudEditor?: () => void;
  hidden?: boolean;
  onUiHover: () => void;
  onUiClick: () => void;
}

function randomSeed(): string {
  const words = ['meadow', 'alpine', 'canyon', 'timber', 'cobble', 'emerald', 'quartz', 'valley'];
  const w = words[Math.floor(Math.random() * words.length)];
  const n = Math.floor(1000 + Math.random() * 9000);
  return `${w}-${n}`;
}

function formatDate(ts: number): string {
  try {
    return new Date(ts).toLocaleString(undefined, {
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return 'Saved';
  }
}

export const TitleOverlay: React.FC<TitleOverlayProps> = ({
  worlds,
  settings,
  dirtBg,
  isFullscreen,
  isTransitioning = false,
  playerName,
  mpRooms,
  mpSavedWorlds,
  mpConnected,
  mpPingMs,
  mpAdminConfigured,
  mpError,
  onPlayerNameChange,
  onRefreshMpRooms,
  onClaimMpAdmin,
  onCreateMpRoom,
  onJoinMpRoom,
  onWakeMpWorld,
  onExportMpWorld,
  onDeleteMpWorld,
  onClearMpError,
  onPlayWorld,
  onCreateWorld,
  onDeleteWorld,
  onQuickPlay,
  onUpdateSettings,
  onToggleFullscreen,
  onOpenHudEditor,
  hidden = false,
  onUiHover,
  onUiClick,
}) => {
  const [view, setView] = useState<TitleSubView>('main');
  const [selectedWorldId, setSelectedWorldId] = useState<string | null>(null);
  const [newName, setNewName] = useState('New World');
  const [newSeed, setNewSeed] = useState('meadow-valley-42');
  const [newMode, setNewMode] = useState<GameMode>('survival');
  const [newWorldType, setNewWorldType] = useState<WorldType>('default');
  const [newDifficulty, setNewDifficulty] = useState<Difficulty>(settings.difficulty);

  // Multiplayer UI local state (secrets/passwords kept strictly in memory, never localStorage)
  const [mpTab, setMpTab] = useState<MpTab>('active');
  const [selectedRoomId, setSelectedRoomId] = useState<string | null>(null);
  const [directTarget, setDirectTarget] = useState('');
  const [mpJoinSecret, setMpJoinSecret] = useState('');
  const [mpRoomName, setMpRoomName] = useState('Craft Server');
  const [mpRoomSeed, setMpRoomSeed] = useState('meadow-valley-42');
  const [mpRoomWorldType, setMpRoomWorldType] = useState<WorldType>('default');
  const [mpRoomMode, setMpRoomMode] = useState<GameMode>('survival');
  const [mpRoomDifficulty, setMpRoomDifficulty] = useState<Difficulty>('normal');
  const [mpMaxPlayers, setMpMaxPlayers] = useState(8);
  const [mpIsPrivate, setMpIsPrivate] = useState(false);
  const [mpCreateJoinPassword, setMpCreateJoinPassword] = useState('');
  const [mpAdminSecret, setMpAdminSecret] = useState('');
  const [mpBusy, setMpBusy] = useState(false);
  const [mpActionWorldId, setMpActionWorldId] = useState<string | null>(null);
  const [mpStatusNote, setMpStatusNote] = useState<string | null>(null);

  // Private room Join Password prompt modal state
  const [passwordPromptTarget, setPasswordPromptTarget] = useState<{
    roomId: string;
    roomName: string;
  } | null>(null);
  const [passwordPromptInput, setPasswordPromptInput] = useState('');

  // Saved World delete confirmation modal state
  const [deleteConfirmWorld, setDeleteConfirmWorld] = useState<MpSavedWorldInfo | null>(null);
  const [deleteConfirmSecret, setDeleteConfirmSecret] = useState('');

  const splash = useMemo(
    () => SPLASH_TEXTS[Math.floor(Math.random() * SPLASH_TEXTS.length)],
    [],
  );

  // Derive active world purely during render (eliminates extra useEffect state-sync renders)
  const effectiveSelectedWorldId =
    selectedWorldId && worlds.some((w) => w.id === selectedWorldId)
      ? selectedWorldId
      : (worlds[0]?.id ?? null);

  const effectiveSelectedRoomId =
    selectedRoomId && mpRooms.some((r) => r.id === selectedRoomId)
      ? selectedRoomId
      : (mpRooms[0]?.id ?? null);

  // Enter key on main title opens Singleplayer World Select screen (unless editing Player Name)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTransitioning) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (view === 'main' && e.code === 'Enter') {
        e.preventDefault();
        onUiClick();
        setView('singleplayer');
      } else if (view !== 'main' && e.code === 'Escape') {
        e.preventDefault();
        onUiClick();
        if (passwordPromptTarget) {
          setPasswordPromptTarget(null);
          setPasswordPromptInput('');
          return;
        }
        if (deleteConfirmWorld) {
          setDeleteConfirmWorld(null);
          setDeleteConfirmSecret('');
          return;
        }
        setView(view === 'mp_create' ? 'multiplayer' : 'main');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, isTransitioning, onUiClick, passwordPromptTarget, deleteConfirmWorld]);

  const dirtStyle: React.CSSProperties | undefined = dirtBg
    ? {
        backgroundImage: `linear-gradient(rgba(12, 10, 9, 0.72), rgba(12, 10, 9, 0.78)), url(${dirtBg})`,
        backgroundRepeat: 'repeat',
        backgroundSize: '64px 64px',
      }
    : undefined;

  if (hidden) {
    return null;
  }

  if (view === 'singleplayer') {
    const selectedWorld = worlds.find((w) => w.id === effectiveSelectedWorldId) ?? null;

    return (
      <div
        className="fixed inset-0 z-30 bg-[#1d1713] pixelated mc-scroll-overlay mc-safe-area"
        style={dirtStyle}
        data-testid="singleplayer-screen"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center justify-between py-1 sm:py-4">
        <h2 className="mc-modal-title text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide shrink-0">
          Select World
        </h2>

        {/* World list container */}
        <div className="mc-modal-list w-full max-w-2xl flex-1 my-3 sm:my-4 border-y-2 border-black/80 bg-black/55 overflow-y-auto px-3 py-3 space-y-2 min-h-[110px]">
          {worlds.length === 0 ? (
            <div className="h-full min-h-[110px] sm:min-h-[200px] flex flex-col items-center justify-center text-center px-4">
              <p className="text-sm sm:text-base font-bold text-stone-200 mc-text-shadow">
                No saved worlds yet
              </p>
              <p className="mt-1.5 text-xs text-stone-400 max-w-md">
                Create a new Survival or Creative world with a custom seed, or launch the default Meadow Valley world.
              </p>
              <div className="mt-4 flex flex-wrap justify-center gap-3">
                <button
                  type="button"
                  onMouseEnter={onUiHover}
                  onClick={() => {
                    onUiClick();
                    onQuickPlay();
                  }}
                  className="mc-btn-green px-5 py-2.5 text-sm font-bold cursor-pointer"
                >
                  Play Meadow Valley (Survival)
                </button>
                <button
                  type="button"
                  onMouseEnter={onUiHover}
                  onClick={() => {
                    onUiClick();
                    setNewName('New World');
                    setNewSeed(randomSeed());
                    setView('create');
                  }}
                  className="mc-btn px-5 py-2.5 text-sm font-bold cursor-pointer"
                >
                  Create New World
                </button>
              </div>
            </div>
          ) : (
            worlds.map((w) => {
              const active = w.id === effectiveSelectedWorldId;
              return (
                <button
                  key={w.id}
                  type="button"
                  disabled={isTransitioning}
                  onMouseEnter={onUiHover}
                  onClick={() => {
                    onUiClick();
                    setSelectedWorldId(w.id);
                  }}
                  onDoubleClick={() => {
                    if (isTransitioning) return;
                    onUiClick();
                    onPlayWorld(w.id);
                  }}
                  className={`w-full text-left px-4 py-3 border-2 cursor-pointer transition-colors ${
                    active
                      ? 'bg-[#2a3142]/85 border-stone-200'
                      : 'bg-black/35 border-transparent hover:bg-white/5 hover:border-stone-500/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-base font-bold text-white mc-text-shadow truncate">
                      {w.name}
                    </span>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border bg-[#262a33] border-stone-500 text-stone-200">
                        {getWorldTypeLabel(w.worldType)}
                      </span>
                      <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border bg-[#2c2530] border-stone-500 text-[#f3e1ff]">
                        {getDifficultyLabel(w.difficulty)}
                      </span>
                      <span
                        className={`text-xs font-bold uppercase px-2 py-0.5 border ${
                          w.gameMode === 'creative'
                            ? 'bg-[#2e4866] border-[#6ea4db] text-[#dceeff]'
                            : 'bg-[#355429] border-[#78b35e] text-[#e3ffd9]'
                        }`}
                      >
                        {w.gameMode === 'creative' ? 'Creative' : 'Survival'}
                      </span>
                    </div>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-0.5 text-xs text-stone-300">
                    <span>Seed: {w.seed}</span>
                    <span>Modified: {w.modifiedBlocks} blocks</span>
                    <span className="text-stone-400">{formatDate(w.savedAt)}</span>
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Classic two-row bottom action bar */}
        <div className="w-full max-w-2xl space-y-1.5 sm:space-y-2.5 shrink-0">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5">
            <button
              type="button"
              data-testid="btn-play-selected"
              disabled={!selectedWorld || isTransitioning}
              onMouseEnter={onUiHover}
              onClick={() => {
                if (!selectedWorld || isTransitioning) return;
                onUiClick();
                onPlayWorld(selectedWorld.id);
              }}
              className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
            >
              Play Selected World
            </button>
            <button
              type="button"
              data-testid="btn-create-world"
              disabled={isTransitioning}
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                setNewName(`World ${worlds.length + 1}`);
                setNewSeed(randomSeed());
                setNewMode('survival');
                setNewWorldType('default');
                setNewDifficulty(settings.difficulty);
                setView('create');
              }}
              className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
            >
              Create New World
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2 sm:gap-2.5">
            <button
              type="button"
              data-testid="btn-delete-world"
              disabled={!selectedWorld || isTransitioning}
              onMouseEnter={onUiHover}
              onClick={() => {
                if (!selectedWorld || isTransitioning) return;
                onUiClick();
                onDeleteWorld(selectedWorld.id);
              }}
              className="mc-btn-danger mc-modal-btn py-2 text-sm font-bold cursor-pointer"
            >
              Delete
            </button>
            <button
              type="button"
              data-testid="btn-cancel-select"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                setView('main');
              }}
              className="mc-btn mc-modal-btn py-2 text-sm font-bold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
        </div>
      </div>
    );
  }

  if (view === 'create') {
    const selectedPreset =
      WORLD_TYPE_OPTIONS.find((opt) => opt.id === newWorldType) ?? WORLD_TYPE_OPTIONS[0];

    return (
      <div
        className="fixed inset-0 z-30 bg-[#1d1713] pixelated mc-scroll-overlay mc-safe-area"
        style={dirtStyle}
        data-testid="create-world-screen"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center justify-between py-2 sm:py-6 gap-2">
        <h2 className="mc-modal-title text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide shrink-0">
          Create New World
        </h2>

        <div className="w-full max-w-md space-y-2 sm:space-y-3.5">
          <div>
            <label className="block text-xs font-bold text-stone-300 mb-1 mc-text-shadow">
              World Name
            </label>
            <input
              type="text"
              data-testid="input-world-name"
              value={newName}
              maxLength={32}
              onChange={(e) => setNewName(e.target.value)}
              className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-3 py-2 text-sm text-white outline-none"
              placeholder="New World"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="text-xs font-bold text-stone-300 mc-text-shadow">
                Seed for the World Generator
              </label>
              <button
                type="button"
                onMouseEnter={onUiHover}
                onClick={() => {
                  onUiClick();
                  setNewSeed(randomSeed());
                }}
                className="text-xs text-[#ffff88] hover:underline cursor-pointer"
              >
                Randomize
              </button>
            </div>
            <input
              type="text"
              data-testid="input-world-seed"
              value={newSeed}
              maxLength={32}
              onChange={(e) => setNewSeed(e.target.value)}
              className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-3 py-2 text-sm text-white outline-none"
              placeholder="Leave blank for random"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-stone-300 mb-1 mc-text-shadow">
              World Type
            </label>
            <select
              data-testid="select-world-type"
              value={newWorldType}
              onChange={(e) => {
                onUiClick();
                setNewWorldType(e.target.value as WorldType);
              }}
              className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-3 py-2 text-sm text-white outline-none cursor-pointer"
            >
              {WORLD_TYPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-[#15181e] text-white">
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-1 text-[11px] text-stone-300 mc-text-shadow leading-snug">
              {selectedPreset.description}
            </p>
          </div>

          <div>
            <button
              type="button"
              data-testid="btn-toggle-gamemode"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                setNewMode((prev) => (prev === 'survival' ? 'creative' : 'survival'));
              }}
              className="mc-btn mc-modal-btn w-full py-2.5 text-sm font-bold cursor-pointer"
            >
              Game Mode: {newMode === 'survival' ? 'Survival' : 'Creative'}
            </button>
            <p className="mt-1 text-[11px] sm:text-xs text-stone-300 text-center mc-text-shadow">
              {newMode === 'survival'
                ? 'Gather resources, craft items, manage Health & Hunger.'
                : 'Unlimited blocks, instant mining, and double-tap Space flight.'}
            </p>
          </div>

          <div>
            <label className="block text-xs font-bold text-stone-300 mb-1 mc-text-shadow">
              Difficulty
            </label>
            <div className="grid grid-cols-4 gap-1.5" data-testid="create-difficulty-selector">
              {DIFFICULTIES.map((diff) => {
                const selected = newDifficulty === diff;
                return (
                  <button
                    key={diff}
                    type="button"
                    data-testid={`btn-create-diff-${diff}`}
                    onMouseEnter={onUiHover}
                    onClick={() => {
                      onUiClick();
                      setNewDifficulty(diff);
                    }}
                    className={`py-1.5 text-xs font-bold border-2 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#4b8232] border-[#d6ffbf] text-white'
                        : 'bg-black/65 border-stone-500 text-stone-300 hover:border-stone-300'
                    }`}
                  >
                    {getDifficultyLabel(diff)}
                  </button>
                );
              })}
            </div>
            <p className="mt-1 text-[11px] text-stone-300 mc-text-shadow leading-snug">
              {DIFFICULTY_META[newDifficulty].description}
            </p>
          </div>
        </div>

        <div className="w-full max-w-md grid grid-cols-2 gap-2.5 shrink-0">
          <button
            type="button"
            data-testid="btn-confirm-create"
            disabled={isTransitioning}
            onMouseEnter={onUiHover}
            onClick={() => {
              if (isTransitioning) return;
              onUiClick();
              onCreateWorld({
                name: newName.trim() || 'New World',
                seed: newSeed.trim() || randomSeed(),
                gameMode: newMode,
                worldType: newWorldType,
                difficulty: newDifficulty,
              });
            }}
            className="mc-btn-green mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Create World
          </button>
          <button
            type="button"
            data-testid="btn-cancel-create"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('singleplayer');
            }}
            className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Cancel
          </button>
        </div>
        </div>
      </div>
    );
  }

  if (view === 'multiplayer') {
    const selectedRoom = mpRooms.find((r) => r.id === effectiveSelectedRoomId) ?? null;

    const attemptJoinRoom = (room: { id: string; name: string; isPrivate?: boolean }) => {
      onClearMpError();
      setMpStatusNote(null);
      if (room.isPrivate) {
        setPasswordPromptTarget({ roomId: room.id, roomName: room.name });
        setPasswordPromptInput('');
        return;
      }
      onJoinMpRoom({
        roomId: room.id,
        playerName: sanitizePlayerName(playerName),
        adminSecret: mpJoinSecret.trim() || undefined,
      });
    };

    const handleDirectConnect = () => {
      const raw = directTarget.trim();
      if (!raw) return;
      onClearMpError();
      setMpStatusNote(null);

      if (raw.includes('://')) {
        const validUrl = validateWsUrl(raw);
        if (!validUrl) {
          setMpStatusNote('Invalid WebSocket URL. Must begin with ws:// or wss://');
          return;
        }
        onRefreshMpRooms(validUrl);
        setMpStatusNote(`Connected to ${validUrl} — select a room or enter a room code.`);
        return;
      }

      const code = raw.toUpperCase();
      const known = mpRooms.find((r) => r.id === code);
      if (known?.isPrivate) {
        setPasswordPromptTarget({ roomId: known.id, roomName: known.name });
        setPasswordPromptInput('');
        return;
      }

      onJoinMpRoom({
        roomId: code,
        playerName: sanitizePlayerName(playerName),
        adminSecret: mpJoinSecret.trim() || undefined,
      });
    };

    const handleSubmitPrivatePassword = (e: React.FormEvent) => {
      e.preventDefault();
      if (!passwordPromptTarget) return;
      const pw = passwordPromptInput.trim();
      if (!pw) {
        setMpStatusNote('Please enter the Join Password for this private room.');
        return;
      }
      onUiClick();
      onClearMpError();
      setMpStatusNote(null);
      const target = passwordPromptTarget;
      setPasswordPromptTarget(null);
      setPasswordPromptInput('');
      onJoinMpRoom({
        roomId: target.roomId,
        playerName: sanitizePlayerName(playerName),
        joinPassword: pw,
        adminSecret: mpJoinSecret.trim() || undefined,
      });
    };

    const handleWakeAndLaunch = async (world: MpSavedWorldInfo) => {
      if (mpActionWorldId || isTransitioning) return;
      onClearMpError();
      setMpStatusNote(null);
      const secret = mpJoinSecret.trim();
      if (!secret) {
        setMpStatusNote('Enter the Server Admin Secret below to wake saved worlds from disk.');
        return;
      }
      setMpActionWorldId(world.id);
      try {
        const res = await onWakeMpWorld(world.id, secret);
        if (!res.ok) {
          setMpStatusNote(res.message);
          return;
        }
        if (world.isPrivate) {
          setPasswordPromptTarget({ roomId: world.id, roomName: world.name });
          setPasswordPromptInput('');
        } else {
          onJoinMpRoom({
            roomId: world.id,
            playerName: sanitizePlayerName(playerName),
            adminSecret: secret,
          });
        }
      } catch (err) {
        setMpStatusNote(err instanceof Error ? err.message : 'Failed to wake world.');
      } finally {
        setMpActionWorldId(null);
      }
    };

    const handleExportWorld = async (world: MpSavedWorldInfo) => {
      if (mpActionWorldId) return;
      onClearMpError();
      setMpStatusNote(null);
      const secret = mpJoinSecret.trim();
      if (!secret) {
        setMpStatusNote('Enter the Server Admin Secret below to export world backups.');
        return;
      }
      setMpActionWorldId(world.id);
      try {
        const res = await onExportMpWorld(world.id, secret);
        if (!res.ok) {
          setMpStatusNote(res.message);
        }
      } catch (err) {
        setMpStatusNote(err instanceof Error ? err.message : 'Failed to export backup.');
      } finally {
        setMpActionWorldId(null);
      }
    };

    const handleConfirmDeleteSavedWorld = async (e: React.FormEvent) => {
      e.preventDefault();
      if (!deleteConfirmWorld || mpActionWorldId) return;
      const secret = deleteConfirmSecret.trim();
      if (!secret) {
        setMpStatusNote('Admin Secret is required to delete a saved world.');
        return;
      }
      onUiClick();
      onClearMpError();
      setMpStatusNote(null);
      setMpActionWorldId(deleteConfirmWorld.id);
      try {
        const res = await onDeleteMpWorld(deleteConfirmWorld.id, secret);
        if (!res.ok) {
          setMpStatusNote(res.message);
        } else {
          setDeleteConfirmWorld(null);
          setDeleteConfirmSecret('');
        }
      } catch (err) {
        setMpStatusNote(err instanceof Error ? err.message : 'Failed to delete world.');
      } finally {
        setMpActionWorldId(null);
      }
    };

    return (
      <div
        className="fixed inset-0 z-30 bg-[#1d1713] pixelated mc-scroll-overlay mc-safe-area"
        style={dirtStyle}
        data-testid="multiplayer-screen"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center justify-between py-1 sm:py-3">
        <div className="w-full max-w-2xl flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 sm:gap-3">
            <h2 className="mc-modal-title text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide">
              Play Multiplayer
            </h2>
            <div className="flex items-center gap-1">
              <button
                type="button"
                data-testid="tab-mp-active"
                onMouseEnter={onUiHover}
                onClick={() => {
                  onUiClick();
                  setMpTab('active');
                }}
                className={`mc-tab-btn px-2.5 py-1 text-xs font-bold border-2 cursor-pointer ${
                  mpTab === 'active'
                    ? 'bg-[#4b8232] border-[#e4ffd4] text-white'
                    : 'bg-black/55 border-stone-600 text-stone-300 hover:border-stone-400'
                }`}
              >
                Active Servers ({mpRooms.length})
              </button>
              <button
                type="button"
                data-testid="tab-mp-saved"
                onMouseEnter={onUiHover}
                onClick={() => {
                  onUiClick();
                  setMpTab('saved');
                  onRefreshMpRooms();
                }}
                className={`mc-tab-btn px-2.5 py-1 text-xs font-bold border-2 cursor-pointer ${
                  mpTab === 'saved'
                    ? 'bg-[#4b8232] border-[#e4ffd4] text-white'
                    : 'bg-black/55 border-stone-600 text-stone-300 hover:border-stone-400'
                }`}
              >
                Saved Worlds ({mpSavedWorlds.length})
              </button>
            </div>
          </div>

          <div className="flex items-center gap-2 text-xs">
            <span
              className={`inline-flex items-center gap-1 px-2 py-1 border ${
                mpConnected
                  ? 'bg-[#1f3b22]/80 border-[#69c462] text-[#b8ffb0]'
                  : 'bg-black/60 border-stone-600 text-stone-300'
              }`}
            >
              <Wifi className="w-3.5 h-3.5" />
              <span>{mpConnected ? (mpPingMs !== null ? `${mpPingMs} ms` : 'Online') : 'Connecting...'}</span>
            </span>
            <button
              type="button"
              data-testid="btn-mp-refresh"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                onClearMpError();
                onRefreshMpRooms();
              }}
              className="mc-btn px-2.5 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Refresh</span>
            </button>
          </div>
        </div>

        {(mpError || mpStatusNote) && (
          <div className="w-full max-w-2xl mt-1.5 px-3 py-1.5 text-xs font-bold border bg-[#3d1b1b]/90 border-[#d66060] text-[#ffd7d7] shrink-0">
            {mpError ?? mpStatusNote}
          </div>
        )}

        {/* Active Servers Tab OR Persistent Saved Worlds Tab */}
        {mpTab === 'active' ? (
          <div className="mc-modal-list w-full max-w-2xl flex-1 my-2 sm:my-3 border-y-2 border-black/80 bg-black/55 overflow-y-auto px-3 py-2 sm:py-3 space-y-2 min-h-[96px]">
            {mpRooms.length === 0 ? (
              <div className="h-full min-h-[88px] sm:min-h-[140px] flex flex-col items-center justify-center text-center px-4">
                <Users className="w-8 h-8 text-stone-400 mb-2" />
                <p className="text-sm font-bold text-stone-200 mc-text-shadow">
                  No active rooms right now
                </p>
                <p className="mt-1 text-xs text-stone-400 max-w-md">
                  Create a new public or private room, wake a saved world from the Saved Worlds tab, or connect to a custom server URL below.
                </p>
              </div>
            ) : (
              mpRooms.map((r) => {
                const active = r.id === effectiveSelectedRoomId;
                const full = r.playerCount >= r.maxPlayers;
                return (
                  <button
                    key={r.id}
                    type="button"
                    data-testid={`mp-room-${r.id}`}
                    onMouseEnter={onUiHover}
                    onClick={() => {
                      onUiClick();
                      setSelectedRoomId(r.id);
                    }}
                    onDoubleClick={() => {
                      if (full || isTransitioning) return;
                      onUiClick();
                      attemptJoinRoom(r);
                    }}
                    className={`w-full text-left px-3.5 py-2.5 border-2 cursor-pointer transition-colors ${
                      active
                        ? 'bg-[#2a3142]/85 border-stone-200'
                        : 'bg-black/35 border-transparent hover:bg-white/5 hover:border-stone-500/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {r.isPrivate && (
                          <span
                            title="Private Room — Join Password Required"
                            className="inline-flex items-center justify-center text-[#ffd94a] shrink-0"
                            data-testid={`mp-room-lock-${r.id}`}
                          >
                            <Lock className="w-4 h-4" />
                          </span>
                        )}
                        <span className="text-base font-bold text-white mc-text-shadow truncate">
                          {r.name}
                        </span>
                        <span className="text-[11px] font-mono bg-black/60 border border-stone-600 px-1.5 py-0.5 text-stone-300">
                          {r.id}
                        </span>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-xs font-bold tabular-nums text-[#9ae896]">
                          {r.playerCount}/{r.maxPlayers}
                        </span>
                        {mpPingMs !== null && (
                          <span className="text-[11px] tabular-nums text-stone-300">
                            {mpPingMs}ms
                          </span>
                        )}
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border bg-[#262a33] border-stone-500 text-stone-200">
                          {getWorldTypeLabel(r.worldType)}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border bg-[#2c2530] border-stone-500 text-[#f3e1ff]">
                          {getDifficultyLabel(r.difficulty)}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 border ${
                            r.gameMode === 'creative'
                              ? 'bg-[#2e4866] border-[#6ea4db] text-[#dceeff]'
                              : 'bg-[#355429] border-[#78b35e] text-[#e3ffd9]'
                          }`}
                        >
                          {r.gameMode === 'creative' ? 'Creative' : 'Survival'}
                        </span>
                      </div>
                    </div>
                    <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-stone-300">
                      <span>Seed: {r.seed}</span>
                      {r.isPrivate && (
                        <span className="text-[#ffd94a]">Password Protected</span>
                      )}
                    </div>
                  </button>
                );
              })
            )}
          </div>
        ) : (
          <div
            data-testid="mp-saved-worlds-list"
            className="mc-modal-list w-full max-w-2xl flex-1 my-2 sm:my-3 border-y-2 border-black/80 bg-black/55 overflow-y-auto px-3 py-2 sm:py-3 space-y-2 min-h-[96px]"
          >
            {mpSavedWorlds.length === 0 ? (
              <div className="h-full min-h-[88px] sm:min-h-[140px] flex flex-col items-center justify-center text-center px-4">
                <Shield className="w-8 h-8 text-stone-400 mb-2" />
                <p className="text-sm font-bold text-stone-200 mc-text-shadow">
                  No persisted server worlds on disk yet
                </p>
                <p className="mt-1 text-xs text-stone-400 max-w-md">
                  Multiplayer rooms automatically save every 30 seconds and sleep cleanly when empty so you can wake or export them anytime.
                </p>
              </div>
            ) : (
              mpSavedWorlds.map((w) => {
                const isBusy = mpActionWorldId === w.id;
                const isActive = w.status === 'active';
                return (
                  <div
                    key={w.id}
                    data-testid={`mp-saved-world-${w.id}`}
                    className="w-full px-3.5 py-2.5 border-2 border-stone-600/75 bg-black/45 space-y-2"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {w.isPrivate && (
                          <span
                            title="Private World — Join Password Required"
                            className="inline-flex items-center justify-center text-[#ffd94a] shrink-0"
                          >
                            <Lock className="w-3.5 h-3.5" />
                          </span>
                        )}
                        <span className="text-sm sm:text-base font-bold text-white mc-text-shadow truncate">
                          {w.name}
                        </span>
                        <span className="text-[10px] font-mono bg-black/70 border border-stone-600 px-1.5 py-0.5 text-stone-300">
                          {w.id}
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 border ${
                            isActive
                              ? 'bg-[#1f3b22] border-[#69c462] text-[#b8ffb0]'
                              : 'bg-[#3d3017] border-[#d6a847] text-[#ffe5a3]'
                          }`}
                        >
                          {isActive ? `Active (${w.playerCount}/${w.maxPlayers})` : 'Asleep'}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border bg-[#262a33] border-stone-500 text-stone-200">
                          {getWorldTypeLabel(w.worldType)}
                        </span>
                        <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 border bg-[#2c2530] border-stone-500 text-[#f3e1ff]">
                          {getDifficultyLabel(w.difficulty)}
                        </span>
                        <span
                          className={`text-[10px] font-bold uppercase px-1.5 py-0.5 border ${
                            w.gameMode === 'creative'
                              ? 'bg-[#2e4866] border-[#6ea4db] text-[#dceeff]'
                              : 'bg-[#355429] border-[#78b35e] text-[#e3ffd9]'
                          }`}
                        >
                          {w.gameMode === 'creative' ? 'Creative' : 'Survival'}
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-stone-300">
                      <span>Seed: {w.seed}</span>
                      <span>Modified: {w.modifiedBlocks} blocks</span>
                      <span className="text-stone-400">Saved: {formatDate(w.lastSavedAt)}</span>
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-0.5">
                      {isActive ? (
                        <button
                          type="button"
                          disabled={isTransitioning}
                          onMouseEnter={onUiHover}
                          onClick={() => {
                            onUiClick();
                            attemptJoinRoom({ id: w.id, name: w.name, isPrivate: w.isPrivate });
                          }}
                          className="mc-btn-green px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>Join World</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          data-testid={`btn-wake-world-${w.id}`}
                          disabled={isBusy || isTransitioning}
                          onMouseEnter={onUiHover}
                          onClick={() => {
                            onUiClick();
                            void handleWakeAndLaunch(w);
                          }}
                          className="mc-btn-green px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Play className="w-3.5 h-3.5" />
                          <span>{isBusy ? 'Waking...' : 'Wake & Launch World'}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        data-testid={`btn-export-world-${w.id}`}
                        disabled={isBusy}
                        onMouseEnter={onUiHover}
                        onClick={() => {
                          onUiClick();
                          void handleExportWorld(w);
                        }}
                        className="mc-btn px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>Export Backup (.json)</span>
                      </button>
                      <button
                        type="button"
                        data-testid={`btn-delete-saved-world-${w.id}`}
                        disabled={isBusy}
                        onMouseEnter={onUiHover}
                        onClick={() => {
                          onUiClick();
                          setDeleteConfirmWorld(w);
                          setDeleteConfirmSecret(mpJoinSecret);
                        }}
                        className="mc-btn-danger px-2.5 py-1 text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete World</span>
                      </button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        )}

        {/* Direct Connect & Admin Secret Bar */}
        <div className="w-full max-w-2xl bg-black/50 border border-stone-600/80 p-2 sm:p-3 mb-2 sm:mb-3 space-y-1.5 sm:space-y-2 shrink-0">
          {mpTab === 'active' && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-1.5 sm:gap-2">
              <input
                type="text"
                data-testid="input-mp-direct"
                value={directTarget}
                onChange={(e) => setDirectTarget(e.target.value)}
                placeholder="Room Code (e.g. AB12CD) or wss://.../ws"
                className="mc-modal-input sm:col-span-2 bg-black border-2 border-stone-500 focus:border-white px-2.5 py-1.5 text-xs text-white outline-none"
              />
              <button
                type="button"
                data-testid="btn-mp-direct-connect"
                onMouseEnter={onUiHover}
                onClick={() => {
                  onUiClick();
                  handleDirectConnect();
                }}
                className="mc-btn mc-modal-btn py-1.5 text-xs font-bold cursor-pointer"
              >
                Direct Connect
              </button>
            </div>
          )}
          <div className="flex flex-wrap items-center gap-2 text-[11px] text-stone-300">
            <span className="text-[#ffd94a] font-bold">
              {mpTab === 'saved' ? 'Server Admin Secret (for Wake / Export / Delete):' : 'Operator Admin Secret (optional):'}
            </span>
            <input
              type="password"
              data-testid="input-mp-join-secret"
              value={mpJoinSecret}
              onChange={(e) => setMpJoinSecret(e.target.value)}
              placeholder="Admin Secret (OP & World Manager)"
              className="mc-modal-input bg-black border border-stone-500 focus:border-white px-2 py-1 text-xs text-white outline-none flex-1 min-w-[140px]"
            />
          </div>
        </div>

        {/* Bottom Action Bar */}
        <div className="w-full max-w-2xl grid grid-cols-1 sm:grid-cols-3 gap-2 shrink-0">
          <button
            type="button"
            data-testid="btn-mp-join-selected"
            disabled={
              mpTab !== 'active' ||
              !selectedRoom ||
              selectedRoom.playerCount >= selectedRoom.maxPlayers ||
              isTransitioning
            }
            onMouseEnter={onUiHover}
            onClick={() => {
              if (!selectedRoom || isTransitioning) return;
              onUiClick();
              attemptJoinRoom(selectedRoom);
            }}
            className="mc-btn-green mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            {selectedRoom?.isPrivate ? 'Join Private Room' : 'Join Room'}
          </button>
          <button
            type="button"
            data-testid="btn-mp-create-open"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              onClearMpError();
              setMpStatusNote(null);
              setMpRoomSeed(randomSeed());
              setMpRoomWorldType('default');
              setMpRoomDifficulty('normal');
              setMpIsPrivate(false);
              setMpCreateJoinPassword('');
              setView('mp_create');
            }}
            className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Create Room (Protected)
          </button>
          <button
            type="button"
            data-testid="btn-mp-back"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('main');
            }}
            className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Back
          </button>
        </div>
        </div>

        {/* Private Room Join Password Modal */}
        {passwordPromptTarget && (
          <div
            data-testid="mp-password-modal"
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
            onClick={() => {
              setPasswordPromptTarget(null);
              setPasswordPromptInput('');
            }}
          >
            <form
              onSubmit={handleSubmitPrivatePassword}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-[#1f232b] border-2 border-[#ffd94a] p-4 space-y-3 shadow-2xl"
            >
              <div className="flex items-center gap-2 text-[#ffd94a]">
                <Lock className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold mc-text-shadow truncate">
                  Private Room: {passwordPromptTarget.roomName}
                </h3>
              </div>
              <p className="text-xs text-stone-300 leading-snug">
                Enter the Room Join Password to enter this world. (Distinct from Server Admin Secret.)
              </p>
              <input
                type="password"
                autoFocus
                data-testid="input-mp-room-join-password"
                value={passwordPromptInput}
                onChange={(e) => setPasswordPromptInput(e.target.value)}
                placeholder="Room Join Password..."
                className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-3 py-2 text-sm text-white outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  data-testid="btn-mp-submit-password"
                  className="mc-btn-green mc-modal-btn py-2 text-xs font-bold cursor-pointer"
                >
                  Unlock & Join
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick();
                    setPasswordPromptTarget(null);
                    setPasswordPromptInput('');
                  }}
                  className="mc-btn mc-modal-btn py-2 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}

        {/* Delete Saved World Confirmation Modal */}
        {deleteConfirmWorld && (
          <div
            data-testid="mp-delete-world-modal"
            className="fixed inset-0 z-50 bg-black/75 flex items-center justify-center p-4"
            onClick={() => {
              setDeleteConfirmWorld(null);
              setDeleteConfirmSecret('');
            }}
          >
            <form
              onSubmit={(e) => void handleConfirmDeleteSavedWorld(e)}
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-sm bg-[#1f232b] border-2 border-[#d66060] p-4 space-y-3 shadow-2xl"
            >
              <div className="flex items-center gap-2 text-[#ff9999]">
                <Trash2 className="w-5 h-5 shrink-0" />
                <h3 className="text-base font-bold mc-text-shadow truncate">
                  Delete &ldquo;{deleteConfirmWorld.name}&rdquo;?
                </h3>
              </div>
              <p className="text-xs text-stone-300 leading-snug">
                This permanently deletes the saved world file from disk and disconnects any active players in room <span className="font-mono text-white">{deleteConfirmWorld.id}</span>. Enter the Server Admin Secret to confirm.
              </p>
              <input
                type="password"
                autoFocus
                data-testid="input-mp-delete-secret"
                value={deleteConfirmSecret}
                onChange={(e) => setDeleteConfirmSecret(e.target.value)}
                placeholder="Server Admin Secret..."
                className="mc-modal-input w-full bg-black border-2 border-[#d66060] focus:border-white px-3 py-2 text-sm text-white outline-none"
              />
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="submit"
                  data-testid="btn-mp-confirm-delete"
                  disabled={mpActionWorldId !== null}
                  className="mc-btn-danger mc-modal-btn py-2 text-xs font-bold cursor-pointer"
                >
                  {mpActionWorldId ? 'Deleting...' : 'Confirm Delete'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick();
                    setDeleteConfirmWorld(null);
                    setDeleteConfirmSecret('');
                  }}
                  className="mc-btn mc-modal-btn py-2 text-xs font-bold cursor-pointer"
                >
                  Cancel
                </button>
              </div>
            </form>
          </div>
        )}
      </div>
    );
  }

  if (view === 'mp_create') {
    const selectedMpPreset =
      WORLD_TYPE_OPTIONS.find((opt) => opt.id === mpRoomWorldType) ?? WORLD_TYPE_OPTIONS[0];

    const handleProtectedCreate = async () => {
      if (mpBusy || isTransitioning) return;
      onClearMpError();
      setMpStatusNote(null);
      const secret = mpAdminSecret.trim();
      if (!secret) {
        setMpStatusNote('Admin Secret is required to create a room.');
        return;
      }
      const joinPw = mpCreateJoinPassword.trim();
      if (mpIsPrivate && joinPw.length < 3) {
        setMpStatusNote('Private rooms require a Join Password (at least 3 characters).');
        return;
      }

      setMpBusy(true);
      try {
        if (!mpAdminConfigured) {
          const claimed = await onClaimMpAdmin(secret);
          if (!claimed.ok) {
            setMpStatusNote(claimed.message);
            setMpBusy(false);
            return;
          }
        }
        const room = await onCreateMpRoom({
          name: mpRoomName.trim() || 'Craft Server',
          seed: mpRoomSeed.trim() || randomSeed(),
          worldType: mpRoomWorldType,
          gameMode: mpRoomMode,
          difficulty: mpRoomDifficulty,
          maxPlayers: mpMaxPlayers,
          isPrivate: mpIsPrivate,
          joinPassword: mpIsPrivate ? joinPw : undefined,
          adminSecret: secret,
        });
        onJoinMpRoom({
          roomId: room.id,
          playerName: sanitizePlayerName(playerName),
          joinPassword: mpIsPrivate ? joinPw : undefined,
          adminSecret: secret,
        });
      } catch (err) {
        setMpStatusNote(err instanceof Error ? err.message : 'Failed to create room.');
      } finally {
        setMpBusy(false);
      }
    };

    return (
      <div
        className="fixed inset-0 z-30 bg-[#1d1713] pixelated mc-scroll-overlay mc-safe-area"
        style={dirtStyle}
        data-testid="mp-create-screen"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center justify-between py-2 sm:py-4 gap-2">
        <h2 className="mc-modal-title text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide shrink-0">
          Create Protected Room
        </h2>

        <div className="w-full max-w-md space-y-2 sm:space-y-3">
          {!mpAdminConfigured && (
            <div className="p-2 bg-[#2a3320]/90 border border-[#84bf5c] text-xs text-[#e4ffd1]">
              <div className="font-bold flex items-center gap-1.5">
                <Shield className="w-4 h-4 text-[#b3f584]" />
                <span>First-Time Server Setup</span>
              </div>
              <p className="mt-0.5 text-[11px] text-stone-200">
                No server ADMIN_SECRET env var is set yet. Enter a passkey (6+ chars) below to claim host admin protection and create your room.
              </p>
            </div>
          )}

          {(mpError || mpStatusNote) && (
            <div className="p-2 bg-[#3d1b1b]/90 border border-[#d66060] text-xs font-bold text-[#ffd7d7]">
              {mpError ?? mpStatusNote}
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div>
              <label className="block text-xs font-bold text-stone-300 mb-1 mc-text-shadow">
                Room Name
              </label>
              <input
                type="text"
                data-testid="input-mp-room-name"
                value={mpRoomName}
                maxLength={24}
                onChange={(e) => setMpRoomName(e.target.value)}
                className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-2.5 py-1.5 text-sm text-white outline-none"
              />
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-xs font-bold text-stone-300 mc-text-shadow">
                  World Seed
                </label>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick();
                    setMpRoomSeed(randomSeed());
                  }}
                  className="text-xs text-[#ffff88] hover:underline cursor-pointer"
                >
                  Randomize
                </button>
              </div>
              <input
                type="text"
                data-testid="input-mp-room-seed"
                value={mpRoomSeed}
                maxLength={32}
                onChange={(e) => setMpRoomSeed(e.target.value)}
                className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-2.5 py-1.5 text-sm text-white outline-none"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-stone-300 mb-1 mc-text-shadow">
              World Type
            </label>
            <select
              data-testid="select-mp-world-type"
              value={mpRoomWorldType}
              onChange={(e) => {
                onUiClick();
                setMpRoomWorldType(e.target.value as WorldType);
              }}
              className="mc-modal-input w-full bg-black border-2 border-stone-400 focus:border-white px-2.5 py-1.5 text-sm text-white outline-none cursor-pointer"
            >
              {WORLD_TYPE_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id} className="bg-[#15181e] text-white">
                  {opt.label}
                </option>
              ))}
            </select>
            <p className="mt-0.5 text-[11px] text-stone-300 mc-text-shadow leading-snug">
              {selectedMpPreset.description}
            </p>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              data-testid="btn-mp-toggle-mode"
              onClick={() => {
                onUiClick();
                setMpRoomMode((prev) => (prev === 'survival' ? 'creative' : 'survival'));
              }}
              className="mc-btn mc-modal-btn py-2 text-xs font-bold cursor-pointer"
            >
              Mode: {mpRoomMode === 'survival' ? 'Survival' : 'Creative'}
            </button>

            <div className="flex items-center justify-between bg-black/75 border-2 border-stone-500 px-2.5 py-1.5 text-xs text-white">
              <span className="font-bold">Max Players:</span>
              <select
                value={mpMaxPlayers}
                onChange={(e) => setMpMaxPlayers(Number(e.target.value))}
                className="bg-black text-white font-bold outline-none cursor-pointer"
              >
                {[2, 3, 4, 5, 6, 7, 8].map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-stone-300 mb-1 mc-text-shadow">
              Difficulty
            </label>
            <div className="grid grid-cols-4 gap-1.5" data-testid="mp-create-difficulty-selector">
              {DIFFICULTIES.map((diff) => {
                const selected = mpRoomDifficulty === diff;
                return (
                  <button
                    key={diff}
                    type="button"
                    data-testid={`btn-mp-diff-${diff}`}
                    onMouseEnter={onUiHover}
                    onClick={() => {
                      onUiClick();
                      setMpRoomDifficulty(diff);
                    }}
                    className={`py-1.5 text-xs font-bold border-2 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-[#4b8232] border-[#d6ffbf] text-white'
                        : 'bg-black/65 border-stone-500 text-stone-300 hover:border-stone-300'
                    }`}
                  >
                    {getDifficultyLabel(diff)}
                  </button>
                );
              })}
            </div>
            <p className="mt-0.5 text-[11px] text-stone-300 mc-text-shadow leading-snug">
              {DIFFICULTY_META[mpRoomDifficulty].description}
            </p>
          </div>

          {/* Dual-Layer Privacy Toggle + Join Password */}
          <div className="space-y-1.5 bg-black/45 border border-stone-600/80 p-2">
            <button
              type="button"
              data-testid="btn-mp-toggle-privacy"
              onClick={() => {
                onUiClick();
                setMpIsPrivate((prev) => !prev);
              }}
              className={`mc-btn mc-modal-btn w-full py-1.5 text-xs font-bold flex items-center justify-center gap-1.5 cursor-pointer ${
                mpIsPrivate ? 'border-[#ffd94a] text-[#ffd94a]' : ''
              }`}
            >
              {mpIsPrivate ? <Lock className="w-3.5 h-3.5" /> : <Unlock className="w-3.5 h-3.5" />}
              <span>Privacy: {mpIsPrivate ? 'Private (Join Password Required)' : 'Public (Anyone Can Join)'}</span>
            </button>

            {mpIsPrivate && (
              <div>
                <label className="block text-[11px] font-bold text-[#ffd94a] mb-0.5 mc-text-shadow">
                  Room Join Password (For Invited Players)
                </label>
                <input
                  type="password"
                  data-testid="input-mp-create-join-password"
                  value={mpCreateJoinPassword}
                  onChange={(e) => setMpCreateJoinPassword(e.target.value)}
                  placeholder="Min 3 chars (separate from Admin Secret)..."
                  className="mc-modal-input w-full bg-black border-2 border-[#ffd94a] focus:border-white px-2.5 py-1.5 text-xs text-white outline-none"
                />
              </div>
            )}
          </div>

          <div>
            <label className="block text-xs font-bold text-[#9bd3ff] mb-1 mc-text-shadow">
              Server Admin Secret (Host / Operator Commands)
            </label>
            <input
              type="password"
              data-testid="input-mp-admin-secret"
              value={mpAdminSecret}
              onChange={(e) => setMpAdminSecret(e.target.value)}
              placeholder="Enter server Admin Secret..."
              className="mc-modal-input w-full bg-black border-2 border-[#6ea4db] focus:border-white px-2.5 py-1.5 text-sm text-white outline-none"
            />
          </div>
        </div>

        <div className="w-full max-w-md grid grid-cols-2 gap-2.5 mt-1 shrink-0">
          <button
            type="button"
            data-testid="btn-mp-confirm-create"
            disabled={mpBusy || isTransitioning}
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              void handleProtectedCreate();
            }}
            className="mc-btn-green mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            {mpBusy ? 'Creating...' : 'Create & Join'}
          </button>
          <button
            type="button"
            data-testid="btn-mp-cancel-create"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('multiplayer');
            }}
            className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Cancel
          </button>
        </div>
        </div>
      </div>
    );
  }

  if (view === 'options') {
    return (
      <div
        className="fixed inset-0 z-30 bg-[#1d1713] pixelated mc-scroll-overlay mc-safe-area"
        style={dirtStyle}
        data-testid="title-options-screen"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center justify-between py-2 sm:py-6 gap-2">
        <h2 className="mc-modal-title text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide shrink-0">
          Options
        </h2>

        <div className="mc-options-card w-full max-w-2xl bg-black/50 border-2 border-black/80 p-3 sm:p-5">
          <OptionsPanel
            settings={settings}
            isFullscreen={isFullscreen}
            onUpdateSettings={onUpdateSettings}
            onToggleFullscreen={onToggleFullscreen}
            onOpenHudEditor={onOpenHudEditor}
            onUiHover={onUiHover}
            onUiClick={onUiClick}
          />
        </div>

        <button
          type="button"
          data-testid="btn-title-options-done"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            setView('main');
          }}
          className="mc-btn mc-modal-btn w-full max-w-xs py-2.5 text-sm font-bold cursor-pointer mt-1 shrink-0"
        >
          Done
        </button>
        </div>
      </div>
    );
  }

  if (view === 'quit') {
    return (
      <div
        className="fixed inset-0 z-30 bg-[#1d1713] text-center pixelated mc-scroll-overlay mc-safe-area"
        style={dirtStyle}
        data-testid="quit-screen"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        <div className="w-full min-h-full flex flex-col items-center justify-center py-4">
        <h2 className="text-xl sm:text-2xl font-bold text-white mc-text-shadow">
          Thanks for playing What a Craft!
        </h2>
        <p className="mt-2 text-xs sm:text-sm text-stone-300 max-w-md mc-text-shadow">
          Your worlds and settings are safely saved in this browser. Close this tab or return to the title screen anytime.
        </p>
        <button
          type="button"
          data-testid="btn-back-to-title"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            setView('main');
          }}
          className="mc-btn mc-modal-btn mt-4 sm:mt-6 px-8 py-2.5 text-sm font-bold cursor-pointer"
        >
          Back to Title Screen
        </button>
        </div>
      </div>
    );
  }

  // Main Panoramic Title Screen
  return (
    <div
      className="mc-title-screen mc-scroll-overlay mc-safe-area fixed inset-0 z-20 pointer-events-auto px-4 py-6 sm:py-10"
      data-testid="title-screen"
    >
      {/* Subtle dark gradient framing behind logo and buttons only, keeping panoramic 3D terrain bright */}
      <div
        className="pointer-events-none fixed inset-0 -z-10"
        style={{
          background:
            'radial-gradient(ellipse at center, rgba(10,14,20,0.16) 0%, rgba(10,14,20,0.52) 100%)',
        }}
      />

      <div className="w-full min-h-full flex flex-col items-center justify-between">
        {/* Top Minecraft-styled carved WHAT A CRAFT logo + angled yellow pulsing splash text */}
        <div className="mc-title-logo-wrap relative mt-2 sm:mt-4 flex flex-col items-center shrink-0">
          <div className="relative">
            <svg
              viewBox="0 0 780 112"
              className="mc-title-logo w-[300px] sm:w-[540px] md:w-[660px] h-auto drop-shadow-[0_10px_0_rgba(0,0,0,0.68)]"
              role="img"
              aria-label="What a Craft"
            >
              <defs>
                <linearGradient id="mcStoneGrad" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#f5f5f2" />
                  <stop offset="46%" stopColor="#d4d4d0" />
                  <stop offset="52%" stopColor="#aeaea9" />
                  <stop offset="100%" stopColor="#858580" />
                </linearGradient>
              </defs>
              {/* 3D carved extrusion shadow */}
              <text
                x="390"
                y="84"
                textAnchor="middle"
                fontFamily="ui-monospace, Menlo, Consolas, monospace"
                fontWeight="900"
                fontSize="72"
                letterSpacing="5"
                fill="#26282b"
                stroke="#141517"
                strokeWidth="12"
                strokeLinejoin="miter"
                paintOrder="stroke fill"
                transform="translate(0, 8)"
              >
                WHAT A CRAFT
              </text>
              {/* Crisp chiseled stone face */}
              <text
                x="390"
                y="84"
                textAnchor="middle"
                fontFamily="ui-monospace, Menlo, Consolas, monospace"
                fontWeight="900"
                fontSize="72"
                letterSpacing="5"
                fill="url(#mcStoneGrad)"
                stroke="#1a1c20"
                strokeWidth="7"
                strokeLinejoin="miter"
                paintOrder="stroke fill"
              >
                WHAT A CRAFT
              </text>
            </svg>

            {/* Pulsing yellow angled Splash Text */}
            <div
              data-testid="splash-text"
              className="mc-splash mc-title-splash absolute -right-2 sm:-right-6 bottom-0 sm:bottom-1 text-[#ffff33] font-bold text-sm sm:text-xl whitespace-nowrap select-none"
            >
              {splash}
            </div>
          </div>
        </div>

        {/* Classic centered vertical stack with Player Name box + Singleplayer + Multiplayer */}
        <div
          className="mc-title-menu pointer-events-auto w-full max-w-[360px] space-y-2.5 my-2 shrink-0"
          onMouseDown={(e) => e.stopPropagation()}
          onMouseUp={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
        >
          <div className="mc-title-name-box bg-black/65 border-2 border-stone-500/80 px-3 py-2">
            <label className="mc-title-name-label block text-[10px] font-bold uppercase tracking-wider text-stone-300 mb-1 mc-text-shadow">
              Player Name
            </label>
            <input
              type="text"
              data-testid="input-player-name"
              value={playerName}
              maxLength={16}
              onChange={(e) => onPlayerNameChange(e.target.value)}
              onBlur={() => onPlayerNameChange(sanitizePlayerName(playerName))}
              placeholder="Steve"
              className="mc-title-input w-full bg-black border border-stone-500 focus:border-white px-2.5 py-1.5 text-sm font-bold text-white outline-none"
            />
          </div>

          <button
            type="button"
            data-start="true"
            data-testid="btn-singleplayer"
            disabled={isTransitioning}
            onMouseEnter={onUiHover}
            onClick={() => {
              if (isTransitioning) return;
              onUiClick();
              setView('singleplayer');
            }}
            className="mc-btn-green mc-title-btn w-full py-2.5 text-base font-bold tracking-wide cursor-pointer"
          >
            Singleplayer
          </button>

          <button
            type="button"
            data-testid="btn-multiplayer"
            disabled={isTransitioning}
            onMouseEnter={onUiHover}
            onClick={() => {
              if (isTransitioning) return;
              onUiClick();
              onClearMpError();
              setView('multiplayer');
              onRefreshMpRooms();
            }}
            className="mc-btn mc-title-btn w-full py-2.5 text-base font-bold tracking-wide cursor-pointer"
          >
            Multiplayer
          </button>

          <div className="mc-title-btn-row grid grid-cols-2 gap-3 pt-1">
            <button
              type="button"
              data-testid="btn-title-options"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                setView('options');
              }}
              className="mc-btn mc-title-btn py-2.5 text-sm font-bold cursor-pointer"
            >
              Options...
            </button>

            <button
              type="button"
              data-testid="btn-quit"
              onMouseEnter={onUiHover}
              onClick={() => {
                onUiClick();
                setView('quit');
              }}
              className="mc-btn mc-title-btn py-2.5 text-sm font-bold cursor-pointer"
            >
              Quit Game
            </button>
          </div>
        </div>

        {/* Single flat borderless bottom strip */}
        <div className="mc-title-footer w-full flex flex-wrap items-center justify-between gap-2 text-xs text-stone-200/90 mc-text-shadow px-2 shrink-0">
          <span>What a Craft 1.0</span>
          <span className="hidden sm:inline">
            WASD Move · Tap {settings.sprintKey === 'ctrl' ? 'Ctrl' : 'R'} Sprint · T Chat · E Inventory · F3 Debug
          </span>
        </div>
      </div>
    </div>
  );
};
