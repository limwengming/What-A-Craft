import { BlockId, getBlockDef, InventorySlot, isFlammableBlock } from './blocks';
import { createInitialFurnaceState, FurnaceState } from './crafting';
import {
  DimensionId,
  END_ISLAND_RADIUS,
  END_ISLAND_SURFACE_Y,
  getEndPillarSpecs,
  normalizeDimension,
  PortalVoxelAccess,
} from './dimensions';
import {
  FarmingVoxelAccess,
  resolveFluidCollisionResult,
  stepWheatCropGrowth,
  updateFarmlandHydration,
} from './farming';
import { SeededNoise } from './noise';

export const CHUNK_SIZE = 16;
export const CHUNK_HEIGHT = 64;
export const SEA_LEVEL = 20;

export type WorldType =
  | 'default'
  | 'superflat'
  | 'floating_islands'
  | 'desert_badlands'
  | 'cave_world';

export interface WorldTypeOption {
  id: WorldType;
  label: string;
  shortLabel: string;
  description: string;
}

export const WORLD_TYPE_OPTIONS: readonly WorldTypeOption[] = [
  {
    id: 'default',
    label: 'Default (Vanilla)',
    shortLabel: 'Default',
    description: 'Rolling hills, plains, oak forests, oceans, and 3D underground worm caves.',
  },
  {
    id: 'superflat',
    label: 'Superflat (Classic)',
    shortLabel: 'Superflat',
    description: 'Y=0 Bedrock, Y=1-2 Dirt, Y=3 Grass Block — clean infinite plane for building & testing.',
  },
  {
    id: 'floating_islands',
    label: 'Floating Islands (Skyblock/Aether)',
    shortLabel: 'Floating Islands',
    description: 'Disconnected floating landmasses over an endless void (falling below Y=0 is fatal).',
  },
  {
    id: 'desert_badlands',
    label: 'Desert & Badlands',
    shortLabel: 'Desert & Badlands',
    description: 'Vast sand dunes, stratified bluffs, dry scrub, and towering cacti.',
  },
  {
    id: 'cave_world',
    label: 'Subterranean Cave World',
    shortLabel: 'Cave World',
    description: 'Enclosed under a solid bedrock ceiling with winding tunnels, stalactites, and lava lakes.',
  },
];

