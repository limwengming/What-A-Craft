import { useCallback, useEffect, useRef, useState } from 'react';
import { AdvancementsModal } from './components/AdvancementsModal';
import { ChatOverlay } from './components/ChatOverlay';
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
import {
  computeGuiScale,
  detectMobileTouchDevice,
  isPortraitOrientation,
} from './game/mobile';
import {
  MpChatMessage,
  MpRoomInfo,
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
  const [guiScale, setGuiScale] = useState<number>(() =>
    computeGuiScale(window.innerWidth, window.innerHeight, initialTouchRef.current),
  );
  const [fullscreenPromptDismissed, setFullscreenPromptDismissed] = useState(false);
  const wasPortraitRef = useRef(isPortrait);

  // Player Name & Multiplayer state
  const [playerName, setPlayerName] = useState<string>(() => loadPlayerName());
  const [isMultiplayer, setIsMultiplayer] = useState(false);
  const isMultiplayerRef = useRef(false);
  isMultiplayerRef.current = isMultiplayer;
  const [mpRooms, setMpRooms] = useState<MpRoomInfo[]>([]);
  const [mpConnected, setMpConnected] = useState(false);
  const [mpPingMs, setMpPingMs] = useState<number | null>(null);
  const [mpAdminConfigured, setMpAdminConfigured] = useState(true);
  const [mpError, setMpError] = useState<string | null>(null);
  const [mpIsAdmin, setMpIsAdmin] = useState(false);
  const [remotePlayerCount, setRemotePlayerCount] = useState(0);
  const [chatOpen, setChatOpen] = useState(false);
  const [chatMessages, setChatMessages] = useState<MpChatMessage[]>([]);
  const mpClientRef = useRef<MultiplayerClient | null>(null);

  useEffect(() => {
    const syncViewport = () => {
      const touch = detectMobileTouchDevice();
      const portrait = isPortraitOrientation(window.innerWidth, window.innerHeight);
      setIsTouchDevice(touch);
      setIsPortrait(portrait);
      setGuiScale(computeGuiScale(window.innerWidth, window.innerHeight, touch));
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
      onRoomList: (rooms, adminConfigured, ping) => {
        setMpRooms(rooms);
        setMpAdminConfigured(adminConfigured);
        if (ping !== null) setMpPingMs(ping);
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
              gameMode: payload.gameMode,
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
      engine.setMultiplayerActive(false);
      setIsMultiplayer(false);
      setRemotePlayerCount(0);
      setChatMessages([]);
      setChatOpen(false);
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
    if (isMultiplayerRef.current) {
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
      gameMode: GameMode;
      maxPlayers: number;
      adminSecret: string;
    }) => {
      const client = ensureMpClient();
      const room = await client.createRoom(opts);
      client.listRooms();
      return room;
    },
    [ensureMpClient],
  );

  const handleJoinMpRoom = useCallback(
    async (opts: { roomId: string; playerName: string; adminSecret?: string; wsUrl?: string }) => {
      const client = ensureMpClient();
      try {
        await client.joinRoom(opts);
      } catch (err) {
        setMpError(err instanceof Error ? err.message : 'Failed to join multiplayer room.');
      }
    },
    [ensureMpClient],
  );

  const handleSendChat = useCallback(
    (text: string) => {
      if (isMultiplayerRef.current && mpClientRef.current?.isConnected()) {
        mpClientRef.current.sendChat(text);
        return;
      }
      // Singleplayer local echo + local /gamemode /clear convenience
      const trimmed = text.trim();
      if (!trimmed) return;
      if (trimmed.toLowerCase().startsWith('/gamemode ')) {
        const arg = trimmed.split(/\s+/)[1]?.toLowerCase();
        if (arg === 'creative' || arg === 'c' || arg === '1') {
          engineRef.current?.setGameModeRuntime('creative');
          appendChatMessage({
            id: `${Date.now()}`,
            sender: 'Server',
            text: 'Game mode set to Creative',
            system: true,
            timestamp: Date.now(),
          });
          return;
        }
        if (arg === 'survival' || arg === 's' || arg === '0') {
          engineRef.current?.setGameModeRuntime('survival');
          appendChatMessage({
            id: `${Date.now()}`,
            sender: 'Server',
            text: 'Game mode set to Survival',
            system: true,
            timestamp: Date.now(),
          });
          return;
        }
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
          mpConnected={mpConnected}
          mpPingMs={mpPingMs}
          mpAdminConfigured={mpAdminConfigured}
          mpError={mpError}
          onPlayerNameChange={handlePlayerNameChange}
          onRefreshMpRooms={handleRefreshMpRooms}
          onClaimMpAdmin={handleClaimMpAdmin}
          onCreateMpRoom={handleCreateMpRoom}
          onJoinMpRoom={handleJoinMpRoom}
          onClearMpError={() => setMpError(null)}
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
        !chatOpen && (
          <TouchControls
            sneaking={hud.sneaking}
            flying={hud.flying}
            guiScale={guiScale}
            onMove={(x, z) => engineRef.current?.setTouchMove(x, z)}
            onToggleSneak={() => engineRef.current?.toggleTouchSneak()}
            onJumpChange={(held) => engineRef.current?.setTouchJump(held)}
            onLookDelta={(dx, dy) => engineRef.current?.applyTouchLook(dx, dy)}
            onMiningChange={(active) => engineRef.current?.setTouchMining(active)}
            onInteract={() => engineRef.current?.triggerTouchInteract()}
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
        openContainer.type !== 'advancements' && (
          <InventoryModal
            container={openContainer}
            gameMode={hud.gameMode}
            inventory={inventory}
            chestSlots={chestSlots}
            blockIcons={blockIcons}
            guiScale={guiScale}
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
