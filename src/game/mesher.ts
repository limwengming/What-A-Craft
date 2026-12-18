import * as THREE from 'three';
import { ATLAS_TILES, BlockId, getBlockDef } from './blocks';
import { ChunkLightGrid, computeChunkLightGrid, getBlockLightEmission, readGridLight } from './lighting';
import { tileAtlasOriginAndSize } from './textures';
import {
  blockKey,
  CHUNK_HEIGHT,
  CHUNK_SIZE,
  computeStairShape,
  getDoorEffectiveEdge,
  getDoorHinge,
  TorchAttach,
  VoxelWorld,
} from './world';

const AO_CURVE = [1.0, 0.84, 0.68, 0.52];

export interface TorchPlacement {
  x: number;
  y: number;
  z: number;
  attach: TorchAttach;
}

export interface RedstonePropPlacement {
  x: number;
  y: number;
  z: number;
  id: BlockId.RedstoneDust | BlockId.Lever | BlockId.PressurePlate;
}

export interface ChestPlacement {
  x: number;
  y: number;
  z: number;
  facing: number;
  chestType: number; // 0=single, 1=left, 2=right
}

export interface ChunkMeshResult {
  opaque: THREE.BufferGeometry | null;
  translucent: THREE.BufferGeometry | null;
  cutout?: THREE.BufferGeometry | null;
  torches: TorchPlacement[];
  redstoneProps: RedstonePropPlacement[];
  chests: ChestPlacement[];
}

// ============================================================================
// Pre-allocated zero-GC module-level scratch buffers for greedy chunk meshing
// ============================================================================
const PAD_XZ = CHUNK_SIZE + 2; // 18 (1-voxel border on -X, +X, -Z, +Z)
const PAD_Y = CHUNK_HEIGHT + 2; // 66 (1-voxel border on -Y, +Y)
const _padBlocks = new Uint8Array(PAD_XZ * PAD_Y * PAD_XZ);

// Packed lookup tables indexed by BlockId (0..255) to avoid object dereferences in hot loops
const MAX_BLOCK_ID = 256;
const _blkSolid = new Uint8Array(MAX_BLOCK_ID);
const _blkTransparent = new Uint8Array(MAX_BLOCK_ID);
const _blkOpaqueOccluder = new Uint8Array(MAX_BLOCK_ID);
const _blkEmissive = new Uint8Array(MAX_BLOCK_ID);
const _blkNonCube = new Uint8Array(MAX_BLOCK_ID);
const _blkTileTop = new Uint8Array(MAX_BLOCK_ID);
const _blkTileBottom = new Uint8Array(MAX_BLOCK_ID);
const _blkTileSide = new Uint8Array(MAX_BLOCK_ID);
const _blkTileFront = new Uint8Array(MAX_BLOCK_ID);

for (let id = 0; id < MAX_BLOCK_ID; id++) {
  const def = getBlockDef(id as BlockId);
  _blkSolid[id] = def.solid ? 1 : 0;
  _blkTransparent[id] = def.transparent ? 1 : 0;
  _blkOpaqueOccluder[id] = def.solid && !def.transparent ? 1 : 0;
  _blkEmissive[id] = def.emissive ? 1 : 0;
  _blkNonCube[id] = def.nonCube ? 1 : 0;
  _blkTileTop[id] = def.tiles.top;
  _blkTileBottom[id] = def.tiles.bottom;
  _blkTileSide[id] = def.tiles.side;
  _blkTileFront[id] = def.tiles.front ?? def.tiles.side;
}

// Pre-computed tile UV origin & size cache (tiles 0..255) to eliminate array allocation per quad
const _tileU = new Float32Array(256);
const _tileV = new Float32Array(256);
const _tileW = new Float32Array(256);
const _tileH = new Float32Array(256);
for (let t = 0; t < 256; t++) {
  const [tu, tv, tw, th] = tileAtlasOriginAndSize(t);
  _tileU[t] = tu;
  _tileV[t] = tv;
  _tileW[t] = tw;
  _tileH[t] = th;
}

// Reusable 2D slice greedy masks (max slice = CHUNK_SIZE * CHUNK_HEIGHT = 1024)
const MAX_SLICE = CHUNK_SIZE * CHUNK_HEIGHT;
const _maskMergeKey = new Int32Array(MAX_SLICE); // 0 = empty, -1 = non-mergeable AO gradient, >0 = merge key
const _maskTile = new Uint8Array(MAX_SLICE);
const _maskFlags = new Uint8Array(MAX_SLICE); // bit0=translucent, bit1=emissive, bit2=isWater
const _maskAo = new Uint8Array(MAX_SLICE); // 2 bits per corner: ao0 | (ao1<<2) | (ao2<<4) | (ao3<<6)
const _maskLight = new Uint8Array(MAX_SLICE); // low 4 bits = skyLight (0..15), high 4 bits = blockLight (0..15)

/** Reusable growable typed-array geometry accumulator (zero per-vertex JS object/array GC) */
class TypedGeomBuilder {
  positions = new Float32Array(8192 * 3);
  normals = new Float32Array(8192 * 3);
  uvs = new Float32Array(8192 * 2);
  tileRects = new Float32Array(8192 * 4);
  colors = new Float32Array(8192 * 3);
  lights = new Float32Array(8192 * 2);
  indices = new Uint32Array(12288);
  vertCount = 0;
  idxCount = 0;

  reset(): void {
    this.vertCount = 0;
    this.idxCount = 0;
  }

  ensureCapacity(addVerts: number, addIndices: number): void {
    const needV = this.vertCount + addVerts;
    const capV = this.positions.length / 3;
    if (needV > capV) {
      let nextCap = capV * 2;
      while (nextCap < needV) nextCap *= 2;
      const np = new Float32Array(nextCap * 3);
      np.set(this.positions);
      this.positions = np;

      const nn = new Float32Array(nextCap * 3);
      nn.set(this.normals);
      this.normals = nn;

      const nu = new Float32Array(nextCap * 2);
      nu.set(this.uvs);
      this.uvs = nu;

      const nt = new Float32Array(nextCap * 4);
      nt.set(this.tileRects);
      this.tileRects = nt;

      const nc = new Float32Array(nextCap * 3);
      nc.set(this.colors);
      this.colors = nc;

      const nl = new Float32Array(nextCap * 2);
      nl.set(this.lights);
      this.lights = nl;
    }

    const needI = this.idxCount + addIndices;
    if (needI > this.indices.length) {
      let nextCap = this.indices.length * 2;
      while (nextCap < needI) nextCap *= 2;
      const ni = new Uint32Array(nextCap);
      ni.set(this.indices);
      this.indices = ni;
    }
  }

  finalize(): THREE.BufferGeometry | null {
    if (this.idxCount === 0) return null;
    const v = this.vertCount;
    const geom = new THREE.BufferGeometry();
    // Copy exact compact slices so GPU buffers are tightly sized while scratch buffers stay reusable
    geom.setAttribute('position', new THREE.BufferAttribute(this.positions.slice(0, v * 3), 3));
    geom.setAttribute('normal', new THREE.BufferAttribute(this.normals.slice(0, v * 3), 3));
    geom.setAttribute('uv', new THREE.BufferAttribute(this.uvs.slice(0, v * 2), 2));
    geom.setAttribute('aTileRect', new THREE.BufferAttribute(this.tileRects.slice(0, v * 4), 4));
    geom.setAttribute('color', new THREE.BufferAttribute(this.colors.slice(0, v * 3), 3));
    geom.setAttribute('aLight', new THREE.BufferAttribute(this.lights.slice(0, v * 2), 2));
    geom.setIndex(new THREE.BufferAttribute(this.indices.slice(0, this.idxCount), 1));
    geom.computeBoundingSphere();
    return geom;
  }
}

const _opaqueBuilder = new TypedGeomBuilder();
const _translucentBuilder = new TypedGeomBuilder();
const _cutoutBuilder = new TypedGeomBuilder();

interface SweepSpec {
  axis: 0 | 1 | 2;
  sign: 1 | -1;
  uIdx: 0 | 1 | 2;
  vIdx: 0 | 1 | 2;
  faceCode: 0 | 1 | 2 | 3; // 0=top, 1=bottom, 2=side, 3=front
  shade: number;
  nx: number;
  ny: number;
  nz: number;
  ux: number;
  uy: number;
  uz: number;
  vx: number;
  vy: number;
  vz: number;
}

const SWEEPS: SweepSpec[] = [
  { axis: 1, sign: 1, uIdx: 0, vIdx: 2, faceCode: 0, shade: 1.0, nx: 0, ny: 1, nz: 0, ux: 1, uy: 0, uz: 0, vx: 0, vy: 0, vz: 1 },
  { axis: 1, sign: -1, uIdx: 0, vIdx: 2, faceCode: 1, shade: 0.62, nx: 0, ny: -1, nz: 0, ux: 1, uy: 0, uz: 0, vx: 0, vy: 0, vz: 1 },
  { axis: 2, sign: 1, uIdx: 0, vIdx: 1, faceCode: 3, shade: 0.88, nx: 0, ny: 0, nz: 1, ux: 1, uy: 0, uz: 0, vx: 0, vy: 1, vz: 0 },
  { axis: 2, sign: -1, uIdx: 0, vIdx: 1, faceCode: 2, shade: 0.84, nx: 0, ny: 0, nz: -1, ux: 1, uy: 0, uz: 0, vx: 0, vy: 1, vz: 0 },
  { axis: 0, sign: 1, uIdx: 2, vIdx: 1, faceCode: 2, shade: 0.78, nx: 1, ny: 0, nz: 0, ux: 0, uy: 0, uz: 1, vx: 0, vy: 1, vz: 0 },
  { axis: 0, sign: -1, uIdx: 2, vIdx: 1, faceCode: 2, shade: 0.75, nx: -1, ny: 0, nz: 0, ux: 0, uy: 0, uz: 1, vx: 0, vy: 1, vz: 0 },
];

