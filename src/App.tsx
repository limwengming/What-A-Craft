import { useCallback, useEffect, useRef, useState } from 'react';
import { AdvancementsModal } from './components/AdvancementsModal';
import { DeathModal } from './components/DeathModal';
import { FurnaceModal } from './components/FurnaceModal';
import { GameHud } from './components/GameHud';
import { InventoryModal } from './components/InventoryModal';
import { LoadingScreen } from './components/LoadingScreen';
import { PauseModal } from './components/PauseModal';
import { MobileFullscreenPrompt, RotateDeviceOverlay } from './components/RotateDeviceOverlay';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import {
  AdvancementTier,
  BlockId,
  createInitialStats,
  createStarterInventory,
  GameMode,
  InventorySlot,
} from './game/blocks';
import { createInitialFurnaceState, FurnaceState } from './game/crafting';
import { detectMobileTouchDevice, isPortraitOrientation } from './game/mobile';
import {
  deleteWorldRecord,
  listSavedWorlds,
  loadPersistedSettings,
  loadWorldRecord,
  savePersistedSettings,
  saveWorldRecord,
  WorldListItem,
} from './game/storage';
import {
  EngineSettings,
  GameModeState,
  HudSnapshot,
  OpenContainerState,
  VoxelEngine,
} from './game/VoxelEngine';

