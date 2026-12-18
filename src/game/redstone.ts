import { BlockId } from './blocks';
import { blockKey, CHUNK_HEIGHT, VoxelWorld } from './world';

export const MAX_REDSTONE_POWER = 15;

export interface RedstoneUpdateResult {
  /** Block positions (key -> power 0..15) for dust and sources */
  powerMap: Map<string, number>;
  /** TNT coordinates newly ignited by redstone power */
  ignitedTnts: Array<[number, number, number]>;
  /** True if any lamp or actuator toggled ON */
  activatedAnyActuator: boolean;
}

const CARDINAL_6: ReadonlyArray<[number, number, number]> = [
  [1, 0, 0],
  [-1, 0, 0],
  [0, 1, 0],
  [0, -1, 0],
  [0, 0, 1],
  [0, 0, -1],
];

const HORIZ_4: ReadonlyArray<[number, number]> = [
  [1, 0],
  [-1, 0],
  [0, 1],
  [0, -1],
];

function parseBlockKey(k: string): [number, number, number] {
  const c1 = k.indexOf(',');
  const c2 = k.indexOf(',', c1 + 1);
  return [Number(k.slice(0, c1)), Number(k.slice(c1 + 1, c2)), Number(k.slice(c2 + 1))];
}

/**
 * Pure, unit-testable Minecraft-style Redstone BFS signal solver.
 * Propagates power up to 15 blocks from active Levers and Pressure Plates
 * through Redstone Dust (including 1-block step-up/step-down slopes),
 * toggles Redstone Lamps ON/OFF, and collects powered TNT blocks to ignite.
 */
