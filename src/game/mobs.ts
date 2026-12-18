import { BlockId, Difficulty, DIFFICULTY_META, GameMode } from './blocks';
import { applyPlayerDamage, EntityAabbBox, PLAYER_HALF_WIDTH, PLAYER_HEIGHT, PlayerState } from './physics';
import { CHUNK_HEIGHT, VoxelWorld } from './world';

export type MobKind =
  | 'zombie'
  | 'creeper'
  | 'skeleton'
  | 'spider'
  | 'enderman'
  | 'pig'
  | 'sheep'
  | 'villager'
  | 'cow'
  | 'chicken';

export function isHostileMob(kind: MobKind): boolean {
  return (
    kind === 'zombie' ||
    kind === 'creeper' ||
    kind === 'skeleton' ||
    kind === 'spider' ||
    kind === 'enderman'
  );
}

export interface MobEntity {
  active: boolean;
  id: number;
  serverId?: number;
  remoteSync?: boolean;
  kind: MobKind;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  headYaw: number;
  halfWidth: number;
  height: number;
  hp: number;
  maxHp: number;
  hurtFlash: number;
  onFire: boolean;
  fireTick: number;
  attackCooldown: number;
  aiTimer: number;
  moveDirX: number;
  moveDirZ: number;
  fleeTimer: number;
  walkPhase: number;
  onGround: boolean;
  sheared: boolean;
  woolRegrowTimer: number;
  /** Creeper fuse countdown in seconds (0..1.5s) */
  fuseTimer: number;
  /** True when a Spider is climbing vertically up a sheer wall */
  isClimbing: boolean;
  /** Remaining seconds a daytime Spider stays hostile after being provoked */
  provokedTimer: number;
  /** Hard-mode Zombie wooden door bashing accumulator */
  doorBreakTimer: number;
  /** True when wearing a helmet that protects undead mobs from sunlight */
  hasHelmet?: boolean;
  /** Enderman blink-teleport cooldown in seconds */
  teleportCooldown: number;
  /** True once an Enderman has been provoked by direct crosshair gaze or combat */
  endermanAggro: boolean;
}

export interface MobDropEvent {
  x: number;
  y: number;
  z: number;
  id: BlockId;
  count: number;
  kind: MobKind;
}

export interface MobExplosionEvent {
  x: number;
  y: number;
  z: number;
  power: number;
}

export interface MobArrowShotEvent {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  damage: number;
}

export interface MobDoorBreakEvent {
  x: number;
  y: number;
  z: number;
}

export interface MobStepEvents {
  playerDamaged: number;
  playerDied: boolean;
  mobAttackedPlayer: boolean;
  shieldBlocked: boolean;
  /** Indices into pre-allocated drops list */
  dropCount: number;
  drops: MobDropEvent[];
  zombieBurned: boolean;
  creeperHissed: boolean;
  explosionCount: number;
  explosions: MobExplosionEvent[];
  arrowShotCount: number;
  arrowShots: MobArrowShotEvent[];
  doorBrokenCount: number;
  doorsBroken: MobDoorBreakEvent[];
  endermanScreeched: boolean;
  endermanTeleported: boolean;
}

export const MAX_MOBS = 56;
export const HOSTILE_DESPAWN_RADIUS = 76;
export const CREEPER_FUSE_DURATION = 1.5;

export function createMobPool(): MobEntity[] {
  const pool: MobEntity[] = [];
  for (let i = 0; i < MAX_MOBS; i++) {
    pool.push({
      active: false,
      id: i,
      kind: 'pig',
      x: 0,
      y: 0,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      yaw: 0,
      headYaw: 0,
      halfWidth: 0.35,
      height: 0.9,
      hp: 10,
      maxHp: 10,
      hurtFlash: 0,
      onFire: false,
      fireTick: 0,
      attackCooldown: 0,
      aiTimer: 0,
      moveDirX: 0,
      moveDirZ: 0,
      fleeTimer: 0,
      walkPhase: 0,
      onGround: true,
      sheared: false,
      woolRegrowTimer: 0,
      fuseTimer: 0,
      isClimbing: false,
      provokedTimer: 0,
      doorBreakTimer: 0,
      hasHelmet: false,
      teleportCooldown: 0,
      endermanAggro: false,
      serverId: undefined,
      remoteSync: false,
    });
  }
  return pool;
}

export function getMobEntityBoxes(pool: ReadonlyArray<MobEntity>, out: EntityAabbBox[] = []): EntityAabbBox[] {
  out.length = 0;
  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (!m.active) continue;
    out.push({
      x: m.x,
      y: m.y,
      z: m.z,
      halfWidth: m.halfWidth,
      height: m.height,
    });
  }
  return out;
}

export function createMobStepEvents(): MobStepEvents {
  const drops: MobDropEvent[] = [];
  for (let i = 0; i < 8; i++) {
    drops.push({ x: 0, y: 0, z: 0, id: BlockId.Air, count: 0, kind: 'pig' });
  }
  const explosions: MobExplosionEvent[] = [];
  for (let i = 0; i < 4; i++) {
    explosions.push({ x: 0, y: 0, z: 0, power: 3 });
  }
  const arrowShots: MobArrowShotEvent[] = [];
  for (let i = 0; i < 6; i++) {
    arrowShots.push({ x: 0, y: 0, z: 0, vx: 0, vy: 0, vz: 0, damage: 3 });
  }
  const doorsBroken: MobDoorBreakEvent[] = [];
  for (let i = 0; i < 4; i++) {
    doorsBroken.push({ x: 0, y: 0, z: 0 });
  }
  return {
    playerDamaged: 0,
    playerDied: false,
    mobAttackedPlayer: false,
    shieldBlocked: false,
    dropCount: 0,
    drops,
    zombieBurned: false,
    creeperHissed: false,
    explosionCount: 0,
    explosions,
    arrowShotCount: 0,
    arrowShots,
    doorBrokenCount: 0,
    doorsBroken,
    endermanScreeched: false,
    endermanTeleported: false,
  };
}