export function normalizeWorldType(raw: unknown): WorldType {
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

export function getWorldTypeLabel(worldType: WorldType | undefined): string {
  const norm = normalizeWorldType(worldType);
  return WORLD_TYPE_OPTIONS.find((o) => o.id === norm)?.shortLabel ?? 'Default';
}

export type BiomeType =
  | 'Plains'
  | 'Forest'
  | 'Beach'
  | 'Hills'
  | 'Snowy Peaks'
  | 'Superflat'
  | 'Sky Islands'
  | 'Desert'
  | 'Badlands'
  | 'Deep Caverns'
  | 'The Nether'
  | 'The End';
export type TorchAttach = 'floor' | 'px' | 'nx' | 'pz' | 'nz';

export interface FluidReactionEvent {
  x: number;
  y: number;
  z: number;
  result: BlockId.Cobblestone | BlockId.Obsidian;
}

export interface RaycastHit {
  block: [number, number, number];
  normal: [number, number, number];
  adjacent: [number, number, number];
  blockId: BlockId;
  distance: number;
}

export interface ExplosionResult {
  destroyed: Array<{ x: number; y: number; z: number; id: BlockId }>;
  chainedTnt: Array<[number, number, number]>;
}

const CHUNK_COORD_BIAS = 32768;
const CHUNK_COORD_STRIDE = 65536;

/** Zero-allocation numeric key for chunk coordinates (valid for [-32768, 32767]) */
export function packChunkKey(cx: number, cz: number): number {
  return (cx + CHUNK_COORD_BIAS) * CHUNK_COORD_STRIDE + (cz + CHUNK_COORD_BIAS);
}

export function unpackChunkX(key: number): number {
  return Math.floor(key / CHUNK_COORD_STRIDE) - CHUNK_COORD_BIAS;
}

export function unpackChunkZ(key: number): number {
  return (key % CHUNK_COORD_STRIDE) - CHUNK_COORD_BIAS;
}

export function chunkKey(cx: number, cz: number): string {
  return `${cx},${cz}`;
}

export function blockKey(x: number, y: number, z: number): string {
  return `${x},${y},${z}`;
}

export function worldToChunkCoord(n: number): number {
  return Math.floor(n / CHUNK_SIZE);
}

export function modChunk(n: number): number {
  return ((n % CHUNK_SIZE) + CHUNK_SIZE) % CHUNK_SIZE;
}

export function chunkIndex(lx: number, y: number, lz: number): number {
  return (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
}

export const CHEST_SLOTS = 27;

// Module-level reusable scratch buffer for surface heights during chunk generation (zero GC)
const _genHeightBuf = new Uint8Array(CHUNK_SIZE * CHUNK_SIZE);

/**
 * Pure voxel world with numeric zero-allocation chunk storage, 1-slot hot chunk cache,
 * multi-biome terrain, gravel shores, trees, ores, lookout tower, Torch metadata,
 * TNT crater carving, chunk unloading, and zero-GC DDA raycasting.
 */
export class VoxelWorld {
  readonly seed: string;
  readonly worldType: WorldType;
  readonly dimension: DimensionId;
  private readonly terrainNoise: SeededNoise;
  private readonly detailNoise: SeededNoise;
  private readonly biomeNoise: SeededNoise;
  private readonly caveNoise: SeededNoise;
  private readonly caveNoiseB: SeededNoise;
  private readonly oreNoise: SeededNoise;

  readonly chunks = new Map<number, Uint8Array>();
  readonly dirtyChunks = new Set<number>();
  readonly modifications = new Map<string, BlockId>();
  readonly torchMeta = new Map<string, TorchAttach>();
  readonly chests = new Map<string, Array<InventorySlot | null>>();
  readonly furnaces = new Map<string, FurnaceState>();
  readonly leverStates = new Map<string, boolean>();
  readonly blockStates = new Map<string, number>();
  readonly trackedRedstoneBlocks = new Set<string>();
  readonly trackedFarmBlocks = new Set<string>();
  readonly trackedFireBlocks = new Set<string>();
  readonly pendingFluidReactions: FluidReactionEvent[] = [];
  readonly pendingTntIgnitions: Array<[number, number, number]> = [];
  private readonly waterQueue: Array<[number, number, number]> = [];
  private readonly waterQueuedKeys = new Set<string>();
  private readonly lavaQueue: Array<[number, number, number]> = [];
  private readonly lavaQueuedKeys = new Set<string>();

  /** Incremented whenever blocks change or chunks load so cached raycasts know when to refresh */
  revision = 1;
  suppressDeltaEmit = false;
  onDeltaEmit?: (
    x: number,
    y: number,
    z: number,
    id: BlockId,
    state: number | undefined,
    torchAttach: TorchAttach | undefined,
  ) => void;

  // 1-slot hot cache to skip Map.get on consecutive reads within the same chunk
  private cachedChunkKey = -1;
  private cachedChunkData: Uint8Array | undefined = undefined;

  constructor(
    seed = 'meadow-valley-42',
    worldType: WorldType = 'default',
    dimension: DimensionId = 'overworld',
  ) {
    this.seed = seed;
    this.worldType = normalizeWorldType(worldType);
    this.dimension = normalizeDimension(dimension);
    const dimTag = this.dimension === 'overworld' ? '' : `:${this.dimension}`;
    this.terrainNoise = new SeededNoise(`${seed}${dimTag}:terrain`);
    this.detailNoise = new SeededNoise(`${seed}${dimTag}:detail`);
    this.biomeNoise = new SeededNoise(`${seed}${dimTag}:biome`);
    this.caveNoise = new SeededNoise(`${seed}${dimTag}:caveA`);
    this.caveNoiseB = new SeededNoise(`${seed}${dimTag}:caveB`);
    this.oreNoise = new SeededNoise(`${seed}${dimTag}:ore`);
  }

  /** Lightweight adapter for pure-logic portal & farming helpers */
  asVoxelAccess(): PortalVoxelAccess & FarmingVoxelAccess {
    return {
      getBlock: (x, y, z) => this.getBlockInt(Math.floor(x), Math.floor(y), Math.floor(z)),
      getBlockState: (x, y, z) => this.getBlockState(x, y, z),
      setBlock: (x, y, z, id, state) => this.setBlockWithState(x, y, z, id, state ?? 0, true),
    };
  }

  getBiomeAt(wx: number, wz: number): BiomeType {
    if (this.dimension === 'nether') return 'The Nether';
    if (this.dimension === 'end') return 'The End';
    if (this.worldType === 'superflat') return 'Superflat';
    if (this.worldType === 'floating_islands') return 'Sky Islands';
    if (this.worldType === 'cave_world') return 'Deep Caverns';
    if (this.worldType === 'desert_badlands') {
      const mesa = this.biomeNoise.fbm2D(wx * 0.014, wz * 0.014, 3);
      return mesa > 0.12 ? 'Badlands' : 'Desert';
    }
    const height = this.getTerrainHeight(wx, wz);
    if (height >= 36) return 'Snowy Peaks';
    if (height >= 29) return 'Hills';
    if (height <= SEA_LEVEL + 1) return 'Beach';
    const moisture = this.biomeNoise.fbm2D(wx * 0.012, wz * 0.012, 3);
    return moisture > 0.06 ? 'Forest' : 'Plains';
  }

  getPrimaryVillageCenter(): { x: number; z: number } {
    return { x: 34, z: -20 };
  }

  isNearVillage(wx: number, wz: number, radius = 18): boolean {
    const vc = this.getPrimaryVillageCenter();
    const dx = wx - vc.x;
    const dz = wz - vc.z;
    return dx * dx + dz * dz <= radius * radius;
  }

  getTerrainHeight(wx: number, wz: number): number {
    const base = this.terrainNoise.fbm2D(wx * 0.012, wz * 0.012, 4, 2.05, 0.5);
    const ridgeRaw = 1 - Math.abs(this.detailNoise.fbm2D(wx * 0.01 + 41, wz * 0.01 - 19, 3));
    const ridge = Math.pow(Math.max(0, ridgeRaw), 2.5);
    const hills = this.detailNoise.fbm2D(wx * 0.042, wz * 0.042, 2) * 3.2;

    let h = 23 + base * 15 + ridge * 13 + hills;

    // Gentle scenic plateau near spawn
    const distFromOrigin = Math.hypot(wx, wz);
    if (distFromOrigin < 22) {
      const blend = Math.max(0, 1 - distFromOrigin / 22);
      const smooth = blend * blend * (3 - 2 * blend);
      h = h * (1 - smooth * 0.72) + 23.4 * (smooth * 0.72);
    }

    // Gentle flat meadow clearing for the procedural Village at (34, -20)
    const vc = this.getPrimaryVillageCenter();
    const distFromVillage = Math.hypot(wx - vc.x, wz - vc.z);
    if (distFromVillage < 22) {
      const vb = Math.max(0, 1 - distFromVillage / 22);
      const smoothV = vb * vb * (3 - 2 * vb);
      h = h * (1 - smoothV * 0.88) + 24.0 * (smoothV * 0.88);
    }

    // Scenic water cove to the southeast (kept clear of spawn & village)
    const pondDist = Math.hypot(wx - 22, wz - 18);
    if (pondDist < 15) {
      const pb = 1 - pondDist / 15;
      h -= pb * pb * 9;
    }

    return Math.max(4, Math.min(CHUNK_HEIGHT - 12, Math.round(h)));
  }

  hasChunk(cx: number, cz: number): boolean {
    return this.chunks.has(packChunkKey(cx, cz));
  }

  hasChunkAt(wx: number, wz: number): boolean {
    return this.chunks.has(packChunkKey(Math.floor(wx) >> 4, Math.floor(wz) >> 4));
  }

  peekBlock(x: number, y: number, z: number): BlockId {
    return this.getBlockInt(x, y, z);
  }

  getChunkData(cx: number, cz: number): Uint8Array | undefined {
    const key = packChunkKey(cx, cz);
    if (key === this.cachedChunkKey) return this.cachedChunkData;
    const data = this.chunks.get(key);
    this.cachedChunkKey = key;
    this.cachedChunkData = data;
    return data;
  }

  /** Frees an out-of-range chunk buffer from memory while keeping any saved edits in `modifications` */
  unloadChunk(cx: number, cz: number): boolean {
    const key = packChunkKey(cx, cz);
    this.dirtyChunks.delete(key);
    if (this.cachedChunkKey === key) {
      this.cachedChunkKey = -1;
      this.cachedChunkData = undefined;
    }
    return this.chunks.delete(key);
  }

  ensureChunk(cx: number, cz: number): Uint8Array {
    const key = packChunkKey(cx, cz);
    const existing = this.chunks.get(key);
    if (existing) return existing;

    const data = new Uint8Array(CHUNK_SIZE * CHUNK_HEIGHT * CHUNK_SIZE);
    const baseX = cx * CHUNK_SIZE;
    const baseZ = cz * CHUNK_SIZE;

    if (this.dimension === 'nether') {
      this.generateNetherChunk(baseX, baseZ, data);
    } else if (this.dimension === 'end') {
      this.generateEndChunk(baseX, baseZ, data);
    } else if (this.worldType === 'superflat') {
      this.generateSuperflatChunk(data);
    } else if (this.worldType === 'floating_islands') {
      this.generateFloatingIslandsChunk(baseX, baseZ, data);
    } else if (this.worldType === 'desert_badlands') {
      this.generateDesertBadlandsChunk(baseX, baseZ, data);
    } else if (this.worldType === 'cave_world') {
      this.generateCaveWorldChunk(baseX, baseZ, data);
    } else {
      this.generateDefaultChunk(cx, cz, baseX, baseZ, data);
    }

    this.chunks.set(key, data);
    this.cachedChunkKey = key;
    this.cachedChunkData = data;

    // Re-apply saved block deltas inside this chunk
    if (this.modifications.size > 0) {
      for (const [bKey, blockId] of this.modifications) {
        const c1 = bKey.indexOf(',');
        const c2 = bKey.indexOf(',', c1 + 1);
        const mx = Number(bKey.slice(0, c1));
        const my = Number(bKey.slice(c1 + 1, c2));
        const mz = Number(bKey.slice(c2 + 1));
        if (
          worldToChunkCoord(mx) === cx &&
          worldToChunkCoord(mz) === cz &&
          my >= 0 &&
          my < CHUNK_HEIGHT
        ) {
          data[chunkIndex(modChunk(mx), my, modChunk(mz))] = blockId;
        }
      }
    }

    this.dirtyChunks.add(key);
    this.markChunkDirtyIfLoaded(cx + 1, cz);
    this.markChunkDirtyIfLoaded(cx - 1, cz);
    this.markChunkDirtyIfLoaded(cx, cz + 1);
    this.markChunkDirtyIfLoaded(cx, cz - 1);
    this.revision++;

    return data;
  }

  private generateSuperflatChunk(data: Uint8Array): void {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        data[chunkIndex(lx, 0, lz)] = BlockId.Bedrock;
        data[chunkIndex(lx, 1, lz)] = BlockId.Dirt;
        data[chunkIndex(lx, 2, lz)] = BlockId.Dirt;
        data[chunkIndex(lx, 3, lz)] = BlockId.Grass;
      }
    }
  }

  /**
   * Generates The Nether: enclosed dark crimson caverns with Netherrack hills/ceiling,
   * Soul Sand shores that slow movement, Glowstone ceiling veins, and vast Lava oceans at Y <= 14.
   */
  private generateNetherChunk(baseX: number, baseZ: number, data: Uint8Array): void {
    const lavaLevel = 14;
    const ceilingY = CHUNK_HEIGHT - 1;

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;

        const floorNoise = this.terrainNoise.fbm2D(wx * 0.024, wz * 0.024, 3, 2.0, 0.5);
        const ridge = this.detailNoise.fbm2D(wx * 0.045, wz * 0.045, 2) * 5;
        let floorY = Math.round(17 + floorNoise * 10 + ridge);
        // Keep central arrival plateau around (0, 0) sturdy above lava
        const distOrigin = Math.hypot(wx, wz);
        if (distOrigin < 11) {
          floorY = Math.max(floorY, 20);
        }
        floorY = Math.max(6, Math.min(34, floorY));

        const ceilNoise = this.biomeNoise.fbm2D(wx * 0.028 + 37, wz * 0.028 - 19, 3);
        const ceilBottom = Math.max(floorY + 12, Math.min(56, Math.round(49 + ceilNoise * 8)));
        const soulPatch = this.biomeNoise.noise2D(wx * 0.075 - 11, wz * 0.075 + 23);

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let block: BlockId = BlockId.Air;
          if (y === 0 || y === ceilingY) {
            block = BlockId.Bedrock;
          } else if (
            (y === 1 || y === ceilingY - 1) &&
            this.detailNoise.noise2D(wx * 0.3, wz * 0.3) > -0.15
          ) {
            block = BlockId.Bedrock;
          } else if (y <= floorY) {
            if (y >= floorY - 1 && y <= lavaLevel + 4 && soulPatch > 0.24 && distOrigin > 6) {
              block = BlockId.SoulSand;
            } else {
              block = BlockId.Netherrack;
            }
          } else if (y >= ceilBottom) {
            block = BlockId.Netherrack;
          } else if (y <= lavaLevel) {
            block = BlockId.Lava;
          } else {
            // Dramatic Nether basalt/netherrack arches & caverns
            const n1 = this.caveNoise.noise3D(wx * 0.042, y * 0.06, wz * 0.042);
            if (n1 > 0.44 && distOrigin > 9 && y > floorY + 2 && y < ceilBottom - 2) {
              block = BlockId.Netherrack;
            }
          }

          data[chunkIndex(lx, y, lz)] = block;
        }

        // Hanging Glowstone clusters beneath the Nether ceiling
        const glowRoll = this.terrainNoise.hash2D(wx, wz, 881);
        if (glowRoll < 0.028 && ceilBottom > floorY + 10 && ceilBottom < ceilingY - 2) {
          const clusterLen = 2 + Math.floor(this.terrainNoise.hash2D(wx, wz, 887) * 3);
          for (let d = 0; d < clusterLen; d++) {
            const gy = ceilBottom - 1 - d;
            if (gy > lavaLevel + 3 && data[chunkIndex(lx, gy, lz)] === BlockId.Air) {
              data[chunkIndex(lx, gy, lz)] = BlockId.Glowstone;
            }
          }
        }
      }
    }
  }

  /**
   * Generates The End: an End Stone island suspended over a starry void, ringed by 8 tall
   * Obsidian pillars capped with radiant crystal beacons, plus central Bedrock exit pedestal base.
   */
  private generateEndChunk(baseX: number, baseZ: number, data: Uint8Array): void {
    const surfaceBase = END_ISLAND_SURFACE_Y;
    // Shared deterministic Obsidian pillar specs (capped ONLY with Bedrock; genuine floating End Crystals spawn above)
    const pillars = getEndPillarSpecs();

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const dist = Math.hypot(wx, wz);
        const edgeNoise = this.detailNoise.noise2D(wx * 0.08, wz * 0.08) * 3.5;
        const maxR = END_ISLAND_RADIUS + edgeNoise;

        if (dist <= maxR) {
          const norm = Math.max(0, 1 - dist / maxR);
          const dome = Math.sqrt(norm);
          const hill = this.terrainNoise.fbm2D(wx * 0.03, wz * 0.03, 2) * 2.2;
          const topY =
            dist < 6
              ? surfaceBase
              : Math.max(surfaceBase - 2, Math.min(surfaceBase + 3, Math.round(surfaceBase + hill * norm)));
          const bottomY = Math.max(12, Math.round(topY - 2 - dome * 10));

          for (let y = bottomY; y <= topY; y++) {
            data[chunkIndex(lx, y, lz)] = BlockId.EndStone;
          }

          // Central unlit Bedrock exit fountain ring (activated with EndPortal + DragonEgg upon Dragon defeat)
          const centerDistSq = wx * wx + wz * wz;
          if (centerDistSq === 0) {
            data[chunkIndex(lx, surfaceBase, lz)] = BlockId.Bedrock;
            data[chunkIndex(lx, surfaceBase + 1, lz)] = BlockId.Bedrock;
            data[chunkIndex(lx, surfaceBase + 2, lz)] = BlockId.Bedrock;
            data[chunkIndex(lx, surfaceBase + 3, lz)] = BlockId.Bedrock;
          } else if (centerDistSq <= 5 && centerDistSq > 2) {
            data[chunkIndex(lx, surfaceBase, lz)] = BlockId.Bedrock;
          }

          // Ring of 8 tall Obsidian pillars topped strictly with Bedrock pedestal (no fake Glowstone!)
          for (let p = 0; p < pillars.length; p++) {
            const pil = pillars[p];
            const pdx = Math.abs(wx - pil.px);
            const pdz = Math.abs(wz - pil.pz);
            if (pdx <= 1 && pdz <= 1) {
              for (let y = topY; y <= pil.topY && y < CHUNK_HEIGHT - 2; y++) {
                data[chunkIndex(lx, y, lz)] = BlockId.Obsidian;
              }
              if (pdx === 0 && pdz === 0 && pil.topY + 1 < CHUNK_HEIGHT) {
                data[chunkIndex(lx, pil.topY + 1, lz)] = BlockId.Bedrock;
              }
            }
          }
        } else if (dist > maxR + 18) {
          // Sparse distant outer void End Stone islets for atmospheric depth
          const outer = this.terrainNoise.fbm2D(wx * 0.045, wz * 0.045, 2);
          if (outer > 0.42) {
            const topY = surfaceBase - 2;
            for (let y = topY - 3; y <= topY; y++) {
              data[chunkIndex(lx, y, lz)] = BlockId.EndStone;
            }
          }
        }
      }
    }
  }

  private generateFloatingIslandsChunk(baseX: number, baseZ: number, data: Uint8Array): void {
    const surfaceHeights = new Int8Array(CHUNK_SIZE * CHUNK_SIZE).fill(-1);

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;

        // Guaranteed generous starter Skyblock island centered around (0, 4)
        const spawnDx = wx - 0.5;
        const spawnDz = wz - 4.5;
        const spawnDist = Math.hypot(spawnDx, spawnDz);
        const spawnEdgeNoise = this.detailNoise.noise2D(wx * 0.22, wz * 0.22) * 1.8;
        const spawnRadius = 8.2 + spawnEdgeNoise;

        if (spawnDist <= spawnRadius) {
          const t = Math.max(0, 1 - spawnDist / spawnRadius);
          const topY = 30 + Math.round(t * 1.4);
          const bottomY = Math.max(20, Math.round(topY - 2 - t * 6.5));
          for (let y = bottomY; y <= topY; y++) {
            if (y === topY) data[chunkIndex(lx, y, lz)] = BlockId.Grass;
            else if (y >= topY - 2) data[chunkIndex(lx, y, lz)] = BlockId.Dirt;
            else {
              const ore = this.oreNoise.noise3D(wx * 0.22, y * 0.22, wz * 0.22);
              data[chunkIndex(lx, y, lz)] = ore > 0.5 ? BlockId.IronOre : ore < -0.45 ? BlockId.CoalOre : BlockId.Stone;
            }
          }
          surfaceHeights[lx * CHUNK_SIZE + lz] = topY;
          continue;
        }

        // Disconnected floating islands suspended over endless void (zero bedrock at Y=0)
        const islandMask = this.terrainNoise.fbm2D(wx * 0.032, wz * 0.032, 3, 2.0, 0.5);
        const cluster = this.biomeNoise.fbm2D(wx * 0.015 + 19, wz * 0.015 - 27, 2);
        const density = islandMask + cluster * 0.35;
        if (density > 0.23) {
          const strength = Math.min(1, (density - 0.23) / 0.36);
          const elevationShift = this.detailNoise.fbm2D(wx * 0.025 + 61, wz * 0.025 - 43, 2) * 11;
          const topY = Math.max(16, Math.min(CHUNK_HEIGHT - 10, Math.round(28 + elevationShift + strength * 4)));
          const thickness = Math.max(2, Math.round(2 + strength * 9));
          const bottomY = Math.max(6, topY - thickness);

          for (let y = bottomY; y <= topY; y++) {
            let block: BlockId = BlockId.Stone;
            if (y === topY) {
              block = topY >= 40 ? BlockId.Snow : BlockId.Grass;
            } else if (y >= topY - 2) {
              block = BlockId.Dirt;
            } else {
              const oreVal = this.oreNoise.noise3D(wx * 0.2, y * 0.2, wz * 0.2);
              if (oreVal > 0.58) block = BlockId.DiamondOre;
              else if (oreVal > 0.45) block = BlockId.IronOre;
              else if (oreVal < -0.42) block = BlockId.CoalOre;
            }
            data[chunkIndex(lx, y, lz)] = block;
          }
          surfaceHeights[lx * CHUNK_SIZE + lz] = topY;
        }
      }
    }

    // Plant starter oak tree on spawn island at (4, 1) and sparse trees/flora on floating islands
    for (let lx = 2; lx < CHUNK_SIZE - 2; lx++) {
      for (let lz = 2; lz < CHUNK_SIZE - 2; lz++) {
        const topY = surfaceHeights[lx * CHUNK_SIZE + lz];
        if (topY < 10 || topY + 7 >= CHUNK_HEIGHT) continue;
        if (data[chunkIndex(lx, topY, lz)] !== BlockId.Grass) continue;
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const isStarterTree = wx === 4 && wz === 2;
        if (!isStarterTree && Math.hypot(wx - 0.5, wz - 4.5) < 5) continue;
        const roll = this.terrainNoise.hash2D(wx, wz, 79);
        if (isStarterTree || roll < 0.026) {
          const trunkH = 4 + Math.floor(this.terrainNoise.hash2D(wx, wz, 137) * 2);
          for (let ty = 1; ty <= trunkH; ty++) {
            data[chunkIndex(lx, topY + ty, lz)] = BlockId.OakLog;
          }
          for (let dy = -1; dy <= 2; dy++) {
            const cy = topY + trunkH + dy;
            if (cy >= CHUNK_HEIGHT) continue;
            const r = dy === 2 ? 1 : 2;
            for (let dx = -r; dx <= r; dx++) {
              for (let dz = -r; dz <= r; dz++) {
                if (dx === 0 && dz === 0 && dy <= 0) continue;
                if (Math.abs(dx) === r && Math.abs(dz) === r && (dy === 2 || (dx + dz) % 2 === 0)) continue;
                const tx = lx + dx;
                const tz = lz + dz;
                if (tx >= 0 && tx < CHUNK_SIZE && tz >= 0 && tz < CHUNK_SIZE) {
                  if (data[chunkIndex(tx, cy, tz)] === BlockId.Air) {
                    data[chunkIndex(tx, cy, tz)] = BlockId.OakLeaves;
                  }
                }
              }
            }
          }
        } else if (roll < 0.075 && data[chunkIndex(lx, topY + 1, lz)] === BlockId.Air) {
          data[chunkIndex(lx, topY + 1, lz)] = roll < 0.06 ? BlockId.TallGrass : BlockId.Dandelion;
        }
      }
    }
  }

  private generateDesertBadlandsChunk(baseX: number, baseZ: number, data: Uint8Array): void {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const dune = this.terrainNoise.fbm2D(wx * 0.016, wz * 0.016, 3, 2.0, 0.5);
        const ripple = Math.sin((wx * 0.14 + wz * 0.07) + this.detailNoise.noise2D(wx * 0.04, wz * 0.04) * 3) * 1.4;
        const mesaMask = this.biomeNoise.fbm2D(wx * 0.014, wz * 0.014, 3);

        let h = 22 + dune * 7 + ripple;
        const isBadlandsBluff = mesaMask > 0.14 && Math.hypot(wx, wz) > 14;
        if (isBadlandsBluff) {
          const plateau = Math.min(1, (mesaMask - 0.14) / 0.22);
          // Stepped flat-topped badlands mesas
          const stepH = Math.round(plateau * 3) * 5;
          h = 24 + stepH + dune * 2.5;
        }
        // Keep spawn area gently flat sandy plateau
        const distOrigin = Math.hypot(wx, wz);
        if (distOrigin < 14) {
          const blend = 1 - distOrigin / 14;
          h = h * (1 - blend * 0.8) + 23 * (blend * 0.8);
        }

        const surfaceY = Math.max(8, Math.min(CHUNK_HEIGHT - 10, Math.round(h)));
        _genHeightBuf[lx * CHUNK_SIZE + lz] = surfaceY;

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let block = BlockId.Air;
          if (y === 0) {
            block = BlockId.Bedrock;
          } else if (y <= surfaceY) {
            if (isBadlandsBluff && y >= 22) {
              // Stratified sandstone/clay/brick badlands bands
              const band = (y + Math.floor(this.detailNoise.noise2D(wx * 0.04, wz * 0.04) * 2)) % 6;
              if (band === 0 || band === 1) block = BlockId.Brick;
              else if (band === 2) block = BlockId.Sand;
              else if (band === 3) block = BlockId.Dirt;
              else if (band === 4) block = BlockId.Cobblestone;
              else block = BlockId.Sand;
            } else if (y >= surfaceY - 4) {
              block = BlockId.Sand;
            } else if (y >= surfaceY - 7) {
              // Compacted sandstone/cobblestone sub-layer
              block = BlockId.Cobblestone;
            } else {
              block = BlockId.Stone;
              const oreVal = this.oreNoise.noise3D(wx * 0.17, y * 0.17, wz * 0.17);
              if (y >= 2 && y <= 14 && oreVal > 0.55) block = BlockId.GoldOre;
              else if (y >= 2 && y <= 12 && oreVal < -0.54) block = BlockId.DiamondOre;
              else if (y >= 3 && y <= 30 && oreVal > 0.44) block = BlockId.IronOre;
              else if (y >= 4 && y <= 36 && oreVal < -0.42) block = BlockId.CoalOre;
            }

            // Desert underground caves
            if (y >= 2 && y < surfaceY - 5 && distOrigin > 10) {
              const n1 = this.caveNoise.noise3D(wx * 0.055, y * 0.085, wz * 0.055);
              const n2 = this.caveNoiseB.noise3D(wx * 0.055 + 27, y * 0.085 - 15, wz * 0.055 + 19);
              if (n1 * n1 + n2 * n2 < 0.022) {
                block = y <= 4 ? BlockId.Lava : BlockId.Air;
              }
            }
          }
          data[chunkIndex(lx, y, lz)] = block;
        }
      }
    }

    // Plentiful desert Cacti & dry scrub (OakSapling / TallGrass acting as arid dead bushes)
    for (let lx = 1; lx < CHUNK_SIZE - 1; lx++) {
      for (let lz = 1; lz < CHUNK_SIZE - 1; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        if (Math.hypot(wx, wz) < 8) continue;
        const surfaceY = _genHeightBuf[lx * CHUNK_SIZE + lz];
        if (surfaceY + 4 >= CHUNK_HEIGHT) continue;
        if (data[chunkIndex(lx, surfaceY, lz)] !== BlockId.Sand) continue;
        if (data[chunkIndex(lx, surfaceY + 1, lz)] !== BlockId.Air) continue;

        const roll = this.terrainNoise.hash2D(wx, wz, 409);
        if (roll < 0.024) {
          const adjClear =
            data[chunkIndex(lx - 1, surfaceY + 1, lz)] === BlockId.Air &&
            data[chunkIndex(lx + 1, surfaceY + 1, lz)] === BlockId.Air &&
            data[chunkIndex(lx, surfaceY + 1, lz - 1)] === BlockId.Air &&
            data[chunkIndex(lx, surfaceY + 1, lz + 1)] === BlockId.Air;
          if (adjClear) {
            const h = 2 + Math.floor(this.terrainNoise.hash2D(wx, wz, 433) * 3);
            for (let dy = 1; dy <= h; dy++) {
              if (data[chunkIndex(lx, surfaceY + dy, lz)] === BlockId.Air) {
                data[chunkIndex(lx, surfaceY + dy, lz)] = BlockId.Cactus;
              }
            }
          }
        } else if (roll < 0.036) {
          // Sparse arid dead bush / dry scrub
          data[chunkIndex(lx, surfaceY + 1, lz)] = BlockId.OakSapling;
        }
      }
    }
  }

  private generateCaveWorldChunk(baseX: number, baseZ: number, data: Uint8Array): void {
    const ceilingY = CHUNK_HEIGHT - 1; // Y=63 (top layer of 64-block world) solid bedrock roof

    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const spawnDist = Math.hypot(wx - 0.5, wz - 4.5);

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let block: BlockId = BlockId.Stone;

          if (y === 0 || y === ceilingY) {
            block = BlockId.Bedrock;
          } else if (y === ceilingY - 1 && this.detailNoise.noise2D(wx * 0.25, wz * 0.25) > -0.1) {
            block = BlockId.Bedrock;
          } else if (spawnDist < 7.5 && y >= 26 && y <= 33) {
            // Guaranteed illuminated vaulted starting cavern chamber around (0, 4)
            const roofDist = Math.hypot(wx - 0.5, (y - 26) * 1.1, wz - 4.5);
            if (y === 26) {
              block = BlockId.Cobblestone;
            } else if (roofDist < 7.2) {
              block = BlockId.Air;
            }
          } else {
            // Multi-layered winding subterranean tunnels & vast caverns
            const n1 = this.caveNoise.noise3D(wx * 0.045, y * 0.068, wz * 0.045);
            const n2 = this.caveNoiseB.noise3D(wx * 0.045 + 31.7, y * 0.068 - 19.3, wz * 0.045 + 11.4);
            const tunnelSq = n1 * n1 + n2 * n2;
            const cavernField = this.terrainNoise.noise3D(wx * 0.032, y * 0.055, wz * 0.032);
            const isOpen =
              y >= 2 &&
              y <= ceilingY - 3 &&
              (tunnelSq < 0.058 || (y >= 10 && y <= 50 && cavernField > 0.22));

            if (isOpen) {
              block = y <= 6 ? BlockId.Lava : BlockId.Air;
            } else {
              // Rich subterranean mineral veins & glowing cavern veins
              const oreVal = this.oreNoise.noise3D(wx * 0.16, y * 0.16, wz * 0.16);
              const oreAlt = this.oreNoise.noise3D(wx * 0.2 + 47, y * 0.2 - 23, wz * 0.2 + 13);
              if (y >= 2 && y <= 18 && oreAlt > 0.54) block = BlockId.DiamondOre;
              else if (y >= 4 && y <= 28 && oreVal > 0.52) block = BlockId.GoldOre;
              else if (oreVal > 0.4) block = BlockId.IronOre;
              else if (oreVal < -0.39) block = BlockId.CoalOre;
              else if (y >= 42 && y <= ceilingY - 3 && oreAlt < -0.56) block = BlockId.Glowstone;
            }
          }

          data[chunkIndex(lx, y, lz)] = block;
        }
      }
    }

    // Hang stone/cobblestone stalactites from cavern ceilings & place starter glowstone lanterns at spawn
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        if (Math.hypot(wx - 0.5, wz - 4.5) < 7.5) {
          if ((wx === -3 || wx === 4) && wz === 4) {
            data[chunkIndex(lx, 27, lz)] = BlockId.Glowstone;
          }
          continue;
        }
        const roll = this.terrainNoise.hash2D(wx, wz, 617);
        if (roll < 0.045) {
          for (let y = ceilingY - 3; y >= 14; y--) {
            if (
              data[chunkIndex(lx, y, lz)] === BlockId.Air &&
              data[chunkIndex(lx, y + 1, lz)] === BlockId.Stone
            ) {
              const len = 2 + Math.floor(this.terrainNoise.hash2D(wx, wz, 641 + y) * 4);
              for (let d = 0; d < len && y - d >= 8; d++) {
                if (data[chunkIndex(lx, y - d, lz)] !== BlockId.Air) break;
                data[chunkIndex(lx, y - d, lz)] = d === 0 ? BlockId.Stone : BlockId.Cobblestone;
              }
              break;
            }
          }
        }
      }
    }
  }

  private generateDefaultChunk(
    cx: number,
    cz: number,
    baseX: number,
    baseZ: number,
    data: Uint8Array,
  ): void {
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      for (let lz = 0; lz < CHUNK_SIZE; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        const surfaceY = this.getTerrainHeight(wx, wz);
        _genHeightBuf[lx * CHUNK_SIZE + lz] = surfaceY;

        const isAlpine = surfaceY >= 36;
        const isShore = surfaceY <= SEA_LEVEL + 1;
        const gravelPatch = isShore && this.detailNoise.noise2D(wx * 0.14, wz * 0.14) > 0.25;

        for (let y = 0; y < CHUNK_HEIGHT; y++) {
          let block = BlockId.Air;

          if (y === 0) {
            block = BlockId.Bedrock;
          } else if (y <= surfaceY) {
            if (y === surfaceY) {
              if (isAlpine) block = BlockId.Snow;
              else if (isShore) block = gravelPatch ? BlockId.Gravel : BlockId.Sand;
              else block = BlockId.Grass;
            } else if (y >= surfaceY - 3) {
              block = isShore ? (gravelPatch ? BlockId.Gravel : BlockId.Sand) : BlockId.Dirt;
            } else {
              block = BlockId.Stone;
              // Layered underground mineral veins (Coal, Iron, Gold, Diamond)
              const oreVal = this.oreNoise.noise3D(wx * 0.17, y * 0.17, wz * 0.17);
              const oreAlt = this.oreNoise.noise3D(wx * 0.21 + 53, y * 0.21 - 17, wz * 0.21 + 29);
              if (y >= 2 && y <= 13 && oreAlt > 0.56) {
                block = BlockId.DiamondOre;
              } else if (y >= 3 && y <= 16 && oreVal > 0.54) {
                block = BlockId.GoldOre;
              } else if (y >= 3 && y <= 32 && oreVal > 0.43) {
                block = BlockId.IronOre;
              } else if (y >= 4 && y <= 38 && oreVal < -0.41) {
                block = BlockId.CoalOre;
              }
            }

            // 3D Perlin worm/spaghetti caves beneath Y=40 (keeps spawn, lookout & village surface foundations safe)
            const nearSpawnProtected =
              wx * wx + wz * wz < 120 ||
              (wx >= -14 && wx <= -4 && wz >= -23 && wz <= -13) ||
              (this.isNearVillage(wx, wz, 16) && y > surfaceY - 6);
            const caveCeiling = isShore ? Math.min(surfaceY - 4, SEA_LEVEL - 2) : Math.min(surfaceY - 2, 40);
            if (!nearSpawnProtected && y >= 2 && y < caveCeiling) {
              const n1 = this.caveNoise.noise3D(wx * 0.055, y * 0.085, wz * 0.055);
              const n2 = this.caveNoiseB.noise3D(wx * 0.055 + 31.7, y * 0.085 - 19.3, wz * 0.055 + 11.4);
              const wormSq = n1 * n1 + n2 * n2;
              const isCavern = y < 22 && n1 > 0.44 && n2 > 0.12;
              if (wormSq < 0.024 || isCavern) {
                // Deep cave pockets hold molten Lava pools at Y <= 5
                block = y <= 5 ? BlockId.Lava : BlockId.Air;
              }
            }
          } else if (y <= SEA_LEVEL) {
            block = BlockId.Water;
          }

          data[chunkIndex(lx, y, lz)] = block;
        }
      }
    }

    // Deterministic oak trees using cached surface heights (avoids 2x redundant FBM recomputation!)
    for (let lx = 2; lx < CHUNK_SIZE - 2; lx++) {
      for (let lz = 2; lz < CHUNK_SIZE - 2; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        if (wx * wx + wz * wz < 36) continue;
        if (wx >= -15 && wx <= -3 && wz >= -24 && wz <= -12) continue;
        if (this.isNearVillage(wx, wz, 17)) continue;

        const surfaceY = _genHeightBuf[lx * CHUNK_SIZE + lz];
        if (surfaceY <= SEA_LEVEL + 1 || surfaceY >= 34) continue;
        if (data[chunkIndex(lx, surfaceY, lz)] !== BlockId.Grass) continue;

        const moisture = surfaceY >= 29 ? -1 : this.biomeNoise.fbm2D(wx * 0.012, wz * 0.012, 3);
        const treeChance = surfaceY >= 29 ? 0.01 : moisture > 0.06 ? 0.042 : 0.015;
        const roll = this.terrainNoise.hash2D(wx, wz, 71);

        if (roll < treeChance) {
          const trunkHeight = 4 + Math.floor(this.terrainNoise.hash2D(wx, wz, 131) * 3);
          const topY = surfaceY + trunkHeight;
          if (topY + 2 >= CHUNK_HEIGHT) continue;

          for (let ty = 1; ty <= trunkHeight; ty++) {
            data[chunkIndex(lx, surfaceY + ty, lz)] = BlockId.OakLog;
          }

          for (let dy = -1; dy <= 2; dy++) {
            const cy = topY + dy;
            if (cy >= CHUNK_HEIGHT) continue;
            const radius = dy === 2 ? 1 : 2;
            for (let dx = -radius; dx <= radius; dx++) {
              for (let dz = -radius; dz <= radius; dz++) {
                if (dx === 0 && dz === 0 && dy <= 0) continue;
                if (Math.abs(dx) === radius && Math.abs(dz) === radius && (dy === 2 || (dx + dz) % 2 === 0)) {
                  continue;
                }
                const tx = lx + dx;
                const tz = lz + dz;
                if (tx >= 0 && tx < CHUNK_SIZE && tz >= 0 && tz < CHUNK_SIZE) {
                  if (data[chunkIndex(tx, cy, tz)] === BlockId.Air) {
                    data[chunkIndex(tx, cy, tz)] = BlockId.OakLeaves;
                  }
                }
              }
            }
          }
        }
      }
    }

    // Sparse natural Ice pockets on Snowy Peaks, Cacti on dry Sand, and Sugar Cane along watery shorelines
    for (let lx = 1; lx < CHUNK_SIZE - 1; lx++) {
      for (let lz = 1; lz < CHUNK_SIZE - 1; lz++) {
        const wx = baseX + lx;
        const wz = baseZ + lz;
        if (wx * wx + wz * wz < 144) continue;
        if (wx >= -15 && wx <= -3 && wz >= -24 && wz <= -12) continue;
        if (this.isNearVillage(wx, wz, 19)) continue;

        const surfaceY = _genHeightBuf[lx * CHUNK_SIZE + lz];
        const surfBlock = data[chunkIndex(lx, surfaceY, lz)];

        // Frost Ice pockets on Snowy Peaks
        if (surfBlock === BlockId.Snow && surfaceY >= 36) {
          const frost = this.biomeNoise.noise2D(wx * 0.19 + 17, wz * 0.19 - 23);
          if (frost > 0.52) {
            data[chunkIndex(lx, surfaceY, lz)] = BlockId.Ice;
          }
          continue;
        }

        if (surfaceY + 3 >= CHUNK_HEIGHT) continue;
        if (data[chunkIndex(lx, surfaceY + 1, lz)] !== BlockId.Air) continue;

        // Sugar Cane (2-3 tall) on Sand/Grass/Dirt directly beside Water at sea level
        if (
          (surfaceY === SEA_LEVEL || surfaceY === SEA_LEVEL + 1) &&
          (surfBlock === BlockId.Sand || surfBlock === BlockId.Grass || surfBlock === BlockId.Dirt)
        ) {
          const hasAdjWater =
            data[chunkIndex(lx - 1, surfaceY, lz)] === BlockId.Water ||
            data[chunkIndex(lx + 1, surfaceY, lz)] === BlockId.Water ||
            data[chunkIndex(lx, surfaceY, lz - 1)] === BlockId.Water ||
            data[chunkIndex(lx, surfaceY, lz + 1)] === BlockId.Water;
          if (hasAdjWater && this.terrainNoise.hash2D(wx, wz, 313) < 0.045) {
            const h = 2 + Math.floor(this.terrainNoise.hash2D(wx, wz, 337) * 2);
            for (let dy = 1; dy <= h; dy++) {
              if (data[chunkIndex(lx, surfaceY + dy, lz)] === BlockId.Air) {
                data[chunkIndex(lx, surfaceY + dy, lz)] = BlockId.SugarCane;
              }
            }
            continue;
          }
        }

        // Cactus (2-3 tall) on dry Sand away from water & solid neighbors
        if (surfBlock === BlockId.Sand && surfaceY >= SEA_LEVEL + 1) {
          const adjClear =
            data[chunkIndex(lx - 1, surfaceY + 1, lz)] === BlockId.Air &&
            data[chunkIndex(lx + 1, surfaceY + 1, lz)] === BlockId.Air &&
            data[chunkIndex(lx, surfaceY + 1, lz - 1)] === BlockId.Air &&
            data[chunkIndex(lx, surfaceY + 1, lz + 1)] === BlockId.Air;
          if (adjClear && this.terrainNoise.hash2D(wx, wz, 409) < 0.015) {
            const h = 2 + Math.floor(this.terrainNoise.hash2D(wx, wz, 431) * 2);
            for (let dy = 1; dy <= h; dy++) {
              if (
                data[chunkIndex(lx - 1, surfaceY + dy, lz)] === BlockId.Air &&
                data[chunkIndex(lx + 1, surfaceY + dy, lz)] === BlockId.Air &&
                data[chunkIndex(lx, surfaceY + dy, lz - 1)] === BlockId.Air &&
                data[chunkIndex(lx, surfaceY + dy, lz + 1)] === BlockId.Air &&
                data[chunkIndex(lx, surfaceY + dy, lz)] === BlockId.Air
              ) {
                data[chunkIndex(lx, surfaceY + dy, lz)] = BlockId.Cactus;
              } else {
                break;
              }
            }
            continue;
          }
        }

        // Natural Tall Grass, Poppy & Dandelion flora on sunny Grass plains (outside spawn & village)
        if (surfBlock === BlockId.Grass && data[chunkIndex(lx, surfaceY + 1, lz)] === BlockId.Air) {
          const floraHash = this.terrainNoise.hash2D(wx, wz, 521);
          if (floraHash < 0.055) {
            data[chunkIndex(lx, surfaceY + 1, lz)] = BlockId.TallGrass;
          } else if (floraHash < 0.063) {
            data[chunkIndex(lx, surfaceY + 1, lz)] = BlockId.Poppy;
          } else if (floraHash < 0.071) {
            data[chunkIndex(lx, surfaceY + 1, lz)] = BlockId.Dandelion;
          }
        }
      }
    }

    // Stamp lookout tower & procedural wooden Village (never emit as player network deltas)
    const prevSuppressGen = this.suppressDeltaEmit;
    this.suppressDeltaEmit = true;
    try {
      this.stampLandmarkInChunk(cx, cz, data);
      this.stampVillageInChunk(cx, cz, data);
    } finally {
      this.suppressDeltaEmit = prevSuppressGen;
    }
  }

  private stampLandmarkInChunk(cx: number, cz: number, data: Uint8Array): void {
    const centerX = -9;
    const centerZ = -18;
    const minX = cx * CHUNK_SIZE;
    const maxX = minX + CHUNK_SIZE - 1;
    const minZ = cz * CHUNK_SIZE;
    const maxZ = minZ + CHUNK_SIZE - 1;

    if (centerX + 4 < minX || centerX - 4 > maxX || centerZ + 4 < minZ || centerZ - 4 > maxZ) {
      return;
    }

    const baseY = this.getTerrainHeight(centerX, centerZ);

    const put = (wx: number, wy: number, wz: number, id: BlockId) => {
      if (wx < minX || wx > maxX || wz < minZ || wz > maxZ || wy < 1 || wy >= CHUNK_HEIGHT) return;
      data[chunkIndex(wx - minX, wy, wz - minZ)] = id;
    };

    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        for (let y = baseY - 3; y <= baseY; y++) {
          put(centerX + dx, y, centerZ + dz, BlockId.Cobblestone);
        }
      }
    }

    for (let h = 1; h <= 7; h++) {
      const y = baseY + h;
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          const isEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
          const isCorner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
          if (!isEdge) {
            put(centerX + dx, y, centerZ + dz, h === 4 ? BlockId.OakPlanks : BlockId.Air);
            continue;
          }
          if (isCorner) {
            put(centerX + dx, y, centerZ + dz, BlockId.OakLog);
          } else if (dz === 2 && dx === 0 && (h === 1 || h === 2)) {
            put(centerX + dx, y, centerZ + dz, BlockId.Air);
          } else if ((h === 2 || h === 5) && (dx === 0 || dz === 0)) {
            put(centerX + dx, y, centerZ + dz, BlockId.Glass);
          } else {
            put(centerX + dx, y, centerZ + dz, h <= 3 ? BlockId.Cobblestone : BlockId.OakPlanks);
          }
        }
      }
    }

    // Interior Crafting Table, Furnace & stocked Chest
    put(centerX - 1, baseY + 1, centerZ - 1, BlockId.CraftingTable);
    put(centerX, baseY + 1, centerZ - 1, BlockId.Furnace);
    const furnaceKey = blockKey(centerX, baseY + 1, centerZ - 1);
    if (!this.furnaces.has(furnaceKey)) {
      const f = createInitialFurnaceState();
      f.input = { id: BlockId.RawIron, count: 4 };
      f.fuel = { id: BlockId.Coal, count: 4 };
      this.furnaces.set(furnaceKey, f);
    }

    put(centerX + 1, baseY + 1, centerZ - 1, BlockId.Chest);
    const chestKey = blockKey(centerX + 1, baseY + 1, centerZ - 1);
    if (!this.chests.has(chestKey)) {
      const loot: Array<InventorySlot | null> = Array.from({ length: CHEST_SLOTS }, () => null);
      loot[0] = { id: BlockId.TNT, count: 6 };
      loot[1] = { id: BlockId.Torch, count: 16 };
      loot[2] = { id: BlockId.Apple, count: 10 };
      loot[3] = { id: BlockId.RawIron, count: 12 };
      loot[4] = { id: BlockId.Coal, count: 16 };
      loot[5] = { id: BlockId.RedstoneDust, count: 16 };
      loot[6] = { id: BlockId.IronIngot, count: 6 };
      this.chests.set(chestKey, loot);
    }

    // Roof battlements & torches
    for (let dx = -3; dx <= 3; dx++) {
      for (let dz = -3; dz <= 3; dz++) {
        if (Math.abs(dx) === 3 && Math.abs(dz) === 3) continue;
        put(centerX + dx, baseY + 8, centerZ + dz, BlockId.Brick);
      }
    }
    for (let dx = -2; dx <= 2; dx++) {
      for (let dz = -2; dz <= 2; dz++) {
        const isEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
        if (isEdge && (dx + dz) % 2 === 0) {
          put(centerX + dx, baseY + 9, centerZ + dz, BlockId.Cobblestone);
        }
      }
    }
    put(centerX, baseY + 9, centerZ, BlockId.OakLog);
    put(centerX, baseY + 10, centerZ, BlockId.Glowstone);

    // Porch wall torches flanking the entrance
    const leftTorchX = centerX - 1;
    const rightTorchX = centerX + 1;
    const porchY = baseY + 3;
    const porchZ = centerZ + 3;
    put(leftTorchX, porchY, porchZ, BlockId.Torch);
    put(rightTorchX, porchY, porchZ, BlockId.Torch);
    this.torchMeta.set(blockKey(leftTorchX, porchY, porchZ), 'nz');
    this.torchMeta.set(blockKey(rightTorchX, porchY, porchZ), 'nz');

    // Courtyard Redstone Demo: Lever -> Redstone Dust trail -> Redstone Lamp (immediately interactive)
    const demoY = baseY;
    for (let dx = 2; dx <= 5; dx++) {
      put(centerX + dx, demoY, centerZ + 3, BlockId.Cobblestone);
    }
    put(centerX + 2, demoY + 1, centerZ + 3, BlockId.Lever);
    put(centerX + 3, demoY + 1, centerZ + 3, BlockId.RedstoneDust);
    put(centerX + 4, demoY + 1, centerZ + 3, BlockId.RedstoneDust);
    put(centerX + 5, demoY + 1, centerZ + 3, BlockId.RedstoneLamp);
    const leverKey = blockKey(centerX + 2, demoY + 1, centerZ + 3);
    if (!this.leverStates.has(leverKey)) {
      this.leverStates.set(leverKey, false);
    }
    this.trackedRedstoneBlocks.add(blockKey(centerX + 5, demoY + 1, centerZ + 3));
  }

  /** Stamps a procedural wooden Village (gravel plaza/paths, central lantern well, and 3 furnished huts) */
  private stampVillageInChunk(cx: number, cz: number, data: Uint8Array): void {
    const vc = this.getPrimaryVillageCenter();
    const vx = vc.x;
    const vz = vc.z;
    const minX = cx * CHUNK_SIZE;
    const maxX = minX + CHUNK_SIZE - 1;
    const minZ = cz * CHUNK_SIZE;
    const maxZ = minZ + CHUNK_SIZE - 1;

    if (vx + 16 < minX || vx - 16 > maxX || vz + 16 < minZ || vz - 16 > maxZ) {
      return;
    }

    const baseY = this.getTerrainHeight(vx, vz);

    const put = (wx: number, wy: number, wz: number, id: BlockId) => {
      if (wx < minX || wx > maxX || wz < minZ || wz > maxZ || wy < 1 || wy >= CHUNK_HEIGHT) return;
      data[chunkIndex(wx - minX, wy, wz - minZ)] = id;
    };

    // 1. Gravel plaza & cross roads
    for (let dx = -12; dx <= 12; dx++) {
      for (let dz = -12; dz <= 12; dz++) {
        const inPlaza = Math.abs(dx) <= 3 && Math.abs(dz) <= 3;
        const inCrossRoad = Math.abs(dx) <= 1 || Math.abs(dz) <= 1;
        if (!inPlaza && !inCrossRoad) continue;
        const wx = vx + dx;
        const wz = vz + dz;
        put(wx, baseY - 1, wz, BlockId.Dirt);
        put(wx, baseY, wz, BlockId.Gravel);
        for (let cy = baseY + 1; cy <= baseY + 6; cy++) {
          put(wx, cy, wz, BlockId.Air);
        }
      }
    }

    // 2. Central Cobblestone Well with water basin & warm Glowstone lantern roof
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const isEdge = Math.abs(dx) === 1 || Math.abs(dz) === 1;
        const isCorner = Math.abs(dx) === 1 && Math.abs(dz) === 1;
        put(vx + dx, baseY, vz + dz, isEdge ? BlockId.Cobblestone : BlockId.Water);
        put(vx + dx, baseY + 1, vz + dz, isEdge ? BlockId.Cobblestone : BlockId.Water);
        if (isCorner) {
          put(vx + dx, baseY + 2, vz + dz, BlockId.OakLog);
          put(vx + dx, baseY + 3, vz + dz, BlockId.OakLog);
        }
        put(vx + dx, baseY + 4, vz + dz, BlockId.OakPlanks);
      }
    }
    put(vx, baseY + 3, vz, BlockId.Glowstone);

    // 3. Street Lamp Posts along paths
    const lamps: Array<[number, number]> = [
      [vx - 5, vz + 2],
      [vx + 5, vz - 2],
      [vx - 2, vz + 7],
    ];
    for (const [lx, lz] of lamps) {
      put(lx, baseY, lz, BlockId.Cobblestone);
      put(lx, baseY + 1, lz, BlockId.OakLog);
      put(lx, baseY + 2, lz, BlockId.OakLog);
      put(lx, baseY + 3, lz, BlockId.OakLog);
      put(lx, baseY + 4, lz, BlockId.Glowstone);
    }

    // 4. Three cozy wooden village huts (5x5 footprint)
    const buildHut = (
      hx: number,
      hz: number,
      doorSide: 'south' | 'north' | 'west',
      furniture: 'crafter' | 'smith' | 'home',
    ) => {
      // Cobblestone foundation & air clearance
      for (let dx = -2; dx <= 2; dx++) {
        for (let dz = -2; dz <= 2; dz++) {
          for (let y = baseY - 2; y <= baseY; y++) {
            put(hx + dx, y, hz + dz, BlockId.Cobblestone);
          }
          for (let y = baseY + 1; y <= baseY + 7; y++) {
            put(hx + dx, y, hz + dz, BlockId.Air);
          }
        }
      }

      // Walls (height 3)
      for (let h = 1; h <= 3; h++) {
        const y = baseY + h;
        for (let dx = -2; dx <= 2; dx++) {
          for (let dz = -2; dz <= 2; dz++) {
            const isEdge = Math.abs(dx) === 2 || Math.abs(dz) === 2;
            if (!isEdge) continue;
            const isCorner = Math.abs(dx) === 2 && Math.abs(dz) === 2;
            const isDoor =
              (h === 1 || h === 2) &&
              ((doorSide === 'south' && dz === 2 && dx === 0) ||
                (doorSide === 'north' && dz === -2 && dx === 0) ||
                (doorSide === 'west' && dx === -2 && dz === 0));
            const isWindow = h === 2 && !isDoor && (dx === 0 || dz === 0);

            if (isDoor) {
              const doorId = h === 1 ? BlockId.WoodenDoor : BlockId.WoodenDoorTop;
              put(hx + dx, y, hz + dz, doorId);
              const dKey = blockKey(hx + dx, y, hz + dz);
              if (!this.blockStates.has(dKey)) {
                const facing = doorSide === 'south' ? 0 : doorSide === 'north' ? 1 : 3;
                this.blockStates.set(dKey, facing);
              }
            } else if (isCorner) {
              put(hx + dx, y, hz + dz, BlockId.OakLog);
            } else if (isWindow) {
              put(hx + dx, y, hz + dz, BlockId.GlassPane);
            } else {
              put(hx + dx, y, hz + dz, BlockId.OakPlanks);
            }
          }
        }
      }

      // Stepped wooden roof
      for (let dx = -3; dx <= 3; dx++) {
        for (let dz = -3; dz <= 3; dz++) {
          if (Math.abs(dx) === 3 && Math.abs(dz) === 3) continue;
          const isRim = Math.abs(dx) === 3 || Math.abs(dz) === 3;
          put(hx + dx, baseY + 4, hz + dz, isRim ? BlockId.OakLog : BlockId.OakPlanks);
        }
      }
      for (let dx = -1; dx <= 1; dx++) {
        for (let dz = -1; dz <= 1; dz++) {
          put(hx + dx, baseY + 5, hz + dz, BlockId.OakPlanks);
        }
      }

      // Interior torch & villager furniture
      put(hx, baseY + 3, hz, BlockId.Glowstone);
      if (furniture === 'crafter') {
        put(hx - 1, baseY + 1, hz - 1, BlockId.CraftingTable);
        put(hx + 1, baseY + 1, hz - 1, BlockId.Chest);
        const ck = blockKey(hx + 1, baseY + 1, hz - 1);
        if (!this.chests.has(ck)) {
          const loot: Array<InventorySlot | null> = Array.from({ length: CHEST_SLOTS }, () => null);
          loot[0] = { id: BlockId.Apple, count: 8 };
          loot[1] = { id: BlockId.OakPlanks, count: 24 };
          loot[2] = { id: BlockId.Torch, count: 12 };
          loot[3] = { id: BlockId.IronIngot, count: 4 };
          this.chests.set(ck, loot);
        }
      } else if (furniture === 'smith') {
        put(hx - 1, baseY + 1, hz - 1, BlockId.Furnace);
        put(hx + 1, baseY + 1, hz - 1, BlockId.Cobblestone);
      } else {
        put(hx + 1, baseY + 1, hz + 1, BlockId.Chest);
        const ck = blockKey(hx + 1, baseY + 1, hz + 1);
        if (!this.chests.has(ck)) {
          const loot: Array<InventorySlot | null> = Array.from({ length: CHEST_SLOTS }, () => null);
          loot[0] = { id: BlockId.CookedPorkchop, count: 6 };
          loot[1] = { id: BlockId.Coal, count: 12 };
          loot[2] = { id: BlockId.Wool, count: 8 };
          this.chests.set(ck, loot);
        }
      }

      // Entrance porch torch
      const torchX = doorSide === 'west' ? hx - 3 : hx + 1;
      const torchZ = doorSide === 'south' ? hz + 3 : doorSide === 'north' ? hz - 3 : hz + 1;
      put(torchX, baseY + 1, torchZ, BlockId.Torch);
      this.torchMeta.set(blockKey(torchX, baseY + 1, torchZ), 'floor');
    };

    buildHut(vx - 8, vz - 8, 'south', 'crafter');
    buildHut(vx + 8, vz - 8, 'south', 'smith');
    buildHut(vx + 8, vz + 8, 'north', 'home');
  }

  private markChunkDirtyIfLoaded(cx: number, cz: number): void {
    const key = packChunkKey(cx, cz);
    if (this.chunks.has(key)) {
      this.dirtyChunks.add(key);
    }
  }

  /** Fast integer-coordinate voxel lookup with zero string allocations & 1-slot chunk cache */
  getBlockInt(x: number, y: number, z: number): BlockId {
    if (y < 0) {
      return this.worldType === 'floating_islands' || this.dimension === 'end'
        ? BlockId.Air
        : BlockId.Bedrock;
    }
    if (y >= CHUNK_HEIGHT) return BlockId.Air;
    const cx = x >> 4;
    const cz = z >> 4;
    const key = (cx + CHUNK_COORD_BIAS) * CHUNK_COORD_STRIDE + (cz + CHUNK_COORD_BIAS);
    let data: Uint8Array | undefined;
    if (key === this.cachedChunkKey) {
      data = this.cachedChunkData;
    } else {
      data = this.chunks.get(key);
      this.cachedChunkKey = key;
      this.cachedChunkData = data;
    }
    if (!data) return BlockId.Air;
    const lx = x & 15;
    const lz = z & 15;
    return data[(y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx] as BlockId;
  }

  /** Direct chunk typed-array lookup used by fast zero-Map chunk lighting */
  getChunkBlocks(cx: number, cz: number): Uint8Array | null {
    return this.getChunkData(cx, cz) ?? null;
  }

  getBlock(wx: number, wy: number, wz: number): BlockId {
    return this.getBlockInt(Math.floor(wx), Math.floor(wy), Math.floor(wz));
  }

  setBlock(
    wx: number,
    wy: number,
    wz: number,
    id: BlockId,
    recordDelta = true,
    torchAttach?: TorchAttach,
  ): boolean {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y <= 0 || y >= CHUNK_HEIGHT) return false;

    const cx = x >> 4;
    const cz = z >> 4;
    const data = this.ensureChunk(cx, cz);
    const lx = x & 15;
    const lz = z & 15;
    const idx = (y * CHUNK_SIZE + lz) * CHUNK_SIZE + lx;
    const prevId = data[idx] as BlockId;
    if (prevId === id && id !== BlockId.Torch) return false;

    data[idx] = id;
    const bKey = blockKey(x, y, z);

    if (id === BlockId.Torch) {
      this.torchMeta.set(bKey, torchAttach ?? 'floor');
    } else if (prevId === BlockId.Torch) {
      this.torchMeta.delete(bKey);
    }

    if (prevId === BlockId.Chest && id !== BlockId.Chest) {
      this.chests.delete(bKey);
    } else if (id === BlockId.Chest && !this.chests.has(bKey)) {
      this.chests.set(bKey, Array.from({ length: CHEST_SLOTS }, () => null));
    }

    const wasFurnace = prevId === BlockId.Furnace || prevId === BlockId.FurnaceLit;
    const isFurnace = id === BlockId.Furnace || id === BlockId.FurnaceLit;
    if (wasFurnace && !isFurnace) {
      this.furnaces.delete(bKey);
    } else if (isFurnace && !this.furnaces.has(bKey)) {
      this.furnaces.set(bKey, createInitialFurnaceState());
    }

    if (prevId === BlockId.Lever && id !== BlockId.Lever) {
      this.leverStates.delete(bKey);
    } else if (id === BlockId.Lever && !this.leverStates.has(bKey)) {
      this.leverStates.set(bKey, false);
    }

    if (id === BlockId.RedstoneLamp || id === BlockId.RedstoneLampLit || id === BlockId.TNT) {
      this.trackedRedstoneBlocks.add(bKey);
    } else if (
      prevId === BlockId.RedstoneLamp ||
      prevId === BlockId.RedstoneLampLit ||
      prevId === BlockId.TNT
    ) {
      this.trackedRedstoneBlocks.delete(bKey);
    }

    if (id === BlockId.Farmland || id === BlockId.WheatCrop) {
      this.trackedFarmBlocks.add(bKey);
    } else if (prevId === BlockId.Farmland || prevId === BlockId.WheatCrop) {
      this.trackedFarmBlocks.delete(bKey);
    }

    if (id === BlockId.Fire) {
      this.trackedFireBlocks.add(bKey);
    } else if (prevId === BlockId.Fire) {
      this.trackedFireBlocks.delete(bKey);
    }

    if (
      prevId !== id &&
      id !== BlockId.WoodenDoor &&
      id !== BlockId.WoodenDoorTop &&
      id !== BlockId.OakStairs &&
      id !== BlockId.StoneStairs &&
      id !== BlockId.OakSlab &&
      id !== BlockId.CobblestoneSlab &&
      id !== BlockId.Ladder &&
      id !== BlockId.Water &&
      id !== BlockId.Lava &&
      id !== BlockId.RedBed &&
      id !== BlockId.RedBedHead &&
      id !== BlockId.Chest &&
      id !== BlockId.Furnace &&
      id !== BlockId.FurnaceLit &&
      id !== BlockId.Farmland &&
      id !== BlockId.WheatCrop &&
      id !== BlockId.NetherPortal &&
      id !== BlockId.EndPortalFrame
    ) {
      this.blockStates.delete(bKey);
    }

    if (recordDelta) {
      this.modifications.set(bKey, id);
      if (this.onDeltaEmit && !this.suppressDeltaEmit) {
        this.onDeltaEmit(
          x,
          y,
          z,
          id,
          this.blockStates.get(bKey),
          id === BlockId.Torch ? (torchAttach ?? 'floor') : undefined,
        );
      }
    }

    const key = packChunkKey(cx, cz);
    this.dirtyChunks.add(key);
    // Mark neighbor chunks dirty within 8 blocks so sky/torch light propagation stays seamless across chunk borders
    if (lx < 8) this.markChunkDirtyIfLoaded(cx - 1, cz);
    if (lx >= CHUNK_SIZE - 8) this.markChunkDirtyIfLoaded(cx + 1, cz);
    if (lz < 8) this.markChunkDirtyIfLoaded(cx, cz - 1);
    if (lz >= CHUNK_SIZE - 8) this.markChunkDirtyIfLoaded(cx, cz + 1);
    this.revision++;

    // Extinguish adjacent Fire immediately if support block was removed or Water was placed nearby
    if (id === BlockId.Air || id === BlockId.Water) {
      const fireChecks: ReadonlyArray<[number, number, number]> = [
        [x, y + 1, z],
        [x - 1, y, z],
        [x + 1, y, z],
        [x, y, z - 1],
        [x, y, z + 1],
        [x, y - 1, z],
      ];
      for (let i = 0; i < fireChecks.length; i++) {
        const [fx, fy, fz] = fireChecks[i];
        if (fy > 0 && fy < CHUNK_HEIGHT && this.hasChunk(fx >> 4, fz >> 4)) {
          if (this.getBlockInt(fx, fy, fz) === BlockId.Fire && !this.canSupportFire(fx, fy, fz)) {
            this.setBlock(fx, fy, fz, BlockId.Air, recordDelta);
          }
        }
      }
    }

    return true;
  }

  /** Atomically writes both block ID and blockState metadata (used by portals, crops & fluid generators). */
  setBlockWithState(
    wx: number,
    wy: number,
    wz: number,
    id: BlockId,
    state = 0,
    recordDelta = true,
  ): boolean {
    const x = Math.floor(wx);
    const y = Math.floor(wy);
    const z = Math.floor(wz);
    if (y <= 0 || y >= CHUNK_HEIGHT) return false;
    const bKey = blockKey(x, y, z);
    const prevId = this.getBlockInt(x, y, z);
    if (id !== BlockId.Air && state !== 0) {
      this.blockStates.set(bKey, state);
    } else if (id === BlockId.Air) {
      this.blockStates.delete(bKey);
    } else {
      this.blockStates.set(bKey, 0);
    }
    if (prevId === id) {
      this.setBlockState(x, y, z, state);
      return true;
    }
    return this.setBlock(x, y, z, id, recordDelta);
  }

  getBlockState(x: number, y: number, z: number): number {
    return this.blockStates.get(blockKey(Math.floor(x), Math.floor(y), Math.floor(z))) ?? 0;
  }

  setBlockState(x: number, y: number, z: number, state: number): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const bKey = blockKey(ix, iy, iz);
    this.blockStates.set(bKey, state);
    const cx = ix >> 4;
    const cz = iz >> 4;
    if (this.onDeltaEmit && !this.suppressDeltaEmit && this.hasChunk(cx, cz)) {
      const curId = this.getBlockInt(ix, iy, iz);
      if (curId !== BlockId.Air) {
        this.onDeltaEmit(
          ix,
          iy,
          iz,
          curId,
          state,
          curId === BlockId.Torch ? this.torchMeta.get(bKey) : undefined,
        );
      }
    }
    this.dirtyChunks.add(packChunkKey(cx, cz));
    const lx = ix & 15;
    const lz = iz & 15;
    if (lx === 0) this.markChunkDirtyIfLoaded(cx - 1, cz);
    if (lx === CHUNK_SIZE - 1) this.markChunkDirtyIfLoaded(cx + 1, cz);
    if (lz === 0) this.markChunkDirtyIfLoaded(cx, cz - 1);
    if (lz === CHUNK_SIZE - 1) this.markChunkDirtyIfLoaded(cx, cz + 1);
    this.revision++;
  }

  isDoorOpen(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const id = this.getBlockInt(ix, iy, iz);
    if (id === BlockId.WoodenDoorTop) {
      return (this.getBlockState(ix, iy - 1, iz) & 4) !== 0;
    }
    return (this.getBlockState(ix, iy, iz) & 4) !== 0;
  }

  /**
   * Places a 2-block tall thin Wooden Door (bottom at y, top at y+1) flush to edge 0..3
   * (0=+Z, 1=-Z, 2=+X, 3=-X). Automatically mirrors hinges when placed beside an existing door
   * to form an authentic outward-opening Double Door.
   */
  placeWoodenDoor(x: number, y: number, z: number, facing: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 0 || iy + 1 >= CHUNK_HEIGHT) return false;
    const lower = this.getBlockInt(ix, iy, iz);
    const upper = this.getBlockInt(ix, iy + 1, iz);
    if ((lower !== BlockId.Air && lower !== BlockId.Water) || (upper !== BlockId.Air && upper !== BlockId.Water)) {
      return false;
    }

    const edge = facing & 3;
    let hingeBit = 0; // 0 = min-axis outer hinge, 8 = max-axis outer hinge

    // Adaptive Double-Door Pairing along perpendicular doorway axis
    if (edge === 0 || edge === 1) {
      // Door spans X axis -> check X-1 and X+1
      const leftId = this.getBlockInt(ix - 1, iy, iz);
      const rightId = this.getBlockInt(ix + 1, iy, iz);
      if (leftId === BlockId.WoodenDoor && (this.getBlockState(ix - 1, iy, iz) & 3) === edge) {
        // Left neighbor uses min-X hinge (0), new right door mirrors to max-X hinge (8)
        const leftCur = this.getBlockState(ix - 1, iy, iz) & ~8;
        this.setBlockState(ix - 1, iy, iz, leftCur);
        if (this.getBlockInt(ix - 1, iy + 1, iz) === BlockId.WoodenDoorTop) {
          this.setBlockState(ix - 1, iy + 1, iz, leftCur);
        }
        hingeBit = 8;
      } else if (rightId === BlockId.WoodenDoor && (this.getBlockState(ix + 1, iy, iz) & 3) === edge) {
        // New left door uses min-X hinge (0), right neighbor mirrors to max-X hinge (8)
        const rightCur = this.getBlockState(ix + 1, iy, iz) | 8;
        this.setBlockState(ix + 1, iy, iz, rightCur);
        if (this.getBlockInt(ix + 1, iy + 1, iz) === BlockId.WoodenDoorTop) {
          this.setBlockState(ix + 1, iy + 1, iz, rightCur);
        }
        hingeBit = 0;
      }
    } else {
      // Door spans Z axis -> check Z-1 and Z+1
      const minZId = this.getBlockInt(ix, iy, iz - 1);
      const maxZId = this.getBlockInt(ix, iy, iz + 1);
      if (minZId === BlockId.WoodenDoor && (this.getBlockState(ix, iy, iz - 1) & 3) === edge) {
        const minCur = this.getBlockState(ix, iy, iz - 1) & ~8;
        this.setBlockState(ix, iy, iz - 1, minCur);
        if (this.getBlockInt(ix, iy + 1, iz - 1) === BlockId.WoodenDoorTop) {
          this.setBlockState(ix, iy + 1, iz - 1, minCur);
        }
        hingeBit = 8;
      } else if (maxZId === BlockId.WoodenDoor && (this.getBlockState(ix, iy, iz + 1) & 3) === edge) {
        const maxCur = this.getBlockState(ix, iy, iz + 1) | 8;
        this.setBlockState(ix, iy, iz + 1, maxCur);
        if (this.getBlockInt(ix, iy + 1, iz + 1) === BlockId.WoodenDoorTop) {
          this.setBlockState(ix, iy + 1, iz + 1, maxCur);
        }
        hingeBit = 0;
      }
    }

    const cleanState = edge | hingeBit;
    this.blockStates.set(blockKey(ix, iy, iz), cleanState);
    this.blockStates.set(blockKey(ix, iy + 1, iz), cleanState);
    this.setBlock(ix, iy, iz, BlockId.WoodenDoor, recordDelta);
    this.setBlock(ix, iy + 1, iz, BlockId.WoodenDoorTop, recordDelta);
    return true;
  }

  /** Toggles a 2-block Wooden Door open/closed and returns the new open state */
  toggleDoor(x: number, y: number, z: number): { toggled: boolean; open: boolean } {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const id = this.getBlockInt(ix, iy, iz);
    if (id !== BlockId.WoodenDoor && id !== BlockId.WoodenDoorTop) {
      return { toggled: false, open: false };
    }
    const baseY = id === BlockId.WoodenDoorTop ? iy - 1 : iy;
    const curState = this.getBlockState(ix, baseY, iz);
    const nextState = curState ^ 4;
    this.setBlockState(ix, baseY, iz, nextState);
    if (this.getBlockInt(ix, baseY + 1, iz) === BlockId.WoodenDoorTop) {
      this.setBlockState(ix, baseY + 1, iz, nextState);
    }
    return { toggled: true, open: (nextState & 4) !== 0 };
  }

  /** Breaks both halves of a 2-block Wooden Door cleanly */
  breakWoodenDoor(x: number, y: number, z: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const id = this.getBlockInt(ix, iy, iz);
    if (id !== BlockId.WoodenDoor && id !== BlockId.WoodenDoorTop) return false;
    const baseY = id === BlockId.WoodenDoorTop ? iy - 1 : iy;
    this.blockStates.delete(blockKey(ix, baseY, iz));
    this.blockStates.delete(blockKey(ix, baseY + 1, iz));
    this.setBlock(ix, baseY, iz, BlockId.Air, recordDelta);
    if (this.getBlockInt(ix, baseY + 1, iz) === BlockId.WoodenDoorTop) {
      this.setBlock(ix, baseY + 1, iz, BlockId.Air, recordDelta);
    }
    return true;
  }

  /**
   * Places a 2-block classic Red Bed: Foot at (x,y,z) and Head (pillow) at (x+dx, y, z+dz)
   * where facing 0=-Z, 1=+Z, 2=-X, 3=+X.
   */
  placeBed(x: number, y: number, z: number, facing: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 0 || iy >= CHUNK_HEIGHT) return false;
    const f = facing & 3;
    const dx = f === 2 ? -1 : f === 3 ? 1 : 0;
    const dz = f === 0 ? -1 : f === 1 ? 1 : 0;
    const hx = ix + dx;
    const hz = iz + dz;

    const footCur = this.getBlockInt(ix, iy, iz);
    const headCur = this.getBlockInt(hx, iy, hz);
    if (
      (footCur !== BlockId.Air && footCur !== BlockId.Water) ||
      (headCur !== BlockId.Air && headCur !== BlockId.Water)
    ) {
      return false;
    }

    this.blockStates.set(blockKey(ix, iy, iz), f);
    this.blockStates.set(blockKey(hx, iy, hz), f);
    this.setBlock(ix, iy, iz, BlockId.RedBed, recordDelta);
    this.setBlock(hx, iy, hz, BlockId.RedBedHead, recordDelta);
    return true;
  }

  /** Breaks both halves of a 2-block Red Bed regardless of which half was targeted */
  breakBed(x: number, y: number, z: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const id = this.getBlockInt(ix, iy, iz);
    if (id !== BlockId.RedBed && id !== BlockId.RedBedHead) return false;
    const f = this.getBlockState(ix, iy, iz) & 3;
    const dx = f === 2 ? -1 : f === 3 ? 1 : 0;
    const dz = f === 0 ? -1 : f === 1 ? 1 : 0;
    const ox = id === BlockId.RedBed ? ix + dx : ix - dx;
    const oz = id === BlockId.RedBed ? iz + dz : iz - dz;
    const expectedOther = id === BlockId.RedBed ? BlockId.RedBedHead : BlockId.RedBed;

    this.blockStates.delete(blockKey(ix, iy, iz));
    this.setBlock(ix, iy, iz, BlockId.Air, recordDelta);
    if (this.getBlockInt(ox, iy, oz) === expectedOther) {
      this.blockStates.delete(blockKey(ox, iy, oz));
      this.setBlock(ox, iy, oz, BlockId.Air, recordDelta);
    }
    return true;
  }

  /**
   * Places an oriented Chest (facing 0=+Z, 1=-Z, 2=+X, 3=-X).
   * Automatically pairs with an adjacent single Chest along its perpendicular width axis
   * to form a seamless 54-slot Adaptive Double Chest.
   */
  placeChest(x: number, y: number, z: number, facing: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 0 || iy >= CHUNK_HEIGHT) return false;
    const cur = this.getBlockInt(ix, iy, iz);
    if (cur !== BlockId.Air && cur !== BlockId.Water) return false;

    const f = facing & 3;
    let state = f; // bits 2..3: 0=single, 4=left (min-axis), 8=right (max-axis)

    const tryPair = (nx: number, nz: number, neighborIsMin: boolean): boolean => {
      if (this.getBlockInt(nx, iy, nz) !== BlockId.Chest) return false;
      const nSt = this.getBlockState(nx, iy, nz);
      if ((nSt & 12) !== 0) return false; // Neighbor is already part of a double chest
      const nFacing = nSt & 3;
      // Only pair if neighbor faces along the same front/back axis (both ±Z or both ±X)
      const sameAxis = (f <= 1 && nFacing <= 1) || (f >= 2 && nFacing >= 2);
      const pairFacing = sameAxis ? nFacing : f;
      if (neighborIsMin) {
        this.setBlockState(nx, iy, nz, pairFacing | 4); // neighbor = left
        state = pairFacing | 8; // new = right
      } else {
        this.setBlockState(nx, iy, nz, pairFacing | 8); // neighbor = right
        state = pairFacing | 4; // new = left
      }
      return true;
    };

    if (f <= 1) {
      // Facing ±Z: width spans X
      if (!tryPair(ix - 1, iz, true)) {
        tryPair(ix + 1, iz, false);
      }
    } else {
      // Facing ±X: width spans Z
      if (!tryPair(ix, iz - 1, true)) {
        tryPair(ix, iz + 1, false);
      }
    }

    this.blockStates.set(blockKey(ix, iy, iz), state);
    this.setBlock(ix, iy, iz, BlockId.Chest, recordDelta);
    return true;
  }

  /** Returns the partner voxel coordinate if this chest is paired as a Double Chest, else null */
  getDoubleChestPartner(x: number, y: number, z: number): [number, number, number] | null {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (this.getBlockInt(ix, iy, iz) !== BlockId.Chest) return null;
    const st = this.getBlockState(ix, iy, iz);
    const typeBits = st & 12;
    if (typeBits === 0) return null;
    const f = st & 3;
    const step = typeBits === 4 ? 1 : -1;
    const px = f <= 1 ? ix + step : ix;
    const pz = f >= 2 ? iz + step : iz;
    if (this.getBlockInt(px, iy, pz) !== BlockId.Chest) return null;
    return [px, iy, pz];
  }

  /** Breaks a Chest and unpairs any Double Chest partner cleanly back to a Single Chest */
  breakChest(x: number, y: number, z: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (this.getBlockInt(ix, iy, iz) !== BlockId.Chest) return false;
    const partner = this.getDoubleChestPartner(ix, iy, iz);
    if (partner) {
      const pSt = this.getBlockState(partner[0], partner[1], partner[2]);
      this.setBlockState(partner[0], partner[1], partner[2], pSt & 3);
    }
    this.blockStates.delete(blockKey(ix, iy, iz));
    this.setBlock(ix, iy, iz, BlockId.Air, recordDelta);
    return true;
  }

  /** True if an opaque full solid block sits directly above the Chest (or either half of a Double Chest) */
  isChestObstructed(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (this.getBlockInt(ix, iy, iz) !== BlockId.Chest) return false;
    const checkAbove = (ax: number, ay: number, az: number): boolean => {
      if (ay >= CHUNK_HEIGHT) return false;
      const aboveId = this.getBlockInt(ax, ay, az);
      const def = getBlockDef(aboveId);
      return def.solid && !def.transparent && !def.nonCube;
    };
    if (checkAbove(ix, iy + 1, iz)) return true;
    const partner = this.getDoubleChestPartner(ix, iy, iz);
    if (partner && checkAbove(partner[0], partner[1] + 1, partner[2])) return true;
    return false;
  }

  getFurnaceState(x: number, y: number, z: number): FurnaceState {
    const k = blockKey(Math.floor(x), Math.floor(y), Math.floor(z));
    let st = this.furnaces.get(k);
    if (!st) {
      st = createInitialFurnaceState();
      this.furnaces.set(k, st);
    }
    return st;
  }

  setFurnaceState(x: number, y: number, z: number, state: FurnaceState): void {
    this.furnaces.set(blockKey(Math.floor(x), Math.floor(y), Math.floor(z)), {
      input: state.input ? { ...state.input } : null,
      fuel: state.fuel ? { ...state.fuel } : null,
      output: state.output ? { ...state.output } : null,
      burnTime: state.burnTime,
      burnDuration: state.burnDuration,
      smeltProgress: state.smeltProgress,
    });
  }

  getChestInventory(x: number, y: number, z: number): Array<InventorySlot | null> {
    const k = blockKey(Math.floor(x), Math.floor(y), Math.floor(z));
    let inv = this.chests.get(k);
    if (!inv) {
      inv = Array.from({ length: CHEST_SLOTS }, () => null);
      this.chests.set(k, inv);
    }
    return inv;
  }

  setChestInventory(x: number, y: number, z: number, slots: Array<InventorySlot | null>): void {
    this.chests.set(blockKey(x, y, z), slots.map((s) => (s ? { ...s } : null)));
  }

  /** Returns 27 slots for a Single Chest or canonically ordered 54 slots for a Double Chest */
  getCombinedChestInventory(x: number, y: number, z: number): {
    slots: Array<InventorySlot | null>;
    isDouble: boolean;
    partner: [number, number, number] | null;
  } {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const partner = this.getDoubleChestPartner(ix, iy, iz);
    if (!partner) {
      return { slots: this.getChestInventory(ix, iy, iz), isDouble: false, partner: null };
    }
    const isLeft = (this.getBlockState(ix, iy, iz) & 12) === 4;
    const leftPos: [number, number, number] = isLeft ? [ix, iy, iz] : partner;
    const rightPos: [number, number, number] = isLeft ? partner : [ix, iy, iz];
    const leftInv = this.getChestInventory(leftPos[0], leftPos[1], leftPos[2]);
    const rightInv = this.getChestInventory(rightPos[0], rightPos[1], rightPos[2]);
    return {
      slots: [...leftInv, ...rightInv],
      isDouble: true,
      partner,
    };
  }

  /** Writes 27 slots to a Single Chest or splits 54 slots cleanly across a Double Chest pair */
  setCombinedChestInventory(x: number, y: number, z: number, slots: Array<InventorySlot | null>): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const partner = this.getDoubleChestPartner(ix, iy, iz);
    if (!partner) {
      this.setChestInventory(ix, iy, iz, slots.slice(0, CHEST_SLOTS));
      return;
    }
    const isLeft = (this.getBlockState(ix, iy, iz) & 12) === 4;
    const leftPos: [number, number, number] = isLeft ? [ix, iy, iz] : partner;
    const rightPos: [number, number, number] = isLeft ? partner : [ix, iy, iz];
    this.setChestInventory(leftPos[0], leftPos[1], leftPos[2], slots.slice(0, CHEST_SLOTS));
    this.setChestInventory(rightPos[0], rightPos[1], rightPos[2], slots.slice(CHEST_SLOTS, CHEST_SLOTS * 2));
  }

  /** Carves a TNT crater of radius `r`, chaining any nearby TNT blocks */
  explodeSphere(cx: number, cy: number, cz: number, radius = 3.5): ExplosionResult {
    const destroyed: Array<{ x: number; y: number; z: number; id: BlockId }> = [];
    const chainedTnt: Array<[number, number, number]> = [];
    const rCeil = Math.ceil(radius);
    const maxDistSq = (radius + 0.25) * (radius + 0.25);

    for (let dx = -rCeil; dx <= rCeil; dx++) {
      for (let dy = -rCeil; dy <= rCeil; dy++) {
        for (let dz = -rCeil; dz <= rCeil; dz++) {
          if (dx * dx + dy * dy + dz * dz > maxDistSq) continue;
          const bx = Math.floor(cx + dx);
          const by = Math.floor(cy + dy);
          const bz = Math.floor(cz + dz);
          if (by <= 1 || by >= CHUNK_HEIGHT) continue;

          const id = this.getBlockInt(bx, by, bz);
          if (
            id === BlockId.Air ||
            id === BlockId.Bedrock ||
            id === BlockId.Water ||
            id === BlockId.Obsidian ||
            id === BlockId.EndPortal ||
            id === BlockId.EndPortalFrame ||
            id === BlockId.DragonEgg ||
            id === BlockId.EnchantingTable
          ) {
            continue;
          }

          if (id === BlockId.TNT) {
            this.setBlock(bx, by, bz, BlockId.Air, true);
            chainedTnt.push([bx, by, bz]);
          } else {
            this.setBlock(bx, by, bz, BlockId.Air, true);
            destroyed.push({ x: bx, y: by, z: bz, id });
          }
        }
      }
    }

    return { destroyed, chainedTnt };
  }

  /**
   * Places a Lower (state=0), Upper (state=1), or merges into a Double Slab (state=2).
   */
  placeSlab(
    x: number,
    y: number,
    z: number,
    slabId: BlockId.OakSlab | BlockId.CobblestoneSlab,
    upper: boolean,
    recordDelta = true,
  ): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 0 || iy >= CHUNK_HEIGHT) return false;
    const cur = this.getBlockInt(ix, iy, iz);
    if (cur === slabId) {
      const curState = this.getBlockState(ix, iy, iz);
      if ((upper && curState === 0) || (!upper && curState === 1)) {
        this.setBlockState(ix, iy, iz, 2);
        return true;
      }
      return false;
    }
    if (cur !== BlockId.Air && cur !== BlockId.Water) return false;
    this.blockStates.set(blockKey(ix, iy, iz), upper ? 1 : 0);
    this.setBlock(ix, iy, iz, slabId, recordDelta);
    return true;
  }

  /**
   * Places a climbable Ladder clinging to a vertical solid block face.
   * State 0=+Z wall, 1=-Z wall, 2=+X wall, 3=-X wall inside target voxel (x,y,z).
   */
  placeLadder(
    x: number,
    y: number,
    z: number,
    faceNx: number,
    faceNy: number,
    faceNz: number,
    recordDelta = true,
  ): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 0 || iy >= CHUNK_HEIGHT) return false;
    if (faceNy !== 0 || (faceNx === 0 && faceNz === 0)) return false;

    const cur = this.getBlockInt(ix, iy, iz);
    if (cur !== BlockId.Air && cur !== BlockId.Water) return false;

    const backId = this.getBlockInt(ix - faceNx, iy, iz - faceNz);
    const backDef = getBlockDef(backId);
    if (!backDef.solid || backDef.nonCube) return false;

    // Cling edge inside target voxel faces the backing block (-normal)
    const wallState = faceNz === -1 ? 0 : faceNz === 1 ? 1 : faceNx === -1 ? 2 : 3;
    this.blockStates.set(blockKey(ix, iy, iz), wallState);
    this.setBlock(ix, iy, iz, BlockId.Ladder, recordDelta);
    return true;
  }

  canPlaceCactus(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 1 || iy >= CHUNK_HEIGHT) return false;
    const below = this.getBlockInt(ix, iy - 1, iz);
    if (below !== BlockId.Sand && below !== BlockId.Cactus) return false;
    const neighbors = [
      this.getBlockInt(ix - 1, iy, iz),
      this.getBlockInt(ix + 1, iy, iz),
      this.getBlockInt(ix, iy, iz - 1),
      this.getBlockInt(ix, iy, iz + 1),
    ];
    for (let i = 0; i < 4; i++) {
      const nid = neighbors[i];
      if (nid === BlockId.Cactus || getBlockDef(nid).solid) return false;
    }
    return true;
  }

  canPlaceSugarCane(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 1 || iy >= CHUNK_HEIGHT) return false;
    const below = this.getBlockInt(ix, iy - 1, iz);
    if (below === BlockId.SugarCane) return true;
    if (below !== BlockId.Sand && below !== BlockId.Dirt && below !== BlockId.Grass) return false;
    return (
      this.getBlockInt(ix - 1, iy - 1, iz) === BlockId.Water ||
      this.getBlockInt(ix + 1, iy - 1, iz) === BlockId.Water ||
      this.getBlockInt(ix, iy - 1, iz - 1) === BlockId.Water ||
      this.getBlockInt(ix, iy - 1, iz + 1) === BlockId.Water
    );
  }

  canPlaceGroundPlant(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 1 || iy >= CHUNK_HEIGHT) return false;
    const below = this.getBlockInt(ix, iy - 1, iz);
    return below === BlockId.Grass || below === BlockId.Dirt;
  }

  private enqueueWaterCell(x: number, y: number, z: number): void {
    if (y <= 0 || y >= CHUNK_HEIGHT) return;
    if (!this.hasChunk(x >> 4, z >> 4)) return;
    if (this.waterQueue.length >= 1024) return;
    const key = blockKey(x, y, z);
    if (this.waterQueuedKeys.has(key)) return;
    this.waterQueuedKeys.add(key);
    this.waterQueue.push([x, y, z]);
  }

  private enqueueLavaCell(x: number, y: number, z: number): void {
    if (y <= 0 || y >= CHUNK_HEIGHT) return;
    if (!this.hasChunk(x >> 4, z >> 4)) return;
    if (this.lavaQueue.length >= 1024) return;
    const key = blockKey(x, y, z);
    if (this.lavaQueuedKeys.has(key)) return;
    this.lavaQueuedKeys.add(key);
    this.lavaQueue.push([x, y, z]);
  }

  enqueueWaterAround(x: number, y: number, z: number): void {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    const pts: ReadonlyArray<[number, number, number]> = [
      [ix, iy, iz],
      [ix - 1, iy, iz],
      [ix + 1, iy, iz],
      [ix, iy, iz - 1],
      [ix, iy, iz + 1],
      [ix, iy + 1, iz],
      [ix, iy - 1, iz],
    ];
    for (let i = 0; i < pts.length; i++) {
      const [px, py, pz] = pts[i];
      this.enqueueWaterCell(px, py, pz);
      this.enqueueLavaCell(px, py, pz);
    }
  }

  enqueueFluidAround(x: number, y: number, z: number): void {
    this.enqueueWaterAround(x, y, z);
  }

  private isWaterWashable(id: BlockId): boolean {
    return id === BlockId.RedstoneDust || id === BlockId.Torch || id === BlockId.WheatCrop || id === BlockId.Fire;
  }

  private canWaterRestOn(id: BlockId): boolean {
    if (id === BlockId.Air || id === BlockId.Water || id === BlockId.Lava || this.isWaterWashable(id)) {
      return false;
    }
    return true;
  }

  private triggerWaterLavaReaction(lx: number, ly: number, lz: number): void {
    if (this.getBlockInt(lx, ly, lz) !== BlockId.Lava) return;
    const lavaState = this.getBlockState(lx, ly, lz);
    const result = resolveFluidCollisionResult(lavaState);
    this.blockStates.delete(blockKey(lx, ly, lz));
    // Emit fluid reaction block conversions to multiplayer peers so Cobblestone/Obsidian generators stay synced
    const wasSuppressed = this.suppressDeltaEmit;
    this.suppressDeltaEmit = false;
    try {
      this.setBlock(lx, ly, lz, result, true);
    } finally {
      this.suppressDeltaEmit = wasSuppressed;
    }
    this.pendingFluidReactions.push({ x: lx, y: ly, z: lz, result });
    this.enqueueWaterAround(lx, ly, lz);
  }

  /**
   * Advances bounded cellular water flow (7-block horizontal attenuation + waterfall bit 8),
   * lava flow (3-block horizontal Overworld / 5-block Nether), and Water + Lava reactions
   * (Flowing Lava -> Cobblestone, Stationary Lava Source -> Obsidian).
   */
  stepWaterFlow(maxUpdates = 24): number {
    const prevSuppress = this.suppressDeltaEmit;
    this.suppressDeltaEmit = true;
    try {
      let updates = 0;
      let processed = 0;
      const limit = Math.min(this.waterQueue.length, maxUpdates * 3);

      while (this.waterQueue.length > 0 && updates < maxUpdates && processed < limit) {
        const cell = this.waterQueue.shift()!;
        const [x, y, z] = cell;
        this.waterQueuedKeys.delete(blockKey(x, y, z));
        processed++;

        if (y <= 0 || y >= CHUNK_HEIGHT || !this.hasChunk(x >> 4, z >> 4)) continue;
        if (this.getBlockInt(x, y, z) !== BlockId.Water) continue;

        let st = this.getBlockState(x, y, z);
        const isSource = st === 0;

        if (!isSource) {
          const aboveId = this.getBlockInt(x, y + 1, z);
          let expectedState = 0;
          if (aboveId === BlockId.Water) {
            expectedState = 8;
          } else {
            let bestNeighborLevel = 8;
            const dirs: ReadonlyArray<[number, number]> = [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
            ];
            for (let i = 0; i < 4; i++) {
              const nx = x + dirs[i][0];
              const nz = z + dirs[i][1];
              if (this.getBlockInt(nx, y, nz) !== BlockId.Water) continue;
              const nSt = this.getBlockState(nx, y, nz);
              const nFalling = (nSt & 8) !== 0;
              const nLevel = nFalling ? 0 : (nSt & 7);
              if (nFalling && !this.canWaterRestOn(this.getBlockInt(nx, y - 1, nz))) {
                continue;
              }
              if (nLevel < bestNeighborLevel) {
                bestNeighborLevel = nLevel;
              }
            }
            if (bestNeighborLevel < 7) {
              expectedState = bestNeighborLevel + 1;
            }
          }

          if (expectedState === 0) {
            this.blockStates.delete(blockKey(x, y, z));
            this.setBlock(x, y, z, BlockId.Air, true);
            this.enqueueWaterAround(x, y, z);
            updates++;
            continue;
          }
          if (expectedState !== st) {
            const isDecaying = (st & 8) === 0 && (expectedState & 8) === 0 && expectedState > st;
            this.setBlockState(x, y, z, expectedState);
            st = expectedState;
            this.enqueueWaterAround(x, y, z);
            updates++;
            if (isDecaying) continue;
          }
        }

        // Check immediate Water <-> Lava reaction below & horizontally before spreading
        if (y - 1 >= 1 && this.getBlockInt(x, y - 1, z) === BlockId.Lava) {
          this.triggerWaterLavaReaction(x, y - 1, z);
          updates++;
        }

        // 1. Flow vertically downward (falling waterfall bit 8)
        if (y - 1 >= 1) {
          const belowId = this.getBlockInt(x, y - 1, z);
          if (belowId === BlockId.Air || this.isWaterWashable(belowId)) {
            this.blockStates.set(blockKey(x, y - 1, z), 8);
            this.setBlock(x, y - 1, z, BlockId.Water, true);
            this.enqueueWaterAround(x, y - 1, z);
            updates++;
            continue;
          }
          if (belowId === BlockId.Water) {
            const belowSt = this.getBlockState(x, y - 1, z);
            if (belowSt !== 0 && belowSt !== 8) {
              this.setBlockState(x, y - 1, z, 8);
              this.enqueueWaterAround(x, y - 1, z);
              updates++;
            }
            if (!isSource) continue;
          }
        }

        // 2. Spread horizontally (attenuates cleanly across 7 blocks from source)
        const belowId = y - 1 >= 1 ? this.getBlockInt(x, y - 1, z) : BlockId.Bedrock;
        if (!this.canWaterRestOn(belowId)) continue;

        const curLevel = (st & 8) !== 0 ? 0 : (st & 7);
        const hDirs: ReadonlyArray<[number, number]> = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];
        // Even at level 7, touching an adjacent Lava block triggers the Cobblestone/Obsidian reaction!
        for (let i = 0; i < 4; i++) {
          const nx = x + hDirs[i][0];
          const nz = z + hDirs[i][1];
          if (!this.hasChunk(nx >> 4, nz >> 4)) continue;
          if (this.getBlockInt(nx, y, nz) === BlockId.Lava) {
            this.triggerWaterLavaReaction(nx, y, nz);
            updates++;
          }
        }

        if (curLevel >= 7) continue;
        const nextLevel = curLevel + 1;

        for (let i = 0; i < 4; i++) {
          const nx = x + hDirs[i][0];
          const nz = z + hDirs[i][1];
          if (!this.hasChunk(nx >> 4, nz >> 4)) continue;
          const nid = this.getBlockInt(nx, y, nz);
          if (nid === BlockId.Air || this.isWaterWashable(nid)) {
            this.blockStates.set(blockKey(nx, y, nz), nextLevel);
            this.setBlock(nx, y, nz, BlockId.Water, true);
            this.enqueueWaterAround(nx, y, nz);
            updates++;
          } else if (nid === BlockId.Water) {
            const nSt = this.getBlockState(nx, y, nz);
            if (nSt !== 0 && (nSt & 8) === 0 && (nSt & 7) > nextLevel) {
              this.setBlockState(nx, y, nz, nextLevel);
              this.enqueueWaterAround(nx, y, nz);
              updates++;
            }
          }
        }
      }

      // 3. Process bounded Lava flow & Lava -> Water reactions
      const maxLavaDist = this.dimension === 'nether' ? 5 : 3;
      let lavaProcessed = 0;
      const lavaLimit = Math.min(this.lavaQueue.length, maxUpdates * 2);

      while (this.lavaQueue.length > 0 && updates < maxUpdates && lavaProcessed < lavaLimit) {
        const cell = this.lavaQueue.shift()!;
        const [x, y, z] = cell;
        this.lavaQueuedKeys.delete(blockKey(x, y, z));
        lavaProcessed++;

        if (y <= 0 || y >= CHUNK_HEIGHT || !this.hasChunk(x >> 4, z >> 4)) continue;
        if (this.getBlockInt(x, y, z) !== BlockId.Lava) continue;

        let st = this.getBlockState(x, y, z);
        const isSource = st === 0;

        // If any adjacent cell (4 horizontal + above) is Water, react immediately!
        const hasTouchingWater =
          this.getBlockInt(x, y + 1, z) === BlockId.Water ||
          this.getBlockInt(x - 1, y, z) === BlockId.Water ||
          this.getBlockInt(x + 1, y, z) === BlockId.Water ||
          this.getBlockInt(x, y, z - 1) === BlockId.Water ||
          this.getBlockInt(x, y, z + 1) === BlockId.Water;
        if (hasTouchingWater) {
          this.triggerWaterLavaReaction(x, y, z);
          updates++;
          continue;
        }

        if (!isSource) {
          const aboveId = this.getBlockInt(x, y + 1, z);
          let expectedState = 0;
          if (aboveId === BlockId.Lava) {
            expectedState = 8;
          } else {
            let bestNeighbor = maxLavaDist + 1;
            const dirs: ReadonlyArray<[number, number]> = [
              [-1, 0],
              [1, 0],
              [0, -1],
              [0, 1],
            ];
            for (let i = 0; i < 4; i++) {
              const nx = x + dirs[i][0];
              const nz = z + dirs[i][1];
              if (this.getBlockInt(nx, y, nz) !== BlockId.Lava) continue;
              const nSt = this.getBlockState(nx, y, nz);
              const nLevel = (nSt & 8) !== 0 ? 0 : (nSt & 7);
              if (nLevel < bestNeighbor) bestNeighbor = nLevel;
            }
            if (bestNeighbor < maxLavaDist) {
              expectedState = bestNeighbor + 1;
            }
          }
          if (expectedState === 0) {
            this.blockStates.delete(blockKey(x, y, z));
            this.setBlock(x, y, z, BlockId.Air, true);
            this.enqueueWaterAround(x, y, z);
            updates++;
            continue;
          }
          if (expectedState !== st) {
            this.setBlockState(x, y, z, expectedState);
            st = expectedState;
            this.enqueueWaterAround(x, y, z);
            updates++;
          }
        }

        // Fall downward
        if (y - 1 >= 1) {
          const belowId = this.getBlockInt(x, y - 1, z);
          if (belowId === BlockId.Water) {
            // Lava falling onto Water creates smooth Stone/Cobblestone
            const wasSup: boolean = this.suppressDeltaEmit;
            this.suppressDeltaEmit = false;
            try {
              this.setBlock(x, y - 1, z, BlockId.Cobblestone, true);
            } finally {
              this.suppressDeltaEmit = wasSup;
            }
            this.pendingFluidReactions.push({ x, y: y - 1, z, result: BlockId.Cobblestone });
            updates++;
            continue;
          }
          if (belowId === BlockId.Air || this.isWaterWashable(belowId)) {
            this.blockStates.set(blockKey(x, y - 1, z), 8);
            this.setBlock(x, y - 1, z, BlockId.Lava, true);
            this.enqueueWaterAround(x, y - 1, z);
            updates++;
            continue;
          }
        }

        const belowId = y - 1 >= 1 ? this.getBlockInt(x, y - 1, z) : BlockId.Bedrock;
        if (!this.canWaterRestOn(belowId)) continue;

        const curLevel = (st & 8) !== 0 ? 0 : (st & 7);
        if (curLevel >= maxLavaDist) continue;
        const nextLevel = curLevel + 1;

        const hDirs: ReadonlyArray<[number, number]> = [
          [-1, 0],
          [1, 0],
          [0, -1],
          [0, 1],
        ];
        for (let i = 0; i < 4; i++) {
          const nx = x + hDirs[i][0];
          const nz = z + hDirs[i][1];
          if (!this.hasChunk(nx >> 4, nz >> 4)) continue;
          const nid = this.getBlockInt(nx, y, nz);
          if (nid === BlockId.Air || this.isWaterWashable(nid)) {
            this.blockStates.set(blockKey(nx, y, nz), nextLevel);
            this.setBlock(nx, y, nz, BlockId.Lava, true);
            this.enqueueWaterAround(nx, y, nz);
            updates++;
          } else if (nid === BlockId.Lava) {
            const nSt = this.getBlockState(nx, y, nz);
            if (nSt !== 0 && (nSt & 8) === 0 && (nSt & 7) > nextLevel) {
              this.setBlockState(nx, y, nz, nextLevel);
              this.enqueueWaterAround(nx, y, nz);
              updates++;
            }
          }
        }
      }

      return updates;
    } finally {
      this.suppressDeltaEmit = prevSuppress;
    }
  }

  /**
   * Advances tracked Farmland hydration (4-block Water radius) and 4-stage WheatCrop growth.
   * Returns the number of farming blocks that changed state.
   */
  stepFarming(maxChecks = 12, rng: () => number = Math.random): number {
    if (this.trackedFarmBlocks.size === 0) return 0;
    const access = this.asVoxelAccess();
    const keys = Array.from(this.trackedFarmBlocks);
    let changes = 0;
    const count = Math.min(maxChecks, keys.length);

    for (let i = 0; i < count; i++) {
      const pick = keys[Math.floor(rng() * keys.length)];
      const parts = pick.split(',');
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (!this.hasChunk(x >> 4, z >> 4)) continue;
      const id = this.getBlockInt(x, y, z);
      if (id === BlockId.Farmland) {
        const res = updateFarmlandHydration(access, x, y, z, rng() < 0.08);
        if (res.changed) changes++;
      } else if (id === BlockId.WheatCrop) {
        const res = stepWheatCropGrowth(access, x, y, z, rng);
        if (res.grew || res.uprooted) changes++;
      } else {
        this.trackedFarmBlocks.delete(pick);
      }
    }
    return changes;
  }

  /**
   * Returns true if Fire can validly exist at `(x, y, z)`:
   * - Never inside Water, Lava, or solid blocks
   * - Never touching adjacent Water
   * - Must rest on a solid non-liquid block below OR cling to an adjacent flammable block (never floats in mid-air!)
   */
  canSupportFire(x: number, y: number, z: number): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (iy <= 0 || iy >= CHUNK_HEIGHT - 1) return false;
    const cur = this.getBlockInt(ix, iy, iz);
    if (cur !== BlockId.Air && cur !== BlockId.Fire) return false;

    // Never allow Fire to exist adjacent to Water
    if (
      this.getBlockInt(ix, iy + 1, iz) === BlockId.Water ||
      this.getBlockInt(ix, iy - 1, iz) === BlockId.Water ||
      this.getBlockInt(ix - 1, iy, iz) === BlockId.Water ||
      this.getBlockInt(ix + 1, iy, iz) === BlockId.Water ||
      this.getBlockInt(ix, iy, iz - 1) === BlockId.Water ||
      this.getBlockInt(ix, iy, iz + 1) === BlockId.Water
    ) {
      return false;
    }

    const below = this.getBlockInt(ix, iy - 1, iz);
    if (below !== BlockId.Air && below !== BlockId.Water && below !== BlockId.Lava && this.isSolidInt(ix, iy - 1, iz)) {
      return true;
    }

    // Or clinging to any adjacent flammable block
    return (
      isFlammableBlock(this.getBlockInt(ix - 1, iy, iz)) ||
      isFlammableBlock(this.getBlockInt(ix + 1, iy, iz)) ||
      isFlammableBlock(this.getBlockInt(ix, iy, iz - 1)) ||
      isFlammableBlock(this.getBlockInt(ix, iy, iz + 1)) ||
      isFlammableBlock(this.getBlockInt(ix, iy + 1, iz))
    );
  }

  /** Ignites any TNT directly adjacent to `(x, y, z)`, queuing them for fuse detonation. */
  private igniteAdjacentTnt(ix: number, iy: number, iz: number, recordDelta = true): number {
    const dirs: ReadonlyArray<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];
    let ignited = 0;
    for (let i = 0; i < dirs.length; i++) {
      const tx = ix + dirs[i][0];
      const ty = iy + dirs[i][1];
      const tz = iz + dirs[i][2];
      if (ty <= 0 || ty >= CHUNK_HEIGHT) continue;
      if (this.getBlockInt(tx, ty, tz) === BlockId.TNT) {
        this.setBlock(tx, ty, tz, BlockId.Air, recordDelta);
        this.pendingTntIgnitions.push([tx, ty, tz]);
        ignited++;
      }
    }
    return ignited;
  }

  /** Places a dynamic Fire block if supported and dry, immediately igniting adjacent TNT. */
  placeFire(x: number, y: number, z: number, recordDelta = true): boolean {
    const ix = Math.floor(x);
    const iy = Math.floor(y);
    const iz = Math.floor(z);
    if (!this.canSupportFire(ix, iy, iz)) return false;
    const ok = this.setBlock(ix, iy, iz, BlockId.Fire, recordDelta);
    if (ok) {
      this.igniteAdjacentTnt(ix, iy, iz, recordDelta);
    }
    return ok;
  }

  /**
   * Advances dynamic Fire simulation:
   * - Extinguishes Fire lacking support or touching Water
   * - Instantly ignites adjacent TNT
   * - Spreads to adjacent flammable Wood/Leaves/Wool/Carpets/Bookshelves
   * - Burns eternally on Netherrack; gently burns out on non-flammable stone/dirt over time
   */
  stepFire(maxUpdates = 12, rng: () => number = Math.random): number {
    if (this.trackedFireBlocks.size === 0) return 0;
    const keys = Array.from(this.trackedFireBlocks);
    let changes = 0;
    const count = Math.min(maxUpdates, keys.length);
    const dirs6: ReadonlyArray<[number, number, number]> = [
      [1, 0, 0],
      [-1, 0, 0],
      [0, 1, 0],
      [0, -1, 0],
      [0, 0, 1],
      [0, 0, -1],
    ];

    for (let i = 0; i < count; i++) {
      const pick = keys[Math.floor(rng() * keys.length)];
      const parts = pick.split(',');
      const x = Number(parts[0]);
      const y = Number(parts[1]);
      const z = Number(parts[2]);
      if (!this.hasChunk(x >> 4, z >> 4)) continue;
      if (this.getBlockInt(x, y, z) !== BlockId.Fire) {
        this.trackedFireBlocks.delete(pick);
        continue;
      }

      if (!this.canSupportFire(x, y, z)) {
        this.setBlock(x, y, z, BlockId.Air, true);
        changes++;
        continue;
      }

      // Immediately ignite any adjacent TNT
      if (this.igniteAdjacentTnt(x, y, z, true) > 0) {
        changes++;
      }

      const below = this.getBlockInt(x, y - 1, z);
      const isEternal = below === BlockId.Netherrack;

      // Collect adjacent flammable blocks for spread & consumption
      let hasFlammableNeighbor = false;
      for (let d = 0; d < dirs6.length; d++) {
        const nx = x + dirs6[d][0];
        const ny = y + dirs6[d][1];
        const nz = z + dirs6[d][2];
        if (ny <= 0 || ny >= CHUNK_HEIGHT) continue;
        const nid = this.getBlockInt(nx, ny, nz);
        if (isFlammableBlock(nid)) {
          hasFlammableNeighbor = true;
          // Spread fire onto open air around the flammable block
          if (this.trackedFireBlocks.size < 96 && rng() < 0.22) {
            const spreadDir = dirs6[Math.floor(rng() * dirs6.length)];
            const sx = nx + spreadDir[0];
            const sy = ny + spreadDir[1];
            const sz = nz + spreadDir[2];
            if (
              sy > 0 &&
              sy < CHUNK_HEIGHT - 1 &&
              this.getBlockInt(sx, sy, sz) === BlockId.Air &&
              this.canSupportFire(sx, sy, sz)
            ) {
              this.setBlock(sx, sy, sz, BlockId.Fire, true);
              changes++;
            }
          }
          // Gradually consume flammable fuel blocks (turning into flame or air)
          if (nid !== BlockId.TNT && rng() < 0.14) {
            this.setBlock(nx, ny, nz, this.canSupportFire(nx, ny, nz) ? BlockId.Fire : BlockId.Air, true);
            changes++;
          }
        }
      }

      // Naturally extinguish non-eternal fire when no flammable fuel remains nearby
      if (!isEternal && !hasFlammableNeighbor && rng() < 0.08) {
        this.setBlock(x, y, z, BlockId.Air, true);
        changes++;
      }
    }

    return changes;
  }

  /**
   * Resolves the guidance target for a thrown Eye of Ender:
   * - Prefers the closest player-placed EndPortalFrame or EndPortal in the world
   * - Falls back to a deterministic seeded Stronghold landmark coordinate (~110 blocks out)
   */
  getEndPortalGuideTarget(px: number, pz: number): { x: number; y: number; z: number } {
    let best: { x: number; y: number; z: number } | null = null;
    let bestDistSq = Infinity;
    this.modifications.forEach((id, key) => {
      if (id !== BlockId.EndPortalFrame && id !== BlockId.EndPortal) return;
      const parts = key.split(',');
      const x = Number(parts[0]) + 0.5;
      const y = Number(parts[1]) + 0.5;
      const z = Number(parts[2]) + 0.5;
      const dSq = (x - px) * (x - px) + (z - pz) * (z - pz);
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        best = { x, y, z };
      }
    });
    if (best) return best;

    const ang = this.terrainNoise.hash2D(17, 43, 911) * Math.PI * 2;
    const radius = 96 + this.terrainNoise.hash2D(31, 67, 919) * 48;
    const tx = Math.round(Math.cos(ang) * radius) + 0.5;
    const tz = Math.round(Math.sin(ang) * radius) + 0.5;
    return { x: tx, y: 18, z: tz };
  }

  isSolidInt(x: number, y: number, z: number): boolean {
    const id = this.getBlockInt(x, y, z);
    if (id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) {
      return !this.isDoorOpen(x, y, z);
    }
    return getBlockDef(id).solid;
  }

  isSolid(wx: number, wy: number, wz: number): boolean {
    return this.isSolidInt(Math.floor(wx), Math.floor(wy), Math.floor(wz));
  }

  /** Returns collision top height inside a voxel (0 = passable, 0.0625 = carpet, 0.5/1.0 = slab, 0.5625 = bed, 0.875 = chest/soul sand, 1.5 = fence, 1.0 = full block) */
  getBlockCollisionHeight(x: number, y: number, z: number): number {
    const id = this.getBlockInt(x, y, z);
    if (id === BlockId.OakSlab || id === BlockId.CobblestoneSlab) {
      const st = this.getBlockState(x, y, z);
      return st === 0 ? 0.5 : 1.0;
    }
    if (id === BlockId.RedBed || id === BlockId.RedBedHead) return 0.5625;
    if (id === BlockId.Chest) return 0.875;
    if (id === BlockId.SoulSand) return 0.875;
    if (id === BlockId.Farmland) return 0.9375;
    if (id === BlockId.EnchantingTable) return 0.75;
    if (id === BlockId.EndPortalFrame) return 0.8125;
    if (
      id === BlockId.WhiteCarpet ||
      id === BlockId.RedCarpet ||
      id === BlockId.BlackCarpet ||
      id === BlockId.GreenCarpet
    ) {
      return 0.0625;
    }
    if (id === BlockId.OakFence) return 1.5;
    if (id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) {
      return this.isDoorOpen(x, y, z) ? 0 : 1.0;
    }
    return getBlockDef(id).solid ? 1.0 : 0;
  }

  isTargetableInt(x: number, y: number, z: number): boolean {
    const id = this.getBlockInt(x, y, z);
    return id !== BlockId.Air && id !== BlockId.Water && id !== BlockId.Lava;
  }

  isTargetable(wx: number, wy: number, wz: number): boolean {
    return this.isTargetableInt(Math.floor(wx), Math.floor(wy), Math.floor(wz));
  }

  isLiquid(wx: number, wy: number, wz: number): boolean {
    return getBlockDef(this.getBlockInt(Math.floor(wx), Math.floor(wy), Math.floor(wz))).liquid;
  }

  ensureChunksAround(centerCx: number, centerCz: number, radius: number): void {
    for (let dz = -radius; dz <= radius; dz++) {
      for (let dx = -radius; dx <= radius; dx++) {
        this.ensureChunk(centerCx + dx, centerCz + dz);
      }
    }
  }

  exportModifications(): Array<[string, BlockId]> {
    return Array.from(this.modifications.entries());
  }

  exportTorchMeta(): Array<[string, TorchAttach]> {
    return Array.from(this.torchMeta.entries());
  }

  exportChests(): Array<[string, Array<InventorySlot | null>]> {
    return Array.from(this.chests.entries());
  }

  exportFurnaces(): Array<[string, FurnaceState]> {
    return Array.from(this.furnaces.entries());
  }

  exportLeverStates(): Array<[string, boolean]> {
    return Array.from(this.leverStates.entries());
  }

  exportBlockStates(): Array<[string, number]> {
    return Array.from(this.blockStates.entries());
  }

  importWorldDeltas(
    modifications: Array<[string, BlockId]>,
    torchMeta?: Array<[string, TorchAttach]>,
    chests?: Array<[string, Array<InventorySlot | null>]>,
    furnaces?: Array<[string, FurnaceState]>,
    leverStates?: Array<[string, boolean]>,
    blockStates?: Array<[string, number]>,
  ): void {
    this.modifications.clear();
    if (torchMeta) {
      this.torchMeta.clear();
      for (const [k, attach] of torchMeta) {
        this.torchMeta.set(k, attach);
      }
    }
    if (chests) {
      this.chests.clear();
      for (const [k, inv] of chests) {
        this.chests.set(k, inv);
      }
    }
    if (furnaces) {
      this.furnaces.clear();
      for (const [k, f] of furnaces) {
        this.furnaces.set(k, f);
      }
    }
    if (leverStates) {
      this.leverStates.clear();
      for (const [k, on] of leverStates) {
        this.leverStates.set(k, on);
      }
    }
    if (blockStates) {
      this.blockStates.clear();
      for (const [k, st] of blockStates) {
        this.blockStates.set(k, st);
      }
    }
    for (const [k, id] of modifications) {
      this.modifications.set(k, id);
      if (id === BlockId.Farmland || id === BlockId.WheatCrop) {
        this.trackedFarmBlocks.add(k);
      }
      const [x, y, z] = k.split(',').map(Number);
      if (Number.isFinite(x) && Number.isFinite(y) && Number.isFinite(z)) {
        const cx = worldToChunkCoord(x);
        const cz = worldToChunkCoord(z);
        if (this.hasChunk(cx, cz) && y > 0 && y < CHUNK_HEIGHT) {
          this.setBlock(x, y, z, id, false, this.torchMeta.get(k));
        }
      }
    }
  }

  findSurfaceY(wx: number, wz: number): number {
    const x = Math.floor(wx);
    const z = Math.floor(wz);
    this.ensureChunk(worldToChunkCoord(x), worldToChunkCoord(z));
    if (this.dimension === 'nether') {
      for (let y = 44; y >= 15; y--) {
        if (
          this.isSolidInt(x, y, z) &&
          this.getBlockInt(x, y + 1, z) === BlockId.Air &&
          this.getBlockInt(x, y + 2, z) === BlockId.Air
        ) {
          return y + 1;
        }
      }
      return 21;
    }
    if (this.dimension === 'end') {
      for (let y = CHUNK_HEIGHT - 2; y >= 10; y--) {
        if (this.isSolidInt(x, y, z) && !this.isSolidInt(x, y + 1, z) && !this.isSolidInt(x, y + 2, z)) {
          return y + 1;
        }
      }
      return END_ISLAND_SURFACE_Y + 1;
    }
    if (this.worldType === 'superflat') {
      for (let y = CHUNK_HEIGHT - 2; y >= 1; y--) {
        if (this.isSolidInt(x, y, z) && !this.isSolidInt(x, y + 1, z) && !this.isSolidInt(x, y + 2, z)) {
          return y + 1;
        }
      }
      return 4;
    }
    if (this.worldType === 'cave_world') {
      // Search inside subterranean caverns below the bedrock ceiling
      for (let y = CHUNK_HEIGHT - 5; y >= 2; y--) {
        if (this.isSolidInt(x, y, z) && !this.isSolidInt(x, y + 1, z) && !this.isSolidInt(x, y + 2, z)) {
          return y + 1;
        }
      }
      return 27;
    }
    for (let y = CHUNK_HEIGHT - 2; y >= 1; y--) {
      if (this.isSolidInt(x, y, z) && !this.isSolidInt(x, y + 1, z) && !this.isSolidInt(x, y + 2, z)) {
        return y + 1;
      }
    }
    return this.worldType === 'floating_islands' ? 32 : SEA_LEVEL + 4;
  }
}

