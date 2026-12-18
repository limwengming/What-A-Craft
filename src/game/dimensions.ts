import { BlockId } from './blocks';

export type DimensionId = 'overworld' | 'nether' | 'end';

export interface PortalVoxelAccess {
  getBlock(x: number, y: number, z: number): BlockId;
  getBlockState(x: number, y: number, z: number): number;
  setBlock(x: number, y: number, z: number, id: BlockId, state?: number): boolean;
}

export interface DetectedPortalFrame {
  axis: 'x' | 'z';
  /** Origin of the interior bottom-left corner */
  originX: number;
  originY: number;
  originZ: number;
  width: number;
  height: number;
  interiorBlocks: Array<{ x: number; y: number; z: number }>;
}

export const NETHER_PORTAL_WARP_SECONDS = 3.0;
export const END_ISLAND_RADIUS = 36;
export const END_ISLAND_SURFACE_Y = 26;
export const END_DRAGON_MAX_HP = 200;
export const END_PILLAR_COUNT = 8;
export const END_PILLAR_RING_RADIUS = 19;
export const END_CRYSTAL_HEAL_RANGE = 38;
export const END_CRYSTAL_HEAL_PER_SEC = 2.5;
export const END_CRYSTAL_BONUS_DRAGON_DAMAGE = 10;
/** ~12,000 XP awards ~68 levels from Level 0 (vanilla Ender Dragon first-kill reward) */
export const DRAGON_DEATH_XP_TOTAL = 12000;

export interface EndPillarSpec {
  index: number;
  px: number;
  pz: number;
  topY: number;
  crystalX: number;
  crystalY: number;
  crystalZ: number;
}

let cachedPillarSpecs: EndPillarSpec[] | null = null;

/** Deterministic coordinates for the 8 Obsidian Pillars and their floating End Crystals */
export function getEndPillarSpecs(): readonly EndPillarSpec[] {
  if (cachedPillarSpecs) return cachedPillarSpecs;
  const specs: EndPillarSpec[] = [];
  for (let i = 0; i < END_PILLAR_COUNT; i++) {
    const ang = (i / END_PILLAR_COUNT) * Math.PI * 2;
    const px = Math.round(Math.cos(ang) * END_PILLAR_RING_RADIUS);
    const pz = Math.round(Math.sin(ang) * END_PILLAR_RING_RADIUS);
    const topY = END_ISLAND_SURFACE_Y + 11 + ((i * 3) % 9);
    specs.push({
      index: i,
      px,
      pz,
      topY,
      crystalX: px + 0.5,
      crystalY: topY + 2.25,
      crystalZ: pz + 0.5,
    });
  }
  cachedPillarSpecs = specs;
  return specs;
}

export interface EndCrystalState {
  index: number;
  x: number;
  y: number;
  z: number;
  alive: boolean;
  spinPhase: number;
}

export function createInitialEndCrystals(destroyedIndices?: Iterable<number>): EndCrystalState[] {
  const destroyed = new Set<number>(destroyedIndices ?? []);
  return getEndPillarSpecs().map((spec) => ({
    index: spec.index,
    x: spec.crystalX,
    y: spec.crystalY,
    z: spec.crystalZ,
    alive: !destroyed.has(spec.index),
    spinPhase: spec.index * 0.9,
  }));
}

export function findHealingCrystalForDragon(
  crystals: ReadonlyArray<EndCrystalState>,
  dragon: { x: number; y: number; z: number; alive: boolean; phase: EnderDragonPhase },
  maxRange = END_CRYSTAL_HEAL_RANGE,
): EndCrystalState | null {
  if (!dragon.alive || dragon.phase === 'dying' || dragon.phase === 'defeated') return null;
  let best: EndCrystalState | null = null;
  let bestDistSq = maxRange * maxRange;
  for (let i = 0; i < crystals.length; i++) {
    const c = crystals[i];
    if (!c.alive) continue;
    const dx = c.x - dragon.x;
    const dy = c.y - dragon.y;
    const dz = c.z - dragon.z;
    const dSq = dx * dx + dy * dy + dz * dz;
    if (dSq <= bestDistSq) {
      bestDistSq = dSq;
      best = c;
    }
  }
  return best;
}

export interface CrystalDestroyResult {
  destroyed: boolean;
  index: number;
  x: number;
  y: number;
  z: number;
  wasHealingDragon: boolean;
  bonusDragonDamage: number;
  dragonKilledNow: boolean;
}

