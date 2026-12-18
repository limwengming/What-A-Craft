import { BlockId, GameMode } from './blocks';
import { applyPlayerDamage, PlayerState } from './physics';
import { CHUNK_HEIGHT, VoxelWorld } from './world';

export type MobKind = 'zombie' | 'pig' | 'sheep' | 'villager' | 'cow' | 'chicken';

export interface MobEntity {
  active: boolean;
  id: number;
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
}

export interface MobDropEvent {
  x: number;
  y: number;
  z: number;
  id: BlockId;
  count: number;
  kind: MobKind;
}

export interface MobStepEvents {
  playerDamaged: number;
  playerDied: boolean;
  mobAttackedPlayer: boolean;
  /** Indices into pre-allocated drops list */
  dropCount: number;
  drops: MobDropEvent[];
  zombieBurned: boolean;
}

export const MAX_MOBS = 28;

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
    });
  }
  return pool;
}

export function createMobStepEvents(): MobStepEvents {
  const drops: MobDropEvent[] = [];
  for (let i = 0; i < 8; i++) {
    drops.push({ x: 0, y: 0, z: 0, id: BlockId.Air, count: 0, kind: 'pig' });
  }
  return {
    playerDamaged: 0,
    playerDied: false,
    mobAttackedPlayer: false,
    dropCount: 0,
    drops,
    zombieBurned: false,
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
        kind === 'zombie' || kind === 'villager'
          ? 0.3
          : kind === 'cow'
            ? 0.44
            : kind === 'chicken'
              ? 0.24
              : 0.42;
      m.height =
        kind === 'zombie' || kind === 'villager'
          ? 1.85
          : kind === 'cow'
            ? 1.32
            : kind === 'sheep'
              ? 1.15
              : kind === 'chicken'
                ? 0.72
                : 0.92;
      m.maxHp =
        kind === 'zombie' || kind === 'villager'
          ? 20
          : kind === 'chicken'
            ? 4
            : 10;
      m.hp = m.maxHp;
      m.hurtFlash = 0;
      m.onFire = false;
      m.fireTick = 0;
      m.attackCooldown = 0.5;
      m.aiTimer = 1 + Math.random() * 2.5;
      m.moveDirX = 0;
      m.moveDirZ = 0;
      m.fleeTimer = 0;
      m.walkPhase = Math.random() * Math.PI * 2;
      m.onGround = false;
      m.sheared = false;
      m.woolRegrowTimer = 0;
      return m;
    }
  }
  return null;
}

export function getMobDisplayName(kind: MobKind): string {
  if (kind === 'zombie') return 'Zombie';
  if (kind === 'villager') return 'Villager';
  if (kind === 'pig') return 'Pig';
  if (kind === 'cow') return 'Cow';
  if (kind === 'chicken') return 'Chicken';
  return 'Sheep';
}

export function getMobDropItem(kind: MobKind, sheared = false): { id: BlockId; count: number } {
  if (kind === 'pig' || kind === 'cow') return { id: BlockId.RawPorkchop, count: 2 };
  if (kind === 'chicken') return { id: BlockId.Apple, count: 1 };
  if (kind === 'sheep') return { id: BlockId.Wool, count: sheared ? 0 : 1 };
  if (kind === 'villager') return { id: BlockId.Apple, count: 1 };
  return { id: BlockId.Coal, count: 1 };
}

/** Shears a fluffy Sheep, returning 1-3 Wool blocks and marking it visually sheared until grazing grass */
export function shearSheep(mob: MobEntity, rng: () => number = Math.random): number {
  if (!mob.active || mob.kind !== 'sheep' || mob.sheared) return 0;
  mob.sheared = true;
  mob.woolRegrowTimer = 26 + rng() * 18;
  return 1 + Math.floor(rng() * 3);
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
 * Applies melee attack damage and knockback to a mob.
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

  if (mob.kind !== 'zombie') {
    mob.fleeTimer = 3.2;
    mob.moveDirX = nx;
    mob.moveDirZ = nz;
    mob.aiTimer = 1.8;
  }

  if (mob.hp <= 0) {
    mob.active = false;
    const drop = getMobDropItem(mob.kind, mob.sheared);
    return { killed: true, drop: drop.count > 0 ? drop : null };
  }
  return { killed: false, drop: null };
}

/**
 * Pure, zero-GC tick for all active pooled mobs (AI, AABB collision, Zombie chase/attack/sunburn, Pig/Sheep cliff-safe wandering).
 */
