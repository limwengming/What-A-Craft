import { BlockId, GameMode } from './blocks';
import { CHUNK_HEIGHT, computeStairShape, getDoorEffectiveEdge, VoxelWorld } from './world';

export const DOOR_SLAB_THICKNESS = 0.1875;

export const PLAYER_HALF_WIDTH = 0.3;
export const PLAYER_HEIGHT = 1.78;
export const PLAYER_EYE_STANDING = 1.56;
export const PLAYER_EYE_SNEAKING = 1.26;
export const AUTO_STEP_HEIGHT = 0.58;
export const MAX_HEALTH = 20;
export const MAX_HUNGER = 20;

export interface PlayerState {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  onGround: boolean;
  inWater: boolean;
  onLadder: boolean;
  flying: boolean;
  sprinting: boolean;
  sneaking: boolean;
  eyeHeight: number;
  coyoteTimer: number;
  jumpBufferTimer: number;
  walkDistance: number;
  sprintDistance: number;
  stepAccumulator: number;
  health: number;
  hunger: number;
  exhaustion: number;
  regenTimer: number;
  fallStartY: number | null;
  hurtFlash: number;
  dead: boolean;
}

export interface PlayerInput {
  forward: boolean;
  backward: boolean;
  left: boolean;
  right: boolean;
  jumpHeld: boolean;
  jumpJustPressed: boolean;
  sneakHeld: boolean;
  sprintHeld: boolean;
  autoJump?: boolean;
}

export interface PhysicsStepEvents {
  jumped: boolean;
  landed: boolean;
  footstep: boolean;
  enteredWater: boolean;
  damageTaken: number;
  died: boolean;
  movedDist: number;
  sprintedDist: number;
  sprintCancelled: boolean;
}

export function createPhysicsEvents(): PhysicsStepEvents {
  return {
    jumped: false,
    landed: false,
    footstep: false,
    enteredWater: false,
    damageTaken: 0,
    died: false,
    movedDist: 0,
    sprintedDist: 0,
    sprintCancelled: false,
  };
}

export function createInitialPlayerState(world: VoxelWorld): PlayerState {
  const spawnX = 0.5;
  const spawnZ = 4.5;
  const spawnY = world.findSurfaceY(spawnX, spawnZ) + 0.01;
  return {
    x: spawnX,
    y: spawnY,
    z: spawnZ,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0.36,
    pitch: -0.06,
    onGround: true,
    inWater: false,
    onLadder: false,
    flying: false,
    sprinting: false,
    sneaking: false,
    eyeHeight: PLAYER_EYE_STANDING,
    coyoteTimer: 0.1,
    jumpBufferTimer: 0,
    walkDistance: 0,
    sprintDistance: 0,
    stepAccumulator: 0,
    health: MAX_HEALTH,
    hunger: MAX_HUNGER,
    exhaustion: 0,
    regenTimer: 0,
    fallStartY: null,
    hurtFlash: 0,
    dead: false,
  };
}

/** Computes exact world-space horizontal AABB bounds [minX, maxX, minZ, maxZ] of a thin door slab */
export function getDoorSlabBounds(
  world: VoxelWorld,
  bx: number,
  by: number,
  bz: number,
): { minX: number; maxX: number; minZ: number; maxZ: number; edge: number } {
  const id = world.getBlockInt(bx, by, bz);
  const stateY = id === BlockId.WoodenDoorTop ? by - 1 : by;
  const edge = getDoorEffectiveEdge(world.getBlockState(bx, stateY, bz));
  if (edge === 0) {
    return { minX: bx, maxX: bx + 1, minZ: bz + 1 - DOOR_SLAB_THICKNESS, maxZ: bz + 1, edge };
  }
  if (edge === 1) {
    return { minX: bx, maxX: bx + 1, minZ: bz, maxZ: bz + DOOR_SLAB_THICKNESS, edge };
  }
  if (edge === 2) {
    return { minX: bx + 1 - DOOR_SLAB_THICKNESS, maxX: bx + 1, minZ: bz, maxZ: bz + 1, edge };
  }
  return { minX: bx, maxX: bx + DOOR_SLAB_THICKNESS, minZ: bz, maxZ: bz + 1, edge };
}

// Zero-GC scratch outputs written by getVoxelYBoundsForBox
let _hitMinY = 0;
let _hitMaxY = 0;

/**
 * Computes exact vertical solid span [_hitMinY, _hitMaxY] inside voxel (bx, by, bz) overlapping
 * the horizontal player AABB [pMinX..pMaxX, pMinZ..pMaxZ]. Returns false if passable or non-overlapping.
 * Handles Lower/Upper/Double Slabs, Fences (1.5), 2-step Upright/Upside-Down Stairs, Cacti, and Doors.
 */