/**
 * Destroys an End Crystal in a single hit. If the crystal was actively tethering a healing beam
 * to the Ender Dragon, inflicts 10 bonus damage directly to the Dragon.
 */
export function destroyEndCrystal(
  crystals: EndCrystalState[],
  index: number,
  dragon?: EnderDragonState | null,
): CrystalDestroyResult {
  const crystal = crystals.find((c) => c.index === index);
  if (!crystal || !crystal.alive) {
    return {
      destroyed: false,
      index,
      x: 0,
      y: 0,
      z: 0,
      wasHealingDragon: false,
      bonusDragonDamage: 0,
      dragonKilledNow: false,
    };
  }
  crystal.alive = false;
  let wasHealingDragon = false;
  let bonusDragonDamage = 0;
  let dragonKilledNow = false;
  if (dragon && dragon.alive && dragon.phase !== 'dying' && dragon.phase !== 'defeated') {
    const dist = Math.hypot(crystal.x - dragon.x, crystal.y - dragon.y, crystal.z - dragon.z);
    if (dragon.healingCrystalIndex === index || dist <= END_CRYSTAL_HEAL_RANGE) {
      wasHealingDragon = true;
      bonusDragonDamage = END_CRYSTAL_BONUS_DRAGON_DAMAGE;
      const res = damageEnderDragon(dragon, bonusDragonDamage);
      dragonKilledNow = res.killedNow;
      if (dragon.healingCrystalIndex === index) {
        dragon.healingCrystalIndex = -1;
      }
    }
  }
  return {
    destroyed: true,
    index: crystal.index,
    x: crystal.x,
    y: crystal.y,
    z: crystal.z,
    wasHealingDragon,
    bonusDragonDamage,
    dragonKilledNow,
  };
}

export interface DragonBreathCloud {
  id: number;
  x: number;
  y: number;
  z: number;
  radius: number;
  life: number;
  maxLife: number;
  damageTick: number;
}

let nextBreathCloudId = 1;

export function createDragonBreathCloud(x: number, y: number, z: number, radius = 3.2, maxLife = 6.5): DragonBreathCloud {
  return {
    id: nextBreathCloudId++,
    x,
    y,
    z,
    radius,
    life: maxLife,
    maxLife,
    damageTick: 0.15,
  };
}

/**
 * Steps active purple Dragon Breath clouds on the End arena floor and returns magic damage
 * if the player is standing inside any lingering cloud.
 */
export function stepDragonBreathClouds(
  clouds: DragonBreathCloud[],
  dt: number,
  playerPos: { x: number; y: number; z: number } | null,
  difficultyDamageMult = 1.0,
): { playerDamage: number; activeCount: number } {
  const stepDt = Math.min(dt, 0.1);
  let playerDamage = 0;
  for (let i = clouds.length - 1; i >= 0; i--) {
    const c = clouds[i];
    c.life -= stepDt;
    if (c.life <= 0) {
      clouds.splice(i, 1);
      continue;
    }
    c.damageTick -= stepDt;
    if (playerPos && c.damageTick <= 0) {
      const horiz = Math.hypot(playerPos.x - c.x, playerPos.z - c.z);
      const vert = Math.abs(playerPos.y - c.y);
      if (horiz <= c.radius && vert <= 2.6) {
        c.damageTick = 0.55;
        playerDamage += Math.max(0, Math.round(3 * difficultyDamageMult));
      }
    }
  }
  return { playerDamage, activeCount: clouds.length };
}

/**
 * Computes smooth upward & forward guidance velocity for a thrown Eye of Ender toward
 * the nearest End Portal Frame / Stronghold target coordinates.
 */
export function computeEyeOfEnderVelocity(
  fromX: number,
  fromY: number,
  fromZ: number,
  targetX: number,
  targetZ: number,
  speed = 8.4,
): { vx: number; vy: number; vz: number } {
  const dx = targetX - fromX;
  const dz = targetZ - fromZ;
  const horiz = Math.hypot(dx, dz);
  if (horiz < 1.5) {
    // Directly over the portal — hover gently downward to mark the exact spot
    return { vx: 0, vy: -1.4, vz: 0 };
  }
  return {
    vx: (dx / horiz) * speed,
    vy: 3.6,
    vz: (dz / horiz) * speed,
  };
}

export function getDimensionLabel(dim: DimensionId): string {
  if (dim === 'nether') return 'The Nether';
  if (dim === 'end') return 'The End';
  return 'Overworld';
}

export function normalizeDimension(raw: unknown): DimensionId {
  if (raw === 'nether' || raw === 'end' || raw === 'overworld') return raw;
  return 'overworld';
}

