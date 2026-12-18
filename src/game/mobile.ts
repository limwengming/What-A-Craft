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

export type TouchHudElementId =
  | 'dpad'
  | 'jump'
  | 'sneak'
  | 'use'
  | 'inventory'
  | 'pause'
  | 'chat';

export interface TouchHudNormPos {
  x: number;
  y: number;
}

export type TouchHudLayout = Record<TouchHudElementId, TouchHudNormPos>;

export interface SafeAreaInsets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export type RenderResolution = 'performance' | 'balanced' | 'native';

export const TOUCH_HUD_ELEMENT_IDS: readonly TouchHudElementId[] = [
  'dpad',
  'jump',
  'sneak',
  'use',
  'inventory',
  'chat',
  'pause',
];

export const TOUCH_HUD_BASE_DIMS: Record<TouchHudElementId, { width: number; height: number; label: string }> = {
  dpad: { width: 132, height: 132, label: 'D-Pad' },
  jump: { width: 64, height: 64, label: 'Jump' },
  sneak: { width: 52, height: 52, label: 'Sneak' },
  use: { width: 48, height: 48, label: 'Use' },
  inventory: { width: 96, height: 32, label: 'Inventory (E)' },
  chat: { width: 70, height: 32, label: 'Chat' },
  pause: { width: 78, height: 32, label: 'Pause' },
};

export const DEFAULT_TOUCH_HUD_LAYOUT: TouchHudLayout = {
  dpad: { x: 0.09, y: 0.83 },
  sneak: { x: 0.21, y: 0.88 },
  use: { x: 0.8, y: 0.88 },
  jump: { x: 0.92, y: 0.83 },
  inventory: { x: 0.37, y: 0.06 },
  chat: { x: 0.5, y: 0.06 },
  pause: { x: 0.63, y: 0.06 },
};

export function cloneDefaultTouchHudLayout(): TouchHudLayout {
  return {
    dpad: { ...DEFAULT_TOUCH_HUD_LAYOUT.dpad },
    jump: { ...DEFAULT_TOUCH_HUD_LAYOUT.jump },
    sneak: { ...DEFAULT_TOUCH_HUD_LAYOUT.sneak },
    use: { ...DEFAULT_TOUCH_HUD_LAYOUT.use },
    inventory: { ...DEFAULT_TOUCH_HUD_LAYOUT.inventory },
    chat: { ...DEFAULT_TOUCH_HUD_LAYOUT.chat },
    pause: { ...DEFAULT_TOUCH_HUD_LAYOUT.pause },
  };
}

