import { BlockId } from './blocks';

export const LIGHT_CHUNK_SIZE = 16;
export const LIGHT_WORLD_HEIGHT = 64;
export const LIGHT_PAD = 8;
export const LIGHT_GRID_W = LIGHT_CHUNK_SIZE + LIGHT_PAD * 2; // 32
export const LIGHT_GRID_SIZE = LIGHT_GRID_W * LIGHT_WORLD_HEIGHT * LIGHT_GRID_W; // 65536

export interface LightWorldAccessor {
  peekBlock(x: number, y: number, z: number): BlockId;
  hasChunkAt(x: number, z: number): boolean;
  /** Optional direct chunk typed-array lookup for ultra-fast zero-Map-overhead lighting */
  getChunkBlocks?(cx: number, cz: number): Uint8Array | null;
  dimension?: 'overworld' | 'nether' | 'end';
}

export interface ChunkLightGrid {
  originX: number;
  originZ: number;
  skyLight: Uint8Array;
  blockLight: Uint8Array;
}

export interface SampledLight {
  sky: number;
  block: number;
  effective: number;
}

// Reusable zero-GC scratch buffers for chunk light propagation
const _skyLight = new Uint8Array(LIGHT_GRID_SIZE);
const _blockLight = new Uint8Array(LIGHT_GRID_SIZE);
const _transparentMask = new Uint8Array(LIGHT_GRID_SIZE);
const _bfsQueue = new Int32Array(LIGHT_GRID_SIZE * 2);

const _gridResult: ChunkLightGrid = {
  originX: 0,
  originZ: 0,
  skyLight: _skyLight,
  blockLight: _blockLight,
};

/**
 * Returns true if sky light and torch/block light can pass through this block.
 * Solid roof/wall blocks (Stone, Cobblestone, OakPlanks, Dirt, Grass, Brick, etc.) return false,
 * preventing sunlight from bleeding through roofs into enclosed interiors or caves.
 */
export function isLightTransparent(id: BlockId): boolean {
  switch (id) {
    case BlockId.Air:
    case BlockId.Water:
    case BlockId.Glass:
    case BlockId.GlassPane:
    case BlockId.Torch:
    case BlockId.RedstoneDust:
    case BlockId.Lever:
    case BlockId.PressurePlate:
    case BlockId.OakFence:
    case BlockId.OakSlab:
    case BlockId.CobblestoneSlab:
    case BlockId.OakStairs:
    case BlockId.StoneStairs:
    case BlockId.WoodenDoor:
    case BlockId.WoodenDoorTop:
    case BlockId.RedBed:
    case BlockId.RedBedHead:
    case BlockId.Chest:
    case BlockId.WhiteCarpet:
    case BlockId.RedCarpet:
    case BlockId.BlackCarpet:
    case BlockId.GreenCarpet:
    case BlockId.Ladder:
    case BlockId.Ice:
    case BlockId.Cobweb:
    case BlockId.Cactus:
    case BlockId.SugarCane:
    case BlockId.OakSapling:
    case BlockId.BirchSapling:
    case BlockId.TallGrass:
    case BlockId.Poppy:
    case BlockId.Dandelion:
    case BlockId.Lantern:
    case BlockId.NetherPortal:
    case BlockId.EndPortal:
    case BlockId.EndPortalFrame:
    case BlockId.DragonEgg:
    case BlockId.EnchantingTable:
    case BlockId.Farmland:
    case BlockId.WheatCrop:
    case BlockId.Fire:
      return true;
    default:
      return false;
  }
}

/** Light emission strength (0..15) for warm localized block light sources */
export function getBlockLightEmission(id: BlockId): number {
  switch (id) {
    case BlockId.Glowstone:
    case BlockId.Lava:
    case BlockId.RedstoneLampLit:
    case BlockId.Lantern:
    case BlockId.Fire:
      return 15;
    case BlockId.Torch:
    case BlockId.EndPortal:
      return 14;
    case BlockId.FurnaceLit:
      return 13;
    case BlockId.NetherPortal:
      return 12;
    case BlockId.EnchantingTable:
      return 8;
    case BlockId.DragonEgg:
      return 6;
    default:
      return 0;
  }
}

export function lightGridIndex(lx: number, y: number, lz: number): number {
  return (y * LIGHT_GRID_W + lz) * LIGHT_GRID_W + lx;
}

const _chunkCache: Array<Uint8Array | null> = new Array(9).fill(null);
const _colLowestSky15 = new Int8Array(LIGHT_GRID_W * LIGHT_GRID_W);
const _colHighestDarkAir = new Int8Array(LIGHT_GRID_W * LIGHT_GRID_W);

/**
 * Computes sky light (0..15) and localized block/torch light (0..15) for chunk (cx, cz)
 * with an 8-block horizontal padding margin using zero-GC reusable buffers, column dark-air culling,
 * and a 3x3 chunk typed-array cache for sub-millisecond computation even deep underground.
 */