/**
 * Checks whether an empty coordinate `(ix, iy, iz)` lies inside a valid closed vertical Obsidian frame
 * (vanilla 4x5 outer = 2x3 interior, up to 6x6 interior) along either the X or Z axis.
 */
export function detectObsidianPortalFrame(
  world: PortalVoxelAccess,
  ix: number,
  iy: number,
  iz: number,
): DetectedPortalFrame | null {
  const startBlock = world.getBlock(ix, iy, iz);
  if (startBlock !== BlockId.Air && startBlock !== BlockId.NetherPortal) return null;

  const tryAxis = (axis: 'x' | 'z'): DetectedPortalFrame | null => {
    const dx = axis === 'x' ? 1 : 0;
    const dz = axis === 'z' ? 1 : 0;

    // Descend to bottom-most interior air block above Obsidian floor
    let baseY = iy;
    let steps = 0;
    while (steps < 8) {
      const below = world.getBlock(ix, baseY - 1, iz);
      if (below === BlockId.Obsidian) break;
      if (below !== BlockId.Air && below !== BlockId.NetherPortal) return null;
      baseY--;
      steps++;
    }
    if (world.getBlock(ix, baseY - 1, iz) !== BlockId.Obsidian) return null;

    // Walk negative along axis until hitting Obsidian side pillar
    let minOffset = 0;
    while (minOffset > -7) {
      const b = world.getBlock(ix + (minOffset - 1) * dx, baseY, iz + (minOffset - 1) * dz);
      if (b === BlockId.Obsidian) break;
      if (b !== BlockId.Air && b !== BlockId.NetherPortal) return null;
      minOffset--;
    }
    if (world.getBlock(ix + (minOffset - 1) * dx, baseY, iz + (minOffset - 1) * dz) !== BlockId.Obsidian) {
      return null;
    }

    // Measure interior width
    let width = 0;
    while (width < 7) {
      const b = world.getBlock(ix + (minOffset + width) * dx, baseY, iz + (minOffset + width) * dz);
      if (b === BlockId.Obsidian) break;
      if (b !== BlockId.Air && b !== BlockId.NetherPortal) return null;
      width++;
    }
    if (width < 2 || width > 6) return null;

    // Measure interior height
    const originX = ix + minOffset * dx;
    const originZ = iz + minOffset * dz;
    let height = 0;
    while (height < 7) {
      const b = world.getBlock(originX, baseY + height, originZ);
      if (b === BlockId.Obsidian) break;
      if (b !== BlockId.Air && b !== BlockId.NetherPortal) return null;
      height++;
    }
    if (height < 3 || height > 6) return null;

    // Verify full bottom & top Obsidian borders
    for (let u = 0; u < width; u++) {
      if (world.getBlock(originX + u * dx, baseY - 1, originZ + u * dz) !== BlockId.Obsidian) {
        return null;
      }
      if (world.getBlock(originX + u * dx, baseY + height, originZ + u * dz) !== BlockId.Obsidian) {
        return null;
      }
    }

    // Verify left & right vertical Obsidian pillars and clear interior
    const interiorBlocks: Array<{ x: number; y: number; z: number }> = [];
    for (let v = 0; v < height; v++) {
      if (world.getBlock(originX - dx, baseY + v, originZ - dz) !== BlockId.Obsidian) {
        return null;
      }
      if (world.getBlock(originX + width * dx, baseY + v, originZ + width * dz) !== BlockId.Obsidian) {
        return null;
      }
      for (let u = 0; u < width; u++) {
        const bx = originX + u * dx;
        const by = baseY + v;
        const bz = originZ + u * dz;
        const cell = world.getBlock(bx, by, bz);
        if (cell !== BlockId.Air && cell !== BlockId.NetherPortal) {
          return null;
        }
        interiorBlocks.push({ x: bx, y: by, z: bz });
      }
    }

    return {
      axis,
      originX,
      originY: baseY,
      originZ,
      width,
      height,
      interiorBlocks,
    };
  };

  return tryAxis('x') ?? tryAxis('z');
}

/**
 * Attempts to ignite a Nether Portal around `(x, y, z)` (checking both `(x,y,z)` and its 6 neighbors).
 * State `0` = portal along X axis, state `1` = portal along Z axis.
 */