function getVoxelYBoundsForBox(
  world: VoxelWorld,
  bx: number,
  by: number,
  bz: number,
  pMinX: number,
  pMaxX: number,
  pMinZ: number,
  pMaxZ: number,
): boolean {
  const id = world.getBlockInt(bx, by, bz);
  if (id === BlockId.Air) return false;

  if (id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) {
    if (world.isDoorOpen(bx, by, bz)) return false;
    const slab = getDoorSlabBounds(world, bx, by, bz);
    if (pMaxX <= slab.minX || pMinX >= slab.maxX || pMaxZ <= slab.minZ || pMinZ >= slab.maxZ) {
      return false;
    }
    _hitMinY = by;
    _hitMaxY = by + 1.0;
    return true;
  }

  if (id === BlockId.Cactus) {
    const m = 0.0625;
    if (pMaxX <= bx + m || pMinX >= bx + 1 - m || pMaxZ <= bz + m || pMinZ >= bz + 1 - m) {
      return false;
    }
    _hitMinY = by;
    _hitMaxY = by + 1.0;
    return true;
  }

  if (id === BlockId.OakSlab || id === BlockId.CobblestoneSlab) {
    const st = world.getBlockState(bx, by, bz);
    if (st === 1) {
      _hitMinY = by + 0.5;
      _hitMaxY = by + 1.0;
    } else if (st === 2) {
      _hitMinY = by;
      _hitMaxY = by + 1.0;
    } else {
      _hitMinY = by;
      _hitMaxY = by + 0.5;
    }
    return true;
  }

  if (id === BlockId.OakStairs || id === BlockId.StoneStairs) {
    const shape = computeStairShape(world, bx, by, bz);
    const [qNW, qNE, qSW, qSE] = shape.quadrants;
    const overlapsStep =
      (qNW && pMaxX > bx && pMinX < bx + 0.5 && pMaxZ > bz && pMinZ < bz + 0.5) ||
      (qNE && pMaxX > bx + 0.5 && pMinX < bx + 1 && pMaxZ > bz && pMinZ < bz + 0.5) ||
      (qSW && pMaxX > bx && pMinX < bx + 0.5 && pMaxZ > bz + 0.5 && pMinZ < bz + 1) ||
      (qSE && pMaxX > bx + 0.5 && pMinX < bx + 1 && pMaxZ > bz + 0.5 && pMinZ < bz + 1);

    if (shape.upsideDown) {
      _hitMinY = overlapsStep ? by : by + 0.5;
      _hitMaxY = by + 1.0;
    } else {
      _hitMinY = by;
      _hitMaxY = overlapsStep ? by + 1.0 : by + 0.5;
    }
    return true;
  }

  const h = world.getBlockCollisionHeight(bx, by, bz);
  if (h <= 0) return false;
  _hitMinY = by;
  _hitMaxY = by + h;
  return true;
}

/**
 * Tight AABB collision test supporting Lower/Upper/Double Slabs, Fences (1.5), Stairs, Cacti, and Doors.
 * Zero allocations; uses direct integer voxel lookups.
 */
