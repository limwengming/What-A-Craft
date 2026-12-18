export type SprintKeyOption = 'ctrl' | 'r';

export interface MinimalKeyEvent {
  code: string;
  key: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
}

interface NavigatorWithKeyboardLock extends Navigator {
  keyboard?: {
    lock?: (keyCodes?: string[]) => Promise<void>;
    unlock?: () => void;
  };
}

export const LOCKED_GAME_KEYS = ['KeyW', 'ControlLeft', 'ControlRight', 'Escape', 'Tab'];

/** Strict vertical look clamp (-88° to +88°) preventing gimbal snap or vertical flip */
export const MAX_PITCH_ANGLE = Math.PI / 2.05;
/** Single-frame mouse movementY spikes larger than 100px are pointer-lock driver glitches and discarded */
export const MAX_MOUSE_DELTA_Y = 100;
/** Single-frame mouse movementX spikes larger than 240px are discarded */
export const MAX_MOUSE_DELTA_X = 240;

export interface LookAngles {
  yaw: number;
  pitch: number;
}

/**
 * Zero-GC mouse look integrator: filters extreme pointer-lock spike outliers
 * and clamps vertical pitch strictly inside [-MAX_PITCH_ANGLE, +MAX_PITCH_ANGLE].
 */
export function applyClampedMouseLook(
  currentYaw: number,
  currentPitch: number,
  deltaX: number,
  deltaY: number,
  sensitivity: number,
  out: LookAngles,
): LookAngles {
  let nextYaw = currentYaw;
  let nextPitch = currentPitch;

  if (Number.isFinite(deltaX) && Math.abs(deltaX) <= MAX_MOUSE_DELTA_X) {
    nextYaw = currentYaw - deltaX * sensitivity;
  }

  if (Number.isFinite(deltaY) && Math.abs(deltaY) <= MAX_MOUSE_DELTA_Y) {
    const rawPitch = currentPitch - deltaY * sensitivity;
    if (rawPitch > MAX_PITCH_ANGLE) nextPitch = MAX_PITCH_ANGLE;
    else if (rawPitch < -MAX_PITCH_ANGLE) nextPitch = -MAX_PITCH_ANGLE;
    else nextPitch = rawPitch;
  }

  out.yaw = nextYaw;
  out.pitch = nextPitch;
  return out;
}

/**
 * Determines whether a keydown event should have `e.preventDefault()` called
 * to protect players from accidental browser shortcuts while playing.
 */
export function shouldSuppressBrowserKey(
  e: MinimalKeyEvent,
  isGameActive: boolean,
  isInputFocused: boolean,
): boolean {
  if (isInputFocused || !isGameActive) return false;

  const code = e.code;
  const mod = e.ctrlKey || e.metaKey;

  // Always suppress destructive / disruptive Ctrl/Cmd shortcuts while playing
  if (mod) {
    if (
      code === 'KeyW' || // Close tab (Ctrl+W while sprinting forward!)
      code === 'KeyR' || // Reload page
      code === 'KeyS' || // Save page
      code === 'KeyP' || // Print dialog
      code === 'KeyA' || // Select all
      code === 'KeyD' || // Bookmark page
      code === 'KeyF' || // Browser find bar
      code === 'KeyG' || // Find next
      code === 'KeyT'    // New tab while toggling time
    ) {
      return true;
    }
  }

  // Always suppress F3 (Find), F5 (Reload), F11 (native fullscreen handled by game), Tab (focus jump),
  // Space and Arrow keys (page scrolling)
  if (
    code === 'F3' ||
    code === 'F5' ||
    code === 'F11' ||
    code === 'Tab' ||
    code === 'Space' ||
    code === 'ArrowUp' ||
    code === 'ArrowDown' ||
    code === 'ArrowLeft' ||
    code === 'ArrowRight'
  ) {
    return true;
  }

  return false;
}

/**
 * Requests Fullscreen on the document root and locks system keys (Ctrl+W, Tab, Esc, etc.)
 * via the Web Keyboard Lock API when supported by the browser.
 */
export async function enterGameFullscreen(): Promise<{ fullscreen: boolean; keyboardLocked: boolean }> {
  let fullscreen = Boolean(document.fullscreenElement);
  let keyboardLocked = false;

  if (!fullscreen) {
    try {
      const el = document.documentElement;
      if (typeof el.requestFullscreen === 'function') {
        await el.requestFullscreen();
        fullscreen = Boolean(document.fullscreenElement);
      }
    } catch {
      fullscreen = Boolean(document.fullscreenElement);
    }
  }

  try {
    const nav = navigator as NavigatorWithKeyboardLock;
    if (nav.keyboard && typeof nav.keyboard.lock === 'function') {
      await nav.keyboard.lock(LOCKED_GAME_KEYS);
      keyboardLocked = true;
    }
  } catch {
    // Gracefully fall back if Keyboard Lock API is unsupported or denied in iframe
    keyboardLocked = false;
  }

  return { fullscreen, keyboardLocked };
}

/** Exits Fullscreen and releases any active Web Keyboard Lock */
export async function exitGameFullscreen(): Promise<void> {
  unlockGameKeyboard();
  try {
    if (document.fullscreenElement && typeof document.exitFullscreen === 'function') {
      await document.exitFullscreen();
    }
  } catch {
    // Ignore if already exited
  }
}

export function unlockGameKeyboard(): void {
  try {
    const nav = navigator as NavigatorWithKeyboardLock;
    nav.keyboard?.unlock?.();
  } catch {
    // Ignore unsupported environments
  }
}