export function tryIgniteNetherPortal(
  world: PortalVoxelAccess,
  x: number,
  y: number,
  z: number,
): DetectedPortalFrame | null {
  const candidates: Array<[number, number, number]> = [
    [x, y, z],
    [x, y + 1, z],
    [x + 1, y, z],
    [x - 1, y, z],
    [x, y, z + 1],
    [x, y, z - 1],
  ];

  for (const [cx, cy, cz] of candidates) {
    const frame = detectObsidianPortalFrame(world, cx, cy, cz);
    if (frame) {
      const state = frame.axis === 'z' ? 1 : 0;
      for (const cell of frame.interiorBlocks) {
        world.setBlock(cell.x, cell.y, cell.z, BlockId.NetherPortal, state);
      }
      return frame;
    }
  }
  return null;
}

/**
 * Builds a guaranteed-safe 4x5 Obsidian Nether Portal with a Netherrack/Obsidian landing platform
 * at `(cx, floorY, cz)` so the bidirectional return loop ALWAYS has an active, unobstructed portal.
 * Returns the safe player standing position directly in front of the portal.
 */
export function buildSafeReturnNetherPortal(
  world: PortalVoxelAccess,
  cx: number,
  floorY: number,
  cz: number,
  platformBlock: BlockId = BlockId.Netherrack,
): { spawnX: number; spawnY: number; spawnZ: number; portalCenter: { x: number; y: number; z: number } } {
  const px = Math.floor(cx);
  const py = Math.max(8, Math.min(44, Math.floor(floorY)));
  const pz = Math.floor(cz);

  // Build a sturdy 5x5 landing floor and carve a 5x5x5 headroom chamber so lava/ceiling never traps the player
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      world.setBlock(px + dx, py - 1, pz + dz, platformBlock, 0);
      for (let dy = 0; dy <= 4; dy++) {
        world.setBlock(px + dx, py + dy, pz + dz, BlockId.Air, 0);
      }
    }
  }

  // Construct classic 4x5 vertical Obsidian frame centered at (px, py, pz) along X axis
  // Frame spans x in [px - 1, px + 2], y in [py - 1, py + 3], interior x in [px, px + 1], y in [py, py + 2]
  for (let x = px - 1; x <= px + 2; x++) {
    world.setBlock(x, py - 1, pz, BlockId.Obsidian, 0);
    world.setBlock(x, py + 3, pz, BlockId.Obsidian, 0);
  }
  for (let y = py; y <= py + 2; y++) {
    world.setBlock(px - 1, y, pz, BlockId.Obsidian, 0);
    world.setBlock(px + 2, y, pz, BlockId.Obsidian, 0);
    // Fill interior with purple shimmering NetherPortal blocks
    world.setBlock(px, y, pz, BlockId.NetherPortal, 0);
    world.setBlock(px + 1, y, pz, BlockId.NetherPortal, 0);
  }

  return {
    spawnX: px + 0.5,
    spawnY: py + 0.05,
    spawnZ: pz + 1.65,
    portalCenter: { x: px + 0.5, y: py, z: pz },
  };
}

/**
 * Activates an End Portal Frame when right-clicked with an Eye of Ender (`state = 1`).
 * Checks if a 3x3 ring of 12 End Portal Frames (or compact 1x1/3x3 filled cluster) is complete
 * and fills the inner horizontal portal blocks with `BlockId.EndPortal`.
 * Also supports activating a compact 4-frame ring (around 1x1 center) or standard 12-frame ring (around 3x3 center)
 * so both vanilla 12-frame strongholds and fast survival rings work seamlessly!
 */