export function collidesWithWorld(world: VoxelWorld, x: number, y: number, z: number): boolean {
  const pMinX = x - PLAYER_HALF_WIDTH;
  const pMaxX = x + PLAYER_HALF_WIDTH;
  const pMinY = y;
  const pMaxY = y + PLAYER_HEIGHT - 0.01;
  const pMinZ = z - PLAYER_HALF_WIDTH;
  const pMaxZ = z + PLAYER_HALF_WIDTH;

  const minX = Math.floor(pMinX);
  const maxX = Math.floor(pMaxX);
  // Start 1 voxel below feet so 1.5-tall Fences at by = floor(y)-1 still collide properly
  const minY = Math.max(0, Math.floor(pMinY) - 1);
  const maxY = Math.floor(pMaxY);
  const minZ = Math.floor(pMinZ);
  const maxZ = Math.floor(pMaxZ);

  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (getVoxelYBoundsForBox(world, bx, by, bz, pMinX, pMaxX, pMinZ, pMaxZ)) {
          if (pMinY < _hitMaxY - 0.0001 && pMaxY > _hitMinY + 0.0001) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

/**
 * Finds exact highest landing surface Y intersecting [nextY..maxSurfaceY] when descending.
 * `maxSurfaceY` prevents a player who is embedded horizontally in a wall or closed door from
 * ever being snapped UPWARD onto a higher block / roof while falling.
 */
function findLandingSurfaceY(
  world: VoxelWorld,
  x: number,
  nextY: number,
  z: number,
  maxSurfaceY = nextY + 1.05,
): number | null {
  const pMinX = x - PLAYER_HALF_WIDTH;
  const pMaxX = x + PLAYER_HALF_WIDTH;
  const pMinZ = z - PLAYER_HALF_WIDTH;
  const pMaxZ = z + PLAYER_HALF_WIDTH;
  const minX = Math.floor(pMinX);
  const maxX = Math.floor(pMaxX);
  const minY = Math.max(0, Math.floor(nextY) - 1);
  const maxY = Math.floor(maxSurfaceY);
  const minZ = Math.floor(pMinZ);
  const maxZ = Math.floor(pMaxZ);

  let bestY = -1;
  let found = false;
  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (getVoxelYBoundsForBox(world, bx, by, bz, pMinX, pMaxX, pMinZ, pMaxZ)) {
          if (nextY < _hitMaxY && _hitMaxY <= maxSurfaceY && nextY + PLAYER_HEIGHT > _hitMinY + 0.05) {
            if (!found || _hitMaxY > bestY) {
              bestY = _hitMaxY;
              found = true;
            }
          }
        }
      }
    }
  }
  return found ? bestY : null;
}

/** Finds lowest solid ceiling underside overlapping player's head when jumping upward */
function findCeilingUndersideY(
  world: VoxelWorld,
  x: number,
  nextY: number,
  z: number,
  prevY: number,
): number | null {
  const pMinX = x - PLAYER_HALF_WIDTH;
  const pMaxX = x + PLAYER_HALF_WIDTH;
  const pMinZ = z - PLAYER_HALF_WIDTH;
  const pMaxZ = z + PLAYER_HALF_WIDTH;
  const minX = Math.floor(pMinX);
  const maxX = Math.floor(pMaxX);
  const minY = Math.max(0, Math.floor(prevY + PLAYER_HEIGHT - 0.15));
  const maxY = Math.floor(nextY + PLAYER_HEIGHT);
  const minZ = Math.floor(pMinZ);
  const maxZ = Math.floor(pMaxZ);

  let lowestUnderside = Infinity;
  let found = false;
  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (getVoxelYBoundsForBox(world, bx, by, bz, pMinX, pMaxX, pMinZ, pMaxZ)) {
          if (_hitMinY >= prevY + PLAYER_HEIGHT - 0.25 && nextY + PLAYER_HEIGHT > _hitMinY) {
            if (_hitMinY < lowestUnderside) {
              lowestUnderside = _hitMinY;
              found = true;
            }
          }
        }
      }
    }
  }
  return found ? lowestUnderside : null;
}

/**
 * Horizontal-only anti-ejection depenetration when a door toggles state (open/closed) while
 * intersecting the player's AABB. NEVER alters player.y or player.vy.
 * Gently nudges the player along X/Z to the nearest collision-free open space based on
 * smallest horizontal penetration depth, breaking ties backward out of the threshold.
 */
