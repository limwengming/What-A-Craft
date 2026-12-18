import { BlockId, Difficulty, GameMode, InventorySlot, normalizeDifficulty, WorldStats } from './blocks';
import { FurnaceState } from './crafting';
import { SprintKeyOption } from './inputGuard';
import {
  cloneDefaultTouchHudLayout,
  DEFAULT_TOUCH_HUD_LAYOUT,
  RenderResolution,
  TOUCH_HUD_ELEMENT_IDS,
  TouchHudLayout,
} from './mobile';
import { DimensionId } from './dimensions';
import { normalizeWorldType, TorchAttach, WorldType } from './world';

const DB_NAME = 'voxelcraft_worlds_v2';
const DB_VERSION = 1;
const STORE_NAME = 'worlds';
const FALLBACK_KEY = 'voxelcraft_worlds_fallback_v2';
export const SETTINGS_STORAGE_KEY = 'voxelcraft_settings_v1';
export const PLAYER_NAME_STORAGE_KEY = 'voxelcraft_player_name_v1';

export function sanitizePlayerName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Steve';
  const cleaned = raw
    .replace(/[^\x20-\x7E]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 16);
  return cleaned.length > 0 ? cleaned : 'Steve';
}

export function loadPlayerName(storage?: Storage): string {
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!target) return 'Steve';
    const raw = target.getItem(PLAYER_NAME_STORAGE_KEY);
    return raw ? sanitizePlayerName(raw) : 'Steve';
  } catch {
    return 'Steve';
  }
}

export function savePlayerName(name: string, storage?: Storage): string {
  const clean = sanitizePlayerName(name);
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (target) {
      target.setItem(PLAYER_NAME_STORAGE_KEY, clean);
    }
  } catch {
    // Ignore quota / private-mode errors
  }
  return clean;
}

export type GraphicsQuality = 'fast' | 'fancy';

export interface PersistedSettings {
  difficulty: Difficulty;
  renderDistance: number;
  renderResolution: RenderResolution;
  mouseSensitivity: number;
  fov: number;
  dayCycleEnabled: boolean;
  dayCycleSpeed: number;
  graphicsQuality: GraphicsQuality;
  shadowsEnabled: boolean;
  volume: number;
  musicVolume: number;
  muted: boolean;
  sprintKey: SprintKeyOption;
  autoJump: boolean;
  dpadSize: number;
  actionButtonSize: number;
  touchHudOpacity: number;
  hapticFeedback: boolean;
  touchLayout: TouchHudLayout;
}

export const DEFAULT_PERSISTED_SETTINGS: PersistedSettings = {
  difficulty: 'normal',
  renderDistance: 5,
  renderResolution: 'native',
  mouseSensitivity: 1.0,
  fov: 75,
  dayCycleEnabled: true,
  dayCycleSpeed: 1.0,
  graphicsQuality: 'fancy',
  shadowsEnabled: true,
  volume: 0.65,
  musicVolume: 0.38,
  muted: false,
  sprintKey: 'ctrl',
  autoJump: false,
  dpadSize: 100,
  actionButtonSize: 100,
  touchHudOpacity: 85,
  hapticFeedback: true,
  touchLayout: cloneDefaultTouchHudLayout(),
};

function clampNum(val: unknown, min: number, max: number, fallback: number): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function sanitizeTouchLayout(raw: Partial<TouchHudLayout> | undefined): TouchHudLayout {
  const layout = cloneDefaultTouchHudLayout();
  if (!raw || typeof raw !== 'object') return layout;
  for (const id of TOUCH_HUD_ELEMENT_IDS) {
    const pos = raw[id];
    const def = DEFAULT_TOUCH_HUD_LAYOUT[id];
    if (pos && typeof pos === 'object') {
      layout[id] = {
        x: Math.round(clampNum(pos.x, 0.01, 0.99, def.x) * 10000) / 10000,
        y: Math.round(clampNum(pos.y, 0.01, 0.99, def.y) * 10000) / 10000,
      };
    }
  }
  return layout;
}