const DIMS = [CHUNK_SIZE, CHUNK_HEIGHT, CHUNK_SIZE] as const;

function padIndex(px: number, py: number, pz: number): number {
  return (py * PAD_XZ + pz) * PAD_XZ + px;
}

/** Populates the 18x66x18 padded neighborhood block cache ONCE per chunk build (zero hash lookups in inner loop) */
function fillPaddedChunk(
  world: VoxelWorld,
  cx: number,
  cz: number,
  torches: TorchPlacement[],
  redstoneProps: RedstonePropPlacement[],
  chests: ChestPlacement[],
): boolean {
  const center = world.getChunkData(cx, cz);
  if (!center) return false;

  _padBlocks.fill(0);
  const baseX = cx * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;

  // Copy 16x64x16 center chunk directly & collect torches + redstone props + chests in the same pass
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    const srcYOff = y * CHUNK_SIZE * CHUNK_SIZE;
    const dstYOff = py * PAD_XZ * PAD_XZ;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const srcRow = srcYOff + lz * CHUNK_SIZE;
      const dstRow = dstYOff + (lz + 1) * PAD_XZ + 1;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const id = center[srcRow + lx];
        _padBlocks[dstRow + lx] = id;
        if (id === BlockId.Torch) {
          const wx = baseX + lx;
          const wz = baseZ + lz;
          torches.push({
            x: wx,
            y,
            z: wz,
            attach: world.torchMeta.get(blockKey(wx, y, wz)) ?? 'floor',
          });
        } else if (
          id === BlockId.RedstoneDust ||
          id === BlockId.Lever ||
          id === BlockId.PressurePlate
        ) {
          redstoneProps.push({
            x: baseX + lx,
            y,
            z: baseZ + lz,
            id,
          });
        } else if (id === BlockId.Chest) {
          const wx = baseX + lx;
          const wz = baseZ + lz;
          const st = world.getBlockState(wx, y, wz);
          chests.push({
            x: wx,
            y,
            z: wz,
            facing: st & 3,
            chestType: (st >> 2) & 3,
          });
        }
      }
    }
  }

  // Bottom bedrock floor at py = 0
  const floorRowCount = PAD_XZ * PAD_XZ;
  for (let i = 0; i < floorRowCount; i++) {
    _padBlocks[i] = BlockId.Bedrock;
  }

  // Copy 1-block borders from 4 cardinal neighbors (or mirror edge block if neighbor not yet loaded to avoid underground cliff curtains)
  const nNegX = world.getChunkData(cx - 1, cz);
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    const yOff = y * CHUNK_SIZE * CHUNK_SIZE;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      _padBlocks[padIndex(0, py, lz + 1)] = nNegX
        ? nNegX[yOff + lz * CHUNK_SIZE + 15]
        : center[yOff + lz * CHUNK_SIZE];
    }
  }
  const nPosX = world.getChunkData(cx + 1, cz);
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    const yOff = y * CHUNK_SIZE * CHUNK_SIZE;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      _padBlocks[padIndex(17, py, lz + 1)] = nPosX
        ? nPosX[yOff + lz * CHUNK_SIZE]
        : center[yOff + lz * CHUNK_SIZE + 15];
    }
  }
  const nNegZ = world.getChunkData(cx, cz - 1);
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    const yOff = y * CHUNK_SIZE * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      _padBlocks[padIndex(lx + 1, py, 0)] = nNegZ
        ? nNegZ[yOff + 15 * CHUNK_SIZE + lx]
        : center[yOff + lx];
    }
  }
  const nPosZ = world.getChunkData(cx, cz + 1);
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    const yOff = y * CHUNK_SIZE * CHUNK_SIZE;
    for (let lx = 0; lx < CHUNK_SIZE; lx++) {
      _padBlocks[padIndex(lx + 1, py, 17)] = nPosZ
        ? nPosZ[yOff + lx]
        : center[yOff + 15 * CHUNK_SIZE + lx];
    }
  }

  // Copy 4 diagonal corner columns for exact border corner AO
  const cNN = world.getChunkData(cx - 1, cz - 1);
  const cPN = world.getChunkData(cx + 1, cz - 1);
  const cNP = world.getChunkData(cx - 1, cz + 1);
  const cPP = world.getChunkData(cx + 1, cz + 1);
  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    const yBase = y * CHUNK_SIZE * CHUNK_SIZE;
    if (cNN) _padBlocks[padIndex(0, py, 0)] = cNN[yBase + 15 * CHUNK_SIZE + 15];
    if (cPN) _padBlocks[padIndex(17, py, 0)] = cPN[yBase + 15 * CHUNK_SIZE];
    if (cNP) _padBlocks[padIndex(0, py, 17)] = cNP[yBase + 15];
    if (cPP) _padBlocks[padIndex(17, py, 17)] = cPP[yBase];
  }

  return true;
}

function cornerAoFromPad(
  bx: number,
  by: number,
  bz: number,
  ux: number,
  uy: number,
  uz: number,
  vx: number,
  vy: number,
  vz: number,
  su: number,
  sv: number,
): number {
  const s1 = _blkOpaqueOccluder[_padBlocks[padIndex(bx + ux * su, by + uy * su, bz + uz * su)]];
  const s2 = _blkOpaqueOccluder[_padBlocks[padIndex(bx + vx * sv, by + vy * sv, bz + vz * sv)]];
  if (s1 && s2) return 3;
  const sc =
    _blkOpaqueOccluder[
      _padBlocks[padIndex(bx + ux * su + vx * sv, by + uy * su + vy * sv, bz + uz * su + vz * sv)]
    ];
  return s1 + s2 + sc;
}

/**
 * Ultra-fast Zero-GC Greedy Voxel Chunk Mesher.
 * Uses a pre-allocated 18x66x18 padded neighborhood cache and flat typed arrays to build
 * greedy-merged chunk geometry in ~1ms with minimal heap churn.
 */
export function buildChunkGeometry(world: VoxelWorld, cx: number, cz: number): ChunkMeshResult {
  _opaqueBuilder.reset();
  _translucentBuilder.reset();
  _cutoutBuilder.reset();
  const torches: TorchPlacement[] = [];
  const redstoneProps: RedstonePropPlacement[] = [];
  const chests: ChestPlacement[] = [];

  if (!fillPaddedChunk(world, cx, cz, torches, redstoneProps, chests)) {
    return { opaque: null, translucent: null, cutout: null, torches, redstoneProps, chests };
  }

  const lightGrid = computeChunkLightGrid(world, cx, cz);
  const baseX = cx * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;

  for (let s = 0; s < 6; s++) {
    const sweep = SWEEPS[s];
    const sliceCount = DIMS[sweep.axis];
    const uMax = DIMS[sweep.uIdx];
    const vMax = DIMS[sweep.vIdx];
    const sliceLen = uMax * vMax;

    const { axis, sign, uIdx, vIdx, faceCode, shade, nx, ny, nz, ux, uy, uz, vx, vy, vz } = sweep;

    for (let d = 0; d < sliceCount; d++) {
      _maskMergeKey.fill(0, 0, sliceLen);
      let hasAny = false;

      // 1. Populate 2D visibility & AO mask directly from padded typed array
      for (let v = 0; v < vMax; v++) {
        const rowOff = v * uMax;
        for (let u = 0; u < uMax; u++) {
          let lx = 0;
          let ly = 0;
          let lz = 0;
          if (axis === 0) {
            lx = d;
            lz = u;
            ly = v;
          } else if (axis === 1) {
            ly = d;
            lx = u;
            lz = v;
          } else {
            lz = d;
            lx = u;
            ly = v;
          }

          const px = lx + 1;
          const py = ly + 1;
          const pz = lz + 1;
          const id = _padBlocks[padIndex(px, py, pz)];
          if (id === 0 || _blkNonCube[id]) continue;
          if (
            (id === BlockId.Water || id === BlockId.Lava) &&
            world.blockStates.size > 0 &&
            world.getBlockState(baseX + lx, ly, baseZ + lz) !== 0
          ) {
            continue;
          }

          const neighborId = _padBlocks[padIndex(px + nx, py + ny, pz + nz)];
          const isTrans = _blkTransparent[id];
          const isLiquid = id === BlockId.Water || id === BlockId.Lava ? 1 : 0;

          if (!isTrans) {
            if (_blkOpaqueOccluder[neighborId]) continue;
            if (id === BlockId.Lava && neighborId === BlockId.Lava) continue;
          } else {
            if (neighborId === id) continue;
            if (isLiquid && _blkOpaqueOccluder[neighborId]) continue;
          }

          const tileIdx =
            faceCode === 0
              ? _blkTileTop[id]
              : faceCode === 1
                ? _blkTileBottom[id]
                : faceCode === 3
                  ? _blkTileFront[id]
                  : _blkTileSide[id];

          const isEmissive = _blkEmissive[id];
          let ao0 = 0;
          let ao1 = 0;
          let ao2 = 0;
          let ao3 = 0;
          if (!isEmissive && !isLiquid) {
            const bnx = px + nx;
            const bny = py + ny;
            const bnz = pz + nz;
            ao0 = cornerAoFromPad(bnx, bny, bnz, ux, uy, uz, vx, vy, vz, -1, -1);
            ao1 = cornerAoFromPad(bnx, bny, bnz, ux, uy, uz, vx, vy, vz, 1, -1);
            ao2 = cornerAoFromPad(bnx, bny, bnz, ux, uy, uz, vx, vy, vz, 1, 1);
            ao3 = cornerAoFromPad(bnx, bny, bnz, ux, uy, uz, vx, vy, vz, -1, 1);
          }

          const sampled = readGridLight(lightGrid, baseX + lx + nx, ly + ny, baseZ + lz + nz);
          const emitL = isEmissive ? getBlockLightEmission(id as BlockId) : 0;
          const skyL = sampled.sky;
          const blkL = sampled.block > emitL ? sampled.block : emitL;
          const lightPacked = (skyL & 15) | ((blkL & 15) << 4);

          const idx = rowOff + u;
          const uniformAo = ao0 === ao1 && ao1 === ao2 && ao2 === ao3;
          _maskTile[idx] = tileIdx;
          _maskFlags[idx] = isTrans | (isEmissive << 1) | (isLiquid << 2);
          _maskAo[idx] = ao0 | (ao1 << 2) | (ao2 << 4) | (ao3 << 6);
          _maskLight[idx] = lightPacked;

          if (uniformAo) {
            // Non-zero positive merge key including light levels so greedy quads preserve sharp lighting
            _maskMergeKey[idx] =
              1 +
              ((tileIdx << 14) |
                (isTrans << 13) |
                (isEmissive << 12) |
                (isLiquid << 11) |
                (ao0 << 9) |
                lightPacked);
          } else {
            _maskMergeKey[idx] = -1; // Present, but do not merge gradient AO tiles
          }
          hasAny = true;
        }
      }

      if (!hasAny) continue;

      // 2. Greedy rectangle merge across the 2D slice (zero heap allocations)
      for (let v = 0; v < vMax; v++) {
        const rowOff = v * uMax;
        for (let u = 0; u < uMax; ) {
          const idx = rowOff + u;
          const key = _maskMergeKey[idx];
          if (key === 0) {
            u++;
            continue;
          }

          let w = 1;
          let h = 1;
          if (key > 0) {
            while (u + w < uMax && _maskMergeKey[rowOff + u + w] === key) {
              w++;
            }
            outer: while (v + h < vMax) {
              const nextRow = (v + h) * uMax + u;
              for (let k = 0; k < w; k++) {
                if (_maskMergeKey[nextRow + k] !== key) {
                  break outer;
                }
              }
              h++;
            }
          }

          const tileIdx = _maskTile[idx];
          const flags = _maskFlags[idx];
          const aoPacked = _maskAo[idx];
          const lightPacked = _maskLight[idx];

          // Clear consumed cells
          for (let dv = 0; dv < h; dv++) {
            const cRow = (v + dv) * uMax + u;
            for (let du = 0; du < w; du++) {
              _maskMergeKey[cRow + du] = 0;
            }
          }

          emitMergedQuad(
            (flags & 1) !== 0 ? _translucentBuilder : _opaqueBuilder,
            axis,
            sign,
            uIdx,
            vIdx,
            shade,
            nx,
            ny,
            nz,
            d,
            u,
            v,
            w,
            h,
            tileIdx,
            (flags & 2) !== 0,
            (flags & 4) !== 0,
            aoPacked,
            lightPacked,
          );

          u += w;
        }
      }
    }
  }

  // Emit custom 3D architectural blocks (Slabs, Stairs, Fences, Glass Panes, Wooden Doors)
  emitCustomArchitecturalBlocks(world, cx, cz, lightGrid);

  return {
    opaque: _opaqueBuilder.finalize(),
    translucent: _translucentBuilder.finalize(),
    cutout: _cutoutBuilder.finalize(),
    torches,
    redstoneProps,
    chests,
  };
}