export function resolveDoorPlayerOverlap(
  world: VoxelWorld,
  doorX: number,
  doorY: number,
  doorZ: number,
  player: Pick<PlayerState, 'x' | 'y' | 'z' | 'vx' | 'vz' | 'yaw'>,
): boolean {
  const ix = Math.floor(doorX);
  const iy = Math.floor(doorY);
  const iz = Math.floor(doorZ);
  const id = world.getBlockInt(ix, iy, iz);
  if (id !== BlockId.WoodenDoor && id !== BlockId.WoodenDoorTop) return false;
  if (world.isDoorOpen(ix, iy, iz)) return false;

  const baseY = id === BlockId.WoodenDoorTop ? iy - 1 : iy;
  const pMinY = player.y;
  const pMaxY = player.y + PLAYER_HEIGHT - 0.01;
  // Must overlap the 2-block vertical span of the door
  if (pMaxY <= baseY + 0.0001 || pMinY >= baseY + 2.0 - 0.0001) return false;

  const slab = getDoorSlabBounds(world, ix, baseY, iz);
  const pMinX = player.x - PLAYER_HALF_WIDTH;
  const pMaxX = player.x + PLAYER_HALF_WIDTH;
  const pMinZ = player.z - PLAYER_HALF_WIDTH;
  const pMaxZ = player.z + PLAYER_HALF_WIDTH;

  if (pMaxX <= slab.minX || pMinX >= slab.maxX || pMaxZ <= slab.minZ || pMinZ >= slab.maxZ) {
    return false;
  }

  const eps = 0.02;
  const backX = Math.sin(player.yaw); // opposite of forward (-sin(yaw))
  const backZ = Math.cos(player.yaw); // opposite of forward (-cos(yaw))

  const candidates: Array<{ x: number; z: number; dist: number; axis: 'x' | 'z'; alignBack: number }> = [];

  if (slab.edge === 0 || slab.edge === 1) {
    // Door spans X; primary horizontal push normal is Z (inside vs outside)
    const negZ = slab.minZ - PLAYER_HALF_WIDTH - eps;
    const posZ = slab.maxZ + PLAYER_HALF_WIDTH + eps;
    const dNeg = Math.abs(negZ - player.z);
    const dPos = Math.abs(posZ - player.z);
    candidates.push({ x: player.x, z: negZ, dist: dNeg, axis: 'z', alignBack: -backZ });
    candidates.push({ x: player.x, z: posZ, dist: dPos, axis: 'z', alignBack: backZ });
    // Fallback full-block center on either side of the doorway if jambs clip closely
    candidates.push({ x: ix + 0.5, z: slab.minZ - PLAYER_HALF_WIDTH - 0.15, dist: dNeg + 0.35, axis: 'z', alignBack: -backZ });
    candidates.push({ x: ix + 0.5, z: slab.maxZ + PLAYER_HALF_WIDTH + 0.15, dist: dPos + 0.35, axis: 'z', alignBack: backZ });
  } else {
    // Door spans Z; primary horizontal push normal is X (inside vs outside)
    const negX = slab.minX - PLAYER_HALF_WIDTH - eps;
    const posX = slab.maxX + PLAYER_HALF_WIDTH + eps;
    const dNeg = Math.abs(negX - player.x);
    const dPos = Math.abs(posX - player.x);
    candidates.push({ x: negX, z: player.z, dist: dNeg, axis: 'x', alignBack: -backX });
    candidates.push({ x: posX, z: player.z, dist: dPos, axis: 'x', alignBack: backX });
    candidates.push({ x: slab.minX - PLAYER_HALF_WIDTH - 0.15, z: iz + 0.5, dist: dNeg + 0.35, axis: 'x', alignBack: -backX });
    candidates.push({ x: slab.maxX + PLAYER_HALF_WIDTH + 0.15, z: iz + 0.5, dist: dPos + 0.35, axis: 'x', alignBack: backX });
  }

  // Sort by smallest horizontal displacement; break near-symmetric ties by pushing backward out of threshold
  candidates.sort((a, b) => {
    if (Math.abs(a.dist - b.dist) < 0.05) {
      return b.alignBack - a.alignBack;
    }
    return a.dist - b.dist;
  });

  for (let i = 0; i < candidates.length; i++) {
    const c = candidates[i];
    if (!collidesWithWorld(world, c.x, player.y, c.z)) {
      player.x = c.x;
      player.z = c.z;
      if (c.axis === 'x') player.vx = 0;
      else player.vz = 0;
      return true;
    }
  }

  // Fallback even if surrounded: still push strictly horizontally to nearest side, NEVER touching Y
  const best = candidates[0];
  if (best) {
    player.x = best.x;
    player.z = best.z;
    if (best.axis === 'x') player.vx = 0;
    else player.vz = 0;
    return true;
  }
  return false;
}

/**
 * Checks whether the player's footprint at (x, y, z) has solid support directly underneath
 * (supporting full blocks, slabs, stairs, and fences).
 */
export function hasSolidSupportBelow(world: VoxelWorld, x: number, y: number, z: number): boolean {
  const pMinX = x - PLAYER_HALF_WIDTH;
  const pMaxX = x + PLAYER_HALF_WIDTH;
  const pMinZ = z - PLAYER_HALF_WIDTH;
  const pMaxZ = z + PLAYER_HALF_WIDTH;
  const minX = Math.floor(pMinX);
  const maxX = Math.floor(pMaxX);
  const minZ = Math.floor(pMinZ);
  const maxZ = Math.floor(pMaxZ);
  const minY = Math.max(0, Math.floor(y - 0.15) - 1);
  const maxY = Math.floor(y);

  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (getVoxelYBoundsForBox(world, bx, by, bz, pMinX, pMaxX, pMinZ, pMaxZ)) {
          if (_hitMaxY >= y - 0.18 && _hitMaxY <= y + 0.08) {
            return true;
          }
        }
      }
    }
  }
  return false;
}