export function spawnMobInPool(
  pool: MobEntity[],
  kind: MobKind,
  x: number,
  y: number,
  z: number,
): MobEntity | null {
  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (!m.active) {
      m.active = true;
      m.kind = kind;
      m.x = x;
      m.y = y;
      m.z = z;
      m.vx = 0;
      m.vy = 0;
      m.vz = 0;
      m.yaw = Math.random() * Math.PI * 2;
      m.headYaw = 0;
      m.halfWidth =
        kind === 'zombie' || kind === 'skeleton' || kind === 'creeper' || kind === 'villager'
          ? 0.3
          : kind === 'enderman'
            ? 0.32
            : kind === 'spider'
              ? 0.56
              : kind === 'cow'
                ? 0.44
                : kind === 'chicken'
                  ? 0.24
                  : 0.42;
      m.height =
        kind === 'enderman'
          ? 2.9
          : kind === 'zombie' || kind === 'skeleton' || kind === 'villager'
            ? 1.85
            : kind === 'creeper'
              ? 1.65
              : kind === 'spider'
                ? 0.82
                : kind === 'cow'
                  ? 1.32
                  : kind === 'sheep'
                    ? 1.15
                    : kind === 'chicken'
                      ? 0.72
                      : 0.92;
      m.maxHp =
        kind === 'enderman'
          ? 40
          : kind === 'zombie' || kind === 'creeper' || kind === 'skeleton' || kind === 'villager'
            ? 20
            : kind === 'spider'
              ? 16
              : kind === 'chicken'
                ? 4
                : 10;
      m.hp = m.maxHp;
      m.hurtFlash = 0;
      m.onFire = false;
      m.fireTick = 0;
      m.attackCooldown = 0.65;
      m.aiTimer = 1 + Math.random() * 2.5;
      m.moveDirX = 0;
      m.moveDirZ = 0;
      m.fleeTimer = 0;
      m.walkPhase = Math.random() * Math.PI * 2;
      m.onGround = false;
      m.sheared = false;
      m.woolRegrowTimer = 0;
      m.fuseTimer = 0;
      m.isClimbing = false;
      m.provokedTimer = 0;
      m.doorBreakTimer = 0;
      m.hasHelmet = false;
      m.teleportCooldown = 1.5;
      m.endermanAggro = false;
      m.serverId = undefined;
      m.remoteSync = false;
      return m;
    }
  }
  return null;
}

export function getMobDisplayName(kind: MobKind): string {
  if (kind === 'zombie') return 'Zombie';
  if (kind === 'creeper') return 'Creeper';
  if (kind === 'skeleton') return 'Skeleton';
  if (kind === 'spider') return 'Spider';
  if (kind === 'enderman') return 'Enderman';
  if (kind === 'villager') return 'Villager';
  if (kind === 'pig') return 'Pig';
  if (kind === 'cow') return 'Cow';
  if (kind === 'chicken') return 'Chicken';
  return 'Sheep';
}

export function getMobDropItem(kind: MobKind, sheared = false): { id: BlockId; count: number } {
  if (kind === 'pig') return { id: BlockId.RawPorkchop, count: 2 };
  if (kind === 'cow') return { id: BlockId.RawBeef, count: 2 };
  if (kind === 'chicken') return { id: BlockId.RawChicken, count: 1 };
  if (kind === 'sheep') return { id: BlockId.Wool, count: sheared ? 0 : 1 };
  if (kind === 'villager') return { id: BlockId.Apple, count: 1 };
  if (kind === 'zombie') return { id: BlockId.RottenFlesh, count: 1 };
  if (kind === 'creeper') return { id: BlockId.Gunpowder, count: 2 };
  if (kind === 'skeleton') return { id: BlockId.Bone, count: 1 };
  if (kind === 'spider') return { id: BlockId.String, count: 2 };
  if (kind === 'enderman') return { id: BlockId.EnderPearl, count: 1 };
  return { id: BlockId.Coal, count: 1 };
}

/** Optional bonus secondary loot drop for mobs (Arrows for Skeleton, Feathers for Chicken, Spider Eye for Spider, Leather for Cow) */
export function getMobBonusDropItem(kind: MobKind, rng: () => number = Math.random): { id: BlockId; count: number } | null {
  if (kind === 'cow') return { id: BlockId.Leather, count: 1 + (rng() < 0.5 ? 1 : 0) };
  if (kind === 'skeleton') return { id: BlockId.Arrow, count: 1 + (rng() < 0.55 ? 1 : 0) };
  if (kind === 'chicken') return { id: BlockId.Feather, count: 1 + (rng() < 0.45 ? 1 : 0) };
  if (kind === 'spider' && rng() < 0.45) return { id: BlockId.SpiderEye, count: 1 };
  return null;
}

/** Shears a fluffy Sheep, returning 1-3 Wool blocks and marking it visually sheared until grazing grass */
export function shearSheep(mob: MobEntity, rng: () => number = Math.random): number {
  if (!mob.active || mob.kind !== 'sheep' || mob.sheared) return 0;
  mob.sheared = true;
  mob.woolRegrowTimer = 26 + rng() * 18;
  return 1 + Math.floor(rng() * 3);
}

/** Immediately removes all active hostile mobs (used when switching Difficulty to Peaceful) */
export function despawnHostileMobs(pool: MobEntity[]): number {
  let removed = 0;
  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (m.active && isHostileMob(m.kind)) {
      m.active = false;
      m.fuseTimer = 0;
      m.isClimbing = false;
      removed++;
    }
  }
  return removed;
}

/** True when there is no solid block directly overhead (exposed to direct sunlight) */
export function isExposedToSky(world: VoxelWorld, x: number, y: number, z: number): boolean {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  const startY = Math.max(1, Math.floor(y + 1.8));
  for (let cy = startY; cy < CHUNK_HEIGHT; cy++) {
    if (world.isSolidInt(bx, cy, bz)) {
      return false;
    }
  }
  return true;
}

/** Converts normalized `timeOfDay` (0..1) into integer Minecraft world ticks (0..23999) */
export function getWorldTimeTicks(timeOfDay: number): number {
  const norm = ((timeOfDay % 1) + 1) % 1;
  return Math.floor(norm * 24000);
}

/** Strictly Daytime: worldTime >= 0 && worldTime <= 12000 (Night is > 12000) */
export function isDaytimeWorldTime(worldTimeTicks: number): boolean {
  const ticks = ((worldTimeTicks % 24000) + 24000) % 24000;
  return ticks >= 0 && ticks <= 12000;
}

/**
 * Undead mob combustion check enforcing ALL 4 rules:
 * 1. Strictly Daytime (`0 <= worldTime <= 12000`)
 * 2. Clear unobstructed line of sight to the open sky (`isExposedToSky === true`)
 * 3. NOT submerged in water (and not in rain)
 * 4. NOT wearing a helmet (`!mob.hasHelmet`)
 */