// ============================================================================
// Pure Door, Stair & Sleep Architectural Helpers (shared by Mesher, Physics & Tests)
// ============================================================================

/** Returns door hinge side: 0 = min-axis jamb (-X or -Z), 1 = max-axis jamb (+X or +Z) */
export function getDoorHinge(state: number): 0 | 1 {
  return (state & 8) !== 0 ? 1 : 0;
}

/**
 * Computes the active slab edge (0=+Z, 1=-Z, 2=+X, 3=-X) for a thin door,
 * rotating 90 degrees around its outer hinge jamb when open so double doors swing outward symmetrically.
 */
export function getDoorEffectiveEdge(state: number): number {
  const edge = state & 3;
  const open = (state & 4) !== 0;
  if (!open) return edge;
  const hinge = (state & 8) !== 0 ? 1 : 0;
  if (edge === 0 || edge === 1) {
    return hinge === 0 ? 3 : 2; // Swings against -X or +X wall
  }
  return hinge === 0 ? 1 : 0; // Swings against -Z or +Z wall
}

export type StairShapeKind = 'straight' | 'inner_left' | 'inner_right' | 'outer_left' | 'outer_right';

export interface StairShapeResult {
  facing: number;
  upsideDown: boolean;
  shape: StairShapeKind;
  /** Secondary half-block quadrant occupancy: [NW (-X,-Z), NE (+X,-Z), SW (-X,+Z), SE (+X,+Z)] */
  quadrants: [boolean, boolean, boolean, boolean];
}