function isPlayerInsideBlock(
  world: VoxelWorld,
  x: number,
  y: number,
  z: number,
  targetId: BlockId,
  margin = 0,
): boolean {
  const minX = Math.floor(x - PLAYER_HALF_WIDTH - margin);
  const maxX = Math.floor(x + PLAYER_HALF_WIDTH + margin);
  const minY = Math.max(0, Math.floor(y + 0.05));
  const maxY = Math.min(CHUNK_HEIGHT - 1, Math.floor(y + PLAYER_HEIGHT - 0.15));
  const minZ = Math.floor(z - PLAYER_HALF_WIDTH - margin);
  const maxZ = Math.floor(z + PLAYER_HALF_WIDTH + margin);
  for (let bx = minX; bx <= maxX; bx++) {
    for (let by = minY; by <= maxY; by++) {
      for (let bz = minZ; bz <= maxZ; bz++) {
        if (world.getBlockInt(bx, by, bz) === targetId) return true;
      }
    }
  }
  return false;
}

export function blockIntersectsPlayer(
  bx: number,
  by: number,
  bz: number,
  player: Pick<PlayerState, 'x' | 'y' | 'z'>,
): boolean {
  const pMinX = player.x - PLAYER_HALF_WIDTH;
  const pMaxX = player.x + PLAYER_HALF_WIDTH;
  const pMinY = player.y;
  const pMaxY = player.y + PLAYER_HEIGHT;
  const pMinZ = player.z - PLAYER_HALF_WIDTH;
  const pMaxZ = player.z + PLAYER_HALF_WIDTH;

  return (
    bx + 1 > pMinX &&
    bx < pMaxX &&
    by + 1 > pMinY &&
    by < pMaxY &&
    bz + 1 > pMinZ &&
    bz < pMaxZ
  );
}

/** Applies damage in Survival mode and sets red hurt flash / death flag */
export function applyPlayerDamage(state: PlayerState, amount: number, gameMode: GameMode): number {
  if (gameMode === 'creative' || state.dead || amount <= 0) return 0;
  const dmg = Math.max(1, Math.round(amount));
  state.health = Math.max(0, state.health - dmg);
  state.hurtFlash = 1.0;
  if (state.health <= 0) {
    state.dead = true;
    state.sprinting = false;
  }
  return dmg;
}

/** Converts yaw radians to Minecraft cardinal direction readout for F3 Debug */
export function getCardinalFacing(yaw: number): string {
  const fx = -Math.sin(yaw);
  const fz = -Math.cos(yaw);
  if (Math.abs(fx) > Math.abs(fz)) {
    return fx > 0 ? 'East (+X)' : 'West (-X)';
  }
  return fz > 0 ? 'South (+Z)' : 'North (-Z)';
}

/**
 * Pure frame-rate independent Minecraft-authentic player physics.
 * Pass a pre-allocated `outEvents` object from the render loop for zero per-frame GC.
 */