export function shouldMobBurnInDaylight(
  mob: Pick<MobEntity, 'kind' | 'x' | 'y' | 'z' | 'hasHelmet'>,
  world: VoxelWorld,
  worldTimeTicks: number,
  isRaining = false,
): boolean {
  if (mob.kind !== 'zombie' && mob.kind !== 'skeleton') return false;
  if (!isDaytimeWorldTime(worldTimeTicks)) return false;
  if (mob.hasHelmet) return false;
  if (isRaining) return false;
  const bx = Math.floor(mob.x);
  const bz = Math.floor(mob.z);
  const feetBlock = world.getBlockInt(bx, Math.floor(mob.y + 0.2), bz);
  const headBlock = world.getBlockInt(bx, Math.floor(mob.y + 1.3), bz);
  if (feetBlock === BlockId.Water || headBlock === BlockId.Water) return false;
  return isExposedToSky(world, mob.x, mob.y, mob.z);
}

/** Difficulty-scaled active hostile population cap */
export function getHostileCap(difficulty: Difficulty): number {
  if (difficulty === 'peaceful') return 0;
  if (difficulty === 'easy') return 15;
  if (difficulty === 'hard') return 35;
  return 25;
}

/** Weighted hostile mob selection: Zombie 35%, Creeper 25%, Skeleton 25%, Spider 15% */
export function rollHostileMobKind(rng: () => number = Math.random): MobKind {
  const r = rng();
  if (r < 0.35) return 'zombie';
  if (r < 0.60) return 'creeper';
  if (r < 0.85) return 'skeleton';
  return 'spider';
}

/** Samples a uniform-area annular offset between [minRadius, maxRadius] blocks from player */
export function sampleAnnularSpawnOffset(
  rng: () => number = Math.random,
  minRadius = 24,
  maxRadius = 64,
): { dx: number; dz: number; distance: number } {
  const rMinSq = minRadius * minRadius;
  const rMaxSq = maxRadius * maxRadius;
  const distance = Math.sqrt(rMinSq + rng() * (rMaxSq - rMinSq));
  const angle = rng() * Math.PI * 2;
  return {
    dx: Math.cos(angle) * distance,
    dz: Math.sin(angle) * distance,
    distance,
  };
}

function mobCollides(world: VoxelWorld, x: number, y: number, z: number, hw: number, h: number): boolean {
  const minX = Math.floor(x - hw);
  const maxX = Math.floor(x + hw);
  const minY = Math.max(0, Math.floor(y) - 1);
  const maxY = Math.floor(y + h - 0.02);
  const minZ = Math.floor(z - hw);
  const maxZ = Math.floor(z + hw);

  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        const ch = world.getBlockCollisionHeight(bx, by, bz);
        if (ch > 0 && y < by + ch - 0.0001 && y + h - 0.02 > by + 0.0001) {
          return true;
        }
      }
    }
  }
  return false;
}

/** Checks if a closed Wooden Door stands directly in front of a chasing Hard-mode Zombie */
function findBlockingDoorAhead(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  dirX: number,
  dirZ: number,
): [number, number, number] | null {
  const px = Math.floor(x + dirX * 0.72);
  const py = Math.floor(y + 0.4);
  const pz = Math.floor(z + dirZ * 0.72);
  const id = world.getBlockInt(px, py, pz);
  if ((id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) && !world.isDoorOpen(px, py, pz)) {
    return [px, id === BlockId.WoodenDoorTop ? py - 1 : py, pz];
  }
  return null;
}

/** Checks if a peaceful mob has solid ground (or safe 1-block drop) ahead so it avoids cliffs */
function hasSafeFootingAhead(world: VoxelWorld, x: number, y: number, z: number): boolean {
  const bx = Math.floor(x);
  const bz = Math.floor(z);
  const footY = Math.floor(y - 0.1);
  // Safe if solid directly below, or 1 block below (avoiding 2+ block cliffs & lava)
  for (let dy = 0; dy >= -1; dy--) {
    const id = world.getBlockInt(bx, footY + dy, bz);
    if (id === BlockId.Lava) return false;
    if (world.isSolidInt(bx, footY + dy, bz)) return true;
  }
  return false;
}

/**
 * Returns true if the player's camera crosshair is making direct eye-level contact with an Enderman's face.
 */
export function isPlayerLookingAtEndermanFace(
  mob: Pick<MobEntity, 'kind' | 'x' | 'y' | 'z'>,
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'yaw' | 'pitch' | 'eyeHeight'>,
): boolean {
  if (mob.kind !== 'enderman') return false;
  const eyeX = player.x;
  const eyeY = player.y + player.eyeHeight;
  const eyeZ = player.z;
  const faceX = mob.x;
  const faceY = mob.y + 2.55;
  const faceZ = mob.z;

  const toX = faceX - eyeX;
  const toY = faceY - eyeY;
  const toZ = faceZ - eyeZ;
  const dist = Math.hypot(toX, toY, toZ);
  if (dist < 1.2 || dist > 32) return false;

  const cosPitch = Math.cos(player.pitch);
  const lookX = -Math.sin(player.yaw) * cosPitch;
  const lookY = Math.sin(player.pitch);
  const lookZ = -Math.cos(player.yaw) * cosPitch;

  const dot = (toX * lookX + toY * lookY + toZ * lookZ) / dist;
  return dot >= 0.968;
}

/**
 * Teleports an Enderman onto a dry solid surface with 3-block headroom near `(targetX, targetZ)`.
 */
export function teleportEndermanRandomly(
  mob: MobEntity,
  world: VoxelWorld,
  targetX: number,
  targetZ: number,
  radius = 8,
  rng: () => number = Math.random,
): boolean {
  for (let attempt = 0; attempt < 12; attempt++) {
    const ang = rng() * Math.PI * 2;
    const r = 2.2 + rng() * Math.max(2, radius - 2.2);
    const cx = Math.floor(targetX + Math.cos(ang) * r) + 0.5;
    const cz = Math.floor(targetZ + Math.sin(ang) * r) + 0.5;
    if (!world.hasChunkAt(cx, cz)) continue;
    const sy = world.findSurfaceY(cx, cz);
    if (sy < 2 || sy + 3 >= CHUNK_HEIGHT) continue;
    const feetId = world.getBlockInt(Math.floor(cx), Math.floor(sy), Math.floor(cz));
    const groundId = world.getBlockInt(Math.floor(cx), Math.floor(sy - 1), Math.floor(cz));
    if (feetId === BlockId.Water || feetId === BlockId.Lava || groundId === BlockId.Water || groundId === BlockId.Lava) {
      continue;
    }
    if (!mobCollides(world, cx, sy, cz, mob.halfWidth, mob.height)) {
      mob.x = cx;
      mob.y = sy;
      mob.z = cz;
      mob.vx = 0;
      mob.vy = 0;
      mob.vz = 0;
      mob.onGround = true;
      return true;
    }
  }
  return false;
}