export function computeChunkLightGrid(
  world: LightWorldAccessor,
  cx: number,
  cz: number,
): ChunkLightGrid {
  const originX = cx * LIGHT_CHUNK_SIZE - LIGHT_PAD;
  const originZ = cz * LIGHT_CHUNK_SIZE - LIGHT_PAD;

  _skyLight.fill(0);
  _blockLight.fill(0);
  _transparentMask.fill(0);
  _colLowestSky15.fill(LIGHT_WORLD_HEIGHT);
  _colHighestDarkAir.fill(-1);

  let blockHead = 0;
  let blockTail = 0;
  let anyDarkTransparent = false;

  const hasFastLookup = typeof world.getChunkBlocks === 'function';
  if (hasFastLookup) {
    let ci = 0;
    for (let dcz = -1; dcz <= 1; dcz++) {
      for (let dcx = -1; dcx <= 1; dcx++) {
        _chunkCache[ci++] = world.getChunkBlocks!(cx + dcx, cz + dcz);
      }
    }
  }

  // Pass 1: Vertical sky-light rays + seed emissive blocks + track per-column dark transparent ceilings
  const strideY = LIGHT_GRID_W * LIGHT_GRID_W;
  for (let lz = 0; lz < LIGHT_GRID_W; lz++) {
    const wz = originZ + lz;
    const chunkRow = hasFastLookup ? (lz < 8 ? 0 : lz < 24 ? 1 : 2) * 3 : 0;
    const clz = ((wz % LIGHT_CHUNK_SIZE) + LIGHT_CHUNK_SIZE) % LIGHT_CHUNK_SIZE;
    const zChunkOff = clz * LIGHT_CHUNK_SIZE;
    const colRowOff = lz * LIGHT_GRID_W;

    for (let lx = 0; lx < LIGHT_GRID_W; lx++) {
      const wx = originX + lx;
      let chunkArr: Uint8Array | null = null;
      let chunkLoaded = false;

      if (hasFastLookup) {
        const chunkCol = lx < 8 ? 0 : lx < 24 ? 1 : 2;
        chunkArr = _chunkCache[chunkRow + chunkCol];
        chunkLoaded = chunkArr !== null;
      } else {
        chunkLoaded = world.hasChunkAt(wx, wz);
      }

      const clx = ((wx % LIGHT_CHUNK_SIZE) + LIGHT_CHUNK_SIZE) % LIGHT_CHUNK_SIZE;
      const colChunkOff = zChunkOff + clx;
      const colIdx = colRowOff + lx;
      let skyBlocked = !chunkLoaded;
      let lowestSky15 = LIGHT_WORLD_HEIGHT;
      let highestDarkAir = -1;

      for (let y = LIGHT_WORLD_HEIGHT - 1; y >= 0; y--) {
        const idx = (y * LIGHT_GRID_W + lz) * LIGHT_GRID_W + lx;
        const id: BlockId = chunkLoaded
          ? chunkArr !== null
            ? (chunkArr[(y << 8) + colChunkOff] as BlockId)
            : world.peekBlock(wx, y, wz)
          : BlockId.Stone;
        const transparent = isLightTransparent(id);
        _transparentMask[idx] = transparent ? 1 : 0;

        const emit = getBlockLightEmission(id);
        if (emit > 0) {
          _blockLight[idx] = emit;
          if (blockTail < _bfsQueue.length) {
            _bfsQueue[blockTail++] = idx;
          }
        }

        if (!skyBlocked) {
          if (transparent) {
            _skyLight[idx] = 15;
            lowestSky15 = y;
          } else {
            skyBlocked = true;
          }
        } else if (transparent && highestDarkAir < 0) {
          highestDarkAir = y;
          anyDarkTransparent = true;
        }
        // In The Nether, provide moody subterranean ambient visibility beneath the netherrack ceiling
        if (world.dimension === 'nether' && transparent && _skyLight[idx] < 9) {
          _skyLight[idx] = 9;
        }
      }

      _colLowestSky15[colIdx] = lowestSky15;
      _colHighestDarkAir[colIdx] = highestDarkAir;
    }
  }

  // Pass 2: Localized BFS spread for block/torch light (stops at level <= 2 for fast bounded radius)
  let blockBfsSteps = 0;
  const maxBlockBfsSteps = 8192;
  while (blockHead < blockTail && blockBfsSteps < maxBlockBfsSteps) {
    blockBfsSteps++;
    const idx = _bfsQueue[blockHead++];
    const level = _blockLight[idx];
    if (level <= 2) continue;
    const nextLevel = level - 1;

    const lx = idx & 31;
    const tmp = idx >> 5;
    const lz = tmp & 31;
    const y = tmp >> 5;

    if (lx > 0) {
      const nIdx = idx - 1;
      if (_transparentMask[nIdx] && _blockLight[nIdx] < nextLevel) {
        _blockLight[nIdx] = nextLevel;
        if (blockTail < _bfsQueue.length) _bfsQueue[blockTail++] = nIdx;
      }
    }
    if (lx < LIGHT_GRID_W - 1) {
      const nIdx = idx + 1;
      if (_transparentMask[nIdx] && _blockLight[nIdx] < nextLevel) {
        _blockLight[nIdx] = nextLevel;
        if (blockTail < _bfsQueue.length) _bfsQueue[blockTail++] = nIdx;
      }
    }
    if (lz > 0) {
      const nIdx = idx - LIGHT_GRID_W;
      if (_transparentMask[nIdx] && _blockLight[nIdx] < nextLevel) {
        _blockLight[nIdx] = nextLevel;
        if (blockTail < _bfsQueue.length) _bfsQueue[blockTail++] = nIdx;
      }
    }
    if (lz < LIGHT_GRID_W - 1) {
      const nIdx = idx + LIGHT_GRID_W;
      if (_transparentMask[nIdx] && _blockLight[nIdx] < nextLevel) {
        _blockLight[nIdx] = nextLevel;
        if (blockTail < _bfsQueue.length) _bfsQueue[blockTail++] = nIdx;
      }
    }
    if (y > 0) {
      const nIdx = idx - strideY;
      if (_transparentMask[nIdx] && _blockLight[nIdx] < nextLevel) {
        _blockLight[nIdx] = nextLevel;
        if (blockTail < _bfsQueue.length) _bfsQueue[blockTail++] = nIdx;
      }
    }
    if (y < LIGHT_WORLD_HEIGHT - 1) {
      const nIdx = idx + strideY;
      if (_transparentMask[nIdx] && _blockLight[nIdx] < nextLevel) {
        _blockLight[nIdx] = nextLevel;
        if (blockTail < _bfsQueue.length) _bfsQueue[blockTail++] = nIdx;
      }
    }
  }

  // Pass 3: Skip completely if no shadowed air/transparent cells exist; otherwise seed only adjacent sky columns
  if (anyDarkTransparent) {
    let skyHead = 0;
    let skyTail = 0;

    for (let lz = 0; lz < LIGHT_GRID_W; lz++) {
      const colRowOff = lz * LIGHT_GRID_W;
      for (let lx = 0; lx < LIGHT_GRID_W; lx++) {
        const colIdx = colRowOff + lx;
        const lowY = _colLowestSky15[colIdx];
        if (lowY >= LIGHT_WORLD_HEIGHT) continue;

        let maxDarkY = _colHighestDarkAir[colIdx];
        if (lx > 0 && _colHighestDarkAir[colIdx - 1] > maxDarkY) maxDarkY = _colHighestDarkAir[colIdx - 1];
        if (lx < LIGHT_GRID_W - 1 && _colHighestDarkAir[colIdx + 1] > maxDarkY) maxDarkY = _colHighestDarkAir[colIdx + 1];
        if (lz > 0 && _colHighestDarkAir[colIdx - LIGHT_GRID_W] > maxDarkY) maxDarkY = _colHighestDarkAir[colIdx - LIGHT_GRID_W];
        if (lz < LIGHT_GRID_W - 1 && _colHighestDarkAir[colIdx + LIGHT_GRID_W] > maxDarkY) maxDarkY = _colHighestDarkAir[colIdx + LIGHT_GRID_W];
        if (maxDarkY < lowY) continue;

        const yEnd = Math.min(LIGHT_WORLD_HEIGHT - 1, maxDarkY + 1);
        for (let y = lowY; y <= yEnd; y++) {
          const idx = y * strideY + colIdx;
          if (_skyLight[idx] !== 15) continue;

          const hasDarkNeighbor =
            (lx > 0 && _transparentMask[idx - 1] && _skyLight[idx - 1] < 14) ||
            (lx < LIGHT_GRID_W - 1 && _transparentMask[idx + 1] && _skyLight[idx + 1] < 14) ||
            (lz > 0 && _transparentMask[idx - LIGHT_GRID_W] && _skyLight[idx - LIGHT_GRID_W] < 14) ||
            (lz < LIGHT_GRID_W - 1 && _transparentMask[idx + LIGHT_GRID_W] && _skyLight[idx + LIGHT_GRID_W] < 14) ||
            (y > 0 && _transparentMask[idx - strideY] && _skyLight[idx - strideY] < 14);

          if (hasDarkNeighbor && skyTail < _bfsQueue.length) {
            _bfsQueue[skyTail++] = idx;
          }
        }
      }
    }

    let skyBfsSteps = 0;
    const maxSkyBfsSteps = 12288;
    while (skyHead < skyTail && skyBfsSteps < maxSkyBfsSteps) {
      skyBfsSteps++;
      const idx = _bfsQueue[skyHead++];
      const level = _skyLight[idx];
      if (level <= 1) continue;
      const nextLevel = level - 1;

      const lx = idx & 31;
      const tmp = idx >> 5;
      const lz = tmp & 31;
      const y = tmp >> 5;

      if (lx > 0) {
        const nIdx = idx - 1;
        if (_transparentMask[nIdx] && _skyLight[nIdx] < nextLevel) {
          _skyLight[nIdx] = nextLevel;
          if (skyTail < _bfsQueue.length) _bfsQueue[skyTail++] = nIdx;
        }
      }
      if (lx < LIGHT_GRID_W - 1) {
        const nIdx = idx + 1;
        if (_transparentMask[nIdx] && _skyLight[nIdx] < nextLevel) {
          _skyLight[nIdx] = nextLevel;
          if (skyTail < _bfsQueue.length) _bfsQueue[skyTail++] = nIdx;
        }
      }
      if (lz > 0) {
        const nIdx = idx - LIGHT_GRID_W;
        if (_transparentMask[nIdx] && _skyLight[nIdx] < nextLevel) {
          _skyLight[nIdx] = nextLevel;
          if (skyTail < _bfsQueue.length) _bfsQueue[skyTail++] = nIdx;
        }
      }
      if (lz < LIGHT_GRID_W - 1) {
        const nIdx = idx + LIGHT_GRID_W;
        if (_transparentMask[nIdx] && _skyLight[nIdx] < nextLevel) {
          _skyLight[nIdx] = nextLevel;
          if (skyTail < _bfsQueue.length) _bfsQueue[skyTail++] = nIdx;
        }
      }
      if (y > 0) {
        const nIdx = idx - strideY;
        if (_transparentMask[nIdx] && _skyLight[nIdx] < nextLevel) {
          _skyLight[nIdx] = nextLevel;
          if (skyTail < _bfsQueue.length) _bfsQueue[skyTail++] = nIdx;
        }
      }
      if (y < LIGHT_WORLD_HEIGHT - 1) {
        const nIdx = idx + strideY;
        if (_transparentMask[nIdx] && _skyLight[nIdx] < nextLevel) {
          _skyLight[nIdx] = nextLevel;
          if (skyTail < _bfsQueue.length) _bfsQueue[skyTail++] = nIdx;
        }
      }
    }
  }

  _gridResult.originX = originX;
  _gridResult.originZ = originZ;
  return _gridResult;
}

