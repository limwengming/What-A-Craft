import React, { useEffect, useMemo, useState } from 'react';
import { GameMode } from '../game/blocks';
import { WorldListItem } from '../game/storage';
import { EngineSettings } from '../game/VoxelEngine';
import { OptionsPanel } from './OptionsPanel';

type TitleSubView = 'main' | 'singleplayer' | 'create' | 'options' | 'quit';

const SPLASH_TEXTS = [
  'Now on Mobile!',
  'What a Craft indeed!',
  '100% Procedural!',
  'Torches Light the Dark!',
  'Doors, Stairs & Shears!',
  'Greedy Meshed 60 FPS!',
  'Watch out for TNT!',
  'Sand Has Gravity!',
];

interface TitleOverlayProps {
  worlds: WorldListItem[];
  settings: EngineSettings;
  dirtBg: string;
  isFullscreen: boolean;
  isTransitioning?: boolean;
  onPlayWorld: (worldId: string) => void;
  onCreateWorld: (opts: { name: string; seed: string; gameMode: GameMode }) => void;
  onDeleteWorld: (worldId: string) => void;
  onQuickPlay: () => void;
  onUpdateSettings: (partial: Partial<EngineSettings>) => void;
  onToggleFullscreen: () => void;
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
  onPlayWorld,
  onCreateWorld,
  onDeleteWorld,
  onQuickPlay,
  onUpdateSettings,
  onToggleFullscreen,
  onUiHover,
  onUiClick,
}) => {
  const [view, setView] = useState<TitleSubView>('main');
  const [selectedWorldId, setSelectedWorldId] = useState<string | null>(null);
  const [newName, setNewName] = useState('New World');
  const [newSeed, setNewSeed] = useState('meadow-valley-42');
  const [newMode, setNewMode] = useState<GameMode>('survival');

  const splash = useMemo(
    () => SPLASH_TEXTS[Math.floor(Math.random() * SPLASH_TEXTS.length)],
    [],
  );

  // Derive active world purely during render (eliminates extra useEffect state-sync renders)
  const effectiveSelectedWorldId =
    selectedWorldId && worlds.some((w) => w.id === selectedWorldId)
      ? selectedWorldId
      : (worlds[0]?.id ?? null);

  // Enter key on main title opens Singleplayer World Select screen
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (isTransitioning) return;
      if (view === 'main' && e.code === 'Enter') {
        e.preventDefault();
        onUiClick();
        setView('singleplayer');
      } else if (view !== 'main' && e.code === 'Escape') {
        e.preventDefault();
        onUiClick();
        setView('main');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [view, isTransitioning, onUiClick]);

  const dirtStyle: React.CSSProperties | undefined = dirtBg
    ? {
        backgroundImage: `linear-gradient(rgba(12, 10, 9, 0.72), rgba(12, 10, 9, 0.78)), url(${dirtBg})`,
        backgroundRepeat: 'repeat',
        backgroundSize: '64px 64px',
      }
    : undefined;

  if (view === 'singleplayer') {
    const selectedWorld = worlds.find((w) => w.id === effectiveSelectedWorldId) ?? null;

    return (
      <div
        className="fixed inset-0 z-30 flex flex-col items-center justify-between bg-[#1d1713] px-4 py-6 pixelated"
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
        <h2 className="text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide">
          Select World
        </h2>

        {/* World list container */}
        <div className="w-full max-w-2xl flex-1 my-4 border-y-2 border-black/80 bg-black/55 overflow-y-auto px-3 py-3 space-y-2">
          {worlds.length === 0 ? (
            <div className="h-full min-h-[220px] flex flex-col items-center justify-center text-center px-4">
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
        <div className="w-full max-w-2xl space-y-2.5">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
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
              className="mc-btn py-2.5 text-sm font-bold cursor-pointer"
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
                setView('create');
              }}
              className="mc-btn py-2.5 text-sm font-bold cursor-pointer"
            >
              Create New World
            </button>
          </div>
          <div className="grid grid-cols-2 gap-2.5">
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
              className="mc-btn-danger py-2 text-sm font-bold cursor-pointer"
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
              className="mc-btn py-2 text-sm font-bold cursor-pointer"
            >
              Cancel
            </button>
          </div>
        </div>
      </div>
    );
  }

  if (view === 'create') {
    return (
      <div
        className="fixed inset-0 z-30 flex flex-col items-center justify-between bg-[#1d1713] px-4 py-8 pixelated"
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
        <h2 className="text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide">
          Create New World
        </h2>

        <div className="w-full max-w-md space-y-5 my-auto">
          <div>
            <label className="block text-xs font-bold text-stone-300 mb-1.5 mc-text-shadow">
              World Name
            </label>
            <input
              type="text"
              data-testid="input-world-name"
              value={newName}
              maxLength={32}
              onChange={(e) => setNewName(e.target.value)}
              className="w-full bg-black border-2 border-stone-400 focus:border-white px-3 py-2.5 text-sm text-white outline-none"
              placeholder="New World"
            />
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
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
              className="w-full bg-black border-2 border-stone-400 focus:border-white px-3 py-2.5 text-sm text-white outline-none"
              placeholder="Leave blank for random"
            />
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
              className="mc-btn w-full py-2.5 text-sm font-bold cursor-pointer"
            >
              Game Mode: {newMode === 'survival' ? 'Survival' : 'Creative'}
            </button>
            <p className="mt-1.5 text-xs text-stone-300 text-center mc-text-shadow">
              {newMode === 'survival'
                ? 'Gather resources, craft items, manage Health & Hunger.'
                : 'Unlimited blocks, instant mining, and double-tap Space flight.'}
            </p>
          </div>
        </div>

        <div className="w-full max-w-md grid grid-cols-2 gap-3">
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
              });
            }}
            className="mc-btn-green py-2.5 text-sm font-bold cursor-pointer"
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
            className="mc-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Cancel
          </button>
        </div>
      </div>
    );
  }

  if (view === 'options') {
    return (
      <div
        className="fixed inset-0 z-30 flex flex-col items-center justify-between bg-[#1d1713] px-4 py-6 sm:py-8 pixelated overflow-y-auto"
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
        <h2 className="text-xl sm:text-2xl font-bold text-white mc-text-shadow tracking-wide">
          Options
        </h2>

        <div className="w-full max-w-2xl my-auto bg-black/50 border-2 border-black/80 p-5">
          <OptionsPanel
            settings={settings}
            isFullscreen={isFullscreen}
            onUpdateSettings={onUpdateSettings}
            onToggleFullscreen={onToggleFullscreen}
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
          className="mc-btn w-full max-w-xs py-2.5 text-sm font-bold cursor-pointer mt-4"
        >
          Done
        </button>
      </div>
    );
  }

  if (view === 'quit') {
    return (
      <div
        className="fixed inset-0 z-30 flex flex-col items-center justify-center bg-[#1d1713] px-4 text-center pixelated"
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
        <h2 className="text-2xl font-bold text-white mc-text-shadow">
          Thanks for playing What a Craft!
        </h2>
        <p className="mt-2 text-sm text-stone-300 max-w-md mc-text-shadow">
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
          className="mc-btn mt-6 px-8 py-2.5 text-sm font-bold cursor-pointer"
        >
          Back to Title Screen
        </button>
      </div>
    );
  }

  // Main Panoramic Title Screen
  return (
    <div
      className="fixed inset-0 z-20 flex flex-col items-center justify-between pointer-events-none px-4 py-8 sm:py-12"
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

      {/* Top Minecraft-styled carved VOXELCRAFT logo + angled yellow pulsing splash text */}
      <div className="relative mt-2 sm:mt-6 flex flex-col items-center">
        <div className="relative">
          <svg
            viewBox="0 0 780 112"
            className="w-[300px] sm:w-[540px] md:w-[660px] h-auto drop-shadow-[0_10px_0_rgba(0,0,0,0.68)]"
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
            className="mc-splash absolute -right-2 sm:-right-6 bottom-0 sm:bottom-1 text-[#ffff33] font-bold text-sm sm:text-xl whitespace-nowrap select-none"
          >
            {splash}
          </div>
        </div>
      </div>

      {/* Classic centered vertical stack of beveled gray buttons */}
      <div
        className="pointer-events-auto w-full max-w-[360px] space-y-3 my-auto"
        onMouseDown={(e) => e.stopPropagation()}
        onMouseUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
      >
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
          className="mc-btn-green w-full py-3 text-base font-bold tracking-wide cursor-pointer"
        >
          Singleplayer
        </button>

        <div className="grid grid-cols-2 gap-3 pt-1">
          <button
            type="button"
            data-testid="btn-title-options"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('options');
            }}
            className="mc-btn py-2.5 text-sm font-bold cursor-pointer"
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
            className="mc-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Quit Game
          </button>
        </div>
      </div>

      {/* Single flat borderless bottom strip */}
      <div className="w-full flex flex-wrap items-center justify-between gap-2 text-xs text-stone-200/90 mc-text-shadow px-2">
        <span>What a Craft 1.0</span>
        <span className="hidden sm:inline">
          WASD Move · {settings.sprintKey === 'ctrl' ? 'Ctrl' : 'R'} / Double-W Sprint · Shift Sneak · E Inventory · L Advancements · F3 Debug
        </span>
      </div>
    </div>
  );
};