export function stepMobs(
  pool: MobEntity[],
  world: VoxelWorld,
  player: PlayerState,
  timeOfDay: number,
  rawDt: number,
  gameMode: GameMode,
  outEvents: MobStepEvents,
): MobStepEvents {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  outEvents.playerDamaged = 0;
  outEvents.playerDied = false;
  outEvents.mobAttackedPlayer = false;
  outEvents.dropCount = 0;
  outEvents.zombieBurned = false;

  if (dt <= 0) return outEvents;

  const isDaylight = timeOfDay > 0.21 && timeOfDay < 0.72;

  for (let i = 0; i < pool.length; i++) {
    const m = pool[i];
    if (!m.active) continue;

    // Despawn very far mobs (keep Villagers persistent up to 84 blocks so villages stay lively)
    const distToPlayer = Math.hypot(player.x - m.x, player.z - m.z);
    const maxDist = m.kind === 'villager' ? 84 : 48;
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

    // Check lava contact & Zombie direct-sunlight combustion
    const feetBlock = world.getBlockInt(Math.floor(m.x), Math.floor(m.y + 0.2), Math.floor(m.z));
    const inLava = feetBlock === BlockId.Lava;
    const inWater = feetBlock === BlockId.Water;

    if (m.kind === 'zombie' && isDaylight && !inWater && isExposedToSky(world, m.x, m.y, m.z)) {
      m.onFire = true;
      outEvents.zombieBurned = true;
    } else if (inLava) {
      m.onFire = true;
    } else if (inWater || !isDaylight) {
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

    if (m.kind === 'zombie') {
      // Chase player within 16 blocks
      const dx = player.x - m.x;
      const dz = player.z - m.z;
      const dHoriz = Math.hypot(dx, dz);
      const d3d = Math.hypot(dx, player.y - m.y, dz);

      if (d3d <= 16.0 && !player.dead && gameMode === 'survival') {
        const speed = 2.65;
        if (dHoriz > 0.75) {
          desiredVx = (dx / dHoriz) * speed;
          desiredVz = (dz / dHoriz) * speed;
        }
        m.yaw = Math.atan2(-dx, -dz);
        m.headYaw = 0;

        // Melee attack when close
        if (d3d <= 1.55 && m.attackCooldown <= 0) {
          m.attackCooldown = 1.15;
          const dmg = applyPlayerDamage(player, 3, gameMode);
          if (dmg > 0) {
            outEvents.playerDamaged += dmg;
            outEvents.mobAttackedPlayer = true;
            if (player.dead) outEvents.playerDied = true;
            const kLen = dHoriz || 1;
            player.vx += (dx / kLen) * 5.2;
            player.vy = Math.max(player.vy, 3.6);
            player.vz += (dz / kLen) * 5.2;
          }
        }
      } else {
        // Idle wander when player is far or Creative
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
    } else if (m.kind === 'villager') {
      // Peaceful Villager AI: strolls calmly around village paths, turns to greet nearby player, avoids cliffs, never attacks
      const dx = player.x - m.x;
      const dz = player.z - m.z;
      const dHoriz = Math.hypot(dx, dz);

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
      // Passive Pig / Sheep AI: wander, look around, flee if hurt, and strictly avoid cliffs!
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

      // Sheared sheep slowly regrow their fluffy wool coat while grazing on Grass blocks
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

      // Cliff avoidance check for passive mobs
      if (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.05) {
        const probeX = m.x + m.moveDirX * 0.85;
        const probeZ = m.z + m.moveDirZ * 0.85;
        if (m.onGround && !hasSafeFootingAhead(world, probeX, m.y, probeZ)) {
          // Turn around safely away from cliff edge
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
    const accel = m.onGround ? 10 : 3;
    const blend = 1 - Math.exp(-accel * dt);
    m.vx += (desiredVx - m.vx) * blend;
    m.vz += (desiredVz - m.vz) * blend;

    // Gravity (chickens flap and slow-glide safely while falling)
    if (inWater) {
      m.vy = Math.min(2.2, m.vy + 14 * dt);
    } else if (m.kind === 'chicken' && m.vy < 0) {
      m.vy = Math.max(-2.6, m.vy - 24 * dt);
    } else {
      m.vy = Math.max(-24, m.vy - 24 * dt);
    }

    // X collision + auto-step jump over 1-block obstacle
    const nextX = m.x + m.vx * dt;
    let blockedHoriz = false;
    if (!mobCollides(world, nextX, m.y, m.z, m.halfWidth, m.height)) {
      m.x = nextX;
    } else {
      m.vx = 0;
      blockedHoriz = true;
    }

    // Z collision
    const nextZ = m.z + m.vz * dt;
    if (!mobCollides(world, m.x, m.y, nextZ, m.halfWidth, m.height)) {
      m.z = nextZ;
    } else {
      m.vz = 0;
      blockedHoriz = true;
    }

    if (blockedHoriz && m.onGround && (Math.abs(desiredVx) + Math.abs(desiredVz) > 0.2)) {
      m.vy = 7.4;
      m.onGround = false;
    }

    // Y collision
    const nextY = m.y + m.vy * dt;
    if (!mobCollides(world, m.x, nextY, m.z, m.halfWidth, m.height)) {
      m.y = nextY;
      m.onGround = false;
    } else {
      if (m.vy < 0) {
        m.y = Math.floor(nextY) + 1.0005;
        m.onGround = true;
      }
      m.vy = 0;
    }

    if (m.y < 1.1) {
      m.active = false;
      continue;
    }

    const horizSpeed = Math.hypot(m.vx, m.vz);
    if (horizSpeed > 0.15) {
      m.walkPhase += horizSpeed * dt * 3.8;
    }
  }

  return outEvents;
}