/** Reads sky & block light at a world voxel coordinate from a computed ChunkLightGrid */
export function readGridLight(
  grid: ChunkLightGrid,
  wx: number,
  wy: number,
  wz: number,
): { sky: number; block: number } {
  if (wy >= LIGHT_WORLD_HEIGHT) return { sky: 15, block: 0 };
  if (wy < 0) return { sky: 0, block: 0 };
  const lx = wx - grid.originX;
  const lz = wz - grid.originZ;
  if (lx < 0 || lx >= LIGHT_GRID_W || lz < 0 || lz >= LIGHT_GRID_W) {
    return { sky: 15, block: 0 };
  }
  const idx = (wy * LIGHT_GRID_W + lz) * LIGHT_GRID_W + lx;
  return { sky: grid.skyLight[idx], block: grid.blockLight[idx] };
}

/**
 * Computes sky & block light at a single world coordinate (used for hostile mob spawning,
 * debug F3 readout, and automated lighting verification).
 */
export function sampleLightAt(
  world: LightWorldAccessor,
  wx: number,
  wy: number,
  wz: number,
  skyBrightness = 1.0,
): SampledLight {
  const ix = Math.floor(wx);
  const iy = Math.floor(wy);
  const iz = Math.floor(wz);
  const cx = Math.floor(ix / LIGHT_CHUNK_SIZE);
  const cz = Math.floor(iz / LIGHT_CHUNK_SIZE);
  const grid = computeChunkLightGrid(world, cx, cz);
  const raw = readGridLight(grid, ix, iy, iz);
  const scaledSky = Math.round(raw.sky * Math.max(0, Math.min(1, skyBrightness)));
  return {
    sky: raw.sky,
    block: raw.block,
    effective: Math.max(scaledSky, raw.block),
  };
}

/**
 * Hostile mobs (Zombies) spawn in genuinely dark areas (effective light <= 7):
 * unlit interiors, deep caves, or open terrain at night, and are blocked near torches/glowstone.
 */
export function isDarkEnoughForHostileMob(
  world: LightWorldAccessor,
  wx: number,
  wy: number,
  wz: number,
  skyBrightness: number,
): boolean {
  const light = sampleLightAt(world, wx, wy, wz, skyBrightness);
  return light.effective <= 7;
}