function emitMergedQuad(
  builder: TypedGeomBuilder,
  axis: 0 | 1 | 2,
  sign: 1 | -1,
  uIdx: 0 | 1 | 2,
  vIdx: 0 | 1 | 2,
  shade: number,
  nx: number,
  ny: number,
  nz: number,
  d: number,
  u: number,
  v: number,
  w: number,
  h: number,
  tileIdx: number,
  emissive: boolean,
  isWater: boolean,
  aoPacked: number,
  lightPacked: number,
): void {
  builder.ensureCapacity(4, 6);

  const planeCoord = (sign > 0 ? d + 1 : d) - (isWater && axis === 1 && sign === 1 ? 0.12 : 0);

  // Compute 4 corner coordinates into local stack scalars (zero array allocations)
  let x0 = 0, y0 = 0, z0 = 0;
  let x1 = 0, y1 = 0, z1 = 0;
  let x2 = 0, y2 = 0, z2 = 0;
  let x3 = 0, y3 = 0, z3 = 0;

  if (axis === 0) {
    x0 = x1 = x2 = x3 = planeCoord;
    // uIdx = 2 (Z), vIdx = 1 (Y)
    z0 = u;     y0 = v;
    z1 = u + w; y1 = v;
    z2 = u + w; y2 = v + h;
    z3 = u;     y3 = v + h;
  } else if (axis === 1) {
    y0 = y1 = y2 = y3 = planeCoord;
    // uIdx = 0 (X), vIdx = 2 (Z)
    x0 = u;     z0 = v;
    x1 = u + w; z1 = v;
    x2 = u + w; z2 = v + h;
    x3 = u;     z3 = v + h;
  } else {
    z0 = z1 = z2 = z3 = planeCoord;
    // uIdx = 0 (X), vIdx = 1 (Y)
    x0 = u;     y0 = v;
    x1 = u + w; y1 = v;
    x2 = u + w; y2 = v + h;
    x3 = u;     y3 = v + h;
  }

  // Silence unused parameter warnings while preserving exact axis signature clarity
  void uIdx;
  void vIdx;

  // Outward winding check via cross(p1 - p0, p2 - p0) dot normal
  const e1x = x1 - x0;
  const e1y = y1 - y0;
  const e1z = z1 - z0;
  const e2x = x2 - x0;
  const e2y = y2 - y0;
  const e2z = z2 - z0;
  const crossDot =
    (e1y * e2z - e1z * e2y) * nx +
    (e1z * e2x - e1x * e2z) * ny +
    (e1x * e2y - e1y * e2x) * nz;
  const flipWinding = crossDot < 0;

  const baseVertex = builder.vertCount;
  const pOff = baseVertex * 3;
  const uvOff = baseVertex * 2;
  const trOff = baseVertex * 4;

  const pos = builder.positions;
  pos[pOff + 0] = x0; pos[pOff + 1] = y0; pos[pOff + 2] = z0;
  pos[pOff + 3] = x1; pos[pOff + 4] = y1; pos[pOff + 5] = z1;
  pos[pOff + 6] = x2; pos[pOff + 7] = y2; pos[pOff + 8] = z2;
  pos[pOff + 9] = x3; pos[pOff + 10] = y3; pos[pOff + 11] = z3;

  const norm = builder.normals;
  norm[pOff + 0] = nx; norm[pOff + 1] = ny; norm[pOff + 2] = nz;
  norm[pOff + 3] = nx; norm[pOff + 4] = ny; norm[pOff + 5] = nz;
  norm[pOff + 6] = nx; norm[pOff + 7] = ny; norm[pOff + 8] = nz;
  norm[pOff + 9] = nx; norm[pOff + 10] = ny; norm[pOff + 11] = nz;

  const uvs = builder.uvs;
  if (axis === 2 && sign < 0) {
    uvs[uvOff + 0] = w; uvs[uvOff + 1] = 0;
    uvs[uvOff + 2] = 0; uvs[uvOff + 3] = 0;
    uvs[uvOff + 4] = 0; uvs[uvOff + 5] = h;
    uvs[uvOff + 6] = w; uvs[uvOff + 7] = h;
  } else {
    uvs[uvOff + 0] = 0; uvs[uvOff + 1] = 0;
    uvs[uvOff + 2] = w; uvs[uvOff + 3] = 0;
    uvs[uvOff + 4] = w; uvs[uvOff + 5] = h;
    uvs[uvOff + 6] = 0; uvs[uvOff + 7] = h;
  }

  const tu = _tileU[tileIdx];
  const tv = _tileV[tileIdx];
  const tw = _tileW[tileIdx];
  const th = _tileH[tileIdx];
  const tr = builder.tileRects;
  tr[trOff + 0] = tu; tr[trOff + 1] = tv; tr[trOff + 2] = tw; tr[trOff + 3] = th;
  tr[trOff + 4] = tu; tr[trOff + 5] = tv; tr[trOff + 6] = tw; tr[trOff + 7] = th;
  tr[trOff + 8] = tu; tr[trOff + 9] = tv; tr[trOff + 10] = tw; tr[trOff + 11] = th;
  tr[trOff + 12] = tu; tr[trOff + 13] = tv; tr[trOff + 14] = tw; tr[trOff + 15] = th;

  const ao0 = aoPacked & 3;
  const ao1 = (aoPacked >> 2) & 3;
  const ao2 = (aoPacked >> 4) & 3;
  const ao3 = (aoPacked >> 6) & 3;
  const l0 = emissive ? 1.18 : shade * AO_CURVE[ao0];
  const l1 = emissive ? 1.18 : shade * AO_CURVE[ao1];
  const l2 = emissive ? 1.18 : shade * AO_CURVE[ao2];
  const l3 = emissive ? 1.18 : shade * AO_CURVE[ao3];

  const col = builder.colors;
  col[pOff + 0] = l0; col[pOff + 1] = l0; col[pOff + 2] = l0;
  col[pOff + 3] = l1; col[pOff + 4] = l1; col[pOff + 5] = l1;
  col[pOff + 6] = l2; col[pOff + 7] = l2; col[pOff + 8] = l2;
  col[pOff + 9] = l3; col[pOff + 10] = l3; col[pOff + 11] = l3;

  const skyNorm = (lightPacked & 15) / 15;
  const blkNorm = ((lightPacked >> 4) & 15) / 15;
  const lg = builder.lights;
  lg[uvOff + 0] = skyNorm; lg[uvOff + 1] = blkNorm;
  lg[uvOff + 2] = skyNorm; lg[uvOff + 3] = blkNorm;
  lg[uvOff + 4] = skyNorm; lg[uvOff + 5] = blkNorm;
  lg[uvOff + 6] = skyNorm; lg[uvOff + 7] = blkNorm;

  const idx = builder.indices;
  const iOff = builder.idxCount;
  const altDiag = ao0 + ao2 > ao1 + ao3;

  if (!flipWinding) {
    if (altDiag) {
      idx[iOff + 0] = baseVertex + 1; idx[iOff + 1] = baseVertex + 2; idx[iOff + 2] = baseVertex + 3;
      idx[iOff + 3] = baseVertex + 1; idx[iOff + 4] = baseVertex + 3; idx[iOff + 5] = baseVertex + 0;
    } else {
      idx[iOff + 0] = baseVertex + 0; idx[iOff + 1] = baseVertex + 1; idx[iOff + 2] = baseVertex + 2;
      idx[iOff + 3] = baseVertex + 0; idx[iOff + 4] = baseVertex + 2; idx[iOff + 5] = baseVertex + 3;
    }
  } else {
    if (altDiag) {
      idx[iOff + 0] = baseVertex + 1; idx[iOff + 1] = baseVertex + 3; idx[iOff + 2] = baseVertex + 2;
      idx[iOff + 3] = baseVertex + 1; idx[iOff + 4] = baseVertex + 0; idx[iOff + 5] = baseVertex + 3;
    } else {
      idx[iOff + 0] = baseVertex + 0; idx[iOff + 1] = baseVertex + 2; idx[iOff + 2] = baseVertex + 1;
      idx[iOff + 3] = baseVertex + 0; idx[iOff + 4] = baseVertex + 3; idx[iOff + 5] = baseVertex + 2;
    }
  }

  builder.vertCount += 4;
  builder.idxCount += 6;
}