function isStairBlock(id: BlockId): boolean {
  return id === BlockId.OakStairs || id === BlockId.StoneStairs;
}

function stairDirVec(facing: number): [number, number] {
  if (facing === 0) return [0, -1]; // North (-Z)
  if (facing === 1) return [0, 1]; // South (+Z)
  if (facing === 2) return [-1, 0]; // West (-X)
  return [1, 0]; // East (+X)
}

function isPerpFacing(a: number, b: number): boolean {
  return (a <= 1 && b >= 2) || (a >= 2 && b <= 1);
}

function baseQuadrantsForFacing(facing: number): [boolean, boolean, boolean, boolean] {
  if (facing === 0) return [true, true, false, false]; // NW, NE (-Z)
  if (facing === 1) return [false, false, true, true]; // SW, SE (+Z)
  if (facing === 2) return [true, false, true, false]; // NW, SW (-X)
  return [false, true, false, true]; // NE, SE (+X)
}

function isLeftTurn(facing: number, other: number): boolean {
  // Looking in `facing` direction: North(-Z)->West(-X), South(+Z)->East(+X), West(-X)->South(+Z), East(+X)->North(-Z)
  if (facing === 0) return other === 2;
  if (facing === 1) return other === 3;
  if (facing === 2) return other === 1;
  return other === 0;
}