export function tryInsertEyeAndActivateEndPortal(
  world: PortalVoxelAccess,
  fx: number,
  fy: number,
  fz: number,
): { inserted: boolean; portalActivated: boolean; portalBlocks: Array<{ x: number; y: number; z: number }> } {
  if (world.getBlock(fx, fy, fz) !== BlockId.EndPortalFrame) {
    return { inserted: false, portalActivated: false, portalBlocks: [] };
  }
  const curState = world.getBlockState(fx, fy, fz);
  let inserted = false;
  if (curState === 0) {
    world.setBlock(fx, fy, fz, BlockId.EndPortalFrame, 1);
    inserted = true;
  }

  const isFilledFrame = (x: number, y: number, z: number): boolean =>
    world.getBlock(x, y, z) === BlockId.EndPortalFrame && world.getBlockState(x, y, z) >= 1;

  // 1) Check classic 3x3 interior ringed by 12 filled EndPortalFrames
  for (let cx = fx - 2; cx <= fx + 2; cx++) {
    for (let cz = fz - 2; cz <= fz + 2; cz++) {
      let ringOk = true;
      for (let d = -1; d <= 1 && ringOk; d++) {
        if (!isFilledFrame(cx + d, fy, cz - 2)) ringOk = false;
        if (!isFilledFrame(cx + d, fy, cz + 2)) ringOk = false;
        if (!isFilledFrame(cx - 2, fy, cz + d)) ringOk = false;
        if (!isFilledFrame(cx + 2, fy, cz + d)) ringOk = false;
      }
      if (ringOk) {
        const portalBlocks: Array<{ x: number; y: number; z: number }> = [];
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            world.setBlock(cx + dx, fy, cz + dz, BlockId.EndPortal, 0);
            portalBlocks.push({ x: cx + dx, y: fy, z: cz + dz });
          }
        }
        return { inserted, portalActivated: true, portalBlocks };
      }
    }
  }

  // 2) Also check compact 4-frame cross around a 1x1 center (N, S, E, W all filled frames)
  const neighbors: Array<[number, number]> = [
    [fx + 1, fz],
    [fx - 1, fz],
    [fx, fz + 1],
    [fx, fz - 1],
  ];
  for (const [cx, cz] of neighbors) {
    if (
      isFilledFrame(cx + 1, fy, cz) &&
      isFilledFrame(cx - 1, fy, cz) &&
      isFilledFrame(cx, fy, cz + 1) &&
      isFilledFrame(cx, fy, cz - 1)
    ) {
      world.setBlock(cx, fy, cz, BlockId.EndPortal, 0);
      return { inserted, portalActivated: true, portalBlocks: [{ x: cx, y: fy, z: cz }] };
    }
  }

  return { inserted, portalActivated: false, portalBlocks: [] };
}

/**
 * Spawns the classic End Exit Bedrock Fountain Portal with active `EndPortal` blocks
 * and the legendary `DragonEgg` perched atop the central pillar at `(0, END_ISLAND_SURFACE_Y, 0)`.
 */
export function buildEndExitFountain(
  world: PortalVoxelAccess,
  cx = 0,
  surfaceY = END_ISLAND_SURFACE_Y,
  cz = 0,
): { eggPos: { x: number; y: number; z: number }; portalCenter: { x: number; y: number; z: number } } {
  // Rim of Bedrock radius ~2.5 around (cx, surfaceY, cz)
  for (let dx = -2; dx <= 2; dx++) {
    for (let dz = -2; dz <= 2; dz++) {
      const distSq = dx * dx + dz * dz;
      // Clear headroom above fountain
      for (let dy = 1; dy <= 6; dy++) {
        world.setBlock(cx + dx, surfaceY + dy, cz + dz, BlockId.Air, 0);
      }
      if (distSq === 0) {
        // Central bedrock pedestal
        world.setBlock(cx, surfaceY, cz, BlockId.Bedrock, 0);
        world.setBlock(cx, surfaceY + 1, cz, BlockId.Bedrock, 0);
        world.setBlock(cx, surfaceY + 2, cz, BlockId.Bedrock, 0);
        world.setBlock(cx, surfaceY + 3, cz, BlockId.Bedrock, 0);
        world.setBlock(cx, surfaceY + 4, cz, BlockId.DragonEgg, 0);
      } else if (distSq <= 2) {
        // Inner starry End Portal floor
        world.setBlock(cx + dx, surfaceY - 1, cz + dz, BlockId.Bedrock, 0);
        world.setBlock(cx + dx, surfaceY, cz + dz, BlockId.EndPortal, 0);
      } else if (distSq <= 5) {
        // Outer Bedrock rim
        world.setBlock(cx + dx, surfaceY, cz + dz, BlockId.Bedrock, 0);
      }
    }
  }

  // Torches around the central spire for authentic End exit monument look
  world.setBlock(cx + 1, surfaceY + 3, cz, BlockId.Torch, 0);
  world.setBlock(cx - 1, surfaceY + 3, cz, BlockId.Torch, 0);
  world.setBlock(cx, surfaceY + 3, cz + 1, BlockId.Torch, 0);
  world.setBlock(cx, surfaceY + 3, cz - 1, BlockId.Torch, 0);

  return {
    eggPos: { x: cx, y: surfaceY + 4, z: cz },
    portalCenter: { x: cx, y: surfaceY, z: cz },
  };
}

// ============================================================================
// Pure Ender Dragon Boss State Machine (Unit-Testable & MP-Synchronizable)
// ============================================================================

export type EnderDragonPhase = 'circling' | 'diving' | 'perching' | 'recovering' | 'dying' | 'defeated';