/** Emits a 6-face axis-aligned 3D box with independent per-face tiles and optional horizontal UV mirror */
function emitOrientedBox(
  builder: TypedGeomBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  tilePosY: number,
  tileNegY: number,
  tilePosZ: number,
  tileNegZ: number,
  tilePosX: number,
  tileNegX: number,
  skyNorm: number,
  blkNorm: number,
  flipU = false,
): void {
  builder.ensureCapacity(24, 36);
  const dx = x1 - x0;
  const dy = y1 - y0;
  const dz = z1 - z0;

  const emitFace = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dxp: number, dyp: number, dzp: number,
    nx: number, ny: number, nz: number,
    uSpan: number, vSpan: number,
    tileIdx: number,
    shade: number,
    mirrorX: boolean,
  ) => {
    const base = builder.vertCount;
    const pOff = base * 3;
    const uvOff = base * 2;
    const trOff = base * 4;
    const pos = builder.positions;
    pos[pOff + 0] = ax; pos[pOff + 1] = ay; pos[pOff + 2] = az;
    pos[pOff + 3] = bx; pos[pOff + 4] = by; pos[pOff + 5] = bz;
    pos[pOff + 6] = cx; pos[pOff + 7] = cy; pos[pOff + 8] = cz;
    pos[pOff + 9] = dxp; pos[pOff + 10] = dyp; pos[pOff + 11] = dzp;

    const norm = builder.normals;
    for (let k = 0; k < 12; k += 3) {
      norm[pOff + k] = nx;
      norm[pOff + k + 1] = ny;
      norm[pOff + k + 2] = nz;
    }

    const uvs = builder.uvs;
    if (mirrorX) {
      uvs[uvOff + 0] = uSpan; uvs[uvOff + 1] = 0;
      uvs[uvOff + 2] = 0; uvs[uvOff + 3] = 0;
      uvs[uvOff + 4] = 0; uvs[uvOff + 5] = vSpan;
      uvs[uvOff + 6] = uSpan; uvs[uvOff + 7] = vSpan;
    } else {
      uvs[uvOff + 0] = 0; uvs[uvOff + 1] = 0;
      uvs[uvOff + 2] = uSpan; uvs[uvOff + 3] = 0;
      uvs[uvOff + 4] = uSpan; uvs[uvOff + 5] = vSpan;
      uvs[uvOff + 6] = 0; uvs[uvOff + 7] = vSpan;
    }

    const tu = _tileU[tileIdx];
    const tv = _tileV[tileIdx];
    const tw = _tileW[tileIdx];
    const th = _tileH[tileIdx];
    const tr = builder.tileRects;
    for (let k = 0; k < 16; k += 4) {
      tr[trOff + k] = tu;
      tr[trOff + k + 1] = tv;
      tr[trOff + k + 2] = tw;
      tr[trOff + k + 3] = th;
    }

    const col = builder.colors;
    for (let k = 0; k < 12; k++) col[pOff + k] = shade;

    const lg = builder.lights;
    for (let k = 0; k < 8; k += 2) {
      lg[uvOff + k] = skyNorm;
      lg[uvOff + k + 1] = blkNorm;
    }

    const idx = builder.indices;
    const iOff = builder.idxCount;
    idx[iOff + 0] = base; idx[iOff + 1] = base + 1; idx[iOff + 2] = base + 2;
    idx[iOff + 3] = base; idx[iOff + 4] = base + 2; idx[iOff + 5] = base + 3;
    builder.vertCount += 4;
    builder.idxCount += 6;
  };

  emitFace(x0, y1, z1, x1, y1, z1, x1, y1, z0, x0, y1, z0, 0, 1, 0, dx, dz, tilePosY, 1.0, false);
  emitFace(x0, y0, z0, x1, y0, z0, x1, y0, z1, x0, y0, z1, 0, -1, 0, dx, dz, tileNegY, 0.62, false);
  emitFace(x0, y0, z1, x1, y0, z1, x1, y1, z1, x0, y1, z1, 0, 0, 1, dx, dy, tilePosZ, 0.88, flipU);
  emitFace(x1, y0, z0, x0, y0, z0, x0, y1, z0, x1, y1, z0, 0, 0, -1, dx, dy, tileNegZ, 0.84, !flipU);
  emitFace(x1, y0, z1, x1, y0, z0, x1, y1, z0, x1, y1, z1, 1, 0, 0, dz, dy, tilePosX, 0.78, flipU);
  emitFace(x0, y0, z0, x0, y0, z1, x0, y1, z1, x0, y1, z0, -1, 0, 0, dz, dy, tileNegX, 0.75, !flipU);
}

/** Emits a single shaded 6-face axis-aligned 3D sub-box inside chunk-local space */
function emitCustomBox(
  builder: TypedGeomBuilder,
  x0: number,
  y0: number,
  z0: number,
  x1: number,
  y1: number,
  z1: number,
  tileTop: number,
  tileSide: number,
  tileFront: number,
  skyNorm: number,
  blkNorm: number,
): void {
  emitOrientedBox(
    builder,
    x0, y0, z0, x1, y1, z1,
    tileTop, tileTop, tileFront, tileFront, tileSide, tileSide,
    skyNorm, blkNorm, false,
  );
}

function canFenceConnect(neighborId: number): boolean {
  return neighborId === BlockId.OakFence || _blkOpaqueOccluder[neighborId] === 1;
}

function canPaneConnect(neighborId: number): boolean {
  return neighborId === BlockId.GlassPane || neighborId === BlockId.Glass || _blkOpaqueOccluder[neighborId] === 1;
}

/** Samples highest adjacent sky/block light around an opaque custom block (like Furnace) so faces are brightly lit */
function sampleSurroundingLight(
  lightGrid: ChunkLightGrid,
  wx: number,
  wy: number,
  wz: number,
): { skyNorm: number; blkNorm: number } {
  let maxSky = 0;
  let maxBlk = 0;
  const dirs: ReadonlyArray<[number, number, number]> = [
    [0, 1, 0], [0, -1, 0], [1, 0, 0], [-1, 0, 0], [0, 0, 1], [0, 0, -1],
  ];
  for (let i = 0; i < 6; i++) {
    const d = dirs[i];
    const l = readGridLight(lightGrid, wx + d[0], wy + d[1], wz + d[2]);
    if (l.sky > maxSky) maxSky = l.sky;
    if (l.block > maxBlk) maxBlk = l.block;
  }
  return { skyNorm: maxSky / 15, blkNorm: maxBlk / 15 };
}

