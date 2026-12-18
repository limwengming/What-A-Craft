export interface MobileProbeLike {
  userAgent?: string;
  maxTouchPoints?: number;
  hasOntouchstart?: boolean;
  coarsePointer?: boolean;
  search?: string;
}

export interface DpadVector {
  x: number;
  z: number;
}

const MOBILE_UA_REGEX =
  /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet|Silk|Kindle/i;

/**
 * Pure mobile/tablet & touch capability detector.
 * Supports `?touch=1` query override for deterministic browser testing,
 * and `?touch=0` to force desktop mode.
 */
export function detectMobileTouchDevice(probe?: MobileProbeLike): boolean {
  let ua = '';
  let maxTouchPoints = 0;
  let hasOntouchstart = false;
  let coarsePointer = false;
  let search = '';

  if (probe) {
    ua = probe.userAgent ?? '';
    maxTouchPoints = probe.maxTouchPoints ?? 0;
    hasOntouchstart = Boolean(probe.hasOntouchstart);
    coarsePointer = Boolean(probe.coarsePointer);
    search = probe.search ?? '';
  } else if (typeof window !== 'undefined') {
    ua = typeof navigator !== 'undefined' ? navigator.userAgent ?? '' : '';
    maxTouchPoints = typeof navigator !== 'undefined' ? navigator.maxTouchPoints ?? 0 : 0;
    hasOntouchstart = 'ontouchstart' in window;
    coarsePointer =
      typeof window.matchMedia === 'function' && window.matchMedia('(pointer: coarse)').matches;
    search = window.location?.search ?? '';
  }

  if (search) {
    const params = new URLSearchParams(search);
    const override = params.get('touch');
    if (override === '1' || override === 'true') return true;
    if (override === '0' || override === 'false') return false;
  }

  if (MOBILE_UA_REGEX.test(ua)) return true;
  if (coarsePointer && (hasOntouchstart || maxTouchPoints > 0)) return true;
  if (hasOntouchstart && maxTouchPoints > 0) return true;
  return false;
}

/**
 * Returns true when viewport dimensions are held vertically (portrait).
 */
export function isPortraitOrientation(width: number, height: number): boolean {
  return height > width;
}

/**
 * Converts a local D-pad / virtual joystick offset into normalized movement axes.
 * +z = forward (up on screen -> negative dy), +x = right (positive dx).
 */
export function computeDpadInput(
  dx: number,
  dy: number,
  radius: number,
  deadzone = 0.18,
): DpadVector {
  if (radius <= 0) return { x: 0, z: 0 };
  const nx = dx / radius;
  const ny = dy / radius;
  const mag = Math.hypot(nx, ny);
  if (mag < deadzone) return { x: 0, z: 0 };

  const clampedMag = Math.min(1, mag);
  const scale = clampedMag / mag;
  return {
    x: nx * scale,
    z: -ny * scale,
  };
}

/**
 * Computes responsive Minecraft-style GUI auto-scale factor based on viewport dimensions
 * (~854x480 baseline). Clamps compact screens cleanly without obscuring center gameplay.
 */
export function computeGuiScale(width: number, height: number, isTouch = false): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 1;
  }
  const raw = Math.min(width / 854, height / 480);
  const minScale = isTouch ? 0.56 : 0.72;
  const maxScale = 1.0;
  return Math.round(Math.max(minScale, Math.min(maxScale, raw)) * 100) / 100;
}

/**
 * Fires subtle tactile vibration feedback on supported mobile browsers.
 */
export function triggerHaptic(durationMs = 14): void {
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore restricted haptic contexts
  }
}