export function sanitizeSettings(
  raw: Partial<PersistedSettings> | null | undefined,
  maxRenderDistance = 12,
): PersistedSettings {
  const src = raw ?? {};
  const graphicsQuality: GraphicsQuality = src.graphicsQuality === 'fast' ? 'fast' : 'fancy';
  const renderResolution: RenderResolution =
    src.renderResolution === 'performance' || src.renderResolution === 'balanced'
      ? src.renderResolution
      : 'native';
  const sprintKey: SprintKeyOption = src.sprintKey === 'r' ? 'r' : 'ctrl';
  const cappedMaxDist = Math.max(2, Math.min(12, Math.round(maxRenderDistance)));
  return {
    difficulty: normalizeDifficulty(src.difficulty),
    renderDistance: Math.round(
      clampNum(src.renderDistance, 2, cappedMaxDist, Math.min(cappedMaxDist, DEFAULT_PERSISTED_SETTINGS.renderDistance)),
    ),
    renderResolution,
    mouseSensitivity:
      Math.round(clampNum(src.mouseSensitivity, 0.1, 3.0, DEFAULT_PERSISTED_SETTINGS.mouseSensitivity) * 10) / 10,
    fov: Math.round(clampNum(src.fov, 60, 100, DEFAULT_PERSISTED_SETTINGS.fov)),
    dayCycleEnabled:
      typeof src.dayCycleEnabled === 'boolean' ? src.dayCycleEnabled : DEFAULT_PERSISTED_SETTINGS.dayCycleEnabled,
    dayCycleSpeed: clampNum(src.dayCycleSpeed, 0.25, 4.0, DEFAULT_PERSISTED_SETTINGS.dayCycleSpeed),
    graphicsQuality,
    shadowsEnabled:
      typeof src.shadowsEnabled === 'boolean'
        ? src.shadowsEnabled
        : graphicsQuality === 'fancy',
    volume: clampNum(src.volume, 0, 1, DEFAULT_PERSISTED_SETTINGS.volume),
    musicVolume: clampNum(src.musicVolume, 0, 1, DEFAULT_PERSISTED_SETTINGS.musicVolume),
    muted: typeof src.muted === 'boolean' ? src.muted : DEFAULT_PERSISTED_SETTINGS.muted,
    sprintKey,
    autoJump:
      typeof src.autoJump === 'boolean' ? src.autoJump : DEFAULT_PERSISTED_SETTINGS.autoJump,
    dpadSize: Math.round(clampNum(src.dpadSize, 70, 150, DEFAULT_PERSISTED_SETTINGS.dpadSize)),
    actionButtonSize: Math.round(
      clampNum(src.actionButtonSize, 70, 150, DEFAULT_PERSISTED_SETTINGS.actionButtonSize),
    ),
    touchHudOpacity: Math.round(
      clampNum(src.touchHudOpacity, 20, 100, DEFAULT_PERSISTED_SETTINGS.touchHudOpacity),
    ),
    hapticFeedback:
      typeof src.hapticFeedback === 'boolean'
        ? src.hapticFeedback
        : DEFAULT_PERSISTED_SETTINGS.hapticFeedback,
    touchLayout: sanitizeTouchLayout(src.touchLayout),
  };
}

export function loadPersistedSettings(
  storage?: Storage,
  opts?: { isTouchDevice?: boolean },
): PersistedSettings {
  const isTouch = Boolean(opts?.isTouchDevice);
  const defaults: PersistedSettings = isTouch
    ? {
        ...DEFAULT_PERSISTED_SETTINGS,
        autoJump: true,
        renderDistance: 4,
        touchLayout: cloneDefaultTouchHudLayout(),
      }
    : {
        ...DEFAULT_PERSISTED_SETTINGS,
        touchLayout: cloneDefaultTouchHudLayout(),
      };
  const maxDist = isTouch ? 6 : 12;

  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!target) return defaults;
    const raw = target.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<PersistedSettings>;
    return sanitizeSettings(parsed, maxDist);
  } catch {
    return defaults;
  }
}