/** Emits two crossed double-sided vertical quads inside a voxel for Cobweb, Sugar Cane, and Wheat Crops */
function emitCrossedQuads(
  builder: TypedGeomBuilder,
  lx: number,
  y: number,
  lz: number,
  inset: number,
  tileIdx: number,
  skyNorm: number,
  blkNorm: number,
  height = 1.0,
): void {
  builder.ensureCapacity(8, 12);
  const x0 = lx + inset;
  const x1 = lx + 1 - inset;
  const z0 = lz + inset;
  const z1 = lz + 1 - inset;
  const y0 = y;
  const y1 = y + height;

  const tu = _tileU[tileIdx];
  const tv = _tileV[tileIdx];
  const tw = _tileW[tileIdx];
  const th = _tileH[tileIdx];

  const emitDiag = (ax: number, az: number, bx: number, bz: number, nx: number, nz: number) => {
    const base = builder.vertCount;
    const pOff = base * 3;
    const uvOff = base * 2;
    const trOff = base * 4;
    const pos = builder.positions;
    pos[pOff + 0] = ax; pos[pOff + 1] = y0; pos[pOff + 2] = az;
    pos[pOff + 3] = bx; pos[pOff + 4] = y0; pos[pOff + 5] = bz;
    pos[pOff + 6] = bx; pos[pOff + 7] = y1; pos[pOff + 8] = bz;
    pos[pOff + 9] = ax; pos[pOff + 10] = y1; pos[pOff + 11] = az;

    const norm = builder.normals;
    for (let k = 0; k < 12; k += 3) {
      norm[pOff + k] = nx;
      norm[pOff + k + 1] = 0;
      norm[pOff + k + 2] = nz;
    }

    const uvs = builder.uvs;
    uvs[uvOff + 0] = 0; uvs[uvOff + 1] = 0;
    uvs[uvOff + 2] = 1; uvs[uvOff + 3] = 0;
    uvs[uvOff + 4] = 1; uvs[uvOff + 5] = 1;
    uvs[uvOff + 6] = 0; uvs[uvOff + 7] = 1;

    const tr = builder.tileRects;
    for (let k = 0; k < 16; k += 4) {
      tr[trOff + k] = tu;
      tr[trOff + k + 1] = tv;
      tr[trOff + k + 2] = tw;
      tr[trOff + k + 3] = th;
    }

    const col = builder.colors;
    for (let k = 0; k < 12; k++) col[pOff + k] = 0.94;

    const lg = builder.lights;
    for (let k = 0; k < 8; k += 2) {
      lg[uvOff + k] = skyNorm;
      lg[uvOff + k + 1] = blkNorm;
    }

    const idx = builder.indices;
    const iOff = builder.idxCount;
    idx[iOff + 0] = base; idx[iOff + 1] = base + 1; idx[iOff + 2] = base + 2;
    idx[iOff + 3] = base; idx[iOff + 4] = base + 2; idx[iOff + 5] = base + 3;
    builder.vertCount += 4;
    builder.idxCount += 6;
  };

  emitDiag(x0, z0, x1, z1, 0.707, -0.707);
  emitDiag(x1, z0, x0, z1, 0.707, 0.707);
}

/** Emits exposed faces for a variable-height flowing water or lava cell */
function emitFlowingFluidCell(
  world: VoxelWorld,
  fluidId: BlockId.Water | BlockId.Lava,
  wx: number,
  y: number,
  wz: number,
  lx: number,
  lz: number,
  px: number,
  py: number,
  pz: number,
  st: number,
  skyNorm: number,
  blkNorm: number,
): void {
  const isLava = fluidId === BlockId.Lava;
  const targetBuilder = isLava ? _opaqueBuilder : _translucentBuilder;
  const falling = (st & 8) !== 0;
  const level = falling ? 0 : (st & 7);
  const h = falling ? 1.0 : Math.max(0.14, ((8 - level) / 8) * 0.88);
  const tile = isLava ? ATLAS_TILES.LAVA : ATLAS_TILES.WATER;
  const effectiveBlk = isLava ? 1.0 : blkNorm;

  const nPosY = _padBlocks[padIndex(px, py + 1, pz)];
  const nNegY = _padBlocks[padIndex(px, py - 1, pz)];
  const nPosZ = _padBlocks[padIndex(px, py, pz + 1)];
  const nNegZ = _padBlocks[padIndex(px, py, pz - 1)];
  const nPosX = _padBlocks[padIndex(px + 1, py, pz)];
  const nNegX = _padBlocks[padIndex(px - 1, py, pz)];

  const fluidHeightAt = (nid: number, nx: number, ny: number, nz: number): number => {
    if (nid !== fluidId) return 0;
    const nst = world.getBlockState(nx, ny, nz);
    if (nst === 0 || (nst & 8) !== 0) return 1.0;
    return Math.max(0.14, ((8 - (nst & 7)) / 8) * 0.88);
  };

  const emitSingleFace = (
    ax: number, ay: number, az: number,
    bx: number, by: number, bz: number,
    cx: number, cy: number, cz: number,
    dxp: number, dyp: number, dzp: number,
    nx: number, ny: number, nz: number,
    shade: number,
    vSpan: number,
  ) => {
    targetBuilder.ensureCapacity(4, 6);
    const base = targetBuilder.vertCount;
    const pOff = base * 3;
    const uvOff = base * 2;
    const trOff = base * 4;
    const pos = targetBuilder.positions;
    pos[pOff + 0] = ax; pos[pOff + 1] = ay; pos[pOff + 2] = az;
    pos[pOff + 3] = bx; pos[pOff + 4] = by; pos[pOff + 5] = bz;
    pos[pOff + 6] = cx; pos[pOff + 7] = cy; pos[pOff + 8] = cz;
    pos[pOff + 9] = dxp; pos[pOff + 10] = dyp; pos[pOff + 11] = dzp;

    const norm = targetBuilder.normals;
    for (let k = 0; k < 12; k += 3) {
      norm[pOff + k] = nx;
      norm[pOff + k + 1] = ny;
      norm[pOff + k + 2] = nz;
    }

    const uvs = targetBuilder.uvs;
    uvs[uvOff + 0] = 0; uvs[uvOff + 1] = 0;
    uvs[uvOff + 2] = 1; uvs[uvOff + 3] = 0;
    uvs[uvOff + 4] = 1; uvs[uvOff + 5] = vSpan;
    uvs[uvOff + 6] = 0; uvs[uvOff + 7] = vSpan;

    const tu = _tileU[tile];
    const tv = _tileV[tile];
    const tw = _tileW[tile];
    const th = _tileH[tile];
    const tr = targetBuilder.tileRects;
    for (let k = 0; k < 16; k += 4) {
      tr[trOff + k] = tu;
      tr[trOff + k + 1] = tv;
      tr[trOff + k + 2] = tw;
      tr[trOff + k + 3] = th;
    }

    const col = targetBuilder.colors;
    const finalShade = isLava ? 1.15 : shade;
    for (let k = 0; k < 12; k++) col[pOff + k] = finalShade;

    const lg = targetBuilder.lights;
    for (let k = 0; k < 8; k += 2) {
      lg[uvOff + k] = skyNorm;
      lg[uvOff + k + 1] = effectiveBlk;
    }

    const idx = targetBuilder.indices;
    const iOff = targetBuilder.idxCount;
    idx[iOff + 0] = base; idx[iOff + 1] = base + 1; idx[iOff + 2] = base + 2;
    idx[iOff + 3] = base; idx[iOff + 4] = base + 2; idx[iOff + 5] = base + 3;
    targetBuilder.vertCount += 4;
    targetBuilder.idxCount += 6;
  };

  if (nPosY !== fluidId) {
    emitSingleFace(lx, y + h, lz + 1, lx + 1, y + h, lz + 1, lx + 1, y + h, lz, lx, y + h, lz, 0, 1, 0, 1.0, 1.0);
  }
  if (nNegY !== fluidId && !_blkOpaqueOccluder[nNegY]) {
    emitSingleFace(lx, y, lz, lx + 1, y, lz, lx + 1, y, lz + 1, lx, y, lz + 1, 0, -1, 0, 0.62, 1.0);
  }
  if (!_blkOpaqueOccluder[nPosZ] && fluidHeightAt(nPosZ, wx, y, wz + 1) < h - 0.001) {
    emitSingleFace(lx, y, lz + 1, lx + 1, y, lz + 1, lx + 1, y + h, lz + 1, lx, y + h, lz + 1, 0, 0, 1, 0.88, h);
  }
  if (!_blkOpaqueOccluder[nNegZ] && fluidHeightAt(nNegZ, wx, y, wz - 1) < h - 0.001) {
    emitSingleFace(lx + 1, y, lz, lx, y, lz, lx, y + h, lz, lx + 1, y + h, lz, 0, 0, -1, 0.84, h);
  }
  if (!_blkOpaqueOccluder[nPosX] && fluidHeightAt(nPosX, wx + 1, y, wz) < h - 0.001) {
    emitSingleFace(lx + 1, y, lz + 1, lx + 1, y, lz, lx + 1, y + h, lz, lx + 1, y + h, lz + 1, 1, 0, 0, 0.78, h);
  }
  if (!_blkOpaqueOccluder[nNegX] && fluidHeightAt(nNegX, wx - 1, y, wz) < h - 0.001) {
    emitSingleFace(lx, y, lz, lx, y, lz + 1, lx, y + h, lz + 1, lx, y + h, lz, -1, 0, 0, 0.75, h);
  }
}

/**
 * Emits custom 3D architectural & furnishing models:
 * Lower/Upper/Double Slabs, Orientable/Upside-Down/Corner Stairs, Fences, Glass Panes,
 * Thin Adaptive Double Doors, Oriented Furnaces, Single & Adaptive Double Chests,
 * 2-Block Red Beds, Carpets, 3D Ladders, Cacti, Cobwebs, Sugar Cane, and Flowing Water.
 */
