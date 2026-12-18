import { useCallback, useEffect, useRef, useState } from 'react';
import { AdvancementsModal } from './components/AdvancementsModal';
import { ChatOverlay } from './components/ChatOverlay';
import { DeathModal } from './components/DeathModal';
import { EnchantingModal } from './components/EnchantingModal';
import { FurnaceModal } from './components/FurnaceModal';
import { GameHud } from './components/GameHud';
import { InventoryModal } from './components/InventoryModal';
import { LoadingScreen } from './components/LoadingScreen';
import { PauseModal } from './components/PauseModal';
import { MobileFullscreenPrompt, RotateDeviceOverlay } from './components/RotateDeviceOverlay';
import { TitleOverlay } from './components/TitleOverlay';
import { TouchControls } from './components/TouchControls';
import { TouchHudEditor } from './components/TouchHudEditor';
import {
  AdvancementTier,
  BlockId,
  createEmptyArmorSlots,
  createInitialStats,
  createStarterInventory,
  Difficulty,
  EnchantmentType,
  GameMode,
  getBlockDef,
  getDifficultyLabel,
  InventorySlot,
  normalizeDifficulty,
  resolveItemByName,
} from './game/blocks';
import { createInitialFurnaceState, FurnaceState } from './game/crafting';
import {
  computeGuiScale,
  detectMobileTouchDevice,
  isPortraitOrientation,
} from './game/mobile';
import {
  MpChatMessage,
  MpRoomInfo,
  MpSavedWorldInfo,
  MultiplayerClient,
} from './game/multiplayerClient';
import {
  deleteWorldRecord,
  listSavedWorlds,
  loadPersistedSettings,
  loadPlayerName,
  loadWorldRecord,
  sanitizePlayerName,
  savePersistedSettings,
  savePlayerName,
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
import { normalizeWorldType, WorldType } from './game/world';

const DEFAULT_HUD: HudSnapshot = {
  worldId: 'meadow-valley',
  worldName: 'Meadow Valley',
  seed: 'meadow-valley-42',
  gameMode: 'survival',
  difficulty: 'normal',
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
  suffocating: false,
  weather: 'clear',
  targetBlockName: null,
  targetBlockPos: null,
  targetMobName: null,
  targetMobHp: 0,
  targetMobMaxHp: 0,
  redstonePower: 0,
  miningStage: -1,
  bowCharge: 0,
  eatingProgress: 0,
  isBlocking: false,
  armorPoints: 0,
  hasShieldEquipped: false,
  arrowCount: 0,
  modifiedCount: 0,
  entityCount: 0,
  mobCount: 0,
  drawCalls: 0,
  pixelRatio: 1,
  pointerLocked: false,
  isFullscreen: false,
  stats: createInitialStats(),
  advancements: [],
  dimension: 'overworld',
  xpLevel: 0,
  xpProgress: 0,
  portalWarpProgress: 0,
  dragonVisible: false,
  dragonHp: 200,
  dragonMaxHp: 200,
};

export default function App() {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const engineRef = useRef<VoxelEngine | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const advTimerRef = useRef<number | null>(null);

  // Synchronously restore persisted user settings from localStorage on launch (mobile gets PE Auto-Jump & capped render distance)
  const initialTouchRef = useRef<boolean>(detectMobileTouchDevice());
  const initialSettingsRef = useRef<EngineSettings>(
    loadPersistedSettings(undefined, { isTouchDevice: initialTouchRef.current }),
  );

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
  const [armorSlots, setArmorSlots] = useState<Array<InventorySlot | null>>(() =>
    createEmptyArmorSlots(),
  );
  const [offhandSlot, setOffhandSlot] = useState<InventorySlot | null>(null);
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

  // Mobile touch, orientation & adaptive Minecraft GUI Scale detection
  const [isTouchDevice, setIsTouchDevice] = useState<boolean>(() => detectMobileTouchDevice());
  const [isPortrait, setIsPortrait] = useState<boolean>(() =>
    isPortraitOrientation(window.innerWidth, window.innerHeight),
  );
  const [viewport, setViewport] = useState<{ width: number; height: number }>(() => ({
    width: window.innerWidth,
    height: window.innerHeight,
  }));
  const [guiScale, setGuiScale] = useState<number>(() =>
    computeGuiScale(window.innerWidth, window.innerHeight, initialTouchRef.current),
  );
  const [fullscreenPromptDismissed, setFullscreenPromptDismissed] = useState(false);
  const [hudEditorOpen, setHudEditorOpen] = useState(false);
  const wasPortraitRef = useRef(isPortrait);

  // Player Name & Multiplayer state
  const [playerName, setPlayerName] = useState<string>(() => loadPlayerName());
  const [isMultiplayer, setIsMultiplayer] = useState(false);
  const isMultiplayerRef = useRef(false);
  isMultiplayerRef.current = isMultiplayer;
  const [mpRooms, setMpRooms] = useState<MpRoomInfo[]>([]);
  const [mpSavedWorlds, setMpSavedWorlds] = useState<MpSavedWorldInfo[]>([]);
  const [mpConnected, setMpConnected] = useState(false);
  const [mpPingMs, setMpPingMs] = useState<number | null>(null);
  const [mpAdminConfigured, setMpAdminConfigured] = useState(true);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpIsAdmin, setMpIsAdmin] = useState(false);
  const [remotePlayerCount, setRemotePlayerCount] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<MpChatMessage[]>([]);
  const mpClientRef = useRef<MultiplayerClient | null>(null);
  const containerFlushRef = useRef<(() => void) | null>(null);
  const handleRegisterContainerFlush = useCallback((fn: (() => void) | null) => {
    containerFlushRef.current = fn;
  }, []);

  useEffect(() => {
    const syncViewport = () => {
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const touch = detectMobileTouchDevice();
      const portrait = isPortraitOrientation(vw, vh);
      setIsTouchDevice(touch);
      setIsPortrait(portrait);
      setViewport({ width: vw, height: vh });
      setGuiScale(computeGuiScale(vw, vh, touch));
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
    if (!engine || isMultiplayerRef.current) return;
    try {
      await saveWorldRecord(engine.exportSaveRecord());
      await refreshWorldList();
    } catch {
      // Ignore storage quota errors
    }
  }, [refreshWorldList]);

  const appendChatMessage = useCallback((msg: MpChatMessage) => {
    setChatMessages((prev) => [...prev.slice(-60), msg]);
  }, []);

  // Lazily create and configure MultiplayerClient
  const ensureMpClient = useCallback((): MultiplayerClient => {
    if (!mpClientRef.current) {
      mpClientRef.current = new MultiplayerClient();
    }
    const client = mpClientRef.current;
    client.setHandlers({
      onStatusChange: (connected, ping) => {
        setMpConnected(connected);
        setMpPingMs(ping);
      },
      onRoomList: (rooms, adminConfigured, ping, savedWorlds) => {
        setMpRooms(rooms);
        if (savedWorlds) setMpSavedWorlds(savedWorlds);
        setMpAdminConfigured(adminConfigured);
        if (ping !== null) setMpPingMs(ping);
      },
      onSavedWorldList: (savedWorlds, adminConfigured) => {
        setMpSavedWorlds(savedWorlds);
        setMpAdminConfigured(adminConfigured);
      },
      onJoined: (payload) => {
        const engine = engineRef.current;
        if (!engine) return;
        transitioningRef.current = true;
        setLoadLabel(`Joining ${payload.roomName}...`);
        setLoadProgress(20);
        setWorldLoading(true);
        setIsMultiplayer(true);
        setMpIsAdmin(payload.isAdmin);
        setRemotePlayerCount(payload.players.length);
        setChatMessages([]);
        setChatOpen(false);
        setMpError(null);

        void engine
          .joinMultiplayerRoomAsync(
            {
              roomId: payload.roomId,
              roomName: payload.roomName,
              seed: payload.seed,
              worldType: payload.worldType,
              gameMode: payload.gameMode,
              difficulty: payload.difficulty,
              localPlayerId: payload.playerId,
              worldTime: payload.worldTime,
              weather: payload.weather,
              mobs: payload.mobs,
              inventory: payload.inventory,
              armor: payload.armor,
              offhand: payload.offhand,
              deltas: payload.deltas,
              peers: payload.players,
            },
            (pct, lbl) => {
              setLoadProgress(pct);
              setLoadLabel(lbl);
            },
          )
          .then((ok) => {
            if (!ok) return;
            engine.setMode('playing');
            setMode('playing');
            setOpenContainer(null);
            setChestSlots(null);
            if (!isTouchDeviceRef.current) {
              engine.requestPointerLock();
            }
            // Immediately push our spawn coordinates so peers see us right away
            client.sendMove(
              engine.player.x,
              engine.player.y,
              engine.player.z,
              engine.player.yaw,
              engine.player.pitch,
              engine.player.sneaking,
              engine.player.sprinting,
              engine.inventory[engine.activeSlot]?.id ?? 0,
              true,
            );
          })
          .finally(() => {
            setWorldLoading(false);
            transitioningRef.current = false;
          });
      },
      onPlayerJoined: (player) => {
        engineRef.current?.upsertRemotePlayer(player);
        setRemotePlayerCount((c) => c + 1);
      },
      onPlayerLeft: (playerId) => {
        engineRef.current?.removeRemotePlayer(playerId);
        setRemotePlayerCount((c) => Math.max(0, c - 1));
      },
      onPeerMove: (id, x, y, z, yaw, pitch, isSneaking, isSprinting, heldBlockId) => {
        engineRef.current?.applyRemoteMoveTuple(
          id,
          x,
          y,
          z,
          yaw,
          pitch,
          isSneaking,
          isSprinting,
          heldBlockId,
        );
      },
      onRemoteBlockEdits: (edits) => {
        engineRef.current?.applyRemoteBlockEdits(edits);
      },
      onWorldCleared: () => {
        engineRef.current?.clearWorldModifications();
      },
      onWorldState: (worldTime, weather) => {
        engineRef.current?.applyServerWorldState(worldTime, weather);
      },
      onMobsSync: (mobs) => {
        engineRef.current?.applyServerMobsSync(mobs);
      },
      onMobKilled: (p) => {
        engineRef.current?.applyServerMobKilled(p.mobId, p.kind, p.sheared, p.x, p.y, p.z);
      },
      onMobSheared: (p) => {
        engineRef.current?.applyServerMobSheared(p.mobId, p.x, p.y, p.z);
      },
      onPlayerHurt: (p) => {
        engineRef.current?.applyRemotePlayerHurt(p.targetId, p.damage, p.dirX, p.dirZ);
      },
      onGiveItem: (itemId, count, by) => {
        const blockId = itemId as BlockId;
        engineRef.current?.giveItemToPlayer(blockId, count);
        showToastRef.current(`Received ${count}x ${getBlockDef(blockId).name} from ${by}`);
      },
      onForceKill: (by) => {
        engineRef.current?.forceKillPlayer(`Killed by ${by}`);
      },
      onRemoteSound: (sound) => {
        engineRef.current?.applyRemoteSound(sound);
      },
      onRemoteTntIgnite: (x, y, z, fuse) => {
        engineRef.current?.applyRemoteTntIgnite(x, y, z, fuse);
      },
      onChat: (msg) => {
        appendChatMessage(msg);
      },
      onTeleport: (x, y, z, targetName) => {
        engineRef.current?.teleportPlayer(x, y, z);
        showToastRef.current(`Teleported to ${targetName}`);
      },
      onGameModeChanged: (gm) => {
        engineRef.current?.setGameModeRuntime(gm);
        showToastRef.current(`Game Mode set to ${gm === 'creative' ? 'Creative' : 'Survival'}`);
      },
      onDifficultyChanged: (diff) => {
        engineRef.current?.setDifficulty(diff, true);
        showToastRef.current(`Difficulty set to ${getDifficultyLabel(diff)}`);
      },
      onDragonState: (hp, maxHp, defeated, destroyedCrystals) => {
        engineRef.current?.applyServerDragonState(hp, maxHp, defeated, undefined, destroyedCrystals);
      },
      onCrystalDestroyed: (crystalIndex) => {
        engineRef.current?.applyServerCrystalDestroyed(crystalIndex);
      },
      onKicked: (reason) => {
        const engine = engineRef.current;
        client.disconnect();
        setIsMultiplayer(false);
        setMpIsAdmin(false);
        setRemotePlayerCount(0);
        setChatOpen(false);
        setChatMessages([]);
        if (engine) {
          engine.setMultiplayerActive(false);
          engine.setChatOpen(false);
          engine.setOpenContainer(null);
          engine.setMode('title');
        }
        setOpenContainer(null);
        setMode('title');
        setMpError(reason);
        showToastRef.current(reason);
      },
      onError: (message) => {
        setMpError(message);
        showToastRef.current(message);
      },
    });
    return client;
  }, [appendChatMessage]);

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
          if (isMultiplayerRef.current) {
            mpClientRef.current?.sendInventorySync(
              nextInv,
              false,
              engine.armorSlots,
              engine.offhandSlot,
            );
          }
        },
        onEquipmentChange: (nextArmor, nextOffhand) => {
          setArmorSlots(nextArmor);
          setOffhandSlot(nextOffhand);
          if (isMultiplayerRef.current) {
            mpClientRef.current?.sendInventorySync(
              engine.inventory,
              false,
              nextArmor,
              nextOffhand,
            );
          }
        },
        onModeRequest: (requestedMode) => {
          engine.setMode(requestedMode);
          setMode(requestedMode);
          setOpenContainer(null);
          if (requestedMode === 'playing') {
            if (!isTouchDeviceRef.current) {
              engine.requestPointerLock();
            }
          } else if (requestedMode === 'paused' && !isMultiplayerRef.current) {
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
        onChatOpenRequest: () => {
          engine.setChatOpen(true);
          setChatOpen(true);
        },
        onPlayerMoveSample: (x, y, z, yaw, pitch, isSneaking, isSprinting, heldBlockId) => {
          mpClientRef.current?.sendMove(
            x,
            y,
            z,
            yaw,
            pitch,
            isSneaking,
            isSprinting,
            heldBlockId,
          );
        },
        onLocalBlockEdits: (edits) => {
          mpClientRef.current?.sendBlocksSet(edits);
        },
        onLocalSound: (sound) => {
          mpClientRef.current?.sendSound(sound);
        },
        onLocalTntIgnite: (x, y, z, fuse) => {
          mpClientRef.current?.sendTntIgnite(x, y, z, fuse);
        },
        onLocalMobHit: (mobId, damage, dirX, dirZ) => {
          mpClientRef.current?.sendMobHit(mobId, damage, dirX, dirZ);
        },
        onLocalMobShear: (mobId) => {
          mpClientRef.current?.sendMobShear(mobId);
        },
        onLocalPlayerHit: (targetId, damage, dirX, dirZ) => {
          mpClientRef.current?.sendPlayerHit(targetId, damage, dirX, dirZ);
        },
        onLocalDimensionChange: (dimension) => {
          mpClientRef.current?.sendDimensionChange(dimension);
        },
        onLocalDragonHit: (damage) => {
          mpClientRef.current?.sendDragonHit(damage);
        },
        onLocalCrystalDestroy: (crystalIndex, wasHealingDragon) => {
          mpClientRef.current?.sendCrystalDestroy(crystalIndex, wasHealingDragon);
        },
      },
      'meadow-valley-42',
      initialSettingsRef.current,
    );
    engine.registerContainerFlushHook(() => {
      containerFlushRef.current?.();
    });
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
      mpClientRef.current?.disconnect();
      engine.dispose();
      engineRef.current = null;
    };
  }, []);

  // Periodic background autosave while playing singleplayer
  useEffect(() => {
    if (mode !== 'playing' || isMultiplayer) return;
    const timer = window.setInterval(() => {
      void persistActiveWorld();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [mode, isMultiplayer, persistActiveWorld]);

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
    engine.setMultiplayerActive(false);
    setIsMultiplayer(false);
    setRemotePlayerCount(0);
    setChatMessages([]);
    setChatOpen(false);
    try {
      const rec = await loadWorldRecord(worldId);
      const needsChunkRebuild =
        !rec ||
        engine.worldId !== rec.id ||
        engine.world.seed !== rec.seed ||
        engine.world.worldType !== normalizeWorldType(rec.worldType) ||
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
            worldType: 'default',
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
    async (opts: {
      name: string;
      seed: string;
      gameMode: GameMode;
      worldType?: WorldType;
      difficulty?: Difficulty;
    }) => {
      const engine = engineRef.current;
      if (!engine || transitioningRef.current) return;
      transitioningRef.current = true;
      engine.audio.unlock();
      engine.setMultiplayerActive(false);
      setIsMultiplayer(false);
      setRemotePlayerCount(0);
      setChatMessages([]);
      setChatOpen(false);
      try {
        const normalizedSeed = opts.seed.trim() || 'meadow-valley-42';
        const worldType = normalizeWorldType(opts.worldType);
        const difficulty = normalizeDifficulty(opts.difficulty);
        const needsChunkRebuild =
          engine.world.seed !== normalizedSeed ||
          engine.world.worldType !== worldType ||
          engine.world.modifications.size > 0;

        if (needsChunkRebuild) {
          setLoadLabel('Loading World...');
          setLoadProgress(12);
          setWorldLoading(true);
        }

        const id = `world-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        await engine.startNewWorldAsync({ id, ...opts, worldType, difficulty }, (pct, lbl) => {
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
    if (isMultiplayerRef.current) {
      if (engine) {
        mpClientRef.current?.sendInventorySync(
          engine.inventory,
          true,
          engine.armorSlots,
          engine.offhandSlot,
        );
      }
      mpClientRef.current?.leaveRoom();
      mpClientRef.current?.disconnect();
    } else if (engine) {
      try {
        await persistActiveWorld();
      } catch {
        // Always return smoothly to Title Screen even if persistence fails
      }
    }
    if (engine) {
      engine.setMultiplayerActive(false);
      engine.setChatOpen(false);
      engine.setOpenContainer(null);
      engine.setMode('title');
    }
    setIsMultiplayer(false);
    setMpIsAdmin(false);
    setRemotePlayerCount(0);
    setChatOpen(false);
    setChatMessages([]);
    setOpenContainer(null);
    setChestSlots(null);
    setDebugOpen(false);
    setToast(null);
    setAdvancement(null);
    setMode('title');
  }, [persistActiveWorld]);

  const handlePlayerNameChange = useCallback((rawName: string) => {
    setPlayerName(rawName);
    savePlayerName(rawName);
  }, []);

  const handleRefreshMpRooms = useCallback(
    async (customWsUrl?: string) => {
      const client = ensureMpClient();
      try {
        await client.connect(customWsUrl);
        client.listRooms();
        client.listSavedWorlds();
      } catch (err) {
        setMpError(err instanceof Error ? err.message : 'Unable to reach multiplayer server.');
      }
    },
    [ensureMpClient],
  );

  const handleClaimMpAdmin = useCallback(
    async (secret: string) => {
      const client = ensureMpClient();
      const res = await client.claimAdmin(secret);
      setMpAdminConfigured(res.adminConfigured);
      return { ok: res.ok, message: res.message };
    },
    [ensureMpClient],
  );

  const handleCreateMpRoom = useCallback(
    async (opts: {
      name: string;
      seed: string;
      worldType?: WorldType;
      gameMode: GameMode;
      difficulty?: Difficulty;
      maxPlayers: number;
      isPrivate?: boolean;
      joinPassword?: string;
      adminSecret: string;
    }) => {
      const client = ensureMpClient();
      const room = await client.createRoom(opts);
      client.listRooms();
      client.listSavedWorlds();
      return room;
    },
    [ensureMpClient],
  );

  const handleJoinMpRoom = useCallback(
    async (opts: {
      roomId: string;
      playerName: string;
      joinPassword?: string;
      adminSecret?: string;
      wsUrl?: string;
    }) => {
      const client = ensureMpClient();
      try {
        await client.joinRoom(opts);
      } catch (err) {
        setMpError(err instanceof Error ? err.message : 'Failed to join multiplayer room.');
      }
    },
    [ensureMpClient],
  );

  const handleWakeMpWorld = useCallback(
    async (roomId: string, adminSecret: string) => {
      const client = ensureMpClient();
      const res = await client.wakeSavedWorld(roomId, adminSecret);
      if (!res.ok) {
        setMpError(res.message);
      } else {
        setMpError(null);
        showToast(res.message);
      }
      return res;
    },
    [ensureMpClient, showToast],
  );

  const handleExportMpWorld = useCallback(
    async (roomId: string, adminSecret: string) => {
      const client = ensureMpClient();
      const res = await client.exportSavedWorld(roomId, adminSecret);
      if (!res.ok || !res.data) {
        setMpError(res.message);
        return res;
      }
      try {
        const json = JSON.stringify(res.data, null, 2);
        const blob = new Blob([json], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = res.filename || `world-${roomId}.json`;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 1500);
        showToast(`Exported ${anchor.download}`);
      } catch {
        setMpError('Browser could not save the backup file.');
      }
      return res;
    },
    [ensureMpClient, showToast],
  );

  const handleDeleteMpWorld = useCallback(
    async (roomId: string, adminSecret: string) => {
      const client = ensureMpClient();
      const res = await client.deleteSavedWorld(roomId, adminSecret);
      if (!res.ok) {
        setMpError(res.message);
      } else {
        setMpError(null);
        showToast(res.message);
      }
      return res;
    },
    [ensureMpClient, showToast],
  );

  const handleSendChat = useCallback(
    (text: string) => {
      if (isMultiplayerRef.current && mpClientRef.current?.isConnected()) {
        mpClientRef.current.sendChat(text);
        return;
      }
      // Singleplayer local echo + vanilla slash commands (/gamemode, /time, /weather, /give, /kill, /clear)
      const trimmed = text.trim();
      if (!trimmed) return;
      const lower = trimmed.toLowerCase();
      const parts = trimmed.split(/\s+/);
      const cmd = parts[0].toLowerCase();

      const pushSystem = (msg: string) => {
        appendChatMessage({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          sender: 'Server',
          text: msg,
          system: true,
          timestamp: Date.now(),
        });
      };

      if (cmd === '/gamemode') {
        const arg = parts[1]?.toLowerCase();
        if (arg === 'creative' || arg === 'c' || arg === '1') {
          engineRef.current?.setGameModeRuntime('creative');
          pushSystem('Game mode set to Creative');
          return;
        }
        if (arg === 'survival' || arg === 's' || arg === '0') {
          engineRef.current?.setGameModeRuntime('survival');
          pushSystem('Game mode set to Survival');
          return;
        }
      } else if (cmd === '/time' && parts[1]?.toLowerCase() === 'set' && parts[2]) {
        const presets: Record<string, number> = {
          day: 1000,
          noon: 6000,
          sunset: 12000,
          night: 13500,
          midnight: 18000,
        };
        const rawArg = parts[2].toLowerCase();
        const ticks = presets[rawArg] ?? Number(rawArg);
        if (Number.isFinite(ticks)) {
          engineRef.current?.setWorldTimeTicks(((ticks % 24000) + 24000) % 24000);
          pushSystem(`Set time to ${rawArg}`);
          return;
        }
        pushSystem('Usage: /time set <day|noon|sunset|night|midnight|ticks>');
        return;
      } else if (cmd === '/weather' && parts[1]) {
        const w = parts[1].toLowerCase();
        if (w === 'clear' || w === 'rain') {
          engineRef.current?.setWeather(w);
          pushSystem(`Weather set to ${w}`);
          return;
        }
        pushSystem('Usage: /weather <clear|rain>');
        return;
      } else if (cmd === '/give') {
        // Supports `/give <item> [count]` or `/give <player|@s> <item> [count]`
        const hasTarget = parts.length >= 3 && (parts[1].startsWith('@') || resolveItemByName(parts[1]) === null);
        const itemQuery = hasTarget ? parts[2] : parts[1];
        const countArg = hasTarget ? parts[3] : parts[2];
        const itemId = itemQuery ? resolveItemByName(itemQuery) : null;
        if (!itemId) {
          pushSystem('Usage: /give <item> [count]');
          return;
        }
        const count = Math.max(1, Math.min(64, Math.floor(Number(countArg) || 1)));
        engineRef.current?.giveItemToPlayer(itemId, count);
        pushSystem(`Gave ${count} × ${getBlockDef(itemId).name}`);
        return;
      } else if (cmd === '/difficulty' && parts[1]) {
        const raw = parts[1].toLowerCase();
        const map: Record<string, Difficulty> = {
          peaceful: 'peaceful',
          p: 'peaceful',
          '0': 'peaceful',
          easy: 'easy',
          e: 'easy',
          '1': 'easy',
          normal: 'normal',
          n: 'normal',
          '2': 'normal',
          hard: 'hard',
          h: 'hard',
          '3': 'hard',
        };
        const nextDiff = map[raw];
        if (nextDiff) {
          engineRef.current?.setDifficulty(nextDiff);
          pushSystem(`Difficulty set to ${getDifficultyLabel(nextDiff)}`);
          return;
        }
        pushSystem('Usage: /difficulty <peaceful|easy|normal|hard>');
        return;
      } else if (lower === '/kill' || cmd === '/kill') {
        engineRef.current?.forceKillPlayer('Killed by command');
        pushSystem('Killed player');
        return;
      } else if (lower === '/clear') {
        engineRef.current?.setInventory(Array.from({ length: 36 }, () => null));
        pushSystem('Cleared inventory');
        return;
      } else if ((cmd === '/dimension' || cmd === '/dim') && parts[1]) {
        const d = parts[1].toLowerCase();
        if (d === 'overworld' || d === 'nether' || d === 'end') {
          engineRef.current?.switchDimension(d, 'command');
          pushSystem(`Warped to ${d === 'nether' ? 'The Nether' : d === 'end' ? 'The End' : 'Overworld'}`);
          return;
        }
        pushSystem('Usage: /dimension <overworld|nether|end>');
        return;
      } else if (cmd === '/xp' && parts[1]) {
        const lvl = Number(parts[1]);
        if (Number.isFinite(lvl) && lvl >= 0) {
          engineRef.current?.setPlayerXpLevel(lvl);
          pushSystem(`Experience set to Level ${Math.floor(lvl)}`);
          return;
        }
        pushSystem('Usage: /xp <level>');
        return;
      } else if (cmd === '/enchant' && parts[1]) {
        const eType = parts[1].toLowerCase() as EnchantmentType;
        const lvlRaw = Math.max(1, Math.min(3, Math.floor(Number(parts[2]) || 1))) as 1 | 2 | 3;
        if (
          eType === 'sharpness' ||
          eType === 'efficiency' ||
          eType === 'protection' ||
          eType === 'feather_falling'
        ) {
          const msg = engineRef.current?.enchantActiveItem(eType, lvlRaw);
          if (msg) pushSystem(msg);
          return;
        }
        pushSystem('Usage: /enchant <sharpness|efficiency|protection|feather_falling> <1-3>');
        return;
      }

      appendChatMessage({
        id: `${Date.now()}`,
        sender: sanitizePlayerName(playerName),
        text: trimmed,
        system: false,
        timestamp: Date.now(),
      });
    },
    [appendChatMessage, playerName],
  );

  const handleOpenChat = useCallback(() => {
    engineRef.current?.setChatOpen(true);
    setChatOpen(true);
  }, []);

  const handleCloseChat = useCallback(() => {
    setChatOpen(false);
    engineRef.current?.setChatOpen(false);
  }, []);

  const handleUpdateSettings = useCallback((partial: Partial<EngineSettings>) => {
    setSettings((prev) => {
      const maxDist = initialTouchRef.current ? 6 : 12;
      const clampedPartial =
        partial.renderDistance !== undefined
          ? { ...partial, renderDistance: Math.min(maxDist, Math.max(2, Math.round(partial.renderDistance))) }
          : partial;
      const next = { ...prev, ...clampedPartial };
      savePersistedSettings(next, undefined, maxDist);
      engineRef.current?.updateSettings(next);
      return next;
    });
  }, []);

  const handleChangeDifficulty = useCallback(
    (next: Difficulty) => {
      if (isMultiplayerRef.current) {
        if (mpIsAdmin) {
          mpClientRef.current?.sendSetDifficulty(next);
        }
        return;
      }
      engineRef.current?.setDifficulty(next);
      handleUpdateSettings({ difficulty: next });
    },
    [mpIsAdmin, handleUpdateSettings],
  );

  const handleUpdateInventory = useCallback((nextInv: Array<InventorySlot | null>) => {
    engineRef.current?.setInventory(nextInv);
  }, []);

  const handleUpdateEquipment = useCallback(
    (nextArmor: Array<InventorySlot | null>, nextOffhand: InventorySlot | null) => {
      engineRef.current?.setArmorAndOffhand(nextArmor, nextOffhand);
    },
    [],
  );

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
    engineRef.current?.requestSafeCloseContainer();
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

      {/* Title Screen & Singleplayer / Multiplayer / Create World / Options */}
      {engineReady && !worldLoading && mode === 'title' && (
        <TitleOverlay
          worlds={worlds}
          settings={settings}
          dirtBg={dirtBg}
          isFullscreen={hud.isFullscreen}
          isTransitioning={worldLoading}
          playerName={playerName}
          mpRooms={mpRooms}
          mpSavedWorlds={mpSavedWorlds}
          mpConnected={mpConnected}
          mpPingMs={mpPingMs}
          mpAdminConfigured={mpAdminConfigured}
          mpError={mpError}
          onPlayerNameChange={handlePlayerNameChange}
          onRefreshMpRooms={handleRefreshMpRooms}
          onClaimMpAdmin={handleClaimMpAdmin}
          onCreateMpRoom={handleCreateMpRoom}
          onJoinMpRoom={handleJoinMpRoom}
          onWakeMpWorld={handleWakeMpWorld}
          onExportMpWorld={handleExportMpWorld}
          onDeleteMpWorld={handleDeleteMpWorld}
          onClearMpError={() => setMpError(null)}
          onPlayWorld={handlePlayWorld}
          onCreateWorld={handleCreateWorld}
          onDeleteWorld={handleDeleteWorld}
          onQuickPlay={handleQuickPlay}
          onUpdateSettings={handleUpdateSettings}
          onToggleFullscreen={() => void engineRef.current?.toggleFullscreen()}
          onOpenHudEditor={() => setHudEditorOpen(true)}
          hidden={hudEditorOpen}
          onUiHover={handleUiHover}
          onUiClick={handleUiClick}
        />
      )}

      {/* Active In-Game HUD */}
      {engineReady && mode === 'playing' && (
        <GameHud
          hud={hud}
          inventory={inventory}
          offhandSlot={offhandSlot}
          activeSlot={activeSlot}
          blockIcons={blockIcons}
          debugOpen={debugOpen}
          modalOpen={openContainer !== null || chatOpen}
          renderDistance={settings.renderDistance}
          muted={settings.muted}
          toast={toast}
          advancement={advancement}
          isTouchDevice={isTouchDevice}
          guiScale={guiScale}
          isMultiplayer={isMultiplayer}
          pingMs={mpPingMs}
          remotePlayerCount={remotePlayerCount}
          onSelectSlot={(idx) => engineRef.current?.selectSlot(idx)}
          onOpenInventory={() => engineRef.current?.setOpenContainer({ type: 'inventory' })}
          onOpenAdvancements={() => engineRef.current?.setOpenContainer({ type: 'advancements' })}
          onOpenChat={handleOpenChat}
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
        openContainer === null &&
        !chatOpen &&
        !hudEditorOpen && (
          <TouchControls
            sneaking={hud.sneaking}
            flying={hud.flying}
            guiScale={guiScale}
            viewport={viewport}
            settings={settings}
            onMove={(x, z) => engineRef.current?.setTouchMove(x, z)}
            onToggleSneak={() => engineRef.current?.toggleTouchSneak()}
            onJumpChange={(held) => engineRef.current?.setTouchJump(held)}
            onLookDelta={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
            onMiningChange={(active) => engineRef.current?.setTouchMining(active)}
            onInteract={() => engineRef.current?.triggerTouchInteract()}
            onUseChange={(held) => engineRef.current?.setTouchUse(held)}
            hasShieldEquipped={hud.hasShieldEquipped}
            isBlocking={hud.isBlocking}
            onShieldChange={(held) => engineRef.current?.setTouchShield(held)}
            onOpenInventory={() => engineRef.current?.setOpenContainer({ type: 'inventory' })}
            onOpenChat={handleOpenChat}
            onPause={() => {
              void persistActiveWorld();
              engineRef.current?.setMode('paused');
              setMode('paused');
            }}
          />
        )}

      {/* Interactive Chat & Admin Commands Overlay (T to open) */}
      {engineReady && mode === 'playing' && openContainer === null && (
        <ChatOverlay
          messages={chatMessages}
          open={chatOpen}
          isAdmin={mpIsAdmin || !isMultiplayer}
          guiScale={guiScale}
          onSend={handleSendChat}
          onClose={handleCloseChat}
        />
      )}

      {/* Interactive Inventory / 3x3 Crafting Table / 27-Slot Chest Modal */}
      {engineReady &&
        mode === 'playing' &&
        openContainer &&
        openContainer.type !== 'furnace' &&
        openContainer.type !== 'enchanting' &&
        openContainer.type !== 'advancements' && (
          <InventoryModal
            container={openContainer}
            gameMode={hud.gameMode}
            inventory={inventory}
            armorSlots={armorSlots}
            offhandSlot={offhandSlot}
            activeHotbarSlot={activeSlot}
            chestSlots={chestSlots}
            blockIcons={blockIcons}
            guiScale={guiScale}
            onUpdateInventory={handleUpdateInventory}
            onUpdateEquipment={handleUpdateEquipment}
            onUpdateChest={handleUpdateChest}
            onDropItemToWorld={(item) => engineRef.current?.dropItemStackToWorld(item)}
            onItemCrafted={(craftedId) => engineRef.current?.notifyItemCrafted(craftedId)}
            onRegisterCloseFlush={handleRegisterContainerFlush}
            onUiClick={handleUiClick}
            onClose={handleCloseContainer}
          />
        )}

      {/* Interactive Enchanting Table Modal */}
      {engineReady &&
        mode === 'playing' &&
        openContainer &&
        openContainer.type === 'enchanting' && (
          <EnchantingModal
            pos={openContainer.pos}
            inventory={inventory}
            xpLevel={hud.xpLevel}
            blockIcons={blockIcons}
            guiScale={guiScale}
            onUpdateInventory={handleUpdateInventory}
            onApplyEnchantResult={(_nextSlot, nextXpLevel) => {
              engineRef.current?.applyEnchantedItem(nextXpLevel);
            }}
            onRegisterCloseFlush={handleRegisterContainerFlush}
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
          onDropItemToWorld={(item) => engineRef.current?.dropItemStackToWorld(item)}
          onRegisterCloseFlush={handleRegisterContainerFlush}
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
          difficulty={hud.difficulty}
          difficultyDisabled={isMultiplayer && !mpIsAdmin}
          onChangeDifficulty={handleChangeDifficulty}
          isFullscreen={hud.isFullscreen}
          stats={hud.stats}
          unlockedAdvancements={hud.advancements}
          blockIcons={blockIcons}
          hidden={hudEditorOpen}
          onResume={handleResume}
          onUpdateSettings={handleUpdateSettings}
          onToggleFullscreen={() => void engineRef.current?.toggleFullscreen()}
          onOpenHudEditor={() => setHudEditorOpen(true)}
          onSaveAndQuit={() => void handleSaveAndQuit()}
          onUiHover={handleUiHover}
          onUiClick={handleUiClick}
        />
      )}

      {/* Visual Mobile Touch HUD Layout Editor */}
      {engineReady && hudEditorOpen && (
        <TouchHudEditor
          settings={settings}
          guiScale={guiScale}
          viewport={viewport}
          onSaveLayout={(next) => {
            handleUpdateSettings(next);
            setHudEditorOpen(false);
            showToast('Touch HUD layout saved');
          }}
          onCancel={() => setHudEditorOpen(false)}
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
