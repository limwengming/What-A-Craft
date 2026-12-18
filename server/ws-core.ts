import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const MAX_ROOMS = 3;
export const MAX_PLAYERS_PER_ROOM = 8;
export const EMPTY_ROOM_GC_MS = 30_000;
export const AUTO_SAVE_INTERVAL_MS = 30_000;
export const MOVE_MIN_INTERVAL_MS = 45; // Allows up to ~20Hz movement updates
export const MAX_MESSAGE_BYTES = 16 * 1024;
export const MAX_DELTA_ENTRIES_PER_ROOM = 150_000;

export type ServerGameMode = 'survival' | 'creative';
export type ServerDifficulty = 'peaceful' | 'easy' | 'normal' | 'hard';
export type ServerWorldType =
  | 'default'
  | 'superflat'
  | 'floating_islands'
  | 'desert_badlands'
  | 'cave_world';

export function normalizeServerDifficulty(raw: unknown): ServerDifficulty {
  if (raw === 'peaceful' || raw === 'easy' || raw === 'normal' || raw === 'hard') {
    return raw;
  }
  return 'normal';
}

export function normalizeServerWorldType(raw: unknown): ServerWorldType {
  if (
    raw === 'superflat' ||
    raw === 'floating_islands' ||
    raw === 'desert_badlands' ||
    raw === 'cave_world'
  ) {
    return raw;
  }
  return 'default';
}

export interface ServerEnchantment {
  type: 'sharpness' | 'efficiency' | 'protection' | 'feather_falling';
  level: 1 | 2 | 3;
}

export interface ServerInventorySlot {
  id: number;
  count: number;
  durability?: number;
  enchantments?: ServerEnchantment[];
}

/** Compact 20Hz network movement tuple: [playerId, x, y, z, yaw, pitch, isSneaking, isSprinting, heldBlockId] */
export type MoveTuple = [
  playerId: string,
  x: number,
  y: number,
  z: number,
  yaw: number,
  pitch: number,
  isSneaking: 0 | 1,
  isSprinting: 0 | 1,
  heldBlockId: number,
];

export type WeatherKind = 'clear' | 'rain';
export type ServerMobKind =
  | 'zombie'
  | 'creeper'
  | 'skeleton'
  | 'spider'
  | 'pig'
  | 'sheep'
  | 'cow'
  | 'chicken';

function isServerHostileMob(kind: ServerMobKind): boolean {
  return kind === 'zombie' || kind === 'creeper' || kind === 'skeleton' || kind === 'spider';
}

export interface ServerMob {
  id: number;
  kind: ServerMobKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
  jumpOffset: number;
  vy: number;
  yaw: number;
  hp: number;
  maxHp: number;
  sheared: boolean;
  hasHelmet?: boolean;
  hurtUntil: number;
  aiTimer: number;
  dirX: number;
  dirZ: number;
  attackCooldown: number;
}

/** Compact mob state tuple: [id, kindCode, x, y, z, yaw, hp, sheared, hurt, jumpOffset] */
export type MobSyncTuple = [
  id: number,
  kindCode: number,
  x: number,
  y: number,
  z: number,
  yaw: number,
  hp: number,
  sheared: 0 | 1,
  hurt: 0 | 1,
  jumpOffset: number,
];

export interface ServerBlockDelta {
  id: number;
  state?: number;
  torchAttach?: string;
}

export type SerializedBlockDelta = [key: string, id: number, state?: number, torchAttach?: string];

export interface RoomSummary {
  id: string;
  name: string;
  seed: string;
  worldType: ServerWorldType;
  gameMode: ServerGameMode;
  difficulty: ServerDifficulty;
  isPrivate: boolean;
  playerCount: number;
  maxPlayers: number;
  createdAt: number;
  lastSavedAt: number;
}

export interface SavedWorldSummary {
  id: string;
  name: string;
  seed: string;
  worldType: ServerWorldType;
  gameMode: ServerGameMode;
  difficulty: ServerDifficulty;
  isPrivate: boolean;
  playerCount: number;
  maxPlayers: number;
  modifiedBlocks: number;
  createdAt: number;
  lastSavedAt: number;
  status: 'active' | 'asleep';
}

export interface PersistedRoomFile {
  version: 1;
  id: string;
  name: string;
  seed: string;
  worldType: ServerWorldType;
  gameMode: ServerGameMode;
  difficulty: ServerDifficulty;
  maxPlayers: number;
  isPrivate: boolean;
  joinPasswordSalt?: string;
  joinPasswordHash?: string;
  createdAt: number;
  lastSavedAt: number;
  worldTime: number;
  weather: WeatherKind;
  bannedPlayers: string[];
  blockDeltas: SerializedBlockDelta[];
  playerInventories: Record<string, Array<ServerInventorySlot | null>>;
  playerEquipment?: Record<
    string,
    { armor: Array<ServerInventorySlot | null>; offhand: ServerInventorySlot | null }
  >;
  dragonDefeated?: boolean;
  destroyedCrystals?: number[];
}

export interface PeerTransport {
  id: string;
  send: (payload: string) => void;
  close?: (code?: number, reason?: string) => void;
}

export interface RoomPlayer {
  id: string;
  name: string;
  isAdmin: boolean;
  gameMode: ServerGameMode;
  x: number;
  y: number;
  z: number;
  yaw: number;
  pitch: number;
  isSneaking: boolean;
  isSprinting: boolean;
  heldBlockId: number;
  dimension: 'overworld' | 'nether' | 'end';
  lastMoveSentMs: number;
  transport: PeerTransport;
}

export interface GameRoom {
  id: string;
  name: string;
  seed: string;
  worldType: ServerWorldType;
  gameMode: ServerGameMode;
  difficulty: ServerDifficulty;
  maxPlayers: number;
  isPrivate: boolean;
  joinPasswordSalt?: string;
  joinPasswordHash?: string;
  createdAt: number;
  lastSavedAt: number;
  dirty: boolean;
  emptySince: number | null;
  worldTime: number;
  weather: WeatherKind;
  weatherTimerSec: number;
  lastTickMs: number;
  lastWorldStateBroadcastMs: number;
  nextMobId: number;
  mobSpawnTimerSec: number;
  mobs: Map<number, ServerMob>;
  dragonHp: number;
  dragonMaxHp: number;
  dragonDefeated: boolean;
  destroyedCrystals: Set<number>;
  blockDeltas: Map<string, ServerBlockDelta>;
  bannedPlayers: Set<string>;
  playerInventories: Map<string, Array<ServerInventorySlot | null>>;
  playerEquipment: Map<
    string,
    { armor: Array<ServerInventorySlot | null>; offhand: ServerInventorySlot | null }
  >;
  players: Map<string, RoomPlayer>;
}

interface ScryptPasskeyHash {
  salt: Buffer;
  digest: Buffer;
}

const VALID_TORCH_ATTACH = new Set(['floor', 'nx', 'px', 'nz', 'pz']);
const VALID_SOUND_KINDS = new Set([
  'break',
  'place',
  'fuse',
  'explosion',
  'door',
  'lever',
  'hurt',
  'shear',
  'villager',
]);

const MOB_KIND_TO_CODE: Record<ServerMobKind, number> = {
  pig: 0,
  sheep: 1,
  cow: 2,
  chicken: 3,
  zombie: 4,
  creeper: 5,
  skeleton: 6,
  spider: 7,
};

const SERVER_ITEM_ALIASES: Record<string, number> = {
  grass: 1, grass_block: 1, dirt: 2, stone: 3, smooth_stone: 3, cobblestone: 4, cobble: 4,
  sand: 5, water: 6, oak_log: 7, log: 7, wood: 7, oak_leaves: 8, leaves: 8,
  oak_planks: 9, planks: 9, oak: 9, brick: 10, glass: 11, snow: 12,
  coal_ore: 13, iron_ore: 14, gold_ore: 15, glowstone: 16, bedrock: 17, gravel: 18,
  torch: 19, tnt: 20, crafting_table: 21, chest: 22, stick: 23, apple: 24,
  lava: 25, diamond_ore: 26, furnace: 27, redstone_dust: 29, redstone: 29,
  lever: 30, pressure_plate: 31, redstone_lamp: 32, wool: 34, white_wool: 34,
  coal: 35, raw_iron: 36, iron_ingot: 37, iron: 37, diamond: 38,
  raw_porkchop: 39, cooked_porkchop: 40, pork: 40, porkchop: 40,
  wood_pickaxe: 41, wooden_pickaxe: 41, stone_pickaxe: 42, iron_pickaxe: 43, pickaxe: 43,
  wood_sword: 44, wooden_sword: 44, stone_sword: 45, iron_sword: 46, sword: 46,
  wood_shovel: 47, wooden_shovel: 47, stone_shovel: 48, iron_shovel: 49, shovel: 49,
  wooden_door: 50, door: 50, oak_stairs: 52, stone_stairs: 53,
  oak_slab: 54, cobblestone_slab: 55, oak_fence: 56, fence: 56, glass_pane: 57, shears: 58,
  red_bed: 59, bed: 59, bookshelf: 61, red_wool: 62, black_wool: 63, green_wool: 64,
  white_carpet: 65, red_carpet: 66, black_carpet: 67, green_carpet: 68,
  ladder: 69, ice: 70, soul_sand: 71, cobweb: 72, cactus: 73, sugar_cane: 74,
  oak_sapling: 75, sapling: 75, birch_sapling: 76, tall_grass: 77, poppy: 78, dandelion: 79,
  stone_bricks: 80, birch_planks: 81, spruce_planks: 82, lantern: 83,
  wood_axe: 84, wooden_axe: 84, stone_axe: 85, iron_axe: 86, axe: 86,
  bow: 87, arrow: 88, arrows: 88, shield: 89,
  raw_beef: 90, beef: 90, cooked_beef: 91, steak: 91,
  raw_chicken: 92, chicken: 92, cooked_chicken: 93, bread: 94,
  rotten_flesh: 95, gunpowder: 96, bone: 97, string: 98, spider_eye: 99, feather: 100,
  leather: 101,
  leather_helmet: 102, leather_cap: 102,
  leather_chestplate: 103, leather_tunic: 103,
  leather_leggings: 104, leather_pants: 104,
  leather_boots: 105,
  iron_helmet: 106, iron_chestplate: 107, iron_leggings: 108, iron_boots: 109,
  diamond_helmet: 110, diamond_chestplate: 111, diamond_leggings: 112, diamond_boots: 113,
  obsidian: 114, netherrack: 115, nether_portal: 116, end_stone: 117,
  end_portal_frame: 118, end_portal: 119, dragon_egg: 120, enchanting_table: 121,
  farmland: 122, wheat_crop: 123, flint_and_steel: 124, ender_pearl: 125,
  eye_of_ender: 126, book: 127, wheat_seeds: 128, seeds: 128, wheat: 129,
  wood_hoe: 130, wooden_hoe: 130, stone_hoe: 131, iron_hoe: 132, hoe: 132,
  bucket: 133, water_bucket: 134, lava_bucket: 135, fire: 136,
};