export function recomputeRedstoneNetwork(
  world: VoxelWorld,
  leverStates: Map<string, boolean>,
  plateStates: Map<string, boolean>,
  trackedDustAndActuators: Iterable<string>,
  outPowerMap?: Map<string, number>,
): RedstoneUpdateResult {
  const powerMap = outPowerMap ?? new Map<string, number>();
  powerMap.clear();

  const queueX: number[] = [];
  const queueY: number[] = [];
  const queueZ: number[] = [];
  const queueP: number[] = [];

  const enqueue = (x: number, y: number, z: number, power: number) => {
    if (power <= 0 || y <= 0 || y >= CHUNK_HEIGHT) return;
    const key = blockKey(x, y, z);
    const prev = powerMap.get(key) ?? 0;
    if (power <= prev) return;
    powerMap.set(key, power);
    queueX.push(x);
    queueY.push(y);
    queueZ.push(z);
    queueP.push(power);
  };

  // Seed BFS from all active Levers
  for (const [k, on] of leverStates) {
    if (!on) continue;
    const [x, y, z] = parseBlockKey(k);
    if (world.getBlockInt(x, y, z) === BlockId.Lever) {
      enqueue(x, y, z, MAX_REDSTONE_POWER);
    }
  }

  // Seed BFS from all depressed Pressure Plates
  for (const [k, on] of plateStates) {
    if (!on) continue;
    const [x, y, z] = parseBlockKey(k);
    if (world.getBlockInt(x, y, z) === BlockId.PressurePlate) {
      enqueue(x, y, z, MAX_REDSTONE_POWER);
    }
  }

  // BFS propagation through Redstone Dust (up to 15 blocks)
  let head = 0;
  while (head < queueX.length) {
    const cx = queueX[head];
    const cy = queueY[head];
    const cz = queueZ[head];
    const power = queueP[head];
    head++;

    if (power <= 1) continue;
    const nextPower = power - 1;

    // 4 horizontal neighbors (same level, 1-up step, 1-down step)
    for (let i = 0; i < 4; i++) {
      const dx = HORIZ_4[i][0];
      const dz = HORIZ_4[i][1];
      const nx = cx + dx;
      const nz = cz + dz;

      // Same Y level dust
      if (world.getBlockInt(nx, cy, nz) === BlockId.RedstoneDust) {
        enqueue(nx, cy, nz, nextPower);
      }
      // Step up 1 block onto ledge
      if (cy + 1 < CHUNK_HEIGHT && world.getBlockInt(nx, cy + 1, nz) === BlockId.RedstoneDust) {
        enqueue(nx, cy + 1, nz, nextPower);
      }
      // Step down 1 block off ledge
      if (cy - 1 > 0 && world.getBlockInt(nx, cy - 1, nz) === BlockId.RedstoneDust) {
        enqueue(nx, cy - 1, nz, nextPower);
      }
    }

    // Direct vertical neighbor (e.g., lever or dust directly above/below dust)
    if (cy + 1 < CHUNK_HEIGHT && world.getBlockInt(cx, cy + 1, cz) === BlockId.RedstoneDust) {
      enqueue(cx, cy + 1, cz, nextPower);
    }
    if (cy - 1 > 0 && world.getBlockInt(cx, cy - 1, cz) === BlockId.RedstoneDust) {
      enqueue(cx, cy - 1, cz, nextPower);
    }
  }

  // Determine which actuator blocks (RedstoneLamp, RedstoneLampLit, TNT) are receiving power
  const poweredActuatorKeys = new Set<string>();
  const candidateActuatorKeys = new Set<string>();

  for (const k of trackedDustAndActuators) {
    candidateActuatorKeys.add(k);
  }

  // Every powered source/dust powers its 6 cardinal neighbors (and the block underneath + its neighbors)
  for (const [k, p] of powerMap) {
    if (p <= 0) continue;
    const [x, y, z] = parseBlockKey(k);
    for (let i = 0; i < 6; i++) {
      const ax = x + CARDINAL_6[i][0];
      const ay = y + CARDINAL_6[i][1];
      const az = z + CARDINAL_6[i][2];
      const id = world.getBlockInt(ax, ay, az);
      if (id === BlockId.RedstoneLamp || id === BlockId.RedstoneLampLit || id === BlockId.TNT) {
        const ak = blockKey(ax, ay, az);
        poweredActuatorKeys.add(ak);
        candidateActuatorKeys.add(ak);
      }
    }

    // Strong power through the solid block directly beneath a lever or pressure plate
    const selfId = world.getBlockInt(x, y, z);
    if (selfId === BlockId.Lever || selfId === BlockId.PressurePlate) {
      const bx = x;
      const by = y - 1;
      const bz = z;
      if (by > 0 && world.isSolidInt(bx, by, bz)) {
        for (let i = 0; i < 6; i++) {
          const ax = bx + CARDINAL_6[i][0];
          const ay = by + CARDINAL_6[i][1];
          const az = bz + CARDINAL_6[i][2];
          const id = world.getBlockInt(ax, ay, az);
          if (id === BlockId.RedstoneLamp || id === BlockId.RedstoneLampLit || id === BlockId.TNT) {
            const ak = blockKey(ax, ay, az);
            poweredActuatorKeys.add(ak);
            candidateActuatorKeys.add(ak);
          }
        }
      }
    }
  }

  const ignitedTnts: Array<[number, number, number]> = [];
  let activatedAnyActuator = false;

  for (const ak of candidateActuatorKeys) {
    const [ax, ay, az] = parseBlockKey(ak);
    const id = world.getBlockInt(ax, ay, az);
    const isPowered = poweredActuatorKeys.has(ak);

    if (id === BlockId.RedstoneLamp && isPowered) {
      world.setBlock(ax, ay, az, BlockId.RedstoneLampLit, true);
      activatedAnyActuator = true;
    } else if (id === BlockId.RedstoneLampLit && !isPowered) {
      world.setBlock(ax, ay, az, BlockId.RedstoneLamp, true);
    } else if (id === BlockId.TNT && isPowered) {
      ignitedTnts.push([ax, ay, az]);
      activatedAnyActuator = true;
    }
  }

  return { powerMap, ignitedTnts, activatedAnyActuator };
}