/**
 * Computes exact Minecraft stair orientation (straight, inner L-corner, or outer corner)
 * and upside-down state based on adjacent perpendicular stairs.
 */
export function computeStairShape(
  world: VoxelWorld,
  wx: number,
  wy: number,
  wz: number,
): StairShapeResult {
  const st = world.getBlockState(wx, wy, wz);
  const facing = st & 3;
  const upsideDown = (st & 4) !== 0;
  const baseQ = baseQuadrantsForFacing(facing);
  const [dx, dz] = stairDirVec(facing);

  // 1. Check Front neighbor for Outer Corner (1 quadrant)
  const frontId = world.getBlockInt(wx + dx, wy, wz + dz);
  if (isStairBlock(frontId)) {
    const fSt = world.getBlockState(wx + dx, wy, wz + dz);
    const fFacing = fSt & 3;
    const fUp = (fSt & 4) !== 0;
    if (fUp === upsideDown && isPerpFacing(facing, fFacing)) {
      const [fdx, fdz] = stairDirVec(fFacing);
      // Avoid warping straight staircase runs if opposite side has a matching same-facing stair
      const oppId = world.getBlockInt(wx - fdx, wy, wz - fdz);
      const oppMatches =
        isStairBlock(oppId) &&
        (world.getBlockState(wx - fdx, wy, wz - fdz) & 7) === (st & 7);
      if (!oppMatches) {
        const fq = baseQuadrantsForFacing(fFacing);
        return {
          facing,
          upsideDown,
          shape: isLeftTurn(facing, fFacing) ? 'outer_left' : 'outer_right',
          quadrants: [
            baseQ[0] && fq[0],
            baseQ[1] && fq[1],
            baseQ[2] && fq[2],
            baseQ[3] && fq[3],
          ],
        };
      }
    }
  }

  // 2. Check Back neighbor for Inner L-Corner (3 quadrants)
  const backId = world.getBlockInt(wx - dx, wy, wz - dz);
  if (isStairBlock(backId)) {
    const bSt = world.getBlockState(wx - dx, wy, wz - dz);
    const bFacing = bSt & 3;
    const bUp = (bSt & 4) !== 0;
    if (bUp === upsideDown && isPerpFacing(facing, bFacing)) {
      const [bdx, bdz] = stairDirVec(bFacing);
      const sideId = world.getBlockInt(wx + bdx, wy, wz + bdz);
      const sideMatches =
        isStairBlock(sideId) &&
        (world.getBlockState(wx + bdx, wy, wz + bdz) & 7) === (st & 7);
      if (!sideMatches) {
        const bq = baseQuadrantsForFacing(bFacing);
        return {
          facing,
          upsideDown,
          shape: isLeftTurn(facing, bFacing) ? 'inner_left' : 'inner_right',
          quadrants: [
            baseQ[0] || bq[0],
            baseQ[1] || bq[1],
            baseQ[2] || bq[2],
            baseQ[3] || bq[3],
          ],
        };
      }
    }
  }

  return {
    facing,
    upsideDown,
    shape: 'straight',
    quadrants: baseQ,
  };
}