function emitCustomArchitecturalBlocks(
  world: VoxelWorld,
  cx: number,
  cz: number,
  lightGrid: ChunkLightGrid,
): void {
  const baseX = cx * CHUNK_SIZE;
  const baseZ = cz * CHUNK_SIZE;
  const hasBlockStates = world.blockStates.size > 0;

  for (let y = 0; y < CHUNK_HEIGHT; y++) {
    const py = y + 1;
    for (let lz = 0; lz < CHUNK_SIZE; lz++) {
      const pz = lz + 1;
      for (let lx = 0; lx < CHUNK_SIZE; lx++) {
        const px = lx + 1;
        const id = _padBlocks[padIndex(px, py, pz)];
        if (id === 0) continue;

        const wx = baseX + lx;
        const wz = baseZ + lz;

        if (id === BlockId.Water || id === BlockId.Lava) {
          if (!hasBlockStates) continue;
          const wst = world.getBlockState(wx, y, wz);
          if (wst === 0) continue;
          const wl = readGridLight(lightGrid, wx, y, wz);
          emitFlowingFluidCell(world, id, wx, y, wz, lx, lz, px, py, pz, wst, wl.sky / 15, wl.block / 15);
          continue;
        }

        if (!_blkNonCube[id]) continue;
        // Skip props handled by dedicated instanced/prop systems
        if (
          id === BlockId.Torch ||
          id === BlockId.RedstoneDust ||
          id === BlockId.Lever ||
          id === BlockId.PressurePlate
        ) {
          continue;
        }

        const lVal = readGridLight(lightGrid, wx, y, wz);
        let skyNorm = lVal.sky / 15;
        let blkNorm = lVal.block / 15;

        if (id === BlockId.OakSlab || id === BlockId.CobblestoneSlab) {
          const tile = id === BlockId.OakSlab ? ATLAS_TILES.OAK_PLANKS : ATLAS_TILES.COBBLESTONE;
          const st = world.getBlockState(wx, y, wz);
          const y0 = st === 1 ? y + 0.5 : y;
          const y1 = st === 0 ? y + 0.5 : y + 1.0;
          emitCustomBox(_opaqueBuilder, lx, y0, lz, lx + 1, y1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
        } else if (id === BlockId.Ladder) {
          const tile = ATLAS_TILES.OAK_PLANKS;
          const wall = world.getBlockState(wx, y, wz) & 3;
          const d = 0.0625;
          if (wall === 0 || wall === 1) {
            const z0 = wall === 0 ? lz + 1 - d : lz;
            const z1 = wall === 0 ? lz + 1 : lz + d;
            emitCustomBox(_opaqueBuilder, lx + 0.125, y, z0, lx + 0.25, y + 1, z1, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 0.75, y, z0, lx + 0.875, y + 1, z1, tile, tile, tile, skyNorm, blkNorm);
            for (let r = 0; r < 4; r++) {
              const ry = y + 0.1 + r * 0.25;
              emitCustomBox(_opaqueBuilder, lx + 0.25, ry, z0, lx + 0.75, ry + 0.09, z1, tile, tile, tile, skyNorm, blkNorm);
            }
          } else {
            const x0 = wall === 2 ? lx + 1 - d : lx;
            const x1 = wall === 2 ? lx + 1 : lx + d;
            emitCustomBox(_opaqueBuilder, x0, y, lz + 0.125, x1, y + 1, lz + 0.25, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, x0, y, lz + 0.75, x1, y + 1, lz + 0.875, tile, tile, tile, skyNorm, blkNorm);
            for (let r = 0; r < 4; r++) {
              const ry = y + 0.1 + r * 0.25;
              emitCustomBox(_opaqueBuilder, x0, ry, lz + 0.25, x1, ry + 0.09, lz + 0.75, tile, tile, tile, skyNorm, blkNorm);
            }
          }
        } else if (id === BlockId.Cactus) {
          const m = 0.0625;
          const topT = ATLAS_TILES.CACTUS_TOP;
          const sideT = ATLAS_TILES.CACTUS_SIDE;
          emitOrientedBox(
            _opaqueBuilder,
            lx + m, y, lz + m, lx + 1 - m, y + 1, lz + 1 - m,
            topT, topT, sideT, sideT, sideT, sideT,
            skyNorm, blkNorm, false,
          );
        } else if (id === BlockId.Cobweb) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.04, ATLAS_TILES.COBWEB, skyNorm, blkNorm);
        } else if (id === BlockId.SugarCane) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.14, ATLAS_TILES.SUGAR_CANE, skyNorm, blkNorm);
        } else if (id === BlockId.OakSapling) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.16, ATLAS_TILES.OAK_SAPLING, skyNorm, blkNorm);
        } else if (id === BlockId.BirchSapling) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.16, ATLAS_TILES.BIRCH_SAPLING, skyNorm, blkNorm);
        } else if (id === BlockId.TallGrass) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.12, ATLAS_TILES.TALL_GRASS, skyNorm, blkNorm);
        } else if (id === BlockId.Poppy) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.22, ATLAS_TILES.POPPY, skyNorm, blkNorm);
        } else if (id === BlockId.Dandelion) {
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.22, ATLAS_TILES.DANDELION, skyNorm, blkNorm);
        } else if (id === BlockId.Lantern) {
          const ironT = ATLAS_TILES.LANTERN_TOP;
          const cageT = ATLAS_TILES.LANTERN;
          // Base wrought-iron rim
          emitCustomBox(_opaqueBuilder, lx + 0.3125, y, lz + 0.3125, lx + 0.6875, y + 0.08, lz + 0.6875, ironT, ironT, ironT, skyNorm, Math.max(blkNorm, 0.95));
          // Glowing amber lantern body
          emitOrientedBox(
            _opaqueBuilder,
            lx + 0.3125, y + 0.08, lz + 0.3125, lx + 0.6875, y + 0.50, lz + 0.6875,
            ironT, ironT, cageT, cageT, cageT, cageT,
            skyNorm, 1.0, false,
          );
          // Upper cap & hanging chain ring
          emitCustomBox(_opaqueBuilder, lx + 0.35, y + 0.50, lz + 0.35, lx + 0.65, y + 0.60, lz + 0.65, ironT, ironT, ironT, skyNorm, Math.max(blkNorm, 0.85));
          emitCustomBox(_opaqueBuilder, lx + 0.4375, y + 0.60, lz + 0.4375, lx + 0.5625, y + 0.72, lz + 0.5625, ironT, ironT, ironT, skyNorm, blkNorm);
        } else if (id === BlockId.OakStairs || id === BlockId.StoneStairs) {
          const tile = id === BlockId.OakStairs ? ATLAS_TILES.OAK_PLANKS : ATLAS_TILES.COBBLESTONE;
          const shape = computeStairShape(world, wx, y, wz);
          // Full base slab (bottom half when upright, top half when upside-down)
          const baseY0 = shape.upsideDown ? y + 0.5 : y;
          const baseY1 = shape.upsideDown ? y + 1.0 : y + 0.5;
          emitCustomBox(_opaqueBuilder, lx, baseY0, lz, lx + 1, baseY1, lz + 1, tile, tile, tile, skyNorm, blkNorm);

          // Step quadrants on opposite vertical half: [NW, NE, SW, SE]
          const stepY0 = shape.upsideDown ? y : y + 0.5;
          const stepY1 = shape.upsideDown ? y + 0.5 : y + 1.0;
          const [qNW, qNE, qSW, qSE] = shape.quadrants;

          // Merge north/south pairs cleanly when possible to minimize triangles
          if (qNW && qNE && !qSW && !qSE) {
            emitCustomBox(_opaqueBuilder, lx, stepY0, lz, lx + 1, stepY1, lz + 0.5, tile, tile, tile, skyNorm, blkNorm);
          } else if (qSW && qSE && !qNW && !qNE) {
            emitCustomBox(_opaqueBuilder, lx, stepY0, lz + 0.5, lx + 1, stepY1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
          } else if (qNW && qSW && !qNE && !qSE) {
            emitCustomBox(_opaqueBuilder, lx, stepY0, lz, lx + 0.5, stepY1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
          } else if (qNE && qSE && !qNW && !qSW) {
            emitCustomBox(_opaqueBuilder, lx + 0.5, stepY0, lz, lx + 1, stepY1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
          } else {
            // Inner L-corner (3 quadrants) or Outer corner (1 quadrant)
            if (qNW) emitCustomBox(_opaqueBuilder, lx, stepY0, lz, lx + 0.5, stepY1, lz + 0.5, tile, tile, tile, skyNorm, blkNorm);
            if (qNE) emitCustomBox(_opaqueBuilder, lx + 0.5, stepY0, lz, lx + 1, stepY1, lz + 0.5, tile, tile, tile, skyNorm, blkNorm);
            if (qSW) emitCustomBox(_opaqueBuilder, lx, stepY0, lz + 0.5, lx + 0.5, stepY1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
            if (qSE) emitCustomBox(_opaqueBuilder, lx + 0.5, stepY0, lz + 0.5, lx + 1, stepY1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
          }
        } else if (id === BlockId.OakFence) {
          const tile = ATLAS_TILES.OAK_PLANKS;
          emitCustomBox(
            _opaqueBuilder,
            lx + 0.375, y, lz + 0.375,
            lx + 0.625, y + 1, lz + 0.625,
            tile, tile, tile, skyNorm, blkNorm,
          );
          const nNX = _padBlocks[padIndex(px - 1, py, pz)];
          const nPX = _padBlocks[padIndex(px + 1, py, pz)];
          const nNZ = _padBlocks[padIndex(px, py, pz - 1)];
          const nPZ = _padBlocks[padIndex(px, py, pz + 1)];

          if (canFenceConnect(nNX)) {
            emitCustomBox(_opaqueBuilder, lx, y + 0.375, lz + 0.4375, lx + 0.375, y + 0.5625, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx, y + 0.75, lz + 0.4375, lx + 0.375, y + 0.9375, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
          }
          if (canFenceConnect(nPX)) {
            emitCustomBox(_opaqueBuilder, lx + 0.625, y + 0.375, lz + 0.4375, lx + 1, y + 0.5625, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 0.625, y + 0.75, lz + 0.4375, lx + 1, y + 0.9375, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
          }
          if (canFenceConnect(nNZ)) {
            emitCustomBox(_opaqueBuilder, lx + 0.4375, y + 0.375, lz, lx + 0.5625, y + 0.5625, lz + 0.375, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 0.4375, y + 0.75, lz, lx + 0.5625, y + 0.9375, lz + 0.375, tile, tile, tile, skyNorm, blkNorm);
          }
          if (canFenceConnect(nPZ)) {
            emitCustomBox(_opaqueBuilder, lx + 0.4375, y + 0.375, lz + 0.625, lx + 0.5625, y + 0.5625, lz + 1, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 0.4375, y + 0.75, lz + 0.625, lx + 0.5625, y + 0.9375, lz + 1, tile, tile, tile, skyNorm, blkNorm);
          }
        } else if (id === BlockId.GlassPane) {
          const tile = ATLAS_TILES.GLASS;
          const cNX = canPaneConnect(_padBlocks[padIndex(px - 1, py, pz)]);
          const cPX = canPaneConnect(_padBlocks[padIndex(px + 1, py, pz)]);
          const cNZ = canPaneConnect(_padBlocks[padIndex(px, py, pz - 1)]);
          const cPZ = canPaneConnect(_padBlocks[padIndex(px, py, pz + 1)]);
          emitCustomBox(
            _translucentBuilder,
            lx + 0.4375, y, lz + 0.4375,
            lx + 0.5625, y + 1, lz + 0.5625,
            tile, tile, tile, skyNorm, blkNorm,
          );
          if (!cNX && !cPX && !cNZ && !cPZ) {
            emitCustomBox(_translucentBuilder, lx + 0.15, y, lz + 0.4375, lx + 0.85, y + 1, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
            emitCustomBox(_translucentBuilder, lx + 0.4375, y, lz + 0.15, lx + 0.5625, y + 1, lz + 0.85, tile, tile, tile, skyNorm, blkNorm);
          } else {
            if (cNX) emitCustomBox(_translucentBuilder, lx, y, lz + 0.4375, lx + 0.4375, y + 1, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
            if (cPX) emitCustomBox(_translucentBuilder, lx + 0.5625, y, lz + 0.4375, lx + 1, y + 1, lz + 0.5625, tile, tile, tile, skyNorm, blkNorm);
            if (cNZ) emitCustomBox(_translucentBuilder, lx + 0.4375, y, lz, lx + 0.5625, y + 1, lz + 0.4375, tile, tile, tile, skyNorm, blkNorm);
            if (cPZ) emitCustomBox(_translucentBuilder, lx + 0.4375, y, lz + 0.5625, lx + 0.5625, y + 1, lz + 1, tile, tile, tile, skyNorm, blkNorm);
          }
        } else if (id === BlockId.WoodenDoor || id === BlockId.WoodenDoorTop) {
          const stateY = id === BlockId.WoodenDoorTop ? y - 1 : y;
          const st = world.getBlockState(wx, stateY, wz);
          const effectiveEdge = getDoorEffectiveEdge(st);
          const mirrorHandle = getDoorHinge(st) === 1;
          const faceTile = id === BlockId.WoodenDoorTop ? ATLAS_TILES.DOOR_TOP : ATLAS_TILES.DOOR_BOTTOM;
          const edgeTile = ATLAS_TILES.OAK_PLANKS;
          const thick = 0.1875;

          if (effectiveEdge === 0) {
            emitOrientedBox(
              _opaqueBuilder,
              lx, y, lz + 1 - thick, lx + 1, y + 1, lz + 1,
              edgeTile, edgeTile, faceTile, faceTile, edgeTile, edgeTile,
              skyNorm, blkNorm, mirrorHandle,
            );
          } else if (effectiveEdge === 1) {
            emitOrientedBox(
              _opaqueBuilder,
              lx, y, lz, lx + 1, y + 1, lz + thick,
              edgeTile, edgeTile, faceTile, faceTile, edgeTile, edgeTile,
              skyNorm, blkNorm, mirrorHandle,
            );
          } else if (effectiveEdge === 2) {
            emitOrientedBox(
              _opaqueBuilder,
              lx + 1 - thick, y, lz, lx + 1, y + 1, lz + 1,
              edgeTile, edgeTile, edgeTile, edgeTile, faceTile, faceTile,
              skyNorm, blkNorm, mirrorHandle,
            );
          } else {
            emitOrientedBox(
              _opaqueBuilder,
              lx, y, lz, lx + thick, y + 1, lz + 1,
              edgeTile, edgeTile, edgeTile, edgeTile, faceTile, faceTile,
              skyNorm, blkNorm, mirrorHandle,
            );
          }
        } else if (id === BlockId.Furnace || id === BlockId.FurnaceLit) {
          const facing = world.getBlockState(wx, y, wz) & 3; // 0=+Z, 1=-Z, 2=+X, 3=-X
          const surr = sampleSurroundingLight(lightGrid, wx, y, wz);
          skyNorm = surr.skyNorm;
          blkNorm = id === BlockId.FurnaceLit ? 0.92 : surr.blkNorm;
          const topT = ATLAS_TILES.FURNACE_TOP;
          const sideT = ATLAS_TILES.FURNACE_SIDE;
          const frontT = id === BlockId.FurnaceLit ? ATLAS_TILES.FURNACE_FRONT_LIT : ATLAS_TILES.FURNACE_FRONT;
          emitOrientedBox(
            _opaqueBuilder,
            lx, y, lz, lx + 1, y + 1, lz + 1,
            topT,
            topT,
            facing === 0 ? frontT : sideT,
            facing === 1 ? frontT : sideT,
            facing === 2 ? frontT : sideT,
            facing === 3 ? frontT : sideT,
            skyNorm,
            blkNorm,
            false,
          );
        } else if (id === BlockId.Chest) {
          const st = world.getBlockState(wx, y, wz);
          const facing = st & 3; // 0=+Z, 1=-Z, 2=+X, 3=-X
          const chestType = (st >> 2) & 3; // 0=single, 1=left (min-axis), 2=right (max-axis)
          const m = 0.0625;
          let x0 = lx + m;
          let x1 = lx + 1 - m;
          let z0 = lz + m;
          let z1 = lz + 1 - m;

          // Seamless Double Chest fusion across shared inner seam
          if (chestType === 1) {
            if (facing <= 1) x1 = lx + 1;
            else z1 = lz + 1;
          } else if (chestType === 2) {
            if (facing <= 1) x0 = lx;
            else z0 = lz;
          }

          // Static chest base box (y .. y + 0.625); top lid (0.625 .. 0.875) & latch are rendered by ChestLidPool so it hinges smoothly to 70 deg!
          const rimT = ATLAS_TILES.OAK_PLANKS;
          const sideT = ATLAS_TILES.CHEST_SIDE;
          const frontT = ATLAS_TILES.CHEST_FRONT;
          emitOrientedBox(
            _opaqueBuilder,
            x0, y, z0, x1, y + 0.625, z1,
            rimT,
            sideT,
            facing === 0 ? frontT : sideT,
            facing === 1 ? frontT : sideT,
            facing === 2 ? frontT : sideT,
            facing === 3 ? frontT : sideT,
            skyNorm,
            blkNorm,
            false,
          );
        } else if (id === BlockId.RedBed || id === BlockId.RedBedHead) {
          const f = world.getBlockState(wx, y, wz) & 3; // 0=-Z, 1=+Z, 2=-X, 3=+X (direction from foot to head)
          const isHead = id === BlockId.RedBedHead;
          const woodT = ATLAS_TILES.OAK_PLANKS;
          const topT = isHead ? ATLAS_TILES.BED_TOP_HEAD : ATLAS_TILES.BED_TOP_FOOT;
          const sideT = ATLAS_TILES.BED_SIDE;
          const woolWhite = ATLAS_TILES.WOOL;

          // 2 corner wooden legs at the outer end of this half
          const legW = 0.1875;
          const legH = 0.1875;
          const onNegZ = (f === 0 && isHead) || (f === 1 && !isHead);
          const onPosZ = (f === 1 && isHead) || (f === 0 && !isHead);
          const onNegX = (f === 2 && isHead) || (f === 3 && !isHead);
          const onPosX = (f === 3 && isHead) || (f === 2 && !isHead);

          if (onNegZ) {
            emitCustomBox(_opaqueBuilder, lx, y, lz, lx + legW, y + legH, lz + legW, woodT, woodT, woodT, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 1 - legW, y, lz, lx + 1, y + legH, lz + legW, woodT, woodT, woodT, skyNorm, blkNorm);
          } else if (onPosZ) {
            emitCustomBox(_opaqueBuilder, lx, y, lz + 1 - legW, lx + legW, y + legH, lz + 1, woodT, woodT, woodT, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 1 - legW, y, lz + 1 - legW, lx + 1, y + legH, lz + 1, woodT, woodT, woodT, skyNorm, blkNorm);
          } else if (onNegX) {
            emitCustomBox(_opaqueBuilder, lx, y, lz, lx + legW, y + legH, lz + legW, woodT, woodT, woodT, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx, y, lz + 1 - legW, lx + legW, y + legH, lz + 1, woodT, woodT, woodT, skyNorm, blkNorm);
          } else if (onPosX) {
            emitCustomBox(_opaqueBuilder, lx + 1 - legW, y, lz, lx + 1, y + legH, lz + legW, woodT, woodT, woodT, skyNorm, blkNorm);
            emitCustomBox(_opaqueBuilder, lx + 1 - legW, y, lz + 1 - legW, lx + 1, y + legH, lz + 1, woodT, woodT, woodT, skyNorm, blkNorm);
          }

          // Wooden base frame (0.1875 .. 0.3125)
          emitCustomBox(_opaqueBuilder, lx, y + legH, lz, lx + 1, y + 0.3125, lz + 1, woodT, woodT, woodT, skyNorm, blkNorm);
          // Classic red mattress / blanket body (0.3125 .. 0.5625)
          emitOrientedBox(
            _opaqueBuilder,
            lx, y + 0.3125, lz, lx + 1, y + 0.5625, lz + 1,
            topT, woodT, sideT, sideT, sideT, sideT,
            skyNorm, blkNorm, false,
          );

          // Plush raised white pillow on head end of RedBedHead
          if (isHead) {
            if (f === 0) {
              emitCustomBox(_opaqueBuilder, lx + 0.08, y + 0.5625, lz + 0.06, lx + 0.92, y + 0.635, lz + 0.52, woolWhite, woolWhite, woolWhite, skyNorm, blkNorm);
            } else if (f === 1) {
              emitCustomBox(_opaqueBuilder, lx + 0.08, y + 0.5625, lz + 0.48, lx + 0.92, y + 0.635, lz + 0.94, woolWhite, woolWhite, woolWhite, skyNorm, blkNorm);
            } else if (f === 2) {
              emitCustomBox(_opaqueBuilder, lx + 0.06, y + 0.5625, lz + 0.08, lx + 0.52, y + 0.635, lz + 0.92, woolWhite, woolWhite, woolWhite, skyNorm, blkNorm);
            } else {
              emitCustomBox(_opaqueBuilder, lx + 0.48, y + 0.5625, lz + 0.08, lx + 0.94, y + 0.635, lz + 0.92, woolWhite, woolWhite, woolWhite, skyNorm, blkNorm);
            }
          }
        } else if (
          id === BlockId.WhiteCarpet ||
          id === BlockId.RedCarpet ||
          id === BlockId.BlackCarpet ||
          id === BlockId.GreenCarpet
        ) {
          const tile = _blkTileTop[id];
          emitCustomBox(_opaqueBuilder, lx, y, lz, lx + 1, y + 0.0625, lz + 1, tile, tile, tile, skyNorm, blkNorm);
        } else if (id === BlockId.Farmland) {
          const hydrated = world.getBlockState(wx, y, wz) >= 1;
          const topT = hydrated ? ATLAS_TILES.FARMLAND_WET : ATLAS_TILES.FARMLAND_DRY;
          const sideT = ATLAS_TILES.DIRT;
          emitOrientedBox(
            _opaqueBuilder,
            lx, y, lz, lx + 1, y + 0.9375, lz + 1,
            topT, sideT, sideT, sideT, sideT, sideT,
            skyNorm, blkNorm, false,
          );
        } else if (id === BlockId.WheatCrop) {
          const stage = Math.max(0, Math.min(3, world.getBlockState(wx, y, wz)));
          const wheatTiles = [
            ATLAS_TILES.WHEAT_0,
            ATLAS_TILES.WHEAT_1,
            ATLAS_TILES.WHEAT_2,
            ATLAS_TILES.WHEAT_3,
          ];
          const heights = [0.42, 0.64, 0.84, 1.0];
          emitCrossedQuads(
            _cutoutBuilder,
            lx,
            y - 0.06,
            lz,
            0.1,
            wheatTiles[stage],
            skyNorm,
            blkNorm,
            heights[stage],
          );
        } else if (id === BlockId.NetherPortal) {
          const axisZ = world.getBlockState(wx, y, wz) === 1;
          const tile = ATLAS_TILES.NETHER_PORTAL;
          if (axisZ) {
            emitCustomBox(
              _translucentBuilder,
              lx + 0.375, y, lz,
              lx + 0.625, y + 1, lz + 1,
              tile, tile, tile, 1.0, 1.0,
            );
          } else {
            emitCustomBox(
              _translucentBuilder,
              lx, y, lz + 0.375,
              lx + 1, y + 1, lz + 0.625,
              tile, tile, tile, 1.0, 1.0,
            );
          }
        } else if (id === BlockId.EndPortal) {
          const tile = ATLAS_TILES.END_PORTAL;
          emitCustomBox(
            _translucentBuilder,
            lx, y + 0.12, lz,
            lx + 1, y + 0.76, lz + 1,
            tile, tile, tile, 1.0, 1.0,
          );
        } else if (id === BlockId.EndPortalFrame) {
          const hasEye = world.getBlockState(wx, y, wz) >= 1;
          const topT = ATLAS_TILES.END_PORTAL_FRAME_TOP;
          const sideT = ATLAS_TILES.END_PORTAL_FRAME_SIDE;
          const botT = ATLAS_TILES.END_STONE;
          emitOrientedBox(
            _opaqueBuilder,
            lx, y, lz, lx + 1, y + 0.8125, lz + 1,
            topT, botT, sideT, sideT, sideT, sideT,
            skyNorm, blkNorm, false,
          );
          if (hasEye) {
            // Glowing emerald-teal Eye of Ender socketed on top of the frame
            emitCustomBox(
              _opaqueBuilder,
              lx + 0.25, y + 0.8125, lz + 0.25,
              lx + 0.75, y + 1.0, lz + 0.75,
              ATLAS_TILES.END_PORTAL_FRAME_TOP,
              ATLAS_TILES.GREEN_WOOL,
              ATLAS_TILES.GREEN_WOOL,
              1.0,
              0.92,
            );
          }
        } else if (id === BlockId.EnchantingTable) {
          const topT = ATLAS_TILES.ENCHANTING_TOP;
          const sideT = ATLAS_TILES.ENCHANTING_SIDE;
          const botT = ATLAS_TILES.OBSIDIAN;
          emitOrientedBox(
            _opaqueBuilder,
            lx, y, lz, lx + 1, y + 0.75, lz + 1,
            topT, botT, sideT, sideT, sideT, sideT,
            skyNorm, Math.max(blkNorm, 0.55), false,
          );
          // Floating miniature enchanted spellbook hovering above the altar
          emitCustomBox(
            _opaqueBuilder,
            lx + 0.28, y + 0.86, lz + 0.34,
            lx + 0.72, y + 0.94, lz + 0.66,
            ATLAS_TILES.WOOL,
            ATLAS_TILES.RED_WOOL,
            ATLAS_TILES.RED_WOOL,
            1.0,
            0.85,
          );
        } else if (id === BlockId.DragonEgg) {
          const t = ATLAS_TILES.DRAGON_EGG;
          emitCustomBox(_opaqueBuilder, lx + 0.18, y, lz + 0.18, lx + 0.82, y + 0.25, lz + 0.82, t, t, t, skyNorm, Math.max(blkNorm, 0.5));
          emitCustomBox(_opaqueBuilder, lx + 0.12, y + 0.25, lz + 0.12, lx + 0.88, y + 0.58, lz + 0.88, t, t, t, skyNorm, Math.max(blkNorm, 0.55));
          emitCustomBox(_opaqueBuilder, lx + 0.22, y + 0.58, lz + 0.22, lx + 0.78, y + 0.82, lz + 0.78, t, t, t, skyNorm, Math.max(blkNorm, 0.6));
          emitCustomBox(_opaqueBuilder, lx + 0.34, y + 0.82, lz + 0.34, lx + 0.66, y + 1.0, lz + 0.66, t, t, t, skyNorm, Math.max(blkNorm, 0.7));
        } else if (id === BlockId.Fire) {
          // Full-bright crossed flame sheets + slightly inset outer flame curtains for vivid 360-degree fire
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.04, ATLAS_TILES.FIRE, 1.0, 1.0, 0.96);
          emitCrossedQuads(_cutoutBuilder, lx, y, lz, 0.24, ATLAS_TILES.FIRE, 1.0, 1.0, 0.78);
        }
      }
    }
  }
}

export interface VoxelLightUniforms {
  uSkyBrightness: { value: number };
}

/**
 * Patches MeshStandardMaterial so greedy-merged quads wrap local UVs inside each 16x16 atlas tile,
 * occlude sky light inside enclosed rooms/caves, and glow warmly from nearby torches/glowstone/lava.
 */
export function applyAtlasTilingShader(
  mat: THREE.MeshStandardMaterial,
  lightUniforms: VoxelLightUniforms,
): void {
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uSkyBrightness = lightUniforms.uSkyBrightness;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
attribute vec4 aTileRect;
attribute vec2 aLight;
varying vec4 vTileRect;
varying vec2 vLocalTileUv;
varying vec2 vVoxelLight;`,
      )
      .replace(
        '#include <uv_vertex>',
        `#include <uv_vertex>
vTileRect = aTileRect;
vLocalTileUv = uv;
vVoxelLight = aLight;`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSkyBrightness;
varying vec4 vTileRect;
varying vec2 vLocalTileUv;
varying vec2 vVoxelLight;`,
      )
      .replace(
        '#include <map_fragment>',
        `#ifdef USE_MAP
  vec2 tiledFrac = fract(vLocalTileUv);
  vec2 pad = vec2(0.0014, 0.0014);
  vec2 atlasUv = vTileRect.xy + pad + tiledFrac * (vTileRect.zw - pad * 2.0);
  vec4 sampledDiffuseColor = texture2D( map, atlasUv );
  diffuseColor *= sampledDiffuseColor;
#endif`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
vec3 voxelBaseAlbedo = diffuseColor.rgb;
float voxelSky = clamp(vVoxelLight.x * uSkyBrightness, 0.0, 1.0);
float voxelSkyCurve = voxelSky * voxelSky;
diffuseColor.rgb *= mix(0.008, 1.0, voxelSkyCurve);`,
      )
      .replace(
        '#include <emissivemap_fragment>',
        `#include <emissivemap_fragment>
float voxelBlk = clamp(vVoxelLight.y, 0.0, 1.0);
float warmTorch = mix(voxelBlk, voxelBlk * voxelBlk, 0.42);
totalEmissiveRadiance += voxelBaseAlbedo * vec3(1.12, 0.78, 0.38) * warmTorch * 1.25;`,
      );
  };
  mat.customProgramCacheKey = () => 'voxelcraft-greedy-atlas-light-v3';
}