function resolveServerItemId(raw: string): number | null {
  const norm = raw.trim().toLowerCase().replace(/^minecraft:/, '').replace(/[-\s]+/g, '_');
  if (!norm) return null;
  if (/^\d+$/.test(norm)) {
    const n = Number(norm);
    return n >= 1 && n <= 136 ? n : null;
  }
  return SERVER_ITEM_ALIASES[norm] ?? null;
}

export function sanitizeName(raw: unknown, fallback = 'Steve', maxLen = 16): string {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw
    .replace(/[\u0000-\u001f\u007f<>`]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, maxLen);
  return cleaned || fallback;
}

export function sanitizeChatText(raw: unknown): string {
  if (typeof raw !== 'string') return '';
  return raw
    .replace(/[\u0000-\u001f\u007f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 180);
}

function clampCoord(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function clampInt(val: unknown, min: number, max: number, fallback = 0): number {
  const n = typeof val === 'number' ? Math.trunc(val) : Math.trunc(Number(val));
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function generateRoomCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let out = '';
  for (let i = 0; i < 6; i++) {
    out += chars[crypto.randomInt(chars.length)];
  }
  return out;
}

function sha256TimingSafeEqual(a: string, b: string): boolean {
  const ha = crypto.createHash('sha256').update(a, 'utf8').digest();
  const hb = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ha, hb);
}

function hashJoinPassword(plain: string): { salt: string; hash: string } {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(plain, salt, 32).toString('hex');
  return { salt, hash };
}

function verifyJoinPassword(plain: unknown, salt?: string, hashHex?: string): boolean {
  if (typeof plain !== 'string' || !salt || !hashHex) return false;
  const candidate = plain.trim();
  if (!candidate) return false;
  try {
    const derived = crypto.scryptSync(candidate, salt, 32);
    const expected = Buffer.from(hashHex, 'hex');
    if (derived.length !== expected.length) return false;
    return crypto.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}

function sanitizeSingleSlot(entry: unknown): ServerInventorySlot | null {
  if (!entry || typeof entry !== 'object') return null;
  const obj = entry as Record<string, unknown>;
  const id = clampInt(obj.id, 1, 255, 0);
  const count = clampInt(obj.count, 1, 64, 0);
  if (id <= 0 || count <= 0) return null;
  const slot: ServerInventorySlot = { id, count };
  if (obj.durability !== undefined) {
    const dur = clampInt(obj.durability, 1, 5000, 0);
    if (dur > 0) slot.durability = dur;
  }
  if (Array.isArray(obj.enchantments) && obj.enchantments.length > 0) {
    const validEnchants: ServerEnchantment[] = [];
    for (const e of obj.enchantments.slice(0, 4)) {
      if (!e || typeof e !== 'object') continue;
      const rec = e as Record<string, unknown>;
      if (
        rec.type === 'sharpness' ||
        rec.type === 'efficiency' ||
        rec.type === 'protection' ||
        rec.type === 'feather_falling'
      ) {
        const lvl = clampInt(rec.level, 1, 3, 1) as 1 | 2 | 3;
        validEnchants.push({ type: rec.type, level: lvl });
      }
    }
    if (validEnchants.length > 0) slot.enchantments = validEnchants;
  }
  return slot;
}

function sanitizeSlotArray(raw: unknown, length: number): Array<ServerInventorySlot | null> | null {
  if (!Array.isArray(raw) || raw.length === 0 || raw.length > length) return null;
  const out: Array<ServerInventorySlot | null> = Array.from({ length }, () => null);
  for (let i = 0; i < Math.min(length, raw.length); i++) {
    out[i] = sanitizeSingleSlot(raw[i]);
  }
  return out;
}

function sanitizeInventorySlots(raw: unknown): Array<ServerInventorySlot | null> | null {
  return sanitizeSlotArray(raw, 36);
}

export class MultiplayerRoomHub {
  readonly rooms = new Map<string, GameRoom>();
  private readonly peerToRoom = new Map<string, string>();
  private readonly peers = new Map<string, PeerTransport>();
  private readonly savingPromises = new Map<string, Promise<boolean>>();
  private readonly configuredEnvSecret: string | null;
  private claimedHash: ScryptPasskeyHash | null = null;
  private readonly nowFn: () => number;
  readonly savedWorldsDir: string;
  private readonly persistenceEnabled: boolean;

  constructor(options?: {
    adminSecret?: string;
    nowFn?: () => number;
    savedWorldsDir?: string;
    persistenceEnabled?: boolean;
  }) {
    const envVal = (options?.adminSecret ?? process.env.ADMIN_SECRET ?? '').trim();
    this.configuredEnvSecret = envVal.length > 0 ? envVal : null;
    this.nowFn = options?.nowFn ?? (() => Date.now());
    this.savedWorldsDir = path.resolve(
      options?.savedWorldsDir ?? process.env.SAVED_WORLDS_DIR ?? path.join(process.cwd(), 'saved_worlds'),
    );
    this.persistenceEnabled = options?.persistenceEnabled ?? true;
    if (this.persistenceEnabled) {
      try {
        fs.mkdirSync(this.savedWorldsDir, { recursive: true });
      } catch {
        // Ignore read-only filesystem errors until write attempt
      }
    }
  }

  isAdminConfigured(): boolean {
    return this.configuredEnvSecret !== null || this.claimedHash !== null;
  }

  claimAdminSecret(secret: unknown): { ok: boolean; message: string } {
    if (this.configuredEnvSecret !== null) {
      return {
        ok: false,
        message: 'Admin Secret is already configured by the server environment.',
      };
    }
    if (this.claimedHash !== null) {
      return {
        ok: false,
        message: 'An Admin Passkey has already been claimed for this server session.',
      };
    }
    if (typeof secret !== 'string' || secret.trim().length < 6 || secret.trim().length > 128) {
      return {
        ok: false,
        message: 'Admin Passkey must be between 6 and 128 characters.',
      };
    }
    const salt = crypto.randomBytes(16);
    const digest = crypto.scryptSync(secret.trim(), salt, 32);
    this.claimedHash = { salt, digest };
    return { ok: true, message: 'Admin Passkey claimed successfully.' };
  }

  verifyAdminSecret(secret: unknown): boolean {
    if (typeof secret !== 'string') return false;
    const candidate = secret.trim();
    if (!candidate) return false;

    if (this.configuredEnvSecret !== null) {
      return sha256TimingSafeEqual(candidate, this.configuredEnvSecret);
    }
    if (this.claimedHash !== null) {
      const derived = crypto.scryptSync(candidate, this.claimedHash.salt, 32);
      return crypto.timingSafeEqual(derived, this.claimedHash.digest);
    }
    return false;
  }

  registerPeer(transport: PeerTransport): void {
    this.peers.set(transport.id, transport);
  }

  unregisterPeer(peerId: string): void {
    this.leaveCurrentRoom(peerId);
    this.peers.delete(peerId);
  }

  private resolveRoomFilePath(roomId: string): string | null {
    const clean = roomId.trim().toUpperCase();
    if (!/^[A-Z0-9_-]{3,24}$/.test(clean)) return null;
    const resolved = path.resolve(this.savedWorldsDir, `${clean}.json`);
    if (!resolved.startsWith(this.savedWorldsDir + path.sep)) return null;
    return resolved;
  }

  private toRoomSummary(room: GameRoom): RoomSummary {
    return {
      id: room.id,
      name: room.name,
      seed: room.seed,
      worldType: room.worldType,
      gameMode: room.gameMode,
      difficulty: room.difficulty,
      isPrivate: room.isPrivate,
      playerCount: room.players.size,
      maxPlayers: room.maxPlayers,
      createdAt: room.createdAt,
      lastSavedAt: room.lastSavedAt,
    };
  }

  private serializeBlockDeltas(room: GameRoom): SerializedBlockDelta[] {
    const serializedDeltas: SerializedBlockDelta[] = [];
    for (const [k, delta] of room.blockDeltas.entries()) {
      if (delta.torchAttach) {
        serializedDeltas.push([k, delta.id, delta.state ?? 0, delta.torchAttach]);
      } else if (delta.state !== undefined) {
        serializedDeltas.push([k, delta.id, delta.state]);
      } else {
        serializedDeltas.push([k, delta.id]);
      }
    }
    return serializedDeltas;
  }

  private serializeRoomForDisk(room: GameRoom, includeCredentials = true): PersistedRoomFile {
    const playerInventories: Record<string, Array<ServerInventorySlot | null>> = {};
    for (const [playerKey, slots] of room.playerInventories.entries()) {
      playerInventories[playerKey] = slots;
    }
    const playerEquipment: Record<
      string,
      { armor: Array<ServerInventorySlot | null>; offhand: ServerInventorySlot | null }
    > = {};
    for (const [playerKey, eq] of room.playerEquipment.entries()) {
      playerEquipment[playerKey] = eq;
    }
    const payload: PersistedRoomFile = {
      version: 1,
      id: room.id,
      name: room.name,
      seed: room.seed,
      worldType: room.worldType,
      gameMode: room.gameMode,
      difficulty: room.difficulty,
      maxPlayers: room.maxPlayers,
      isPrivate: room.isPrivate,
      createdAt: room.createdAt,
      lastSavedAt: this.nowFn(),
      worldTime: Math.round(room.worldTime),
      weather: room.weather,
      bannedPlayers: Array.from(room.bannedPlayers),
      blockDeltas: this.serializeBlockDeltas(room),
      playerInventories,
      playerEquipment: Object.keys(playerEquipment).length > 0 ? playerEquipment : undefined,
      dragonDefeated: room.dragonDefeated,
      destroyedCrystals: Array.from(room.destroyedCrystals),
    };
    if (includeCredentials && room.isPrivate && room.joinPasswordSalt && room.joinPasswordHash) {
      payload.joinPasswordSalt = room.joinPasswordSalt;
      payload.joinPasswordHash = room.joinPasswordHash;
    }
    return payload;
  }

  async saveRoomAsync(room: GameRoom): Promise<boolean> {
    if (!this.persistenceEnabled) return false;
    const filePath = this.resolveRoomFilePath(room.id);
    if (!filePath) return false;

    const existing = this.savingPromises.get(room.id);
    if (existing) {
      await existing.catch(() => false);
    }

    const saveTask = (async (): Promise<boolean> => {
      try {
        await fs.promises.mkdir(this.savedWorldsDir, { recursive: true });
        room.dirty = false;
        const payload = this.serializeRoomForDisk(room, true);
        const tmpPath = path.resolve(
          this.savedWorldsDir,
          `.${room.id}.${crypto.randomBytes(4).toString('hex')}.tmp`,
        );
        if (!tmpPath.startsWith(this.savedWorldsDir + path.sep)) return false;
        await fs.promises.writeFile(tmpPath, JSON.stringify(payload), 'utf8');
        await fs.promises.rename(tmpPath, filePath);
        room.lastSavedAt = payload.lastSavedAt;
        return true;
      } catch {
        room.dirty = true;
        return false;
      }
    })();

    this.savingPromises.set(room.id, saveTask);
    try {
      return await saveTask;
    } finally {
      if (this.savingPromises.get(room.id) === saveTask) {
        this.savingPromises.delete(room.id);
      }
    }
  }

  saveRoomSync(room: GameRoom): boolean {
    if (!this.persistenceEnabled) return false;
    const filePath = this.resolveRoomFilePath(room.id);
    if (!filePath) return false;
    try {
      fs.mkdirSync(this.savedWorldsDir, { recursive: true });
      const payload = this.serializeRoomForDisk(room, true);
      const tmpPath = path.resolve(
        this.savedWorldsDir,
        `.${room.id}.${crypto.randomBytes(4).toString('hex')}.tmp`,
      );
      if (!tmpPath.startsWith(this.savedWorldsDir + path.sep)) return false;
      fs.writeFileSync(tmpPath, JSON.stringify(payload), 'utf8');
      fs.renameSync(tmpPath, filePath);
      room.lastSavedAt = payload.lastSavedAt;
      room.dirty = false;
      return true;
    } catch {
      return false;
    }
  }

  /** Asynchronously flushes all dirty or active rooms every 30s without blocking the event loop */
  async autoSaveDirtyRooms(): Promise<number> {
    if (!this.persistenceEnabled) return 0;
    let saved = 0;
    for (const room of this.rooms.values()) {
      if (room.dirty || room.players.size > 0) {
        const ok = await this.saveRoomAsync(room);
        if (ok) saved++;
      }
    }
    return saved;
  }

  /** Synchronous flush used on SIGINT / SIGTERM clean shutdown */
  flushAllRoomsSync(): number {
    if (!this.persistenceEnabled) return 0;
    let saved = 0;
    for (const room of this.rooms.values()) {
      if (this.saveRoomSync(room)) {
        saved++;
      }
    }
    return saved;
  }

  private readPersistedRoomFile(roomId: string): PersistedRoomFile | null {
    if (!this.persistenceEnabled) return null;
    const filePath = this.resolveRoomFilePath(roomId);
    if (!filePath || !fs.existsSync(filePath)) return null;
    try {
      const raw = fs.readFileSync(filePath, 'utf8');
      const parsed = JSON.parse(raw) as Partial<PersistedRoomFile>;
      if (!parsed || typeof parsed !== 'object' || typeof parsed.id !== 'string') return null;
      return {
        version: 1,
        id: parsed.id.trim().toUpperCase(),
        name: sanitizeName(parsed.name, parsed.id, 24),
        seed: sanitizeName(parsed.seed, 'meadow-valley-42', 32),
        worldType: normalizeServerWorldType(parsed.worldType),
        gameMode: parsed.gameMode === 'creative' ? 'creative' : 'survival',
        difficulty: normalizeServerDifficulty(parsed.difficulty),
        maxPlayers: clampInt(parsed.maxPlayers, 2, MAX_PLAYERS_PER_ROOM, MAX_PLAYERS_PER_ROOM),
        isPrivate: Boolean(parsed.isPrivate),
        joinPasswordSalt: typeof parsed.joinPasswordSalt === 'string' ? parsed.joinPasswordSalt : undefined,
        joinPasswordHash: typeof parsed.joinPasswordHash === 'string' ? parsed.joinPasswordHash : undefined,
        createdAt: typeof parsed.createdAt === 'number' ? parsed.createdAt : this.nowFn(),
        lastSavedAt: typeof parsed.lastSavedAt === 'number' ? parsed.lastSavedAt : this.nowFn(),
        worldTime: typeof parsed.worldTime === 'number' ? parsed.worldTime : 6720,
        weather: parsed.weather === 'rain' ? 'rain' : 'clear',
        bannedPlayers: Array.isArray(parsed.bannedPlayers)
          ? parsed.bannedPlayers.filter((x): x is string => typeof x === 'string')
          : [],
        blockDeltas: Array.isArray(parsed.blockDeltas) ? parsed.blockDeltas : [],
        playerInventories:
          parsed.playerInventories && typeof parsed.playerInventories === 'object'
            ? parsed.playerInventories
            : {},
        playerEquipment:
          parsed.playerEquipment && typeof parsed.playerEquipment === 'object'
            ? parsed.playerEquipment
            : undefined,
      };
    } catch {
      return null;
    }
  }

  listRooms(): RoomSummary[] {
    this.cleanupExpiredRooms();
    const list: RoomSummary[] = [];
    for (const room of this.rooms.values()) {
      list.push(this.toRoomSummary(room));
    }
    return list;
  }

  listSavedWorlds(): SavedWorldSummary[] {
    this.cleanupExpiredRooms();
    const map = new Map<string, SavedWorldSummary>();

    if (this.persistenceEnabled && fs.existsSync(this.savedWorldsDir)) {
      try {
        const files = fs.readdirSync(this.savedWorldsDir);
        for (const file of files) {
          if (!file.endsWith('.json') || file.startsWith('.')) continue;
          const id = file.slice(0, -5);
          const rec = this.readPersistedRoomFile(id);
          if (!rec) continue;
          map.set(rec.id, {
            id: rec.id,
            name: rec.name,
            seed: rec.seed,
            worldType: rec.worldType,
            gameMode: rec.gameMode,
            difficulty: rec.difficulty,
            isPrivate: rec.isPrivate,
            playerCount: 0,
            maxPlayers: rec.maxPlayers,
            modifiedBlocks: rec.blockDeltas.length,
            createdAt: rec.createdAt,
            lastSavedAt: rec.lastSavedAt,
            status: 'asleep',
          });
        }
      } catch {
        // Ignore directory scan errors
      }
    }

    for (const room of this.rooms.values()) {
      map.set(room.id, {
        id: room.id,
        name: room.name,
        seed: room.seed,
        worldType: room.worldType,
        gameMode: room.gameMode,
        difficulty: room.difficulty,
        isPrivate: room.isPrivate,
        playerCount: room.players.size,
        maxPlayers: room.maxPlayers,
        modifiedBlocks: room.blockDeltas.size,
        createdAt: room.createdAt,
        lastSavedAt: room.lastSavedAt,
        status: 'active',
      });
    }

    return Array.from(map.values()).sort((a, b) => {
      if (a.status !== b.status) return a.status === 'active' ? -1 : 1;
      return b.lastSavedAt - a.lastSavedAt;
    });
  }

  wakeSavedWorld(
    roomId: string,
    adminSecret: unknown,
  ): { ok: boolean; room?: RoomSummary; message: string } {
    if (!this.isAdminConfigured() || !this.verifyAdminSecret(adminSecret)) {
      return { ok: false, message: 'Invalid Admin Secret. Unable to wake world.' };
    }
    this.cleanupExpiredRooms();
    const cleanId = roomId.trim().toUpperCase();
    const existing = this.rooms.get(cleanId);
    if (existing) {
      existing.emptySince = existing.players.size === 0 ? this.nowFn() : null;
      return { ok: true, room: this.toRoomSummary(existing), message: `${existing.name} is already active.` };
    }
    if (this.rooms.size >= MAX_ROOMS) {
      return {
        ok: false,
        message: `Server limit reached: maximum ${MAX_ROOMS} active rooms allowed.`,
      };
    }

    const rec = this.readPersistedRoomFile(cleanId);
    if (!rec) {
      return { ok: false, message: `Saved world "${cleanId}" not found on server disk.` };
    }

    const now = this.nowFn();
    const blockDeltas = new Map<string, ServerBlockDelta>();
    for (const entry of rec.blockDeltas) {
      if (!Array.isArray(entry) || typeof entry[0] !== 'string') continue;
      const [key, id, state, torchAttach] = entry;
      const delta: ServerBlockDelta = { id: clampInt(id, 0, 255, 0) };
      if (state !== undefined) delta.state = clampInt(state, 0, 255, 0);
      if (typeof torchAttach === 'string' && VALID_TORCH_ATTACH.has(torchAttach)) {
        delta.torchAttach = torchAttach;
      }
      blockDeltas.set(key, delta);
    }

    const playerInventories = new Map<string, Array<ServerInventorySlot | null>>();
    for (const [k, rawSlots] of Object.entries(rec.playerInventories)) {
      const sanitized = sanitizeInventorySlots(rawSlots);
      if (sanitized) playerInventories.set(k.toLowerCase(), sanitized);
    }

    const playerEquipment = new Map<
      string,
      { armor: Array<ServerInventorySlot | null>; offhand: ServerInventorySlot | null }
    >();
    if (rec.playerEquipment && typeof rec.playerEquipment === 'object') {
      for (const [k, rawEq] of Object.entries(rec.playerEquipment)) {
        if (!rawEq || typeof rawEq !== 'object') continue;
        const armor = sanitizeSlotArray(rawEq.armor, 4) ?? [null, null, null, null];
        const offhand = sanitizeSingleSlot(rawEq.offhand);
        playerEquipment.set(k.toLowerCase(), { armor, offhand });
      }
    }

    const room: GameRoom = {
      id: rec.id,
      name: rec.name,
      seed: rec.seed,
      worldType: rec.worldType,
      gameMode: rec.gameMode,
      difficulty: rec.difficulty,
      maxPlayers: rec.maxPlayers,
      isPrivate: rec.isPrivate,
      joinPasswordSalt: rec.joinPasswordSalt,
      joinPasswordHash: rec.joinPasswordHash,
      createdAt: rec.createdAt,
      lastSavedAt: rec.lastSavedAt,
      dirty: false,
      emptySince: now,
      worldTime: rec.worldTime,
      weather: rec.weather,
      weatherTimerSec: rec.weather === 'rain' ? 120 : 260,
      lastTickMs: now,
      lastWorldStateBroadcastMs: now,
      nextMobId: 1,
      mobSpawnTimerSec: 2.0,
      mobs: new Map(),
      dragonHp: rec.dragonDefeated ? 0 : 200,
      dragonMaxHp: 200,
      dragonDefeated: Boolean(rec.dragonDefeated),
      destroyedCrystals: new Set(
        Array.isArray(rec.destroyedCrystals)
          ? rec.destroyedCrystals.filter((n): n is number => Number.isInteger(n) && n >= 0 && n < 8)
          : [],
      ),
      blockDeltas,
      bannedPlayers: new Set(rec.bannedPlayers.map((n) => n.toLowerCase())),
      playerInventories,
      playerEquipment,
      players: new Map(),
    };
    this.seedInitialRoomMobs(room);
    this.rooms.set(room.id, room);

    return {
      ok: true,
      room: this.toRoomSummary(room),
      message: `Woke "${room.name}" from disk (${room.blockDeltas.size} saved blocks).`,
    };
  }

  exportSavedWorld(
    roomId: string,
    adminSecret: unknown,
  ): { ok: boolean; filename?: string; data?: PersistedRoomFile; message: string } {
    if (!this.isAdminConfigured() || !this.verifyAdminSecret(adminSecret)) {
      return { ok: false, message: 'Invalid Admin Secret. Backup export denied.' };
    }
    const cleanId = roomId.trim().toUpperCase();
    const active = this.rooms.get(cleanId);
    if (active) {
      const exported = this.serializeRoomForDisk(active, false);
      const slug = active.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || cleanId;
      return {
        ok: true,
        filename: `${slug}-${cleanId}.json`,
        data: exported,
        message: 'Exported active world backup.',
      };
    }
    const rec = this.readPersistedRoomFile(cleanId);
    if (!rec) {
      return { ok: false, message: `Saved world "${cleanId}" not found.` };
    }
    // Strip password hash/salt from exported backups
    const sanitized: PersistedRoomFile = { ...rec };
    delete sanitized.joinPasswordSalt;
    delete sanitized.joinPasswordHash;
    const slug = rec.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || cleanId;
    return {
      ok: true,
      filename: `${slug}-${cleanId}.json`,
      data: sanitized,
      message: 'Exported saved world backup.',
    };
  }

  deleteSavedWorld(
    roomId: string,
    adminSecret: unknown,
  ): { ok: boolean; message: string } {
    if (!this.isAdminConfigured() || !this.verifyAdminSecret(adminSecret)) {
      return { ok: false, message: 'Invalid Admin Secret. Delete denied.' };
    }
    const cleanId = roomId.trim().toUpperCase();
    const filePath = this.resolveRoomFilePath(cleanId);
    if (!filePath) {
      return { ok: false, message: 'Invalid room ID.' };
    }

    let existed = false;
    const active = this.rooms.get(cleanId);
    if (active) {
      existed = true;
      for (const p of Array.from(active.players.values())) {
        this.sendJson(p.transport, {
          type: 'kicked',
          reason: 'This world was deleted by the server administrator.',
        });
        this.peerToRoom.delete(p.id);
      }
      active.players.clear();
      active.blockDeltas.clear();
      this.rooms.delete(cleanId);
    }

    if (this.persistenceEnabled && fs.existsSync(filePath)) {
      try {
        fs.unlinkSync(filePath);
        existed = true;
      } catch {
        return { ok: false, message: 'Failed to remove world file from disk.' };
      }
    }

    if (!existed) {
      return { ok: false, message: `World "${cleanId}" not found.` };
    }
    return { ok: true, message: `Deleted world "${cleanId}".` };
  }

  cleanupExpiredRooms(): number {
    const now = this.nowFn();
    let removed = 0;
    for (const [roomId, room] of this.rooms.entries()) {
      if (room.players.size === 0 && room.emptySince !== null && now - room.emptySince >= EMPTY_ROOM_GC_MS) {
        // Persist cleanly to saved_worlds/ before putting the room to sleep
        if (this.persistenceEnabled) {
          this.saveRoomSync(room);
        }
        room.blockDeltas.clear();
        this.rooms.delete(roomId);
        removed++;
      }
    }
    return removed;
  }

  private sendJson(transport: PeerTransport, payload: unknown): void {
    try {
      transport.send(JSON.stringify(payload));
    } catch {
      // Ignore broken pipes during disconnect
    }
  }

  private broadcastRoom(room: GameRoom, payload: unknown, excludePeerId?: string): void {
    const encoded = JSON.stringify(payload);
    for (const p of room.players.values()) {
      if (excludePeerId && p.id === excludePeerId) continue;
      try {
        p.transport.send(encoded);
      } catch {
        // Ignore broken sockets
      }
    }
  }

  private leaveCurrentRoom(peerId: string): void {
    const roomId = this.peerToRoom.get(peerId);
    if (!roomId) return;
    this.peerToRoom.delete(peerId);

    const room = this.rooms.get(roomId);
    if (!room) return;

    const departing = room.players.get(peerId);
    if (!departing) return;
    room.players.delete(peerId);

    if (room.players.size === 0) {
      room.emptySince = this.nowFn();
    } else {
      this.broadcastRoom(room, {
        type: 'player_left',
        playerId: peerId,
        name: departing.name,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${departing.name} left the game`,
        system: true,
      });
    }
  }

  private createUniqueNameInRoom(room: GameRoom, desired: string): string {
    const existing = new Set<string>();
    for (const p of room.players.values()) {
      existing.add(p.name.toLowerCase());
    }
    if (!existing.has(desired.toLowerCase())) return desired;
    for (let i = 2; i <= 99; i++) {
      const candidate = `${desired.slice(0, 13)}_${i}`;
      if (!existing.has(candidate.toLowerCase())) return candidate;
    }
    return `${desired.slice(0, 11)}_${crypto.randomInt(100, 999)}`;
  }

  handleMessage(peerId: string, rawText: string): void {
    const transport = this.peers.get(peerId);
    if (!transport) return;

    if (typeof rawText !== 'string' || Buffer.byteLength(rawText, 'utf8') > MAX_MESSAGE_BYTES) {
      this.sendJson(transport, {
        type: 'error',
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Message rejected: payload exceeds size limit.',
      });
      return;
    }

    let msg: Record<string, unknown>;
    try {
      const parsed = JSON.parse(rawText);
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return;
      msg = parsed as Record<string, unknown>;
    } catch {
      return;
    }

    const type = typeof msg.type === 'string' ? msg.type : '';

    if (type === 'ping') {
      this.sendJson(transport, {
        type: 'pong',
        t: typeof msg.t === 'number' ? msg.t : this.nowFn(),
      });
      return;
    }

    if (type === 'list_rooms') {
      this.sendJson(transport, {
        type: 'room_list',
        rooms: this.listRooms(),
        savedWorlds: this.listSavedWorlds(),
        adminConfigured: this.isAdminConfigured(),
      });
      return;
    }

    if (type === 'list_saved_worlds') {
      this.sendJson(transport, {
        type: 'saved_world_list',
        worlds: this.listSavedWorlds(),
        adminConfigured: this.isAdminConfigured(),
      });
      return;
    }

    if (type === 'wake_world') {
      const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
      const res = this.wakeSavedWorld(roomId, msg.adminSecret);
      this.sendJson(transport, {
        type: 'world_woken',
        ok: res.ok,
        room: res.room,
        message: res.message,
        rooms: this.listRooms(),
        worlds: this.listSavedWorlds(),
      });
      return;
    }

    if (type === 'export_world') {
      const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
      const res = this.exportSavedWorld(roomId, msg.adminSecret);
      this.sendJson(transport, {
        type: 'world_exported',
        ok: res.ok,
        roomId: roomId.trim().toUpperCase(),
        filename: res.filename,
        data: res.data,
        message: res.message,
      });
      return;
    }

    if (type === 'delete_world') {
      const roomId = typeof msg.roomId === 'string' ? msg.roomId : '';
      const res = this.deleteSavedWorld(roomId, msg.adminSecret);
      this.sendJson(transport, {
        type: 'world_deleted',
        ok: res.ok,
        roomId: roomId.trim().toUpperCase(),
        message: res.message,
        rooms: this.listRooms(),
        worlds: this.listSavedWorlds(),
      });
      return;
    }

    if (type === 'claim_admin') {
      const res = this.claimAdminSecret(msg.secret);
      this.sendJson(transport, {
        type: 'admin_claimed',
        ok: res.ok,
        message: res.message,
        adminConfigured: this.isAdminConfigured(),
      });
      return;
    }

    if (type === 'create_room') {
      this.cleanupExpiredRooms();

      if (!this.isAdminConfigured()) {
        this.sendJson(transport, {
          type: 'error',
          code: 'ADMIN_NOT_CONFIGURED',
          message: 'Claim an Admin Passkey first (or configure ADMIN_SECRET on the server).',
        });
        return;
      }

      if (!this.verifyAdminSecret(msg.adminSecret)) {
        this.sendJson(transport, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Invalid Admin Secret. Room creation denied.',
        });
        return;
      }

      if (this.rooms.size >= MAX_ROOMS) {
        this.sendJson(transport, {
          type: 'error',
          code: 'MAX_ROOMS_REACHED',
          message: `Server limit reached: maximum ${MAX_ROOMS} active rooms allowed.`,
        });
        return;
      }

      const isPrivate = Boolean(msg.isPrivate);
      let joinPasswordSalt: string | undefined;
      let joinPasswordHash: string | undefined;
      if (isPrivate) {
        const rawPwd = typeof msg.joinPassword === 'string' ? msg.joinPassword.trim() : '';
        if (rawPwd.length < 2 || rawPwd.length > 64) {
          this.sendJson(transport, {
            type: 'error',
            code: 'PASSWORD_REQUIRED',
            message: 'Private rooms require a Join Password (2 to 64 characters).',
          });
          return;
        }
        const hashed = hashJoinPassword(rawPwd);
        joinPasswordSalt = hashed.salt;
        joinPasswordHash = hashed.hash;
      }

      let id = generateRoomCode();
      while (this.rooms.has(id) || (this.persistenceEnabled && this.resolveRoomFilePath(id) && fs.existsSync(this.resolveRoomFilePath(id)!))) {
        id = generateRoomCode();
      }

      const name = sanitizeName(msg.name, `Room ${this.rooms.size + 1}`, 24);
      const seed = sanitizeName(msg.seed, 'meadow-valley-42', 32);
      const worldType = normalizeServerWorldType(msg.worldType);
      const gameMode: ServerGameMode = msg.gameMode === 'creative' ? 'creative' : 'survival';
      const difficulty = normalizeServerDifficulty(msg.difficulty);
      const maxPlayers = clampInt(msg.maxPlayers, 2, MAX_PLAYERS_PER_ROOM, MAX_PLAYERS_PER_ROOM);
      const now = this.nowFn();

      const room: GameRoom = {
        id,
        name,
        seed,
        worldType,
        gameMode,
        difficulty,
        maxPlayers,
        isPrivate,
        joinPasswordSalt,
        joinPasswordHash,
        createdAt: now,
        lastSavedAt: now,
        dirty: true,
        emptySince: now,
        worldTime: 6720,
        weather: 'clear',
        weatherTimerSec: 260,
        lastTickMs: now,
        lastWorldStateBroadcastMs: now,
        nextMobId: 1,
        mobSpawnTimerSec: 2.0,
        mobs: new Map(),
        dragonHp: 200,
        dragonMaxHp: 200,
        dragonDefeated: false,
        destroyedCrystals: new Set(),
        blockDeltas: new Map(),
        bannedPlayers: new Set(),
        playerInventories: new Map(),
        playerEquipment: new Map(),
        players: new Map(),
      };
      this.seedInitialRoomMobs(room);
      this.rooms.set(id, room);
      if (this.persistenceEnabled) {
        void this.saveRoomAsync(room);
      }

      this.sendJson(transport, {
        type: 'room_created',
        room: this.toRoomSummary(room),
      });
      return;
    }

    if (type === 'join_room') {
      this.cleanupExpiredRooms();
      const targetId = typeof msg.roomId === 'string' ? msg.roomId.trim().toUpperCase() : '';
      const room = this.rooms.get(targetId);
      if (!room) {
        this.sendJson(transport, {
          type: 'error',
          code: 'ROOM_NOT_FOUND',
          message: `Room "${targetId || '?'}" not found or is currently asleep.`,
        });
        return;
      }

      // Layer 1: Private room Join Password verification (distinct from Admin Secret)
      if (room.isPrivate) {
        if (!verifyJoinPassword(msg.joinPassword, room.joinPasswordSalt, room.joinPasswordHash)) {
          this.sendJson(transport, {
            type: 'error',
            code: 'WRONG_PASSWORD',
            message: 'Invalid Join Password for this private room.',
          });
          return;
        }
      }

      const desiredName = sanitizeName(msg.playerName, 'Steve', 16);
      if (room.bannedPlayers.has(desiredName.toLowerCase())) {
        this.sendJson(transport, {
          type: 'error',
          code: 'BANNED',
          message: `You are banned from "${room.name}".`,
        });
        return;
      }

      // If already in another room, cleanly depart first
      this.leaveCurrentRoom(peerId);

      if (room.players.size >= room.maxPlayers) {
        this.sendJson(transport, {
          type: 'error',
          code: 'ROOM_FULL',
          message: `Room is full (${room.players.size}/${room.maxPlayers} players).`,
        });
        return;
      }

      const playerName = this.createUniqueNameInRoom(room, desiredName);
      // Layer 2: Admin privilege strictly verified server-side against Admin Secret — NEVER trust client flag
      const isAdmin = this.verifyAdminSecret(msg.adminSecret);

      const player: RoomPlayer = {
        id: peerId,
        name: playerName,
        isAdmin,
        gameMode: room.gameMode,
        x: 0,
        y: 30,
        z: 0,
        yaw: 0,
        pitch: 0,
        isSneaking: false,
        isSprinting: false,
        heldBlockId: 0,
        dimension: 'overworld',
        lastMoveSentMs: 0,
        transport,
      };

      room.players.set(peerId, player);
      room.emptySince = null;
      this.peerToRoom.set(peerId, room.id);

      const serializedDeltas = this.serializeBlockDeltas(room);
      const savedInventory = room.playerInventories.get(player.name.toLowerCase()) ?? undefined;
      const savedEquipment = room.playerEquipment.get(player.name.toLowerCase()) ?? undefined;

      const existingPeers: Array<{
        id: string;
        name: string;
        isAdmin: boolean;
        x: number;
        y: number;
        z: number;
        yaw: number;
        pitch: number;
        isSneaking: boolean;
        isSprinting: boolean;
        heldBlockId: number;
      }> = [];
      for (const p of room.players.values()) {
        if (p.id === peerId) continue;
        existingPeers.push({
          id: p.id,
          name: p.name,
          isAdmin: p.isAdmin,
          x: p.x,
          y: p.y,
          z: p.z,
          yaw: p.yaw,
          pitch: p.pitch,
          isSneaking: p.isSneaking,
          isSprinting: p.isSprinting,
          heldBlockId: p.heldBlockId,
        });
      }

      this.sendJson(transport, {
        type: 'joined',
        playerId: player.id,
        playerName: player.name,
        isAdmin: player.isAdmin,
        roomId: room.id,
        roomName: room.name,
        seed: room.seed,
        worldType: room.worldType,
        isPrivate: room.isPrivate,
        gameMode: player.gameMode,
        difficulty: room.difficulty,
        maxPlayers: room.maxPlayers,
        worldTime: Math.round(room.worldTime),
        weather: room.weather,
        mobs: this.serializeRoomMobs(room, this.nowFn()),
        deltas: serializedDeltas,
        inventory: savedInventory,
        armor: savedEquipment?.armor,
        offhand: savedEquipment?.offhand,
        players: existingPeers,
      });

      this.broadcastRoom(
        room,
        {
          type: 'player_joined',
          player: {
            id: player.id,
            name: player.name,
            isAdmin: player.isAdmin,
            x: player.x,
            y: player.y,
            z: player.z,
            yaw: player.yaw,
            pitch: player.pitch,
            isSneaking: player.isSneaking,
            isSprinting: player.isSprinting,
            heldBlockId: player.heldBlockId,
          },
        },
        peerId,
      );

      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${player.name} joined the game`,
        system: true,
      });
      return;
    }

    if (type === 'leave_room') {
      this.leaveCurrentRoom(peerId);
      return;
    }

    // All remaining messages require an active room membership
    const roomId = this.peerToRoom.get(peerId);
    if (!roomId) return;
    const room = this.rooms.get(roomId);
    if (!room) return;
    const sender = room.players.get(peerId);
    if (!sender) return;

    if (type === 'move') {
      const now = this.nowFn();
      if (now - sender.lastMoveSentMs < MOVE_MIN_INTERVAL_MS) {
        return; // Enforce 20Hz ceiling cleanly
      }
      sender.lastMoveSentMs = now;

      const x = clampCoord(msg.x, -32768, 32768, sender.x);
      const y = clampCoord(msg.y, -64, 512, sender.y);
      const z = clampCoord(msg.z, -32768, 32768, sender.z);
      const yaw = clampCoord(msg.yaw, -1000, 1000, sender.yaw);
      const pitch = clampCoord(msg.pitch, -1.6, 1.6, sender.pitch);
      const isSneaking = Boolean(msg.isSneaking);
      const isSprinting = Boolean(msg.isSprinting);
      const heldBlockId = clampInt(msg.heldBlockId, 0, 255, 0);

      sender.x = x;
      sender.y = y;
      sender.z = z;
      sender.yaw = yaw;
      sender.pitch = pitch;
      sender.isSneaking = isSneaking;
      sender.isSprinting = isSprinting;
      sender.heldBlockId = heldBlockId;

      const tuple: MoveTuple = [
        sender.id,
        Math.round(x * 1000) / 1000,
        Math.round(y * 1000) / 1000,
        Math.round(z * 1000) / 1000,
        Math.round(yaw * 1000) / 1000,
        Math.round(pitch * 1000) / 1000,
        isSneaking ? 1 : 0,
        isSprinting ? 1 : 0,
        heldBlockId,
      ];

      this.broadcastRoom(room, { type: 'move', p: tuple }, sender.id);
      return;
    }

    if (type === 'block_set') {
      const items = Array.isArray(msg.edits) ? msg.edits.slice(0, 256) : [msg];
      const accepted: Array<{
        x: number;
        y: number;
        z: number;
        id: number;
        state?: number;
        torchAttach?: string;
      }> = [];

      for (const rawEdit of items) {
        if (!rawEdit || typeof rawEdit !== 'object') continue;
        const e = rawEdit as Record<string, unknown>;
        const x = clampInt(e.x, -32768, 32768, NaN);
        const y = clampInt(e.y, 1, 127, NaN);
        const z = clampInt(e.z, -32768, 32768, NaN);
        const id = clampInt(e.id, 0, 255, NaN);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z) || !Number.isFinite(id)) {
          continue;
        }
        const state = e.state !== undefined ? clampInt(e.state, 0, 255, 0) : undefined;
        const torchAttach =
          typeof e.torchAttach === 'string' && VALID_TORCH_ATTACH.has(e.torchAttach)
            ? e.torchAttach
            : undefined;

        const key = `${x},${y},${z}`;
        if (room.blockDeltas.has(key) || room.blockDeltas.size < MAX_DELTA_ENTRIES_PER_ROOM) {
          const delta: ServerBlockDelta = { id };
          if (state !== undefined) delta.state = state;
          if (torchAttach) delta.torchAttach = torchAttach;
          room.blockDeltas.set(key, delta);
        }
        accepted.push({ x, y, z, id, state, torchAttach });
      }

      if (accepted.length > 0) {
        room.dirty = true;
        this.broadcastRoom(
          room,
          {
            type: 'block_set',
            senderId: sender.id,
            edits: accepted,
          },
          sender.id,
        );
      }
      return;
    }

    if (type === 'inventory_sync') {
      const cleanSlots = sanitizeInventorySlots(msg.slots);
      const playerKey = sender.name.toLowerCase();
      if (cleanSlots) {
        room.playerInventories.set(playerKey, cleanSlots);
        room.dirty = true;
      }
      if (msg.armor !== undefined || msg.offhand !== undefined) {
        const prev = room.playerEquipment.get(playerKey) ?? {
          armor: [null, null, null, null],
          offhand: null,
        };
        const nextArmor =
          msg.armor !== undefined ? (sanitizeSlotArray(msg.armor, 4) ?? prev.armor) : prev.armor;
        const nextOffhand =
          msg.offhand !== undefined ? sanitizeSingleSlot(msg.offhand) : prev.offhand;
        room.playerEquipment.set(playerKey, { armor: nextArmor, offhand: nextOffhand });
        room.dirty = true;
      }
      return;
    }

    if (type === 'sound') {
      const kind = typeof msg.kind === 'string' && VALID_SOUND_KINDS.has(msg.kind) ? msg.kind : '';
      if (!kind) return;
      const x = clampCoord(msg.x, -32768, 32768, sender.x);
      const y = clampCoord(msg.y, -64, 512, sender.y);
      const z = clampCoord(msg.z, -32768, 32768, sender.z);
      const group = typeof msg.group === 'string' ? sanitizeName(msg.group, 'stone', 16) : undefined;
      const open = typeof msg.open === 'boolean' ? msg.open : undefined;
      const turnedOn = typeof msg.turnedOn === 'boolean' ? msg.turnedOn : undefined;

      this.broadcastRoom(
        room,
        {
          type: 'sound',
          senderId: sender.id,
          kind,
          group,
          open,
          turnedOn,
          x,
          y,
          z,
        },
        sender.id,
      );
      return;
    }

    if (type === 'tnt_ignite') {
      const x = clampInt(msg.x, -32768, 32768, NaN);
      const y = clampInt(msg.y, 1, 127, NaN);
      const z = clampInt(msg.z, -32768, 32768, NaN);
      if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) return;
      const fuse = clampCoord(msg.fuse, 0.2, 6.0, 2.6);

      // Update server delta map to Air where TNT block was ignited
      const key = `${x},${y},${z}`;
      if (room.blockDeltas.has(key) || room.blockDeltas.size < MAX_DELTA_ENTRIES_PER_ROOM) {
        room.blockDeltas.set(key, { id: 0 });
        room.dirty = true;
      }

      this.broadcastRoom(
        room,
        {
          type: 'tnt_ignite',
          senderId: sender.id,
          x,
          y,
          z,
          fuse,
        },
        sender.id,
      );
      return;
    }

    if (type === 'mob_hit') {
      const mobId = clampInt(msg.mobId, 1, 1_000_000, -1);
      const mob = room.mobs.get(mobId);
      if (!mob) return;
      const dist = Math.hypot(mob.x - sender.x, mob.z - sender.z);
      if (dist > 6.5) return;

      const dmg = clampInt(msg.damage, 1, 30, 1);
      const dirX = clampCoord(msg.dirX, -2, 2, mob.x - sender.x);
      const dirZ = clampCoord(msg.dirZ, -2, 2, mob.z - sender.z);
      const len = Math.hypot(dirX, dirZ) || 1;
      const nx = dirX / len;
      const nz = dirZ / len;

      const now = this.nowFn();
      mob.hp = Math.max(0, mob.hp - dmg);
      mob.hurtUntil = now + 420;
      mob.vx = nx * 7.2;
      mob.vz = nz * 7.2;
      mob.vy = 4.6;
      mob.jumpOffset = Math.max(mob.jumpOffset, 0.05);
      if (!isServerHostileMob(mob.kind)) {
        mob.dirX = nx;
        mob.dirZ = nz;
        mob.aiTimer = 2.6;
      }

      if (mob.hp <= 0) {
        room.mobs.delete(mobId);
        this.broadcastRoom(room, {
          type: 'mob_killed',
          mobId: mob.id,
          killerId: sender.id,
          kind: mob.kind,
          sheared: mob.sheared,
          x: mob.x,
          y: mob.y,
          z: mob.z,
        });
      } else {
        this.broadcastRoom(room, {
          type: 'mobs_sync',
          mobs: this.serializeRoomMobs(room, now),
        });
      }
      return;
    }

    if (type === 'dimension_change') {
      const nextDim =
        msg.dimension === 'nether' || msg.dimension === 'end' ? msg.dimension : 'overworld';
      const prevDim = sender.dimension;
      sender.dimension = nextDim;
      if (nextDim !== prevDim) {
        const label =
          nextDim === 'nether' ? 'The Nether' : nextDim === 'end' ? 'The End' : 'the Overworld';
        this.broadcastRoom(room, {
          type: 'chat',
          sender: 'Server',
          text: `${sender.name} entered ${label}`,
          system: true,
        });
      }
      if (nextDim === 'end') {
        this.sendJson(sender.transport, {
          type: 'dragon_state',
          hp: room.dragonHp,
          maxHp: room.dragonMaxHp,
          defeated: room.dragonDefeated,
          destroyedCrystals: Array.from(room.destroyedCrystals),
        });
      }
      return;
    }

    if (type === 'crystal_destroy') {
      const crystalIndex = clampInt(msg.crystalIndex, 0, 7, -1);
      if (crystalIndex < 0 || crystalIndex >= 8) return;
      if (room.destroyedCrystals.has(crystalIndex)) return;
      room.destroyedCrystals.add(crystalIndex);
      room.dirty = true;
      this.broadcastRoom(room, {
        type: 'crystal_destroyed',
        crystalIndex,
        by: sender.name,
      });
      const wasHealing = Boolean(msg.wasHealingDragon);
      if (wasHealing && !room.dragonDefeated && room.dragonHp > 0) {
        room.dragonHp = Math.max(0, room.dragonHp - 10);
        if (room.dragonHp <= 0) {
          room.dragonDefeated = true;
          this.broadcastRoom(room, {
            type: 'chat',
            sender: 'Server',
            text: `${sender.name} slayed the Ender Dragon!`,
            system: true,
          });
        }
        this.broadcastRoom(room, {
          type: 'dragon_state',
          hp: room.dragonHp,
          maxHp: room.dragonMaxHp,
          defeated: room.dragonDefeated,
          destroyedCrystals: Array.from(room.destroyedCrystals),
        });
      }
      return;
    }

    if (type === 'dragon_hit') {
      if (room.dragonDefeated || room.dragonHp <= 0) {
        this.sendJson(sender.transport, {
          type: 'dragon_state',
          hp: 0,
          maxHp: room.dragonMaxHp,
          defeated: true,
          destroyedCrystals: Array.from(room.destroyedCrystals),
        });
        return;
      }
      const dmg = clampInt(msg.damage, 1, 30, 4);
      room.dragonHp = Math.max(0, room.dragonHp - dmg);
      if (room.dragonHp <= 0) {
        room.dragonDefeated = true;
        room.dirty = true;
        this.broadcastRoom(room, {
          type: 'chat',
          sender: 'Server',
          text: `${sender.name} slayed the Ender Dragon!`,
          system: true,
        });
      }
      this.broadcastRoom(room, {
        type: 'dragon_state',
        hp: room.dragonHp,
        maxHp: room.dragonMaxHp,
        defeated: room.dragonDefeated,
        destroyedCrystals: Array.from(room.destroyedCrystals),
      });
      return;
    }

    if (type === 'mob_shear') {
      const mobId = clampInt(msg.mobId, 1, 1_000_000, -1);
      const mob = room.mobs.get(mobId);
      if (!mob || mob.kind !== 'sheep' || mob.sheared) return;
      const dist = Math.hypot(mob.x - sender.x, mob.z - sender.z);
      if (dist > 6.0) return;
      mob.sheared = true;
      this.broadcastRoom(room, {
        type: 'mob_sheared',
        mobId: mob.id,
        shearerId: sender.id,
        x: mob.x,
        y: mob.y,
        z: mob.z,
      });
      return;
    }

    if (type === 'player_hit') {
      const targetId = typeof msg.targetId === 'string' ? msg.targetId : '';
      const target = room.players.get(targetId);
      if (!target || target.id === sender.id) return;
      const dist = Math.hypot(target.x - sender.x, target.y - sender.y, target.z - sender.z);
      if (dist > 6.5) return;

      const dmg = clampInt(msg.damage, 1, 20, 2);
      const dirX = clampCoord(msg.dirX, -2, 2, target.x - sender.x);
      const dirZ = clampCoord(msg.dirZ, -2, 2, target.z - sender.z);
      this.broadcastRoom(room, {
        type: 'player_hurt',
        targetId: target.id,
        attackerId: sender.id,
        damage: dmg,
        dirX,
        dirZ,
      });
      return;
    }

    if (type === 'set_difficulty') {
      if (!sender.isAdmin) {
        this.sendJson(sender.transport, {
          type: 'error',
          code: 'UNAUTHORIZED',
          message: 'Only room admins can change server difficulty.',
        });
        return;
      }
      this.applyRoomDifficulty(room, normalizeServerDifficulty(msg.difficulty), sender.name);
      return;
    }

    if (type === 'chat') {
      const text = sanitizeChatText(msg.text);
      if (!text) return;

      if (text.startsWith('/')) {
        this.handleAdminCommand(room, sender, text);
        return;
      }

      this.broadcastRoom(room, {
        type: 'chat',
        senderId: sender.id,
        sender: sender.name,
        isAdmin: sender.isAdmin,
        text,
        system: false,
      });
    }
  }

  private applyRoomDifficulty(room: GameRoom, next: ServerDifficulty, byName: string): void {
    room.difficulty = next;
    room.dirty = true;
    if (next === 'peaceful') {
      let cleared = false;
      for (const [id, m] of room.mobs.entries()) {
        if (isServerHostileMob(m.kind)) {
          room.mobs.delete(id);
          cleared = true;
        }
      }
      if (cleared) {
        this.broadcastRoom(room, {
          type: 'mobs_sync',
          mobs: this.serializeRoomMobs(room, this.nowFn()),
        });
      }
    }
    this.broadcastRoom(room, {
      type: 'difficulty_changed',
      difficulty: next,
    });
    const label = next.charAt(0).toUpperCase() + next.slice(1);
    this.broadcastRoom(room, {
      type: 'chat',
      sender: 'Server',
      text: `${byName} set difficulty to ${label}.`,
      system: true,
    });
  }

  private findPlayerByName(room: GameRoom, targetName: string): RoomPlayer | null {
    const lower = targetName.toLowerCase();
    for (const p of room.players.values()) {
      if (p.name.toLowerCase() === lower) return p;
    }
    return null;
  }

  private handleAdminCommand(room: GameRoom, sender: RoomPlayer, rawCommand: string): void {
    const parts = rawCommand.slice(1).trim().split(/\s+/);
    const cmd = (parts[0] ?? '').toLowerCase();

    if (!sender.isAdmin) {
      this.sendJson(sender.transport, {
        type: 'chat',
        sender: 'Server',
        text: 'Permission denied: Admin Secret required to run server commands.',
        system: true,
      });
      return;
    }

    if (cmd === 'kick') {
      const targetArg = parts[1];
      if (!targetArg) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /kick <playerName>',
          system: true,
        });
        return;
      }
      const target = this.findPlayerByName(room, targetArg);
      if (!target) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Player "${targetArg}" not found in room.`,
          system: true,
        });
        return;
      }
      this.sendJson(target.transport, {
        type: 'kicked',
        reason: `Kicked by admin (${sender.name}).`,
      });
      this.leaveCurrentRoom(target.id);
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${target.name} was kicked by ${sender.name}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'ban') {
      const targetArg = parts[1];
      if (!targetArg) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /ban <playerName>',
          system: true,
        });
        return;
      }
      const cleanTarget = sanitizeName(targetArg, '', 16);
      if (!cleanTarget) return;
      room.bannedPlayers.add(cleanTarget.toLowerCase());
      room.dirty = true;
      const online = this.findPlayerByName(room, cleanTarget);
      if (online && online.id !== sender.id) {
        this.sendJson(online.transport, {
          type: 'kicked',
          reason: `Banned by admin (${sender.name}).`,
        });
        this.leaveCurrentRoom(online.id);
      }
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${online?.name ?? cleanTarget} was banned by ${sender.name}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'unban') {
      const targetArg = parts[1];
      if (!targetArg) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /unban <playerName>',
          system: true,
        });
        return;
      }
      const removed = room.bannedPlayers.delete(targetArg.trim().toLowerCase());
      if (removed) room.dirty = true;
      this.sendJson(sender.transport, {
        type: 'chat',
        sender: 'Server',
        text: removed ? `Unbanned ${targetArg}.` : `Player "${targetArg}" is not banned.`,
        system: true,
      });
      return;
    }

    if (cmd === 'tp') {
      const arg1 = parts[1];
      const arg2 = parts[2];
      if (!arg1) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /tp <targetPlayer> or /tp <player> <destinationPlayer>',
          system: true,
        });
        return;
      }
      const subject = arg2 ? this.findPlayerByName(room, arg1) : sender;
      const destination = this.findPlayerByName(room, arg2 ?? arg1);
      if (!subject || !destination) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Teleport target player not found in room.',
          system: true,
        });
        return;
      }
      subject.x = destination.x;
      subject.y = destination.y;
      subject.z = destination.z;
      this.sendJson(subject.transport, {
        type: 'teleported',
        x: destination.x,
        y: destination.y,
        z: destination.z,
        targetName: destination.name,
      });
      this.sendJson(sender.transport, {
        type: 'chat',
        sender: 'Server',
        text: `Teleported ${subject.name} to ${destination.name}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'gamemode') {
      const rawMode = (parts[1] ?? '').toLowerCase();
      const targetArg = parts[2];
      let nextMode: ServerGameMode | null = null;
      if (rawMode === 'survival' || rawMode === 's' || rawMode === '0') nextMode = 'survival';
      if (rawMode === 'creative' || rawMode === 'c' || rawMode === '1') nextMode = 'creative';

      if (!nextMode) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /gamemode <survival|creative> [playerName]',
          system: true,
        });
        return;
      }

      const target = targetArg ? this.findPlayerByName(room, targetArg) : sender;
      if (!target) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Player "${targetArg}" not found.`,
          system: true,
        });
        return;
      }

      target.gameMode = nextMode;
      this.sendJson(target.transport, {
        type: 'gamemode_changed',
        gameMode: nextMode,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${target.name}'s game mode set to ${nextMode === 'creative' ? 'Creative' : 'Survival'}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'clear') {
      room.blockDeltas.clear();
      room.dirty = true;
      this.broadcastRoom(room, {
        type: 'world_cleared',
        by: sender.name,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${sender.name} cleared all room block modifications.`,
        system: true,
      });
      return;
    }

    if (cmd === 'time') {
      const sub = (parts[1] ?? '').toLowerCase();
      const val = (parts[2] ?? '').toLowerCase();
      if (sub !== 'set' || !val) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /time set <day|noon|sunset|night|midnight|0-24000>',
          system: true,
        });
        return;
      }
      let nextTime: number | null = null;
      if (val === 'day') nextTime = 1000;
      else if (val === 'noon') nextTime = 6000;
      else if (val === 'sunset') nextTime = 12000;
      else if (val === 'night') nextTime = 13500;
      else if (val === 'midnight') nextTime = 18000;
      else if (/^\d+$/.test(val)) {
        nextTime = ((Number(val) % 24000) + 24000) % 24000;
      }

      if (nextTime === null) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Invalid time value. Use day, noon, sunset, night, midnight, or 0-24000.',
          system: true,
        });
        return;
      }

      room.worldTime = nextTime;
      this.broadcastRoom(room, {
        type: 'world_state',
        worldTime: Math.round(room.worldTime),
        weather: room.weather,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${sender.name} set the time to ${Math.round(nextTime)}`,
        system: true,
      });
      return;
    }

    if (cmd === 'weather') {
      const mode = (parts[1] ?? '').toLowerCase();
      if (mode !== 'clear' && mode !== 'rain') {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /weather <clear|rain>',
          system: true,
        });
        return;
      }
      room.weather = mode;
      room.weatherTimerSec = mode === 'rain' ? 120 : 280;
      this.broadcastRoom(room, {
        type: 'world_state',
        worldTime: Math.round(room.worldTime),
        weather: room.weather,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${sender.name} changed the weather to ${mode}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'give') {
      const targetArg = parts[1];
      const itemArg = parts[2];
      const rawCount = parts[3];
      if (!targetArg || !itemArg) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /give <playerName> <item> [count]',
          system: true,
        });
        return;
      }
      const target = this.findPlayerByName(room, targetArg);
      if (!target) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Player "${targetArg}" not found.`,
          system: true,
        });
        return;
      }
      const itemId = resolveServerItemId(itemArg);
      if (!itemId) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Unknown item "${itemArg}". Try diamond, wood_axe, iron_pickaxe, cobblestone, etc.`,
          system: true,
        });
        return;
      }
      const count = clampInt(rawCount ?? 1, 1, 64, 1);
      this.sendJson(target.transport, {
        type: 'give_item',
        itemId,
        count,
        by: sender.name,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `Gave ${count}x ${itemArg} to ${target.name}.`,
        system: true,
      });
      return;
    }

    if (cmd === 'kill') {
      const targetArg = parts[1];
      const target = targetArg ? this.findPlayerByName(room, targetArg) : sender;
      if (!target) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: `Player "${targetArg}" not found.`,
          system: true,
        });
        return;
      }
      this.sendJson(target.transport, {
        type: 'force_kill',
        by: sender.name,
      });
      this.broadcastRoom(room, {
        type: 'chat',
        sender: 'Server',
        text: `${target.name} fell out of the world (${sender.name}).`,
        system: true,
      });
      return;
    }

    if (cmd === 'difficulty') {
      const raw = (parts[1] ?? '').toLowerCase();
      let next: ServerDifficulty | null = null;
      if (raw === 'peaceful' || raw === 'p' || raw === '0') next = 'peaceful';
      else if (raw === 'easy' || raw === 'e' || raw === '1') next = 'easy';
      else if (raw === 'normal' || raw === 'n' || raw === '2') next = 'normal';
      else if (raw === 'hard' || raw === 'h' || raw === '3') next = 'hard';
      if (!next) {
        this.sendJson(sender.transport, {
          type: 'chat',
          sender: 'Server',
          text: 'Usage: /difficulty <peaceful|easy|normal|hard>',
          system: true,
        });
        return;
      }
      this.applyRoomDifficulty(room, next, sender.name);
      return;
    }

    this.sendJson(sender.transport, {
      type: 'chat',
      sender: 'Server',
      text: `Unknown command "/${cmd}". Available: /difficulty, /time, /weather, /give, /kill, /kick, /ban, /unban, /tp, /gamemode, /clear`,
      system: true,
    });
  }

  private spawnMobInRoom(room: GameRoom, kind: ServerMobKind, x: number, y: number, z: number): ServerMob {
    const id = room.nextMobId++;
    const maxHp =
      kind === 'zombie' || kind === 'creeper' || kind === 'skeleton'
        ? 20
        : kind === 'spider'
          ? 16
          : kind === 'chicken'
            ? 4
            : 10;
    const mob: ServerMob = {
      id,
      kind,
      x,
      y,
      z,
      vx: 0,
      vz: 0,
      jumpOffset: 0,
      vy: 0,
      yaw: Math.random() * Math.PI * 2,
      hp: maxHp,
      maxHp,
      sheared: false,
      hasHelmet: kind === 'zombie' || kind === 'skeleton' ? Math.random() < 0.08 : false,
      hurtUntil: 0,
      aiTimer: 1 + Math.random() * 2.5,
      dirX: 0,
      dirZ: 0,
      attackCooldown: 0.8,
    };
    room.mobs.set(id, mob);
    return mob;
  }

  private seedInitialRoomMobs(room: GameRoom): void {
    const seeds: Array<[ServerMobKind, number, number]> = [
      ['pig', 6.5, -5.5],
      ['pig', -8.5, 8.5],
      ['sheep', -11.5, -4.5],
      ['sheep', 10.5, 9.5],
      ['cow', 13.5, -7.5],
      ['chicken', -6.5, 11.5],
    ];
    for (const [kind, x, z] of seeds) {
      this.spawnMobInRoom(room, kind, x, 24, z);
    }
  }

  private serializeRoomMobs(room: GameRoom, nowMs: number): MobSyncTuple[] {
    const list: MobSyncTuple[] = [];
    for (const m of room.mobs.values()) {
      list.push([
        m.id,
        MOB_KIND_TO_CODE[m.kind] ?? 0,
        Math.round(m.x * 100) / 100,
        Math.round(m.y * 100) / 100,
        Math.round(m.z * 100) / 100,
        Math.round(m.yaw * 100) / 100,
        m.hp,
        m.sheared ? 1 : 0,
        m.hurtUntil > nowMs ? 1 : 0,
        Math.round(m.jumpOffset * 100) / 100,
      ]);
    }
    return list;
  }

  /**
   * 10Hz server-authoritative tick across all active rooms:
   * - Advances worldTime & weather cycles and broadcasts `world_state` at 1Hz.
   * - Simulates wandering passive mobs & night Zombie aggro/combat and broadcasts `mobs_sync` at 10Hz.
   */
  tickRooms(nowMs = this.nowFn()): void {
    for (const room of this.rooms.values()) {
      if (room.players.size === 0) {
        room.lastTickMs = nowMs;
        continue;
      }

      const rawDt = (nowMs - room.lastTickMs) / 1000;
      room.lastTickMs = nowMs;
      const dt = Math.min(0.25, Math.max(0.01, rawDt));

      // Advance worldTime (12-min cycle = 33.333 ticks/sec) & weather timer
      room.worldTime = (room.worldTime + dt * (24000 / 720)) % 24000;
      room.weatherTimerSec -= dt;
      let weatherChanged = false;
      if (room.weatherTimerSec <= 0) {
        room.weather = room.weather === 'clear' ? 'rain' : 'clear';
        room.weatherTimerSec = room.weather === 'rain' ? 75 + Math.random() * 60 : 180 + Math.random() * 180;
        weatherChanged = true;
      }

      if (weatherChanged || nowMs - room.lastWorldStateBroadcastMs >= 1000) {
        room.lastWorldStateBroadcastMs = nowMs;
        this.broadcastRoom(room, {
          type: 'world_state',
          worldTime: Math.round(room.worldTime),
          weather: room.weather,
        });
      }

      // Periodically maintain passive & night hostile mob caps honoring room difficulty
      const players = Array.from(room.players.values());
      const worldTicks = ((room.worldTime % 24000) + 24000) % 24000;
      const isDay = worldTicks >= 0 && worldTicks <= 12000;
      const isNight = !isDay;
      const diff = room.difficulty;
      const hostilesAllowed = diff !== 'peaceful';
      const maxHostilesCap =
        diff === 'peaceful' ? 0 : diff === 'easy' ? 15 : diff === 'hard' ? 35 : 25;
      const maxPassivesCap = 8;

      if (!hostilesAllowed) {
        for (const [id, m] of room.mobs.entries()) {
          if (isServerHostileMob(m.kind)) {
            room.mobs.delete(id);
          }
        }
      }

      let passiveCount = 0;
      let hostileCount = 0;
      for (const m of room.mobs.values()) {
        if (isServerHostileMob(m.kind)) hostileCount++;
        else passiveCount++;
      }

      room.mobSpawnTimerSec -= dt;
      if (room.mobSpawnTimerSec <= 0 && players.length > 0) {
        room.mobSpawnTimerSec = diff === 'hard' ? 2.5 : 3.5;
        const anchor = players[Math.floor(Math.random() * players.length)];
        const ang = Math.random() * Math.PI * 2;
        if (isNight && maxHostilesCap > 0 && hostileCount < maxHostilesCap) {
          // 24..64 block annular spawning ring around anchor player
          const dist = Math.sqrt(24 * 24 + Math.random() * (64 * 64 - 24 * 24));
          const sx = anchor.x + Math.cos(ang) * dist;
          const sz = anchor.z + Math.sin(ang) * dist;
          const roll = Math.random();
          const kind: ServerMobKind =
            roll < 0.35 ? 'zombie' : roll < 0.6 ? 'creeper' : roll < 0.85 ? 'skeleton' : 'spider';
          this.spawnMobInRoom(room, kind, sx, anchor.y, sz);
        } else if (passiveCount < maxPassivesCap) {
          const dist = 10 + Math.random() * 14;
          const sx = anchor.x + Math.cos(ang) * dist;
          const sz = anchor.z + Math.sin(ang) * dist;
          const passiveKinds: ServerMobKind[] = ['pig', 'sheep', 'cow', 'chicken'];
          const kind = passiveKinds[Math.floor(Math.random() * passiveKinds.length)];
          this.spawnMobInRoom(room, kind, sx, anchor.y, sz);
        }
      }

      const aggroRange = diff === 'hard' ? 22 : diff === 'easy' ? 14 : 16;
      const dmgMult = diff === 'hard' ? 1.5 : diff === 'easy' ? 0.6 : 1.0;

      // Step authoritative room mobs
      for (const m of room.mobs.values()) {
        // Vertical knockback arc
        if (m.jumpOffset > 0 || m.vy > 0) {
          m.vy -= 22 * dt;
          m.jumpOffset = Math.max(0, m.jumpOffset + m.vy * dt);
          if (m.jumpOffset <= 0) m.vy = 0;
        }

        // Decay knockback velocity smoothly
        m.vx *= Math.exp(-7 * dt);
        m.vz *= Math.exp(-7 * dt);
        if (m.attackCooldown > 0) m.attackCooldown = Math.max(0, m.attackCooldown - dt);

        // Burn zombies & skeletons ONLY strictly in daylight (0..12000), clear weather, and no helmet
        if (
          (m.kind === 'zombie' || m.kind === 'skeleton') &&
          isDay &&
          room.weather !== 'rain' &&
          !m.hasHelmet
        ) {
          m.hp -= 1.6 * dt;
          if (m.hurtUntil < nowMs) m.hurtUntil = nowMs + 220;
          if (m.hp <= 0) {
            room.mobs.delete(m.id);
            this.broadcastRoom(room, {
              type: 'mob_killed',
              mobId: m.id,
              killerId: 'sun',
              kind: m.kind,
              sheared: m.sheared,
              x: m.x,
              y: m.y,
              z: m.z,
            });
            continue;
          }
        }

        // Find nearest player
        let nearest: RoomPlayer | null = null;
        let nearestDist = Infinity;
        for (const p of players) {
          const d = Math.hypot(p.x - m.x, p.z - m.z);
          if (d < nearestDist) {
            nearestDist = d;
            nearest = p;
          }
        }

        if (nearest && nearestDist > 76) {
          room.mobs.delete(m.id);
          continue;
        }

        let desiredVx = 0;
        let desiredVz = 0;
        const hostileActive =
          hostilesAllowed &&
          isServerHostileMob(m.kind) &&
          (m.kind !== 'spider' || isNight) &&
          nearest &&
          nearestDist <= aggroRange &&
          nearest.gameMode === 'survival';

        if (hostileActive && nearest) {
          const dx = nearest.x - m.x;
          const dz = nearest.z - m.z;
          const len = Math.hypot(dx, dz) || 1;
          const chaseSpd = m.kind === 'spider' ? 3.3 : m.kind === 'skeleton' ? 2.2 : 2.55;
          if (m.kind === 'skeleton') {
            if (len > 11) {
              desiredVx = (dx / len) * chaseSpd;
              desiredVz = (dz / len) * chaseSpd;
            } else if (len < 6) {
              desiredVx = -(dx / len) * chaseSpd * 0.7;
              desiredVz = -(dz / len) * chaseSpd * 0.7;
            }
          } else if (len > 0.8) {
            desiredVx = (dx / len) * chaseSpd;
            desiredVz = (dz / len) * chaseSpd;
          }
          m.yaw = Math.atan2(-dx, -dz);

          const strikeDist = m.kind === 'skeleton' ? 14 : 1.7;
          if (len <= strikeDist && m.attackCooldown <= 0) {
            m.attackCooldown = m.kind === 'skeleton' ? 2.0 : 1.2;
            const baseDmg = m.kind === 'creeper' ? 6 : m.kind === 'spider' ? 2 : 3;
            this.broadcastRoom(room, {
              type: 'player_hurt',
              targetId: nearest.id,
              attackerId: `mob:${m.id}`,
              damage: Math.max(1, Math.round(baseDmg * dmgMult)),
              dirX: dx / len,
              dirZ: dz / len,
            });
          }
        } else {
          m.aiTimer -= dt;
          if (m.aiTimer <= 0) {
            m.aiTimer = 1.6 + Math.random() * 2.6;
            if (Math.random() < 0.42) {
              m.dirX = 0;
              m.dirZ = 0;
            } else {
              const ang = Math.random() * Math.PI * 2;
              m.dirX = Math.sin(ang);
              m.dirZ = Math.cos(ang);
            }
          }
          const spd = isServerHostileMob(m.kind) ? 1.25 : 1.4;
          desiredVx = m.dirX * spd;
          desiredVz = m.dirZ * spd;
          if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.05) {
            m.yaw = Math.atan2(-desiredVx, -desiredVz);
          }
        }

        m.x += (desiredVx + m.vx) * dt;
        m.z += (desiredVz + m.vz) * dt;
        if (nearest && nearestDist < 24) {
          m.y += (nearest.y - m.y) * Math.min(1, dt * 0.2);
        }
      }

      if (room.mobs.size > 0) {
        this.broadcastRoom(room, {
          type: 'mobs_sync',
          mobs: this.serializeRoomMobs(room, nowMs),
        });
      }
    }
  }
}