/**
 * Pure ray-vs-AABB intersection against active mobs in the pool.
 * Returns the closest hit mob and hit distance, or null if none hit within `maxDist`.
 */
export function raycastMobs(
  pool: MobEntity[],
  ox: number,
  oy: number,
  oz: number,
  dx: number,
  dy: number,
  dz: number,
  maxDist = 4.2,
): { mob: MobEntity; distance: number } | null {
  let bestMob: MobEntity | null = null;
  let bestT = maxDist;

  const invDx = Math.abs(dx) > 1e-6 ? 1 / dx : Infinity;
  const invDy = Math.abs(dy) > 1e-6 ? 1 / dy : Infinity;
  const invDz = Math.abs(dz) > 1e-6 ? 1 / dz : Infinity;

  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (!m.active) continue;

    const pad = 0.12;
    const minX = m.x - m.halfWidth - pad;
    const maxX = m.x + m.halfWidth + pad;
    const minY = m.y;
    const maxY = m.y + m.height + 0.08;
    const minZ = m.z - m.halfWidth - pad;
    const maxZ = m.z + m.halfWidth + pad;

    const tx1 = (minX - ox) * invDx;
    const tx2 = (maxX - ox) * invDx;
    let tmin = Math.min(tx1, tx2);
    let tmax = Math.max(tx1, tx2);

    const ty1 = (minY - oy) * invDy;
    const ty2 = (maxY - oy) * invDy;
    tmin = Math.max(tmin, Math.min(ty1, ty2));
    tmax = Math.min(tmax, Math.max(ty1, ty2));

    const tz1 = (minZ - oz) * invDz;
    const tz2 = (maxZ - oz) * invDz;
    tmin = Math.max(tmin, Math.min(tz1, tz2));
    tmax = Math.min(tmax, Math.max(tz1, tz2));

    if (tmax >= Math.max(0, tmin) && tmin < bestT) {
      const hitDist = Math.max(0, tmin);
      if (hitDist < bestT) {
        bestT = hitDist;
        bestMob = m;
      }
    }
  }

  return bestMob ? { mob: bestMob, distance: bestT } : null;
}

/**
 * Applies melee or arrow attack damage and knockback to a mob.
 * Returns drop details if the mob died.
 */
export function attackMob(
  mob: MobEntity,
  damage: number,
  dirX: number,
  dirZ: number,
): { killed: boolean; drop: { id: BlockId; count: number } | null } {
  if (!mob.active) return { killed: false, drop: null };
  mob.hp = Math.max(0, mob.hp - Math.max(1, damage));
  mob.hurtFlash = 1.0;

  const len = Math.hypot(dirX, dirZ) || 1;
  const nx = dirX / len;
  const nz = dirZ / len;
  mob.vx = nx * 6.8;
  mob.vy = 4.6;
  mob.vz = nz * 6.8;
  mob.onGround = false;

  if (mob.kind === 'spider') {
    mob.provokedTimer = 25;
  } else if (mob.kind === 'enderman') {
    mob.endermanAggro = true;
    mob.provokedTimer = 45;
  } else if (!isHostileMob(mob.kind)) {
    mob.fleeTimer = 3.2;
    mob.moveDirX = nx;
    mob.moveDirZ = nz;
    mob.aiTimer = 1.8;
  }

  if (mob.hp <= 0) {
    mob.active = false;
    mob.fuseTimer = 0;
    const drop = getMobDropItem(mob.kind, mob.sheared);
    return { killed: true, drop: drop.count > 0 ? drop : null };
  }
  return { killed: false, drop: null };
}

/**
 * Pure, zero-GC tick for all active pooled mobs:
 * - Peaceful despawns all hostiles immediately
 * - Zombie (melee chase, sunburn, Hard-mode door-bashing)
 * - Creeper (silent stalker, 3-block 1.5s fuse & crater detonation)
 * - Skeleton (8-15 block ranged sniper firing ballistic arrows, sunburn)
 * - Spider (fast daytime-neutral / night-hostile wall climber & pouncer)
 * - Enderman (3-block tall gaze-triggered teleporter, takes water damage, drops Ender Pearls)
 * - Passive Pig, Sheep, Cow, Chicken, Villager
 */