export interface EnderDragonState {
  hp: number;
  maxHp: number;
  alive: boolean;
  defeated: boolean;
  phase: EnderDragonPhase;
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
  pitch: number;
  wingPhase: number;
  orbitAngle: number;
  orbitRadius: number;
  phaseTimer: number;
  hurtTimer: number;
  deathTimer: number;
  swoopTargetX: number;
  swoopTargetY: number;
  swoopTargetZ: number;
  hitCooldown: number;
  healingCrystalIndex: number;
  breathCooldown: number;
  cycleCount: number;
}

export interface EnderDragonStepEvents {
  didRoar: boolean;
  playerHitDamage: number;
  knockbackX: number;
  knockbackY: number;
  knockbackZ: number;
  justFinishedDying: boolean;
  healedByCrystal: boolean;
  spawnBreathCloud: { x: number; y: number; z: number } | null;
}

export function createEnderDragonState(defeated = false): EnderDragonState {
  return {
    hp: defeated ? 0 : END_DRAGON_MAX_HP,
    maxHp: END_DRAGON_MAX_HP,
    alive: !defeated,
    defeated,
    phase: defeated ? 'defeated' : 'circling',
    x: 20,
    y: END_ISLAND_SURFACE_Y + 18,
    z: 0,
    vx: 0,
    vy: 0,
    vz: 0,
    yaw: 0,
    pitch: 0,
    wingPhase: 0,
    orbitAngle: 0,
    orbitRadius: 21,
    phaseTimer: 5.0,
    hurtTimer: 0,
    deathTimer: 0,
    swoopTargetX: 0,
    swoopTargetY: END_ISLAND_SURFACE_Y + 2,
    swoopTargetZ: 0,
    hitCooldown: 0,
    healingCrystalIndex: -1,
    breathCooldown: 0,
    cycleCount: 0,
  };
}

/**
 * Applies weapon/arrow damage to the Ender Dragon.
 * Transitions to dramatic `'dying'` phase when HP reaches 0.
 */
export function damageEnderDragon(
  dragon: EnderDragonState,
  damage: number,
): { dealt: boolean; killedNow: boolean } {
  if (!dragon.alive || dragon.phase === 'dying' || dragon.phase === 'defeated') {
    return { dealt: false, killedNow: false };
  }
  const dmg = Math.max(0.5, damage);
  dragon.hp = Math.max(0, dragon.hp - dmg);
  dragon.hurtTimer = 0.28;

  if (dragon.hp <= 0) {
    dragon.phase = 'dying';
    dragon.deathTimer = 3.2;
    dragon.vx = 0;
    dragon.vy = 1.6;
    dragon.vz = 0;
    return { dealt: true, killedNow: true };
  }

  // If hit during a dive, break off early into recovery climb
  if (dragon.phase === 'diving' && dragon.phaseTimer < 2.2) {
    dragon.phase = 'recovering';
    dragon.phaseTimer = 2.0;
  }
  return { dealt: true, killedNow: false };
}

/**
 * Advances the Ender Dragon boss AI by `dt` seconds.
 * Circles above the Obsidian pillars, periodically dive-bombs toward the player dealing damage & knockback,
 * and plays out a 3.2s violet/white death explosion before signaling `justFinishedDying` (to spawn the exit portal + Dragon Egg + XP shower).
 */