/** Returns true during sunset or night when players are allowed to sleep in a Bed */
export function isNightOrSunset(timeOfDay: number): boolean {
  const t = ((timeOfDay % 1) + 1) % 1;
  return t >= 0.45 || t < 0.04;
}

/**
 * Zero-allocation 3D Amanatides-Woo voxel DDA raycaster writing directly into `out`.
 * Returns true if a targetable block was hit within `maxDistance`.
 */
export function raycastVoxelInto(
  world: VoxelWorld,
  ox: number,
  oy: number,
  oz: number,
  dirX: number,
  dirY: number,
  dirZ: number,
  maxDistance: number,
  out: RaycastHit,
): boolean {
  const len = Math.hypot(dirX, dirY, dirZ);
  if (len < 1e-6) return false;

  const dx = dirX / len;
  const dy = dirY / len;
  const dz = dirZ / len;

  let x = Math.floor(ox);
  let y = Math.floor(oy);
  let z = Math.floor(oz);

  const stepX = dx > 0 ? 1 : dx < 0 ? -1 : 0;
  const stepY = dy > 0 ? 1 : dy < 0 ? -1 : 0;
  const stepZ = dz > 0 ? 1 : dz < 0 ? -1 : 0;

  const tDeltaX = stepX !== 0 ? Math.abs(1 / dx) : Infinity;
  const tDeltaY = stepY !== 0 ? Math.abs(1 / dy) : Infinity;
  const tDeltaZ = stepZ !== 0 ? Math.abs(1 / dz) : Infinity;

  let tMaxX =
    stepX > 0 ? (x + 1 - ox) * tDeltaX : stepX < 0 ? (ox - x) * tDeltaX : Infinity;
  let tMaxY =
    stepY > 0 ? (y + 1 - oy) * tDeltaY : stepY < 0 ? (oy - y) * tDeltaY : Infinity;
  let tMaxZ =
    stepZ > 0 ? (z + 1 - oz) * tDeltaZ : stepZ < 0 ? (oz - z) * tDeltaZ : Infinity;

  let nx = 0;
  let ny = 0;
  let nz = 0;
  let t = 0;

  for (let steps = 0; steps < 96 && t <= maxDistance; steps++) {
    const id = world.getBlockInt(x, y, z);
    if (id !== BlockId.Air && id !== BlockId.Water && id !== BlockId.Lava) {
      out.block[0] = x;
      out.block[1] = y;
      out.block[2] = z;
      out.normal[0] = nx;
      out.normal[1] = ny;
      out.normal[2] = nz;
      out.adjacent[0] = x + nx;
      out.adjacent[1] = y + ny;
      out.adjacent[2] = z + nz;
      out.blockId = id;
      out.distance = t;
      return true;
    }

    if (tMaxX < tMaxY) {
      if (tMaxX < tMaxZ) {
        x += stepX;
        t = tMaxX;
        tMaxX += tDeltaX;
        nx = -stepX;
        ny = 0;
        nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    } else {
      if (tMaxY < tMaxZ) {
        y += stepY;
        t = tMaxY;
        tMaxY += tDeltaY;
        nx = 0;
        ny = -stepY;
        nz = 0;
      } else {
        z += stepZ;
        t = tMaxZ;
        tMaxZ += tDeltaZ;
        nx = 0;
        ny = 0;
        nz = -stepZ;
      }
    }
  }

  return false;
}

/** Convenience wrapper allocating a fresh RaycastHit (for tests & one-off queries) */
export function raycastVoxel(
  world: VoxelWorld,
  origin: [number, number, number],
  direction: [number, number, number],
  maxDistance = 5.5,
): RaycastHit | null {
  const out: RaycastHit = {
    block: [0, 0, 0],
    normal: [0, 0, 0],
    adjacent: [0, 0, 0],
    blockId: BlockId.Air,
    distance: 0,
  };
  return raycastVoxelInto(
    world,
    origin[0],
    origin[1],
    origin[2],
    direction[0],
    direction[1],
    direction[2],
    maxDistance,
    out,
  )
    ? out
    : null;
}