export function stepPlayerPhysics(
  state: PlayerState,
  input: PlayerInput,
  world: VoxelWorld,
  rawDt: number,
  gameMode: GameMode = 'survival',
  outEvents?: PhysicsStepEvents,
): PhysicsStepEvents {
  const dt = Math.min(Math.max(rawDt, 0), 0.05);
  const events = outEvents ?? createPhysicsEvents();
  events.jumped = false;
  events.landed = false;
  events.footstep = false;
  events.enteredWater = false;
  events.damageTaken = 0;
  events.died = false;
  events.movedDist = 0;
  events.sprintedDist = 0;
  events.sprintCancelled = false;

  if (dt <= 0 || state.dead) return events;

  if (state.hurtFlash > 0) {
    state.hurtFlash = Math.max(0, state.hurtFlash - dt * 2.8);
  }

  const wasInWater = state.inWater;
  const wasOnGround = state.onGround;
  state.inWater =
    world.isLiquid(state.x, state.y + 0.35, state.z) ||
    world.isLiquid(state.x, state.y + 1.15, state.z);
  state.onLadder = !state.flying && isPlayerInsideBlock(world, state.x, state.y, state.z, BlockId.Ladder, 0.02);
  const inCobweb = !state.flying && isPlayerInsideBlock(world, state.x, state.y, state.z, BlockId.Cobweb, 0);

  if (!wasInWater && state.inWater) {
    events.enteredWater = true;
    state.fallStartY = null;
  }
  if (state.onLadder || inCobweb) {
    state.fallStartY = null;
  }

  const forwardX = -Math.sin(state.yaw);
  const forwardZ = -Math.cos(state.yaw);
  const rightX = Math.cos(state.yaw);
  const rightZ = -Math.sin(state.yaw);

  let moveX = 0;
  let moveZ = 0;
  if (input.forward) {
    moveX += forwardX;
    moveZ += forwardZ;
  }
  if (input.backward) {
    moveX -= forwardX;
    moveZ -= forwardZ;
  }
  if (input.right) {
    moveX += rightX;
    moveZ += rightZ;
  }
  if (input.left) {
    moveX -= rightX;
    moveZ -= rightZ;
  }

  const moveLen = Math.hypot(moveX, moveZ);
  if (moveLen > 0) {
    moveX /= moveLen;
    moveZ /= moveLen;
  }

  const wasSprinting = state.sprinting;
  state.sneaking = input.sneakHeld && !state.flying;
  const canSprint =
    input.forward &&
    !state.sneaking &&
    !state.inWater &&
    !state.onLadder &&
    !inCobweb &&
    (gameMode === 'creative' || state.hunger > 6);
  state.sprinting = input.sprintHeld && canSprint;
  if (wasSprinting && !state.sprinting) {
    events.sprintCancelled = true;
  }

  const targetEye = state.sneaking ? PLAYER_EYE_SNEAKING : PLAYER_EYE_STANDING;
  state.eyeHeight += (targetEye - state.eyeHeight) * (1 - Math.exp(-16 * dt));

  const underBlockId = world.getBlockInt(
    Math.floor(state.x),
    Math.floor(state.y - 0.08),
    Math.floor(state.z),
  );
  const onIce = state.onGround && !state.flying && underBlockId === BlockId.Ice;
  const onSoulSand = state.onGround && !state.flying && underBlockId === BlockId.SoulSand;

  const walkSpeed = 4.6;
  let baseSpeed = state.flying
    ? state.sprinting
      ? 14.0
      : 9.8
    : state.inWater
      ? 3.2
      : state.sneaking
        ? walkSpeed * 0.36
        : state.sprinting
          ? walkSpeed * 1.3
          : walkSpeed;

  // Authentic Minecraft Sprint-Jump forward momentum (~1.25x ground sprint speed)
  if (!state.flying && !state.onGround && state.sprinting && !state.inWater && !state.onLadder && !inCobweb) {
    baseSpeed *= 1.25;
  }
  if (onSoulSand) {
    baseSpeed *= 0.42;
  }
  if (inCobweb) {
    baseSpeed *= 0.28;
  }

  const targetVx = moveX * baseSpeed;
  const targetVz = moveZ * baseSpeed;
  const accel = state.flying ? 12 : onIce ? 2.6 : state.onGround ? 19 : 7.5;
  const blend = 1 - Math.exp(-accel * dt);
  state.vx += (targetVx - state.vx) * blend;
  state.vz += (targetVz - state.vz) * blend;

  if (Math.abs(state.vx) < 0.005) state.vx = 0;
  if (Math.abs(state.vz) < 0.005) state.vz = 0;

  if (state.flying) {
    let targetVy = 0;
    if (input.jumpHeld) targetVy += baseSpeed * 0.72;
    if (input.sneakHeld) targetVy -= baseSpeed * 0.72;
    state.vy += (targetVy - state.vy) * (1 - Math.exp(-12 * dt));
    state.onGround = false;
    state.fallStartY = null;
  } else {
    if (state.onGround) {
      state.coyoteTimer = 0.1;
    } else {
      state.coyoteTimer = Math.max(0, state.coyoteTimer - dt);
    }

    if (input.jumpJustPressed) {
      state.jumpBufferTimer = 0.12;
    } else {
      state.jumpBufferTimer = Math.max(0, state.jumpBufferTimer - dt);
    }

    if (state.onLadder) {
      state.fallStartY = null;
      if (input.sneakHeld) {
        state.vy = 0;
      } else if (input.forward || input.jumpHeld) {
        state.vy = 3.6;
      } else if (input.backward) {
        state.vy = -3.4;
      } else {
        state.vy = -1.1;
      }
    } else if (state.inWater) {
      state.vy -= 8.5 * dt;
      if (input.jumpHeld) {
        state.vy = Math.min(4.4, state.vy + 24 * dt);
      }
      state.vy *= 1 - Math.min(0.9, 3.2 * dt);
      state.fallStartY = null;
    } else if (inCobweb) {
      state.vy = Math.max(-0.85, state.vy - 6.0 * dt);
      if (input.jumpHeld && state.onGround) {
        state.vy = 2.0;
        state.onGround = false;
      }
      state.fallStartY = null;
    } else {
      // Authentic Minecraft vertical arc: initial vy=8.4 (~0.42 b/tick), gravity=28.0, terminal=-32.0
      state.vy = Math.max(-32, state.vy - 28.0 * dt);

      if ((state.jumpBufferTimer > 0 || input.jumpHeld) && state.coyoteTimer > 0) {
        state.vy = 8.4;
        state.onGround = false;
        state.coyoteTimer = 0;
        state.jumpBufferTimer = 0;
        events.jumped = true;
        if (gameMode === 'survival' && state.sprinting) {
          state.exhaustion += 0.35;
        }
      } else if (
        input.autoJump &&
        input.forward &&
        !state.sneaking &&
        state.onGround &&
        moveLen > 0
      ) {
        const probeX = state.x + moveX * 0.24;
        const probeZ = state.z + moveZ * 0.24;
        if (
          collidesWithWorld(world, probeX, state.y + AUTO_STEP_HEIGHT, probeZ) &&
          !collidesWithWorld(world, probeX, state.y + 1.05, probeZ) &&
          !collidesWithWorld(world, state.x, state.y + 1.05, state.z)
        ) {
          state.vy = 8.4;
          state.onGround = false;
          state.coyoteTimer = 0;
          state.jumpBufferTimer = 0;
          events.jumped = true;
          if (gameMode === 'survival' && state.sprinting) {
            state.exhaustion += 0.35;
          }
        }
      }
    }
  }

  if (!state.onGround && !state.flying && !state.inWater && !state.onLadder && !inCobweb) {
    if (state.fallStartY === null || state.y > state.fallStartY) {
      state.fallStartY = state.y;
    }
  }

  // Safety net: if player is somehow embedded in a closed door at current position, resolve horizontally ONLY (never push Y)
  if (collidesWithWorld(world, state.x, state.y, state.z)) {
    const pMinX = Math.floor(state.x - PLAYER_HALF_WIDTH);
    const pMaxX = Math.floor(state.x + PLAYER_HALF_WIDTH);
    const pMinZ = Math.floor(state.z - PLAYER_HALF_WIDTH);
    const pMaxZ = Math.floor(state.z + PLAYER_HALF_WIDTH);
    const pBaseY = Math.floor(state.y);
    outerDoorCheck: for (let bx = pMinX; bx <= pMaxX; bx++) {
      for (let bz = pMinZ; bz <= pMaxZ; bz++) {
        const id = world.getBlockInt(bx, pBaseY, bz);
        if (id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) {
          if (resolveDoorPlayerOverlap(world, bx, pBaseY, bz, state)) {
            break outerDoorCheck;
          }
        }
      }
    }
  }

  const prevX = state.x;
  const prevY = state.y;
  const prevZ = state.z;

  // Axis-separated collision with Shift-Sneak cliff edge protection & smooth Stairs/Slab auto-step-up
  let blockedHoriz = false;
  const nextX = state.x + state.vx * dt;
  const blockSneakEdgeX =
    state.sneaking &&
    state.onGround &&
    !hasSolidSupportBelow(world, nextX, state.y, state.z);
  if (!blockSneakEdgeX && !collidesWithWorld(world, nextX, state.y, state.z)) {
    state.x = nextX;
  } else if (
    !blockSneakEdgeX &&
    state.onGround &&
    !state.flying &&
    !collidesWithWorld(world, nextX, state.y + AUTO_STEP_HEIGHT, state.z)
  ) {
    // Smoothly step up half-height slabs and 2-step stairs without pressing Jump
    const stepTopY = findLandingSurfaceY(world, nextX, state.y + 0.02, state.z, state.y + AUTO_STEP_HEIGHT + 0.02);
    if (
      stepTopY !== null &&
      stepTopY - state.y <= AUTO_STEP_HEIGHT &&
      !collidesWithWorld(world, nextX, stepTopY + 0.0005, state.z)
    ) {
      state.x = nextX;
      state.y = stepTopY + 0.0005;
    } else {
      state.vx = 0;
      blockedHoriz = true;
    }
  } else {
    state.vx = 0;
    blockedHoriz = true;
  }

  const nextZ = state.z + state.vz * dt;
  const blockSneakEdgeZ =
    state.sneaking &&
    state.onGround &&
    !hasSolidSupportBelow(world, state.x, state.y, nextZ);
  if (!blockSneakEdgeZ && !collidesWithWorld(world, state.x, state.y, nextZ)) {
    state.z = nextZ;
  } else if (
    !blockSneakEdgeZ &&
    state.onGround &&
    !state.flying &&
    !collidesWithWorld(world, state.x, state.y + AUTO_STEP_HEIGHT, nextZ)
  ) {
    const stepTopY = findLandingSurfaceY(world, state.x, state.y + 0.02, nextZ, state.y + AUTO_STEP_HEIGHT + 0.02);
    if (
      stepTopY !== null &&
      stepTopY - state.y <= AUTO_STEP_HEIGHT &&
      !collidesWithWorld(world, state.x, stepTopY + 0.0005, nextZ)
    ) {
      state.z = nextZ;
      state.y = stepTopY + 0.0005;
    } else {
      state.vz = 0;
      blockedHoriz = true;
    }
  } else {
    state.vz = 0;
    blockedHoriz = true;
  }

  // Cancel sprint ONLY if forward horizontal velocity is genuinely halted by a solid obstacle
  // (explicitly preserves sprint momentum when crossing 1-block obstacles via Auto-Jump)
  if (state.sprinting && blockedHoriz && input.forward && !events.jumped) {
    const forwardSpeed = ((state.x - prevX) * forwardX + (state.z - prevZ) * forwardZ) / dt;
    const ascendingAutoJump = input.autoJump && state.vy > 1.5;
    if (forwardSpeed < 0.75 && !ascendingAutoJump) {
      state.sprinting = false;
      events.sprintCancelled = true;
    }
  }

  const nextY = state.y + state.vy * dt;
  if (!collidesWithWorld(world, state.x, nextY, state.z)) {
    state.y = nextY;
    state.onGround = false;
  } else {
    if (state.vy < 0) {
      // Strictly cap landing surface at prevY + 0.08 so downward gravity can NEVER launch/teleport the player upward onto a roof
      const landingY = findLandingSurfaceY(world, state.x, nextY, state.z, Math.max(prevY, state.y) + 0.08);
      if (landingY !== null) {
        state.y = landingY + 0.0005;
      }
      if (!wasOnGround && state.vy < -3.5) {
        events.landed = true;
      }
      if (gameMode === 'survival' && state.fallStartY !== null) {
        const drop = state.fallStartY - state.y;
        if (drop > 3.5) {
          const dmg = applyPlayerDamage(state, Math.floor(drop - 2.5), gameMode);
          events.damageTaken += dmg;
          if (state.dead) events.died = true;
        }
      }
      state.fallStartY = null;
      state.onGround = true;
    } else if (state.vy > 0) {
      const undersideY = findCeilingUndersideY(world, state.x, nextY, state.z, prevY);
      const ceilingY =
        undersideY !== null
          ? undersideY - PLAYER_HEIGHT - 0.001
          : Math.floor(nextY + PLAYER_HEIGHT) - PLAYER_HEIGHT - 0.001;
      if (ceilingY >= prevY - 0.25) {
        state.y = ceilingY;
      }
    }
    state.vy = 0;
  }

  if (state.y < 1.1) {
    state.y = world.findSurfaceY(state.x, state.z) + 0.5;
    state.vy = 0;
  } else if (state.y > CHUNK_HEIGHT + 24) {
    state.y = CHUNK_HEIGHT + 24;
    state.vy = 0;
  }

  const horizMoved = Math.hypot(state.x - prevX, state.z - prevZ);
  events.movedDist = horizMoved;

  if (state.onGround && !state.flying && horizMoved > 0.001) {
    state.walkDistance += horizMoved;
    if (state.sprinting) {
      state.sprintDistance += horizMoved;
      events.sprintedDist = horizMoved;
      if (gameMode === 'survival') {
        state.exhaustion += horizMoved * 0.14;
      }
    }

    state.stepAccumulator += horizMoved;
    const stepStride = state.sneaking ? 2.4 : state.sprinting ? 1.55 : 1.85;
    if (state.stepAccumulator >= stepStride) {
      state.stepAccumulator -= stepStride;
      if (!state.sneaking) {
        events.footstep = true;
      }
    }
  }

  if (gameMode === 'survival' && !state.dead) {
    while (state.exhaustion >= 1.0) {
      state.exhaustion -= 1.0;
      if (state.hunger > 0) {
        state.hunger = Math.max(0, state.hunger - 1);
      }
    }

    if (state.hunger >= 18 && state.health < MAX_HEALTH) {
      state.regenTimer += dt;
      if (state.regenTimer >= 3.2) {
        state.regenTimer = 0;
        state.health = Math.min(MAX_HEALTH, state.health + 1);
        state.exhaustion += 0.4;
      }
    } else {
      state.regenTimer = 0;
    }
  }

  return events;
}
