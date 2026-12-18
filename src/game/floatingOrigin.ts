/**
 * Floating-origin coordinate helpers & double-precision look math.
 * Keeps all GPU / Three.js Float32 render coordinates tightly bounded around (0, 0, 0)
 * regardless of how far the player travels from world spawn (even at +/-10,000,000 blocks).
 */

export const FLOATING_ORIGIN_STEP = 256; // 16 chunks (exact multiple of CHUNK_SIZE)

/**
 * Computes a chunk-aligned floating render origin.
 * Only shifts when the focus coordinate drifts more than FLOATING_ORIGIN_STEP blocks
 * from the active origin, guaranteeing |worldCoord - origin| <= FLOATING_ORIGIN_STEP.
 */
export function computeFloatingOrigin(worldCoord: number, currentOrigin: number): number {
  if (!Number.isFinite(worldCoord)) return currentOrigin;
  if (Math.abs(worldCoord - currentOrigin) <= FLOATING_ORIGIN_STEP) {
    return currentOrigin;
  }
  const snapped = Math.round(worldCoord / FLOATING_ORIGIN_STEP) * FLOATING_ORIGIN_STEP;
  return snapped === 0 ? 0 : snapped; // avoid -0
}

/**
 * Converts a 64-bit IEEE-754 world coordinate into a small local coordinate safe for WebGL Float32.
 */
export function worldToLocalCoord(worldCoord: number, origin: number): number {
  return worldCoord - origin;
}

/**
 * Exact double-precision camera forward vector for YXZ Euler (pitch, yaw, roll).
 * Matches Three.js Camera local -Z direction without depending on Float32 matrixWorld.
 */
export function computeLookDirection(
  yaw: number,
  pitch: number,
  out: { x: number; y: number; z: number },
): void {
  const cosPitch = Math.cos(pitch);
  out.x = -Math.sin(yaw) * cosPitch;
  out.y = Math.sin(pitch);
  out.z = -Math.cos(yaw) * cosPitch;
}
