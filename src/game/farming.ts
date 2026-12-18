import { BlockId } from './blocks';

export interface FarmingVoxelAccess {
  getBlock(x: number, y: number, z: number): BlockId;
  getBlockState(x: number, y: number, z: number): number;
  setBlock(x: number, y: number, z: number, id: BlockId, state?: number): boolean;
}

export const FARMLAND_WATER_RADIUS = 4;
export const WHEAT_MAX_STAGE = 3; // 0 = Sprout, 1 = Green Stalk, 2 = Tall Plant, 3 = Golden Wheat

/**
 * Returns true if any `BlockId.Water` block exists within 4 blocks horizontally
 * at the same Y or Y+1 (classic Minecraft farmland hydration radius).
 */
export function isFarmlandHydrated(
  world: FarmingVoxelAccess,
  x: number,
  y: number,
  z: number,
): boolean {
  for (let dy = 0; dy <= 1; dy++) {
    for (let dx = -FARMLAND_WATER_RADIUS; dx <= FARMLAND_WATER_RADIUS; dx++) {
      for (let dz = -FARMLAND_WATER_RADIUS; dz <= FARMLAND_WATER_RADIUS; dz++) {
        if (world.getBlock(x + dx, y + dy, z + dz) === BlockId.Water) {
          return true;
        }
      }
    }
  }
  return false;
}

/**
 * Right-clicking Dirt or Grass with a Hoe converts it into Farmland (if Air above).
 * Sets initial hydration state (`1` = hydrated dark brown, `0` = dry) immediately.
 */
export function tillBlockToFarmland(
  world: FarmingVoxelAccess,
  x: number,
  y: number,
  z: number,
): { tilled: boolean; hydrated: boolean } {
  const target = world.getBlock(x, y, z);
  if (target !== BlockId.Grass && target !== BlockId.Dirt) {
    return { tilled: false, hydrated: false };
  }
  if (world.getBlock(x, y + 1, z) !== BlockId.Air) {
    return { tilled: false, hydrated: false };
  }
  const hydrated = isFarmlandHydrated(world, x, y, z);
  world.setBlock(x, y, z, BlockId.Farmland, hydrated ? 1 : 0);
  return { tilled: true, hydrated };
}

/**
 * Attempts to plant Wheat Seeds onto Farmland at `(fx, fy, fz)` (placing `WheatCrop` at `fy + 1` with stage `0`).
 */
export function plantWheatSeedsOnFarmland(
  world: FarmingVoxelAccess,
  fx: number,
  fy: number,
  fz: number,
): boolean {
  if (world.getBlock(fx, fy, fz) !== BlockId.Farmland) return false;
  if (world.getBlock(fx, fy + 1, fz) !== BlockId.Air) return false;
  return world.setBlock(fx, fy + 1, fz, BlockId.WheatCrop, 0);
}

/**
 * Updates a single Farmland block's hydration state.
 * - If Water is within 4 blocks -> hydrates to `state = 1`.
 * - If dry (`state = 0`) and has no crop above it, `shouldRevertToDirt` can revert it back to Dirt.
 */
export function updateFarmlandHydration(
  world: FarmingVoxelAccess,
  x: number,
  y: number,
  z: number,
  revertIfDryAndEmpty = false,
): { changed: boolean; hydrated: boolean; reverted: boolean } {
  if (world.getBlock(x, y, z) !== BlockId.Farmland) {
    return { changed: false, hydrated: false, reverted: false };
  }
  const hydrated = isFarmlandHydrated(world, x, y, z);
  const curState = world.getBlockState(x, y, z);
  const desiredState = hydrated ? 1 : 0;

  if (curState !== desiredState) {
    world.setBlock(x, y, z, BlockId.Farmland, desiredState);
    return { changed: true, hydrated, reverted: false };
  }

  if (!hydrated && revertIfDryAndEmpty && world.getBlock(x, y + 1, z) !== BlockId.WheatCrop) {
    world.setBlock(x, y, z, BlockId.Dirt, 0);
    return { changed: true, hydrated: false, reverted: true };
  }

  return { changed: false, hydrated, reverted: false };
}

/**
 * Advances a `WheatCrop` at `(x, y, z)` by one growth stage (`0 -> 1 -> 2 -> 3`).
 * Grows significantly faster on hydrated Farmland (`state === 1`).
 */
export function stepWheatCropGrowth(
  world: FarmingVoxelAccess,
  x: number,
  y: number,
  z: number,
  rng: () => number = Math.random,
): { grew: boolean; newStage: number; uprooted: boolean } {
  if (world.getBlock(x, y, z) !== BlockId.WheatCrop) {
    return { grew: false, newStage: 0, uprooted: false };
  }
  const below = world.getBlock(x, y - 1, z);
  if (below !== BlockId.Farmland) {
    world.setBlock(x, y, z, BlockId.Air, 0);
    return { grew: false, newStage: 0, uprooted: true };
  }

  const stage = world.getBlockState(x, y, z);
  if (stage >= WHEAT_MAX_STAGE) {
    return { grew: false, newStage: stage, uprooted: false };
  }

  const hydrated = world.getBlockState(x, y - 1, z) >= 1;
  const growChance = hydrated ? 0.55 : 0.14;
  if (rng() < growChance) {
    const nextStage = Math.min(WHEAT_MAX_STAGE, stage + 1);
    world.setBlock(x, y, z, BlockId.WheatCrop, nextStage);
    return { grew: true, newStage: nextStage, uprooted: false };
  }
  return { grew: false, newStage: stage, uprooted: false };
}

/**
 * Computes item drops when breaking a WheatCrop at `stage` (`0..3`).
 * Mature Wheat (`stage === 3`) drops 1 Wheat + 1 to 3 Wheat Seeds for a sustainable closed-loop farm.
 */
export function getWheatHarvestDrops(
  stage: number,
  rng: () => number = Math.random,
): Array<{ id: BlockId; count: number }> {
  if (stage >= WHEAT_MAX_STAGE) {
    const seedCount = 1 + Math.floor(rng() * 3); // 1, 2, or 3 seeds
    return [
      { id: BlockId.Wheat, count: 1 },
      { id: BlockId.WheatSeeds, count: seedCount },
    ];
  }
  return [{ id: BlockId.WheatSeeds, count: 1 }];
}

/**
 * Resolves a fluid collision between Water and Lava.
 * - Stationary Lava source (`lavaState === 0`) touched by Water -> `BlockId.Obsidian`
 * - Flowing Lava (`lavaState > 0`) touched by Water -> `BlockId.Cobblestone`
 */
export function resolveFluidCollisionResult(lavaState: number): BlockId.Obsidian | BlockId.Cobblestone {
  return lavaState === 0 ? BlockId.Obsidian : BlockId.Cobblestone;
}