export function cloneTouchHudLayout(layout: TouchHudLayout): TouchHudLayout {
  return {
    dpad: { ...layout.dpad },
    jump: { ...layout.jump },
    sneak: { ...layout.sneak },
    use: { ...layout.use },
    inventory: { ...layout.inventory },
    chat: { ...layout.chat },
    pause: { ...layout.pause },
  };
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
 * Zero-allocation D-Pad / joystick vector solver writing directly into `out`.
 * +z = forward (up on screen -> negative dy), +x = right (positive dx).
 */
export function computeDpadInputInto(
  dx: number,
  dy: number,
  radius: number,
  deadzone: number,
  out: DpadVector,
): DpadVector {
  if (radius <= 0) {
    out.x = 0;
    out.z = 0;
    return out;
  }
  const nx = dx / radius;
  const ny = dy / radius;
  const mag = Math.hypot(nx, ny);
  if (mag < deadzone) {
    out.x = 0;
    out.z = 0;
    return out;
  }

  const clampedMag = mag > 1 ? 1 : mag;
  const scale = clampedMag / mag;
  out.x = nx * scale;
  out.z = -ny * scale;
  return out;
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
  return computeDpadInputInto(dx, dy, radius, deadzone, { x: 0, z: 0 });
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
 * Reads safe-area insets from CSS root variables (`--sat/--sar/--sab/--sal`) with comfy edge padding.
 */
export function readSafeAreaInsets(minEdgePad = 6): SafeAreaInsets {
  if (typeof document === 'undefined' || typeof getComputedStyle !== 'function') {
    return { top: minEdgePad, right: minEdgePad, bottom: minEdgePad, left: minEdgePad };
  }
  const cs = getComputedStyle(document.documentElement);
  const parsePx = (prop: string) => {
    const n = parseFloat(cs.getPropertyValue(prop));
    return Number.isFinite(n) && n > 0 ? n : 0;
  };
  return {
    top: Math.max(minEdgePad, parsePx('--sat')),
    right: Math.max(minEdgePad, parsePx('--sar')),
    bottom: Math.max(minEdgePad, parsePx('--sab')),
    left: Math.max(minEdgePad, parsePx('--sal')),
  };
}

/**
 * Clamps a HUD element center pixel coordinate inside safe-area viewport bounds.
 */
export function clampTouchHudCenter(
  cx: number,
  cy: number,
  scaledW: number,
  scaledH: number,
  vw: number,
  vh: number,
  insets: SafeAreaInsets = { top: 6, right: 6, bottom: 6, left: 6 },
): { cx: number; cy: number; normX: number; normY: number } {
  const safeW = Math.max(1, vw);
  const safeH = Math.max(1, vh);
  const halfW = scaledW * 0.5;
  const halfH = scaledH * 0.5;
  const minX = insets.left + halfW;
  const maxX = Math.max(minX, safeW - insets.right - halfW);
  const minY = insets.top + halfH;
  const maxY = Math.max(minY, safeH - insets.bottom - halfH);

  const clampedCx = Math.max(minX, Math.min(maxX, cx));
  const clampedCy = Math.max(minY, Math.min(maxY, cy));
  return {
    cx: clampedCx,
    cy: clampedCy,
    normX: Math.round((clampedCx / safeW) * 10000) / 10000,
    normY: Math.round((clampedCy / safeH) * 10000) / 10000,
  };
}

/**
 * Resolves a normalized touch HUD anchor into exact clamped pixel coordinates.
 */
export function resolveTouchHudElementRect(
  normPos: TouchHudNormPos,
  baseW: number,
  baseH: number,
  scale: number,
  vw: number,
  vh: number,
  insets: SafeAreaInsets = { top: 6, right: 6, bottom: 6, left: 6 },
): {
  cx: number;
  cy: number;
  left: number;
  top: number;
  scaledW: number;
  scaledH: number;
  normX: number;
  normY: number;
} {
  const scaledW = baseW * scale;
  const scaledH = baseH * scale;
  const rawCx = normPos.x * Math.max(1, vw);
  const rawCy = normPos.y * Math.max(1, vh);
  const clamped = clampTouchHudCenter(rawCx, rawCy, scaledW, scaledH, vw, vh, insets);
  return {
    cx: clamped.cx,
    cy: clamped.cy,
    left: clamped.cx - baseW * 0.5,
    top: clamped.cy - baseH * 0.5,
    scaledW,
    scaledH,
    normX: clamped.normX,
    normY: clamped.normY,
  };
}

/**
 * Adaptive WebGL pixel ratio scaling:
 * Caps mobile GPUs at 1.5x to prevent 3x Retina GPU throttling, and applies user preset.
 */
export function computeTargetPixelRatio(
  devicePixelRatio: number,
  isMobile: boolean,
  isSoftwareGl: boolean,
  renderResolution: RenderResolution = 'native',
): number {
  if (renderResolution === 'performance') return 0.75;
  if (renderResolution === 'balanced') return 1.0;
  if (isSoftwareGl) return 1.0;
  const dpr = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  return Math.min(dpr, isMobile ? 1.5 : 2.0);
}

/**
 * Fires subtle tactile vibration feedback on supported mobile browsers.
 */
export function triggerHaptic(durationMs = 14, enabled = true): void {
  if (!enabled) return;
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(durationMs);
    }
  } catch {
    // Ignore restricted haptic contexts
  }
}