export function stepMobs(
  pool: MobEntity[],
  world: VoxelWorld,
  player: PlayerState,
  timeOfDay: number,
  rawDt: number,
  gameMode: GameMode,
  outEvents: MobStepEvents,
  difficulty: Difficulty = 'normal',
  playerBlocking = false,
  armorPoints = 0,
  protectionReduction = 0,
): MobStepEvents {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  outEvents.playerDamaged = 0;
  outEvents.playerDied = false;
  outEvents.mobAttackedPlayer = false;
  outEvents.shieldBlocked = false;
  outEvents.dropCount = 0;
  outEvents.zombieBurned = false;
  outEvents.creeperHissed = false;
  outEvents.explosionCount = 0;
  outEvents.arrowShotCount = 0;
  outEvents.doorBrokenCount = 0;
  outEvents.endermanScreeched = false;
  outEvents.endermanTeleported = false;

  if (dt <= 0) return outEvents;

  const diffCfg = DIFFICULTY_META[difficulty] ?? DIFFICULTY_META.normal;
  const worldTimeTicks = getWorldTimeTicks(timeOfDay);
  const isDaylight = isDaytimeWorldTime(worldTimeTicks);

  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (!m.active) continue;

    // Peaceful mode immediately removes all hostile mobs
    if (!diffCfg.allowHostiles && isHostileMob(m.kind)) {
      m.active = false;
      m.fuseTimer = 0;
      m.isClimbing = false;
      continue;
    }

    // Despawn mobs beyond 76 blocks (keep Villagers persistent up to 84 blocks)
    const distToPlayer = Math.hypot(player.x - m.x, player.z - m.z);
    const maxDist = m.kind === 'villager' ? 84 : HOSTILE_DESPAWN_RADIUS;
    if (distToPlayer > maxDist) {
      m.active = false;
      continue;
    }

    if (m.hurtFlash > 0) {
      m.hurtFlash = Math.max(0, m.hurtFlash - dt * 3.4);
    }
    if (m.attackCooldown > 0) {
      m.attackCooldown = Math.max(0, m.attackCooldown - dt);
    }
    if (m.fleeTimer > 0) {
      m.fleeTimer = Math.max(0, m.fleeTimer - dt);
    }
    if (m.provokedTimer > 0) {
      m.provokedTimer = Math.max(0, m.provokedTimer - dt);
    }
    m.isClimbing = false;

    // Check lava/fire/water contact & Zombie/Skeleton 4-rule direct-sunlight combustion
    const feetBlock = world.getBlockInt(Math.floor(m.x), Math.floor(m.y + 0.2), Math.floor(m.z));
    const inLava = feetBlock === BlockId.Lava;
    const inFire = feetBlock === BlockId.Fire;
    const inWater = feetBlock === BlockId.Water;

    if (inWater) {
      m.onFire = false;
    } else if (shouldMobBurnInDaylight(m, world, worldTimeTicks)) {
      m.onFire = true;
      outEvents.zombieBurned = true;
    } else if (inLava || inFire) {
      m.onFire = true;
    } else {
      m.onFire = false;
    }

    if (m.onFire) {
      m.fireTick += dt;
      if (m.fireTick >= 0.85) {
        m.fireTick = 0;
        m.hp -= 2;
        m.hurtFlash = 0.85;
        if (m.hp <= 0) {
          m.active = false;
          if (outEvents.dropCount < outEvents.drops.length) {
            const drop = getMobDropItem(m.kind);
            const slot = outEvents.drops[outEvents.dropCount++];
            slot.x = m.x;
            slot.y = m.y + 0.5;
            slot.z = m.z;
            slot.id = drop.id;
            slot.count = drop.count;
            slot.kind = m.kind;
          }
          continue;
        }
      }
    }

    let desiredVx = 0;
    let desiredVz = 0;
    let chasingPlayer = false;

    const dx = player.x - m.x;
    const dy = player.y - m.y;
    const dz = player.z - m.z;
    const dHoriz = Math.hypot(dx, dz);
    const d3d = Math.hypot(dx, dy, dz);
    const canTargetPlayer = !player.dead && gameMode === 'survival' && diffCfg.allowHostiles;

    if (m.kind === 'zombie') {
      if (canTargetPlayer && d3d <= diffCfg.trackingRange) {
        chasingPlayer = true;
        const speed = difficulty === 'hard' ? 2.95 : 2.65;
        if (dHoriz > 0.75) {
          desiredVx = (dx / dHoriz) * speed;
          desiredVz = (dz / dHoriz) * speed;
        }
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;

        // Hard-mode Zombie breaks closed Wooden Doors blocking its path
        if (diffCfg.zombiesBreakDoors && dHoriz > 0.5) {
          const doorPos = findBlockingDoorAhead(world, m.x, m.y, m.z, dx / dHoriz, dz / dHoriz);
          if (doorPos) {
            m.doorBreakTimer += dt;
            if (m.doorBreakTimer >= 2.8) {
              m.doorBreakTimer = 0;
              if (outEvents.doorBrokenCount < outEvents.doorsBroken.length) {
                const ev = outEvents.doorsBroken[outEvents.doorBrokenCount++];
                ev.x = doorPos[0];
                ev.y = doorPos[1];
                ev.z = doorPos[2];
              }
            }
          } else {
            m.doorBreakTimer = Math.max(0, m.doorBreakTimer - dt);
          }
        }

        // Melee attack when close
        if (d3d <= 1.55 && m.attackCooldown <= 0) {
          m.attackCooldown = difficulty === 'hard' ? 0.95 : 1.15;
          const rawDmg = Math.max(1, Math.round(3 * diffCfg.mobDamageMult));
          const finalDmg = playerBlocking ? 0 : rawDmg;
          if (playerBlocking) {
            outEvents.shieldBlocked = true;
          }
          const dmg =
            finalDmg > 0
              ? applyPlayerDamage(player, finalDmg, gameMode, armorPoints, protectionReduction)
              : 0;
          if (dmg > 0) {
            outEvents.playerDamaged += dmg;
            outEvents.mobAttackedPlayer = true;
            if (player.dead) outEvents.playerDied = true;
          }
          const kLen = dHoriz || 1;
          const kbScale = playerBlocking ? 0.25 : 1.0;
          player.vx += (dx / kLen) * 5.2 * kbScale;
          player.vy = Math.max(player.vy, 3.6 * kbScale);
          player.vz += (dz / kLen) * 5.2 * kbScale;
        }
      } else {
        m.doorBreakTimer = 0;
        m.aiTimer -= dt;
        if (m.aiTimer <= 0) {
          m.aiTimer = 1.8 + Math.random() * 2.5;
          if (Math.random() < 0.45) {
            m.moveDirX = 0;
            m.moveDirZ = 0;
          } else {
            const ang = Math.random() * Math.PI * 2;
            m.moveDirX = Math.sin(ang);
            m.moveDirZ = Math.cos(ang);
          }
        }
        desiredVx = m.moveDirX * 1.4;
        desiredVz = m.moveDirZ * 1.4;
        if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.1) {
          m.yaw = Math.atan2(-desiredVx, -desiredVz);
        }
      }
    } else if (m.kind === 'creeper') {
      if (canTargetPlayer && d3d <= diffCfg.trackingRange) {
        chasingPlayer = true;
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;

        // Within 3 blocks: halt, hiss, inflate & flash for 1.5s then detonate!
        if (d3d <= 3.0 || (m.fuseTimer > 0 && d3d <= 5.5)) {
          if (m.fuseTimer === 0) {
            outEvents.creeperHissed = true;
          }
          m.fuseTimer += dt;
          desiredVx = 0;
          desiredVz = 0;
          if (m.fuseTimer >= CREEPER_FUSE_DURATION) {
            if (outEvents.explosionCount < outEvents.explosions.length) {
              const ex = outEvents.explosions[outEvents.explosionCount++];
              ex.x = m.x;
              ex.y = m.y + 0.8;
              ex.z = m.z;
              ex.power = difficulty === 'hard' ? 3.5 : difficulty === 'easy' ? 2.4 : 3.0;
            }
            m.active = false;
            m.fuseTimer = 0;
            continue;
          }
        } else {
          // Player escaped > 5.5 blocks: defuse smoothly & silently stalk closer
          m.fuseTimer = Math.max(0, m.fuseTimer - dt * 2.0);
          const speed = difficulty === 'hard' ? 2.75 : 2.45;
          if (dHoriz > 0.5) {
            desiredVx = (dx / dHoriz) * speed;
            desiredVz = (dz / dHoriz) * speed;
          }
        }
      } else {
        m.fuseTimer = Math.max(0, m.fuseTimer - dt * 2.5);
        m.aiTimer -= dt;
        if (m.aiTimer <= 0) {
          m.aiTimer = 1.8 + Math.random() * 2.5;
          if (Math.random() < 0.45) {
            m.moveDirX = 0;
            m.moveDirZ = 0;
          } else {
            const ang = Math.random() * Math.PI * 2;
            m.moveDirX = Math.sin(ang);
            m.moveDirZ = Math.cos(ang);
          }
        }
        desiredVx = m.moveDirX * 1.3;
        desiredVz = m.moveDirZ * 1.3;
        if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.1) {
          m.yaw = Math.atan2(-desiredVx, -desiredVz);
        }
      }
    } else if (m.kind === 'skeleton') {
      const skelRange = Math.max(16, diffCfg.trackingRange);
      if (canTargetPlayer && d3d <= skelRange) {
        chasingPlayer = true;
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;

        // Classic sniper kiting: close in if > 13.5m, strafe cleanly at 8-13.5m, back away if < 6.5m
        const speed = 2.5;
        if (dHoriz > 13.5) {
          desiredVx = (dx / dHoriz) * speed;
          desiredVz = (dz / dHoriz) * speed;
        } else if (dHoriz < 6.5 && dHoriz > 0.2) {
          desiredVx = -(dx / dHoriz) * speed * 0.85;
          desiredVz = -(dz / dHoriz) * speed * 0.85;
        } else if (dHoriz > 0.2) {
          // Strafe perpendicular to the player
          const strafeSign = (i % 2 === 0 ? 1 : -1) * (Math.sin(m.aiTimer * 0.9) >= 0 ? 1 : -1);
          desiredVx = (-dz / dHoriz) * speed * 0.6 * strafeSign;
          desiredVz = (dx / dHoriz) * speed * 0.6 * strafeSign;
        }
        m.aiTimer += dt;

        // Fire physical ballistic Arrow every ~2.0s (1.5s on Hard) within 15 blocks
        if (d3d <= 15.5 && m.attackCooldown <= 0) {
          m.attackCooldown = difficulty === 'hard' ? 1.5 : difficulty === 'easy' ? 2.4 : 1.95;
          if (outEvents.arrowShotCount < outEvents.arrowShots.length) {
            const shot = outEvents.arrowShots[outEvents.arrowShotCount++];
            const arrowSpeed = difficulty === 'hard' ? 24 : 21;
            const originY = m.y + 1.48;
            const targetY = player.y + 1.15;
            const flightT = dHoriz / Math.max(8, arrowSpeed);
            // Compensate vertical aim for gravity (g = 18)
            const aimDy = targetY - originY + 0.5 * 18 * flightT * flightT * 0.72;
            const aimLen = Math.hypot(dx, aimDy, dz) || 1;
            shot.x = m.x + (dx / (dHoriz || 1)) * 0.45;
            shot.y = originY;
            shot.z = m.z + (dz / (dHoriz || 1)) * 0.45;
            shot.vx = (dx / aimLen) * arrowSpeed;
            shot.vy = (aimDy / aimLen) * arrowSpeed;
            shot.vz = (dz / aimLen) * arrowSpeed;
            shot.damage = Math.max(1, Math.round(3 * diffCfg.mobDamageMult));
          }
        }
      } else {
        m.aiTimer -= dt;
        if (m.aiTimer <= 0) {
          m.aiTimer = 1.8 + Math.random() * 2.5;
          if (Math.random() < 0.45) {
            m.moveDirX = 0;
            m.moveDirZ = 0;
          } else {
            const ang = Math.random() * Math.PI * 2;
            m.moveDirX = Math.sin(ang);
            m.moveDirZ = Math.cos(ang);
          }
        }
        desiredVx = m.moveDirX * 1.4;
        desiredVz = m.moveDirZ * 1.4;
        if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.1) {
          m.yaw = Math.atan2(-desiredVx, -desiredVz);
        }
      }
    } else if (m.kind === 'spider') {
      // Hostile at night, in dark caves/shade, or if provoked during daytime
      const spiderHostile = !isDaylight || !isExposedToSky(world, m.x, m.y, m.z) || m.provokedTimer > 0;
      if (canTargetPlayer && spiderHostile && d3d <= diffCfg.trackingRange) {
        chasingPlayer = true;
        const speed = difficulty === 'hard' ? 3.8 : 3.45;
        if (dHoriz > 0.55) {
          desiredVx = (dx / dHoriz) * speed;
          desiredVz = (dz / dHoriz) * speed;
        }
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;

        // Pounce forward when within 2.2 - 4.2 blocks on ground
        if (m.onGround && dHoriz >= 2.0 && dHoriz <= 4.2 && m.attackCooldown <= 0.25) {
          const pLen = dHoriz || 1;
          m.vx = (dx / pLen) * 6.8;
          m.vz = (dz / pLen) * 6.8;
          m.vy = 5.4;
          m.onGround = false;
        }

        // Fast bite attack
        if (d3d <= 1.65 && m.attackCooldown <= 0) {
          m.attackCooldown = difficulty === 'hard' ? 0.85 : 1.05;
          const rawDmg = Math.max(1, Math.round(2 * diffCfg.mobDamageMult));
          const finalDmg = playerBlocking ? 0 : rawDmg;
          if (playerBlocking) {
            outEvents.shieldBlocked = true;
          }
          const dmg =
            finalDmg > 0
              ? applyPlayerDamage(player, finalDmg, gameMode, armorPoints, protectionReduction)
              : 0;
          if (dmg > 0) {
            outEvents.playerDamaged += dmg;
            outEvents.mobAttackedPlayer = true;
            if (player.dead) outEvents.playerDied = true;
          }
          const kLen = dHoriz || 1;
          const kbScale = playerBlocking ? 0.25 : 1.0;
          player.vx += (dx / kLen) * 4.4 * kbScale;
          player.vy = Math.max(player.vy, 3.0 * kbScale);
          player.vz += (dz / kLen) * 4.4 * kbScale;
        }
      } else {
        m.aiTimer -= dt;
        if (m.aiTimer <= 0) {
          m.aiTimer = 1.6 + Math.random() * 2.4;
          if (Math.random() < 0.4) {
            m.moveDirX = 0;
            m.moveDirZ = 0;
          } else {
            const ang = Math.random() * Math.PI * 2;
            m.moveDirX = Math.sin(ang);
            m.moveDirZ = Math.cos(ang);
          }
        }
        desiredVx = m.moveDirX * 1.9;
        desiredVz = m.moveDirZ * 1.9;
        if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.1) {
          m.yaw = Math.atan2(-desiredVx, -desiredVz);
        }
      }
    } else if (m.kind === 'enderman') {
      m.teleportCooldown = Math.max(0, m.teleportCooldown - dt);

      // Endermen take immediate water damage and blink away to safety
      if (inWater) {
        m.hp = Math.max(0, m.hp - 2);
        m.hurtFlash = 0.9;
        if (m.hp <= 0) {
          m.active = false;
          if (outEvents.dropCount < outEvents.drops.length) {
            const drop = getMobDropItem(m.kind);
            const slot = outEvents.drops[outEvents.dropCount++];
            slot.x = m.x;
            slot.y = m.y + 0.8;
            slot.z = m.z;
            slot.id = drop.id;
            slot.count = drop.count;
            slot.kind = m.kind;
          }
          continue;
        }
        if (teleportEndermanRandomly(m, world, m.x, m.z, 10)) {
          outEvents.endermanTeleported = true;
          m.teleportCooldown = 2.0;
        }
      }

      // Direct crosshair eye contact provokes the Enderman with an aggressive screech
      if (!m.endermanAggro && canTargetPlayer && isPlayerLookingAtEndermanFace(m, player)) {
        m.endermanAggro = true;
        m.provokedTimer = 45;
        outEvents.endermanScreeched = true;
      }

      if (m.provokedTimer <= 0 && d3d > 26) {
        m.endermanAggro = false;
      }

      if (canTargetPlayer && (m.endermanAggro || m.provokedTimer > 0) && d3d <= 36) {
        chasingPlayer = true;
        const speed = difficulty === 'hard' ? 4.8 : 4.25;
        if (dHoriz > 0.8) {
          desiredVx = (dx / dHoriz) * speed;
          desiredVz = (dz / dHoriz) * speed;
        }
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;

        // Rapid blink teleportation ambush toward the player
        if (m.teleportCooldown <= 0 && dHoriz > 4.5 && dHoriz < 28) {
          if (teleportEndermanRandomly(m, world, player.x, player.z, 5.5)) {
            outEvents.endermanTeleported = true;
            m.teleportCooldown = difficulty === 'hard' ? 2.1 : 2.8;
          } else {
            m.teleportCooldown = 1.2;
          }
        }

        // High-reach Enderman melee swipe
        if (d3d <= 2.25 && m.attackCooldown <= 0) {
          m.attackCooldown = difficulty === 'hard' ? 0.85 : 1.05;
          const rawDmg = Math.max(1, Math.round(5 * diffCfg.mobDamageMult));
          const finalDmg = playerBlocking ? 0 : rawDmg;
          if (playerBlocking) {
            outEvents.shieldBlocked = true;
          }
          const dmg =
            finalDmg > 0
              ? applyPlayerDamage(player, finalDmg, gameMode, armorPoints, protectionReduction)
              : 0;
          if (dmg > 0) {
            outEvents.playerDamaged += dmg;
            outEvents.mobAttackedPlayer = true;
            if (player.dead) outEvents.playerDied = true;
          }
          const kLen = dHoriz || 1;
          const kbScale = playerBlocking ? 0.25 : 1.0;
          player.vx += (dx / kLen) * 6.0 * kbScale;
          player.vy = Math.max(player.vy, 3.8 * kbScale);
          player.vz += (dz / kLen) * 6.0 * kbScale;
        }
      } else {
        m.aiTimer -= dt;
        if (m.aiTimer <= 0) {
          m.aiTimer = 2.2 + Math.random() * 3.0;
          if (Math.random() < 0.45) {
            m.moveDirX = 0;
            m.moveDirZ = 0;
          } else {
            const ang = Math.random() * Math.PI * 2;
            m.moveDirX = Math.sin(ang);
            m.moveDirZ = Math.cos(ang);
          }
        }
        desiredVx = m.moveDirX * 1.65;
        desiredVz = m.moveDirZ * 1.65;
        if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.08) {
          const probeX = m.x + m.moveDirX * 0.9;
          const probeZ = m.z + m.moveDirZ * 0.9;
          if (m.onGround && !hasSafeFootingAhead(world, probeX, m.y, probeZ)) {
            m.moveDirX = -m.moveDirX;
            m.moveDirZ = -m.moveDirZ;
            desiredVx = 0;
            desiredVz = 0;
          } else {
            m.yaw = Math.atan2(-desiredVx, -desiredVz);
          }
        }
      }
    } else if (m.kind === 'villager') {
      m.aiTimer -= dt;
      if (m.aiTimer <= 0) {
        m.aiTimer = 2.0 + Math.random() * 3.2;
        if (m.fleeTimer <= 0 && (dHoriz < 5.5 || Math.random() < 0.45)) {
          m.moveDirX = 0;
          m.moveDirZ = 0;
        } else {
          const ang = Math.random() * Math.PI * 2;
          m.moveDirX = Math.sin(ang);
          m.moveDirZ = Math.cos(ang);
        }
      }

      const speed = m.fleeTimer > 0 ? 3.2 : 1.35;
      desiredVx = m.moveDirX * speed;
      desiredVz = m.moveDirZ * speed;

      if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.05) {
        const probeX = m.x + m.moveDirX * 0.85;
        const probeZ = m.z + m.moveDirZ * 0.85;
        if (m.onGround && !hasSafeFootingAhead(world, probeX, m.y, probeZ)) {
          m.moveDirX = -m.moveDirX;
          m.moveDirZ = -m.moveDirZ;
          desiredVx = 0;
          desiredVz = 0;
          m.aiTimer = 1.0;
        } else {
          m.yaw = Math.atan2(-desiredVx, -desiredVz);
          m.headYaw = 0;
        }
      } else if (dHoriz < 6.5) {
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;
      }
    } else {
      // Passive Pig / Sheep / Cow / Chicken AI: wander, look around, flee if hurt, and strictly avoid cliffs
      m.aiTimer -= dt;
      if (m.aiTimer <= 0) {
        m.aiTimer = 1.6 + Math.random() * 2.8;
        if (m.fleeTimer <= 0 && Math.random() < 0.4) {
          m.moveDirX = 0;
          m.moveDirZ = 0;
          m.headYaw = (Math.random() - 0.5) * 1.1;
        } else {
          const ang = Math.random() * Math.PI * 2;
          m.moveDirX = Math.sin(ang);
          m.moveDirZ = Math.cos(ang);
          m.headYaw = 0;
        }
      }

      const speed = m.fleeTimer > 0 ? 3.5 : 1.45;
      desiredVx = m.moveDirX * speed;
      desiredVz = m.moveDirZ * speed;

      if (m.kind === 'sheep' && m.sheared) {
        const groundId = world.getBlockInt(Math.floor(m.x), Math.floor(m.y - 0.1), Math.floor(m.z));
        if (groundId === BlockId.Grass) {
          m.woolRegrowTimer -= dt;
          if (m.woolRegrowTimer <= 0) {
            m.sheared = false;
            m.woolRegrowTimer = 0;
          }
        }
      }

      if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.05) {
        const probeX = m.x + m.moveDirX * 0.85;
        const probeZ = m.z + m.moveDirZ * 0.85;
        if (m.onGround && !hasSafeFootingAhead(world, probeX, m.y, probeZ)) {
          m.moveDirX = -m.moveDirX;
          m.moveDirZ = -m.moveDirZ;
          desiredVx = 0;
          desiredVz = 0;
          m.aiTimer = 0.8;
        } else {
          m.yaw = Math.atan2(-desiredVx, -desiredVz);
        }
      }
    }

    // Smooth horizontal velocity blending (preserves knockback impulses)
    const accel = m.onGround ? 10 : 3.5;
    const blend = 1 - Math.exp(-accel * dt);
    m.vx += (desiredVx - m.vx) * blend;
    m.vz += (desiredVz - m.vz) * blend;

    // X & Z collision
    const nextX = m.x + m.vx * dt;
    let blockedHoriz = false;
    if (!mobCollides(world, nextX, m.y, m.z, m.halfWidth, m.height)) {
      m.x = nextX;
    } else {
      m.vx = 0;
      blockedHoriz = true;
    }

    const nextZ = m.z + m.vz * dt;
    if (!mobCollides(world, m.x, m.y, nextZ, m.halfWidth, m.height)) {
      m.z = nextZ;
    } else {
      m.vz = 0;
      blockedHoriz = true;
    }

    // Spider vertical wall climbing up sheer cliffs/walls when blocked horizontally while pursuing
    const wantHoriz = Math.abs(desiredVx) + Math.abs(desiredVz) > 0.2;
    const spiderWallGrip =
      m.kind === 'spider' &&
      wantHoriz &&
      chasingPlayer &&
      (blockedHoriz ||
        mobCollides(
          world,
          m.x + (desiredVx !== 0 ? Math.sign(desiredVx) * 0.08 : 0),
          m.y,
          m.z + (desiredVz !== 0 ? Math.sign(desiredVz) * 0.08 : 0),
          m.halfWidth,
          m.height,
        ));
    if (spiderWallGrip) {
      m.isClimbing = true;
      m.vy = 3.4;
      m.onGround = false;
    } else {
      // Gravity (chickens flap and slow-glide safely while falling)
      if (inWater) {
        m.vy = Math.min(2.2, m.vy + 14 * dt);
      } else if (m.kind === 'chicken' && m.vy < 0) {
        m.vy = Math.max(-2.6, m.vy - 24 * dt);
      } else {
        m.vy = Math.max(-24, m.vy - 24 * dt);
      }

      if (blockedHoriz && m.onGround && wantHoriz) {
        m.vy = 7.4;
        m.onGround = false;
      }
    }

    // Y collision
    const nextY = m.y + m.vy * dt;
    if (!mobCollides(world, m.x, nextY, m.z, m.halfWidth, m.height)) {
      m.y = nextY;
      m.onGround = false;
    } else {
      if (m.vy < 0) {
        m.y = Math.floor(nextY) + 1.0;
        m.onGround = true;
      }
      m.vy = 0;
    }

    if (m.y < 1.1) {
      m.active = false;
      continue;
    }

    const horizSpeed = Math.hypot(m.vx, m.vz);
    if (horizSpeed > 0.15 || m.isClimbing) {
      m.walkPhase += (m.isClimbing ? 3.4 : horizSpeed) * dt * (m.kind === 'spider' ? 6.2 : 3.8);
    }
  }

  // Soft horizontal entity-vs-entity & entity-vs-player repulsion
  for (let i = 0; i < pool.length; i++) {
    const a = pool[i];
    if (!a.active) continue;

    if (!player.dead) {
      if (a.y + a.height > player.y && a.y < player.y + PLAYER_HEIGHT) {
        const dx = a.x - player.x;
        const dz = a.z - player.z;
        const minDist = a.halfWidth + PLAYER_HALF_WIDTH;
        const dist = Math.hypot(dx, dz);
        if (dist < minDist) {
          const nx = dist > 0.001 ? dx / dist : 1;
          const nz = dist > 0.001 ? dz / dist : 0;
          const push = Math.min((minDist - dist) * 0.5, 4.0 * dt);
          const candX = a.x + nx * push;
          const candZ = a.z + nz * push;
          if (!mobCollides(world, candX, a.y, a.z, a.halfWidth, a.height)) a.x = candX;
          if (!mobCollides(world, a.x, a.y, candZ, a.halfWidth, a.height)) a.z = candZ;
        }
      }
    }

    for (let j = i + 1; j < pool.length; j++) {
      const b = pool[j];
      if (!b.active) continue;
      if (a.y + a.height <= b.y || a.y >= b.y + b.height) continue;
      const dx = b.x - a.x;
      const dz = b.z - a.z;
      const minDist = a.halfWidth + b.halfWidth;
      const dist = Math.hypot(dx, dz);
      if (dist < minDist) {
        const nx = dist > 0.001 ? dx / dist : 1;
        const nz = dist > 0.001 ? dz / dist : 0;
        const push = Math.min((minDist - dist) * 0.45, 3.5 * dt);
        if (!mobCollides(world, a.x - nx * push, a.y, a.z - nz * push, a.halfWidth, a.height)) {
          a.x -= nx * push;
          a.z -= nz * push;
        }
        if (!mobCollides(world, b.x + nx * push, b.y, b.z + nz * push, b.halfWidth, b.height)) {
          b.x += nx * push;
          b.z += nz * push;
        }
      }
    }
  }

  return outEvents;
}
