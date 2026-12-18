import { ChunkMeshResult } from './mesher';
import { packChunkKey, unpackChunkX, unpackChunkZ } from './world';

export interface ReadyChunkUpload {
  key: number;
  cx: number;
  cz: number;
  result: ChunkMeshResult;
}

/**
 * Time-sliced, zero-GC chunk streaming scheduler.
 * - Enqueues missing chunks in spiral distance order only when player crosses a chunk boundary.
 * - Limits background generation/meshing to a strict millisecond budget (default 4ms/frame).
 * - Staggers GPU uploads to strictly 1 chunk mesh committed per frame for silky 1% low frame times.
 * - Prioritizes player block edits so breaking/placing feels instantaneous.
 */
export class ChunkWorkQueue {
  readonly genQueue: number[] = [];
  private readonly genSet = new Set<number>();

  readonly priorityDirtyQueue: number[] = [];
  private readonly prioritySet = new Set<number>();

  readonly readyUploads: ReadyChunkUpload[] = [];
  private readonly readySet = new Set<number>();

  private lastCenterCx = Number.NaN;
  private lastCenterCz = Number.NaN;
  private lastRadius = -1;

  reset(): void {
    this.genQueue.length = 0;
    this.genSet.clear();
    this.priorityDirtyQueue.length = 0;
    this.prioritySet.clear();
    for (const item of this.readyUploads) {
      item.result.opaque?.dispose();
      item.result.translucent?.dispose();
    }
    this.readyUploads.length = 0;
    this.readySet.clear();
    this.lastCenterCx = Number.NaN;
    this.lastCenterCz = Number.NaN;
    this.lastRadius = -1;
  }

  /** Rebuilds spiral generation queue ONLY when player moves to a new chunk or renderDistance changes */
  updateFocus(
    centerCx: number,
    centerCz: number,
    radius: number,
    hasChunkFn: (cx: number, cz: number) => boolean,
  ): void {
    if (centerCx === this.lastCenterCx && centerCz === this.lastCenterCz && radius === this.lastRadius) {
      return;
    }
    this.lastCenterCx = centerCx;
    this.lastCenterCz = centerCz;
    this.lastRadius = radius;

    this.genQueue.length = 0;
    this.genSet.clear();

    // Expand ring-by-ring (Chebyshev rings 0..radius) so closest chunks always generate first
    for (let ring = 0; ring <= radius; ring++) {
      for (let dz = -ring; dz <= ring; dz++) {
        for (let dx = -ring; dx <= ring; dx++) {
          if (Math.max(Math.abs(dx), Math.abs(dz)) !== ring) continue;
          const cx = centerCx + dx;
          const cz = centerCz + dz;
          if (!hasChunkFn(cx, cz)) {
            const key = packChunkKey(cx, cz);
            if (!this.genSet.has(key)) {
              this.genSet.add(key);
              this.genQueue.push(key);
            }
          }
        }
      }
    }
  }

  enqueuePriorityDirty(cx: number, cz: number): void {
    const key = packChunkKey(cx, cz);
    if (!this.prioritySet.has(key)) {
      this.prioritySet.add(key);
      this.priorityDirtyQueue.push(key);
    }
  }

  popPriorityDirty(): number | undefined {
    const key = this.priorityDirtyQueue.shift();
    if (key !== undefined) {
      this.prioritySet.delete(key);
    }
    return key;
  }

  popNextGeneration(): number | undefined {
    const key = this.genQueue.shift();
    if (key !== undefined) {
      this.genSet.delete(key);
    }
    return key;
  }

  pushReadyUpload(item: ReadyChunkUpload): void {
    // Replace any pending upload for the same chunk and dispose its superseded geometry cleanly
    if (this.readySet.has(item.key)) {
      for (let i = 0; i < this.readyUploads.length; i++) {
        if (this.readyUploads[i].key === item.key) {
          this.readyUploads[i].result.opaque?.dispose();
          this.readyUploads[i].result.translucent?.dispose();
          this.readyUploads[i] = item;
          return;
        }
      }
    }
    this.readySet.add(item.key);
    this.readyUploads.push(item);
  }

  shiftReadyUpload(): ReadyChunkUpload | undefined {
    const item = this.readyUploads.shift();
    if (item) {
      this.readySet.delete(item.key);
    }
    return item;
  }

  /** Zero-allocation linear scan to pick the nearest dirty chunk key from a Set<number> */
  pickNearestDirtyKey(dirtyChunks: Set<number>, centerCx: number, centerCz: number): number | null {
    let bestKey = -1;
    let bestDistSq = Infinity;
    for (const key of dirtyChunks) {
      const dx = unpackChunkX(key) - centerCx;
      const dz = unpackChunkZ(key) - centerCz;
      const d2 = dx * dx + dz * dz;
      if (d2 < bestDistSq) {
        bestDistSq = d2;
        bestKey = key;
        if (d2 === 0) break;
      }
    }
    return bestKey === -1 ? null : bestKey;
  }

  /** Drops any queued uploads that are now outside render distance, disposing their geometries */
  pruneOutOfRange(centerCx: number, centerCz: number, maxRange: number): void {
    for (let i = this.readyUploads.length - 1; i >= 0; i--) {
      const item = this.readyUploads[i];
      if (Math.abs(item.cx - centerCx) > maxRange || Math.abs(item.cz - centerCz) > maxRange) {
        item.result.opaque?.dispose();
        item.result.translucent?.dispose();
        this.readySet.delete(item.key);
        this.readyUploads.splice(i, 1);
      }
    }
  }

  get pendingCount(): number {
    return this.genQueue.length + this.priorityDirtyQueue.length + this.readyUploads.length;
  }
}