export function stepEnderDragon(
  dragon: EnderDragonState,
  dt: number,
  playerPos: { x: number; y: number; z: number } | null,
  difficultyDamageMult = 1.0,
  crystals?: ReadonlyArray<EndCrystalState>,
): EnderDragonStepEvents {
  const events: EnderDragonStepEvents = {
    didRoar: false,
    playerHitDamage: 0,
    knockbackX: 0,
    knockbackY: 0,
    knockbackZ: 0,
    justFinishedDying: false,
    healedByCrystal: false,
    spawnBreathCloud: null,
  };

  if (dragon.phase === 'defeated') {
    dragon.healingCrystalIndex = -1;
    return events;
  }

  const stepDt = Math.min(dt, 0.1);
  dragon.hurtTimer = Math.max(0, dragon.hurtTimer - stepDt);
  dragon.hitCooldown = Math.max(0, dragon.hitCooldown - stepDt);
  dragon.breathCooldown = Math.max(0, dragon.breathCooldown - stepDt);
  dragon.wingPhase += stepDt * (dragon.phase === 'diving' ? 7.5 : dragon.phase === 'perching' ? 6.0 : 4.8);

  if (dragon.phase === 'dying') {
    dragon.healingCrystalIndex = -1;
    dragon.deathTimer -= stepDt;
    dragon.y += stepDt * 2.2;
    dragon.yaw += stepDt * 2.6;
    if (dragon.deathTimer <= 0) {
      dragon.phase = 'defeated';
      dragon.alive = false;
      dragon.defeated = true;
      events.justFinishedDying = true;
    }
    return events;
  }

  // Tether to nearest active End Crystal for continuous boss regeneration
  if (crystals && crystals.length > 0) {
    const healer = findHealingCrystalForDragon(crystals, dragon, END_CRYSTAL_HEAL_RANGE);
    if (healer) {
      dragon.healingCrystalIndex = healer.index;
      if (dragon.hp < dragon.maxHp) {
        dragon.hp = Math.min(dragon.maxHp, dragon.hp + END_CRYSTAL_HEAL_PER_SEC * stepDt);
      }
      events.healedByCrystal = true;
    } else {
      dragon.healingCrystalIndex = -1;
    }
  } else {
    dragon.healingCrystalIndex = -1;
  }

  dragon.phaseTimer -= stepDt;

  if (dragon.phase === 'circling') {
    dragon.orbitAngle += stepDt * 0.52;
    const targetX = Math.cos(dragon.orbitAngle) * dragon.orbitRadius;
    const targetZ = Math.sin(dragon.orbitAngle) * dragon.orbitRadius;
    const targetY = END_ISLAND_SURFACE_Y + 15 + Math.sin(dragon.orbitAngle * 2.0) * 3.5;

    const dx = targetX - dragon.x;
    const dy = targetY - dragon.y;
    const dz = targetZ - dragon.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const speed = 13.5;
    dragon.vx = (dx / dist) * speed;
    dragon.vy = (dy / dist) * speed;
    dragon.vz = (dz / dist) * speed;
    dragon.x += dragon.vx * stepDt;
    dragon.y += dragon.vy * stepDt;
    dragon.z += dragon.vz * stepDt;
    dragon.yaw = Math.atan2(dragon.vx, dragon.vz);
    dragon.pitch = Math.atan2(dragon.vy, Math.hypot(dragon.vx, dragon.vz) || 1);

    if (dragon.phaseTimer <= 0 && playerPos) {
      const playerDistFromCenter = Math.hypot(playerPos.x, playerPos.z);
      if (playerDistFromCenter < END_ISLAND_RADIUS + 20) {
        dragon.cycleCount += 1;
        if (dragon.cycleCount % 2 === 0) {
          // Alternate cleanly into perching over the central fountain to unleash Dragon Breath
          dragon.phase = 'perching';
          dragon.phaseTimer = 5.4;
          dragon.breathCooldown = 0.65;
          events.didRoar = true;
        } else {
          dragon.phase = 'diving';
          dragon.phaseTimer = 3.2;
          dragon.swoopTargetX = playerPos.x;
          dragon.swoopTargetY = Math.max(END_ISLAND_SURFACE_Y + 1.2, playerPos.y + 0.8);
          dragon.swoopTargetZ = playerPos.z;
          events.didRoar = true;
        }
      } else {
        dragon.phaseTimer = 3.0;
      }
    }
  } else if (dragon.phase === 'diving') {
    if (playerPos) {
      dragon.swoopTargetX += (playerPos.x - dragon.swoopTargetX) * Math.min(1, stepDt * 1.4);
      dragon.swoopTargetZ += (playerPos.z - dragon.swoopTargetZ) * Math.min(1, stepDt * 1.4);
      dragon.swoopTargetY = Math.max(END_ISLAND_SURFACE_Y + 1.0, playerPos.y + 0.9);
    }
    const dx = dragon.swoopTargetX - dragon.x;
    const dy = dragon.swoopTargetY - dragon.y;
    const dz = dragon.swoopTargetZ - dragon.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const diveSpeed = 19.5;
    dragon.vx = (dx / dist) * diveSpeed;
    dragon.vy = (dy / dist) * diveSpeed;
    dragon.vz = (dz / dist) * diveSpeed;
    dragon.x += dragon.vx * stepDt;
    dragon.y += dragon.vy * stepDt;
    dragon.z += dragon.vz * stepDt;
    dragon.yaw = Math.atan2(dragon.vx, dragon.vz);
    dragon.pitch = Math.atan2(dragon.vy, Math.hypot(dragon.vx, dragon.vz) || 1);

    if (playerPos && dragon.hitCooldown <= 0) {
      const pDist = Math.hypot(dragon.x - playerPos.x, dragon.y - (playerPos.y + 1.0), dragon.z - playerPos.z);
      if (pDist < 4.4) {
        const horiz = Math.hypot(playerPos.x - dragon.x, playerPos.z - dragon.z) || 1;
        events.playerHitDamage = Math.max(0, Math.round(6 * difficultyDamageMult));
        events.knockbackX = ((playerPos.x - dragon.x) / horiz) * 11.5;
        events.knockbackY = 6.8;
        events.knockbackZ = ((playerPos.z - dragon.z) / horiz) * 11.5;
        dragon.hitCooldown = 1.6;
        dragon.phase = 'recovering';
        dragon.phaseTimer = 2.4;
      }
    }

    if (dist < 2.5 || dragon.phaseTimer <= 0) {
      dragon.phase = 'recovering';
      dragon.phaseTimer = 2.4;
    }
  } else if (dragon.phase === 'perching') {
    const perchX = 0;
    const perchY = END_ISLAND_SURFACE_Y + 4.8 + Math.sin(dragon.wingPhase * 0.7) * 0.45;
    const perchZ = 0;
    const dx = perchX - dragon.x;
    const dy = perchY - dragon.y;
    const dz = perchZ - dragon.z;
    const dist = Math.hypot(dx, dy, dz);

    if (dist > 1.3) {
      const speed = 15.5;
      dragon.vx = (dx / dist) * speed;
      dragon.vy = (dy / dist) * speed;
      dragon.vz = (dz / dist) * speed;
      dragon.x += dragon.vx * stepDt;
      dragon.y += dragon.vy * stepDt;
      dragon.z += dragon.vz * stepDt;
      dragon.yaw = Math.atan2(dragon.vx, dragon.vz);
      dragon.pitch = Math.atan2(dragon.vy, Math.hypot(dragon.vx, dragon.vz) || 1);
    } else {
      dragon.vx = 0;
      dragon.vy = 0;
      dragon.vz = 0;
      dragon.y += (perchY - dragon.y) * Math.min(1, stepDt * 6);
      if (playerPos) {
        dragon.yaw = Math.atan2(playerPos.x - dragon.x, playerPos.z - dragon.z);
        dragon.pitch = -0.25;
      }
      // Unleash lingering purple Dragon Breath clouds onto the arena floor
      if (dragon.breathCooldown <= 0) {
        dragon.breathCooldown = 1.15;
        let bx = Math.sin(dragon.yaw) * 4.5;
        let bz = Math.cos(dragon.yaw) * 4.5;
        if (playerPos) {
          const pdx = playerPos.x - dragon.x;
          const pdz = playerPos.z - dragon.z;
          const pLen = Math.hypot(pdx, pdz) || 1;
          const reach = Math.min(pLen, 9.5);
          bx = (pdx / pLen) * reach;
          bz = (pdz / pLen) * reach;
        }
        events.spawnBreathCloud = {
          x: bx,
          y: END_ISLAND_SURFACE_Y + 1.05,
          z: bz,
        };
      }
    }

    if (dragon.phaseTimer <= 0) {
      dragon.phase = 'recovering';
      dragon.phaseTimer = 2.4;
    }
  } else if (dragon.phase === 'recovering') {
    const climbY = END_ISLAND_SURFACE_Y + 18;
    const dx = Math.cos(dragon.orbitAngle) * dragon.orbitRadius - dragon.x;
    const dy = climbY - dragon.y;
    const dz = Math.sin(dragon.orbitAngle) * dragon.orbitRadius - dragon.z;
    const dist = Math.hypot(dx, dy, dz) || 1;
    const speed = 15.0;
    dragon.vx = (dx / dist) * speed;
    dragon.vy = (dy / dist) * speed;
    dragon.vz = (dz / dist) * speed;
    dragon.x += dragon.vx * stepDt;
    dragon.y += dragon.vy * stepDt;
    dragon.z += dragon.vz * stepDt;
    dragon.yaw = Math.atan2(dragon.vx, dragon.vz);
    dragon.pitch = Math.atan2(dragon.vy, Math.hypot(dragon.vx, dragon.vz) || 1);

    if (dragon.phaseTimer <= 0 || dragon.y >= END_ISLAND_SURFACE_Y + 15) {
      dragon.phase = 'circling';
      dragon.phaseTimer = 4.5 + Math.abs(Math.sin(dragon.orbitAngle * 7.3)) * 3.0;
    }
  }

  return events;
}