const DEFAULT_HUD: HudSnapshot = {
  worldId: 'meadow-valley',
  worldName: 'Meadow Valley',
  seed: 'meadow-valley-42',
  gameMode: 'survival',
  x: 0,
  y: 26,
  z: 0,
  chunkX: 0,
  chunkZ: 0,
  facing: 'North (-Z)',
  biome: 'Plains',
  timeOfDay: 0.28,
  fps: 60,
  frameTimeMs: 4.0,
  chunkQueueSize: 0,
  flying: false,
  sprinting: false,
  sneaking: false,
  inWater: false,
  underwater: false,
  health: 20,
  hunger: 20,
  hurtFlash: 0,
  targetBlockName: null,
  targetBlockPos: null,
  targetMobName: null,
  targetMobHp: 0,
  targetMobMaxHp: 0,
  redstonePower: 0,
  miningStage: -1,
  modifiedCount: 0,
  entityCount: 0,
  mobCount: 0,
  pointerLocked: false,
  isFullscreen: false,
  stats: createInitialStats(),
  advancements: [],
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VoxelEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const advTimerRef = useRef<number | null>(null);

  // Synchronously restore persisted user settings from localStorage on launch
  const initialSettingsRef = useRef<EngineSettings>(loadPersistedSettings());

  const [mode, setMode] = useState<GameModeState>('title');
  const [openContainer, setOpenContainer] = useState<OpenContainerState>(null);
  const [chestSlots, setChestSlots] = useState<Array<InventorySlot | null> | null>(null);
  const [furnaceState, setFurnaceState] = useState<FurnaceState>(() => createInitialFurnaceState());
  const [debugOpen, setDebugOpen] = useState(false);

  const [loadProgress, setLoadProgress] = useState(10);
  const [loadLabel, setLoadLabel] = useState('Loading World...');
  const [engineReady, setEngineReady] = useState(false);
  const [worldLoading, setWorldLoading] = useState(false);
  const [sleeping, setSleeping] = useState(false);
  const transitioningRef = useRef(false);

  const [hud, setHud] = useState<HudSnapshot>(DEFAULT_HUD);
  const [inventory, setInventory] = useState<Array<InventorySlot | null>>(() =>
    createStarterInventory('survival'),
  );
  const [activeSlot, setActiveSlot] = useState(0);
  const [settings, setSettings] = useState<EngineSettings>(() => initialSettingsRef.current);
  const [blockIcons, setBlockIcons] = useState<Record<BlockId, string>>(
    {} as Record<BlockId, string>,
  );
  const [dirtBg, setDirtBg] = useState('');
  const [worlds, setWorlds] = useState<WorldListItem[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [advancement, setAdvancement] = useState<{
    title: string;
    description: string;
    tier: AdvancementTier;
  } | null>(null);

  // Mobile touch & orientation detection
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectMobileTouchDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    isPortraitOrientation(window.innerWidth, window.innerHeight),
  );
  const [fullscreenPromptDismissed, setFullscreenPromptDismissed] = useState(false);
  const wasPortraitRef = useRef(isPortrait);

  useEffect(() => {
    const syncViewport = () => {
      const touch = detectMobileTouchDevice();
      const portrait = isPortraitOrientation(window.innerWidth, window.innerHeight);
      setIsTouchDevice(touch);
      setIsPortrait(portrait);
      // Automatically show the fullscreen prompt whenever the user rotates from portrait -> landscape
      if (wasPortraitRef.current && !portrait && touch) {
        setFullscreenPromptDismissed(false);
      }
      wasPortraitRef.current = portrait;
    };

    window.addEventListener('resize', syncViewport);
    window.addEventListener('orientationchange', syncViewport);
    return () => {
      window.removeEventListener('resize', syncViewport);
      window.removeEventListener('orientationchange', syncViewport);
    };
  }, []);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2400);
  }, []);

  const showAdvancement = useCallback(
    (title: string, description: string, tier: AdvancementTier) => {
      setAdvancement({ title, description, tier });
      if (advTimerRef.current) window.clearTimeout(advTimerRef.current);
      advTimerRef.current = window.setTimeout(() => setAdvancement(null), 4400);
    },
    [],
  );

  const refreshWorldList = useCallback(async () => {
    try {
      const list = await listSavedWorlds();
      setWorlds(list);
      return list;
    } catch {
      return [];
    }
  }, []);

  const persistActiveWorld = useCallback(async () => {
    const engine = engineRef.current;
    if (!engine) return;
    try {
      await saveWorldRecord(engine.exportSaveRecord());
      await refreshWorldList();
    } catch {
      // Ignore storage quota errors
    }
  }, [refreshWorldList]);

  // Mirror game state to document.body.dataset.state
  useEffect(() => {
    document.body.dataset.state = engineReady && !worldLoading ? mode : 'loading';
  }, [mode, engineReady, worldLoading]);

  // Stable refs for engine callbacks so VoxelEngine mounts STRICTLY ONCE and never tears down
  const refreshWorldListRef = useRef(refreshWorldList);
  refreshWorldListRef.current = refreshWorldList;
  const showAdvancementRef = useRef(showAdvancement);
  showAdvancementRef.current = showAdvancement;
  const showToastRef = useRef(showToast);
  showToastRef.current = showToast;
  const isTouchDeviceRef = useRef(isTouchDevice);
  isTouchDeviceRef.current = isTouchDevice;

  // Mount Three.js VoxelEngine strictly ONCE with persisted settings & shader preloading
  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    const engine = new VoxelEngine(
      container,
      {
        onHudUpdate: (snapshot) => setHud(snapshot),
        onInventoryChange: (nextInv, nextSlot) => {
          setInventory(nextInv);
          setActiveSlot(nextSlot);
        },
        onModeRequest: (requestedMode) => {
          engine.setMode(requestedMode);
          setMode(requestedMode);
          setOpenContainer(null);
          if (requestedMode === 'playing') {
            if (!isTouchDeviceRef.current) {
              engine.requestPointerLock();
            }
          } else if (requestedMode === 'paused') {
            void saveWorldRecord(engine.exportSaveRecord())
              .then(() => refreshWorldListRef.current())
              .catch(() => undefined);
          }
        },
        onContainerChange: (nextContainer) => {
          setOpenContainer(nextContainer);
          if (nextContainer?.type === 'chest') {
            const [cx, cy, cz] = nextContainer.pos;
            const combined = engine.world.getCombinedChestInventory(cx, cy, cz);
            setChestSlots(combined.slots.map((s) => (s ? { ...s } : null)));
          } else {
            setChestSlots(null);
          }
        },
        onFurnaceUpdate: (_pos, state) => {
          setFurnaceState(state);
        },
        onDebugToggle: () => {
          setDebugOpen((prev) => !prev);
        },
        onAdvancement: (title, description, tier) => {
          showAdvancementRef.current(title, description, tier);
        },
        onToast: (message) => {
          showToastRef.current(message);
        },
        onAtlasReady: (icons, dirtBgUrl) => {
          setBlockIcons(icons);
          setDirtBg(dirtBgUrl);
        },
        onLoadProgress: (progress, label) => {
          setLoadProgress(progress);
          setLoadLabel(label);
          if (progress >= 100) {
            setEngineReady(true);
          }
        },
        onSleepStateChange: (isSleepingNow) => {
          setSleeping(isSleepingNow);
        },
      },
      'meadow-valley-42',
      initialSettingsRef.current,
    );
    engineRef.current = engine;

    // Load saved world list once and handle optional ?autostart=1
    void refreshWorldListRef.current().then(async (list) => {
      const params = new URLSearchParams(window.location.search);
      if (params.get('autostart') === '1') {
        if (list.length > 0) {
          const rec = await loadWorldRecord(list[0].id);
          if (rec) {
            await engine.loadSavedRecordAsync(rec);
            engine.setMode('playing');
            setMode('playing');
            setEngineReady(true);
            return;
          }
        }
        await engine.startNewWorldAsync({
          id: 'meadow-valley',
          name: 'Meadow Valley',
          seed: 'meadow-valley-42',
          gameMode: 'survival',
        });
        engine.setMode('playing');
        setMode('playing');
        setEngineReady(true);
      }
    });

    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      if (advTimerRef.current) window.clearTimeout(advTimerRef.current);
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Periodic background autosave while playing
  useEffect(() => {
    if (mode !== 'playing') return;
    const timer = window.setInterval(() => {
      void persistActiveWorld();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [mode, persistActiveWorld]);

  const handleUiHover = useCallback(() => {
    engineRef.current?.audio.playUiHover();
  }, []);

  const handleUiClick = useCallback(() => {
    engineRef.current?.audio.unlock();
    engineRef.current?.audio.playUiClick();
  }, []);

  const handlePlayWorld = useCallback(async (worldId: string) => {
    const engine = engineRef.current;
    if (!engine || transitioningRef.current) return;
    transitioningRef.current = true;
    engine.audio.unlock();
    try {
      const rec = await loadWorldRecord(worldId);
      const needsChunkRebuild =
        !rec ||
        engine.worldId !== rec.id ||
        engine.world.seed !== rec.seed ||
        engine.world.modifications.size !== rec.modifications.length;

      if (needsChunkRebuild) {
        setLoadLabel('Loading World...');
        setLoadProgress(12);
        setWorldLoading(true);
      }

      if (rec) {
        await engine.loadSavedRecordAsync(rec, (pct, lbl) => {
          setLoadProgress(pct);
          setLoadLabel(lbl);
        });
      } else {
        await engine.startNewWorldAsync(
          {
            id: worldId,
            name: 'Meadow Valley',
            seed: 'meadow-valley-42',
            gameMode: 'survival',
          },
          (pct, lbl) => {
            setLoadProgress(pct);
            setLoadLabel(lbl);
          },
        );
      }
      engine.setMode('playing');
      setMode('playing');
      setOpenContainer(null);
      setChestSlots(null);
      if (!isTouchDeviceRef.current) {
        engine.requestPointerLock();
      }
    } finally {
      setWorldLoading(false);
      transitioningRef.current = false;
    }
  }, []);

  const handleCreateWorld = useCallback(
    async (opts: { name: string; seed: string; gameMode: GameMode }) => {
      const engine = engineRef.current;
      if (!engine || transitioningRef.current) return;
      transitioningRef.current = true;
      engine.audio.unlock();
      try {
        const normalizedSeed = opts.seed.trim() || 'meadow-valley-42';
        const needsChunkRebuild =
          engine.world.seed !== normalizedSeed || engine.world.modifications.size > 0;

        if (needsChunkRebuild) {
          setLoadLabel('Loading World...');
          setLoadProgress(12);
          setWorldLoading(true);
        }

        const id = `world-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        await engine.startNewWorldAsync({ id, ...opts }, (pct, lbl) => {
          setLoadProgress(pct);
          setLoadLabel(lbl);
        });

        engine.setMode('playing');
        setMode('playing');
        setOpenContainer(null);
        setChestSlots(null);
        if (!isTouchDeviceRef.current) {
          engine.requestPointerLock();
        }

        // Persist new world record lazily in the background without blocking play
        void saveWorldRecord(engine.exportSaveRecord())
          .then(() => refreshWorldList())
          .catch(() => undefined);
      } finally {
        setWorldLoading(false);
        transitioningRef.current = false;
      }
    },
    [refreshWorldList],
  );

  const handleDeleteWorld = useCallback(
    async (worldId: string) => {
      await deleteWorldRecord(worldId);
      await refreshWorldList();
    },
    [refreshWorldList],
  );

  const handleQuickPlay = useCallback(async () => {
    if (transitioningRef.current) return;
    if (worlds.length > 0) {
      await handlePlayWorld(worlds[0].id);
    } else {
      await handleCreateWorld({
        name: 'Meadow Valley',
        seed: 'meadow-valley-42',
        gameMode: 'survival',
      });
    }
  }, [worlds, handlePlayWorld, handleCreateWorld]);

  const handleResume = useCallback(() => {
    const engine = engineRef.current;
    if (!engine) return;
    engine.setMode('playing');
    setMode('playing');
    setOpenContainer(null);
    if (!isTouchDevice) {
      engine.requestPointerLock();
    }
  }, [isTouchDevice]);

  const handleSaveAndQuit = useCallback(async () => {
    const engine = engineRef.current;
    if (engine) {
      try {
        await persistActiveWorld();
      } catch {
        // Always return smoothly to Title Screen even if persistence fails
      }
      engine.setOpenContainer(null);
      engine.setMode('title');
    }
    setOpenContainer(null);
    setChestSlots(null);
    setDebugOpen(false);
    setToast(null);
    setAdvancement(null);
    setMode('title');
  }, [persistActiveWorld]);

  const handleUpdateSettings = useCallback((partial: Partial<EngineSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      savePersistedSettings(next);
      engineRef.current?.updateSettings(next);
      return next;
    });
  }, []);

  const handleUpdateInventory = useCallback((nextInv: Array<InventorySlot | null>) => {
    engineRef.current?.setInventory(nextInv);
  }, []);

  const handleUpdateChest = useCallback(
    (pos: [number, number, number], nextSlots: Array<InventorySlot | null>) => {
      engineRef.current?.world.setCombinedChestInventory(pos[0], pos[1], pos[2], nextSlots);
      setChestSlots(nextSlots.map((s) => (s ? { ...s } : null)));
    },
    [],
  );

  const handleUpdateFurnace = useCallback(
    (pos: [number, number, number], nextState: FurnaceState) => {
      engineRef.current?.updateFurnaceAt(pos, nextState);
    },
    [],
  );

  const handleCloseContainer = useCallback(() => {
    engineRef.current?.setOpenContainer(null);
  }, []);

  const handleRespawn = useCallback(() => {
    engineRef.current?.respawnPlayer();
    setMode('playing');
    setOpenContainer(null);
    engineRef.current?.requestPointerLock();
  }, []);

  return (
    <div className="relative w-full h-full overflow-hidden bg-[#1a222c]">
      {/* Live 3D Voxel Canvas */}
      <div ref={mountRef} className="w-full h-full" />

      {/* Initial & World-Switch Fail-Safe Loading Screen */}
      {(!engineReady || worldLoading) && (
        <LoadingScreen progress={loadProgress} label={loadLabel} dirtBg={dirtBg} />
      )}

      {/* Title Screen & Singleplayer / Create World / Options */}
      {engineReady && !worldLoading && mode === 'title' && (
        <TitleOverlay
          worlds={worlds}
          settings={settings}
          dirtBg={dirtBg}
          isFullscreen={hud.isFullscreen}
          isTransitioning={worldLoading}
          onPlayWorld={handlePlayWorld}
          onCreateWorld={handleCreateWorld}
          onDeleteWorld={handleDeleteWorld}
          onQuickPlay={handleQuickPlay}
          onUpdateSettings={handleUpdateSettings}
          onToggleFullscreen={() => void engineRef.current?.toggleFullscreen()}
          onUiHover={handleUiHover}
          onUiClick={handleUiClick}
        />
      )}

      {/* Active In-Game HUD */}
      {engineReady && mode === 'playing' && (
        <GameHud
          hud={hud}
          inventory={inventory}
          activeSlot={activeSlot}
          blockIcons={blockIcons}
          debugOpen={debugOpen}
          modalOpen={openContainer !== null}
          renderDistance={settings.renderDistance}
          muted={settings.muted}
          toast={toast}
          advancement={advancement}
          isTouchDevice={isTouchDevice}
          onSelectSlot={(idx) => engineRef.current?.selectSlot(idx)}
          onOpenInventory={() => engineRef.current?.setOpenContainer({ type: 'inventory' })}
          onOpenAdvancements={() => engineRef.current?.setOpenContainer({ type: 'advancements' })}
          onToggleDebug={() => setDebugOpen((prev) => !prev)}
          onAdvanceTime={() => engineRef.current?.advanceTimeOfDay()}
          onToggleMute={() => handleUpdateSettings({ muted: !settings.muted })}
          onToggleFullscreen={() => void engineRef.current?.toggleFullscreen()}
          onPause={() => {
            void persistActiveWorld();
            engineRef.current?.setMode('paused');
            setMode('paused');
          }}
          onRequestLock={() => engineRef.current?.requestPointerLock()}
        />
      )}

      {/* Minecraft PE-Style On-Screen Touch Controls (Mobile / Touch Devices in Landscape) */}
      {engineReady &&
        isTouchDevice &&
        !isPortrait &&
        mode === 'playing' &&
        openContainer === null && (
          <TouchControls
            sneaking={hud.sneaking}
            flying={hud.flying}
            onMove={(x, z) => engineRef.current?.setTouchMove(x, z)}
            onToggleSneak={() => engineRef.current?.toggleTouchSneak()}
            onJumpChange={(held) => engineRef.current?.setTouchJump(held)}
            onLookDelta={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
            onMiningChange={(active) => engineRef.current?.setTouchMining(active)}
            onInteract={() => engineRef.current?.triggerTouchInteract()}
            onOpenInventory={() => engineRef.current?.setOpenContainer({ type: 'inventory' })}
            onPause={() => {
              void persistActiveWorld();
              engineRef.current?.setMode('paused');
              setMode('paused');
            }}
          />
        )}

      {/* Interactive Inventory / 3x3 Crafting Table / 27-Slot Chest Modal */}
      {engineReady &&
        mode === 'playing' &&
        openContainer &&
        openContainer.type !== 'furnace' &&
        openContainer.type !== 'advancements' && (
          <InventoryModal
            container={openContainer}
            gameMode={hud.gameMode}
            inventory={inventory}
            chestSlots={chestSlots}
            blockIcons={blockIcons}
            onUpdateInventory={handleUpdateInventory}
            onUpdateChest={handleUpdateChest}
            onDropItemToWorld={(item) => engineRef.current?.dropItemStackToWorld(item)}
            onItemCrafted={(craftedId) => engineRef.current?.notifyItemCrafted(craftedId)}
            onUiClick={handleUiClick}
            onClose={handleCloseContainer}
          />
        )}

      {/* Interactive Furnace Smelting Modal */}
      {engineReady && mode === 'playing' && openContainer && openContainer.type === 'furnace' && (
        <FurnaceModal
          pos={openContainer.pos}
          furnace={furnaceState}
          inventory={inventory}
          blockIcons={blockIcons}
          onUpdateInventory={handleUpdateInventory}
          onUpdateFurnace={handleUpdateFurnace}
          onUiClick={handleUiClick}
          onClose={handleCloseContainer}
        />
      )}

      {/* Dedicated Tiered Advancements Modal (Key L or HUD button) */}
      {engineReady &&
        mode === 'playing' &&
        openContainer &&
        openContainer.type === 'advancements' && (
          <AdvancementsModal
            unlockedAdvancements={hud.advancements}
            blockIcons={blockIcons}
            onUiClick={handleUiClick}
            onClose={handleCloseContainer}
          />
        )}

      {/* Pause Menu (ESC) */}
      {engineReady && mode === 'paused' && (
        <PauseModal
          worldName={hud.worldName}
          seed={hud.seed}
          settings={settings}
          isFullscreen={hud.isFullscreen}
          stats={hud.stats}
          unlockedAdvancements={hud.advancements}
          blockIcons={blockIcons}
          onResume={handleResume}
          onUpdateSettings={handleUpdateSettings}
          onToggleFullscreen={() => void engineRef.current?.toggleFullscreen()}
          onSaveAndQuit={() => void handleSaveAndQuit()}
          onUiHover={handleUiHover}
          onUiClick={handleUiClick}
        />
      )}

      {/* Survival Death Screen */}
      {engineReady && mode === 'gameover' && (
        <DeathModal
          stats={hud.stats}
          onRespawn={handleRespawn}
          onQuitToTitle={() => void handleSaveAndQuit()}
          onUiHover={handleUiHover}
          onUiClick={handleUiClick}
        />
      )}

      {/* Landscape Fullscreen Prompt (Mobile/Touch once in landscape) */}
      <MobileFullscreenPrompt
        visible={
          engineReady &&
          isTouchDevice &&
          !isPortrait &&
          !hud.isFullscreen &&
          !fullscreenPromptDismissed &&
          mode === 'title'
        }
        onEnterFullscreen={() => {
          setFullscreenPromptDismissed(true);
          void engineRef.current?.toggleFullscreen();
        }}
        onDismiss={() => setFullscreenPromptDismissed(true)}
      />

      {/* Smooth Bed Night-Skip Fade-to-Black Overlay */}
      <div
        data-testid="sleep-overlay"
        className={`fixed inset-0 z-40 flex flex-col items-center justify-center bg-black transition-opacity duration-500 ${
          sleeping ? 'opacity-95 pointer-events-auto' : 'opacity-0 pointer-events-none'
        }`}
      >
        <p className="text-xl sm:text-2xl font-bold text-stone-100 mc-text-shadow tracking-wide">
          Sleeping through the night...
        </p>
        <p className="mt-2 text-xs text-stone-400 mc-text-shadow">
          Resting until morning & saving respawn point
        </p>
      </div>

      {/* Mobile Portrait Orientation Blocker */}
      <RotateDeviceOverlay visible={isTouchDevice && isPortrait} />
    </div>
  );
}