export function savePersistedSettings(
  settings: PersistedSettings,
  storage?: Storage,
  maxRenderDistance = 12,
): void {
  try {
    const target = storage ?? (typeof localStorage !== 'undefined' ? localStorage : undefined);
    if (!target) return;
    target.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(sanitizeSettings(settings, maxRenderDistance)));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export interface SavedWorldRecord {
  id: string;
  name: string;
  seed: string;
  worldType?: WorldType;
  gameMode: GameMode;
  difficulty?: Difficulty;
  savedAt: number;
  timeOfDay: number;
  player: {
    x: number;
    y: number;
    z: number;
    yaw: number;
    pitch: number;
    flying: boolean;
    health: number;
    hunger: number;
  };
  inventory: Array<InventorySlot | null>;
  armor?: Array<InventorySlot | null>;
  offhand?: InventorySlot | null;
  activeSlot: number;
  modifications: Array<[string, BlockId]>;
  torchMeta: Array<[string, TorchAttach]>;
  chests: Array<[string, Array<InventorySlot | null>]>;
  furnaces?: Array<[string, FurnaceState]>;
  leverStates?: Array<[string, boolean]>;
  blockStates?: Array<[string, number]>;
  stats: WorldStats;
  advancements: string[];
  dimension?: DimensionId;
  overworldReturnPos?: { x: number; y: number; z: number };
  netherPortalPos?: { x: number; y: number; z: number };
  dimensionWorlds?: Partial<
    Record<
      'nether' | 'end',
      {
        modifications: Array<[string, BlockId]>;
        blockStates?: Array<[string, number]>;
        torchMeta?: Array<[string, TorchAttach]>;
      }
    >
  >;
  xpLevel?: number;
  xpProgress?: number;
  xpTotal?: number;
  dragonDefeated?: boolean;
}

export interface WorldListItem {
  id: string;
  name: string;
  seed: string;
  worldType: WorldType;
  gameMode: GameMode;
  difficulty: Difficulty;
  savedAt: number;
  modifiedBlocks: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error('Failed to open IndexedDB'));
  });
}

function readFallbackMap(): Record<string, SavedWorldRecord> {
  try {
    const raw = localStorage.getItem(FALLBACK_KEY);
    return raw ? (JSON.parse(raw) as Record<string, SavedWorldRecord>) : {};
  } catch {
    return {};
  }
}

function writeFallbackMap(map: Record<string, SavedWorldRecord>): void {
  try {
    localStorage.setItem(FALLBACK_KEY, JSON.stringify(map));
  } catch {
    // ignore quota errors
  }
}

export async function saveWorldRecord(record: SavedWorldRecord): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(record);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    const map = readFallbackMap();
    map[record.id] = record;
    writeFallbackMap(map);
  }
}

export async function loadWorldRecord(worldId: string): Promise<SavedWorldRecord | null> {
  try {
    const db = await openDb();
    const record = await new Promise<SavedWorldRecord | null>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(worldId);
      req.onsuccess = () => resolve((req.result as SavedWorldRecord | undefined) ?? null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    if (record) return record;
  } catch {
    // fallback below
  }

  const map = readFallbackMap();
  return map[worldId] ?? null;
}

export async function listSavedWorlds(): Promise<WorldListItem[]> {
  let records: SavedWorldRecord[] = [];
  try {
    const db = await openDb();
    records = await new Promise<SavedWorldRecord[]>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).getAll();
      req.onsuccess = () => resolve((req.result as SavedWorldRecord[]) ?? []);
      req.onerror = () => reject(req.error);
    });
    db.close();
  } catch {
    records = Object.values(readFallbackMap());
  }

  return records
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((r) => ({
      id: r.id,
      name: r.name,
      seed: r.seed,
      worldType: normalizeWorldType(r.worldType),
      gameMode: r.gameMode,
      difficulty: normalizeDifficulty(r.difficulty),
      savedAt: r.savedAt,
      modifiedBlocks: r.modifications.length,
    }));
}

export async function deleteWorldRecord(worldId: string): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(worldId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
  const map = readFallbackMap();
  if (map[worldId]) {
    delete map[worldId];
    writeFallbackMap(map);
  }
}
