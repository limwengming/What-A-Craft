import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Hand,
  MessageSquare,
  Package,
  Pause,
  Shield,
} from 'lucide-react';
import {
  computeDpadInputInto,
  DpadVector,
  readSafeAreaInsets,
  resolveTouchHudElementRect,
  TOUCH_HUD_BASE_DIMS,
  triggerHaptic,
} from '../game/mobile';
import { EngineSettings } from '../game/VoxelEngine';

interface TouchControlsProps {
  sneaking: boolean;
  flying: boolean;
  guiScale?: number;
  viewport: { width: number; height: number };
  settings: EngineSettings;
  onMove: (x: number, z: number) => void;
  onToggleSneak: () => void;
  onJumpChange: (held: boolean) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onMiningChange: (active: boolean) => void;
  onInteract: () => void;
  onUseChange?: (held: boolean) => void;
  hasShieldEquipped?: boolean;
  isBlocking?: boolean;
  onShieldChange?: (held: boolean) => void;
  onOpenInventory: () => void;
  onOpenChat?: () => void;
  onPause: () => void;
}

const HOLD_MINE_DELAY_MS = 230;
const TAP_MAX_MOVE_PX = 12;

// Pre-allocated zero-GC scratch structs shared across touch event listeners
const _dpadVecScratch: DpadVector = { x: 0, z: 0 };

const _lookState = {
  activeTouchId: null as number | null,
  startX: 0,
  startY: 0,
  lastX: 0,
  lastY: 0,
  totalMove: 0,
  startTime: 0,
  isMining: false,
  holdTimer: null as number | null,
};

const _dpadState = {
  touchId: null as number | null,
  cx: 0,
  cy: 0,
  radius: 1,
  lastMask: 0,
};

const _jumpState = {
  touchId: null as number | null,
};

export const TouchControls: React.FC<TouchControlsProps> = ({
  sneaking,
  flying,
  guiScale = 1,
  viewport,
  settings,
  onMove,
  onToggleSneak,
  onJumpChange,
  onLookDelta,
  onMiningChange,
  onInteract,
  onUseChange,
  hasShieldEquipped = false,
  isBlocking = false,
  onShieldChange,
  onOpenInventory,
  onOpenChat,
  onPause,
}) => {
  const lookZoneRef = useRef<HTMLDivElement | null>(null);
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const jumpBtnRef = useRef<HTMLButtonElement | null>(null);
  const placeBtnRef = useRef<HTMLButtonElement | null>(null);
  const sneakBtnRef = useRef<HTMLButtonElement | null>(null);
  const shieldBtnRef = useRef<HTMLButtonElement | null>(null);

  const upTileRef = useRef<HTMLDivElement | null>(null);
  const downTileRef = useRef<HTMLDivElement | null>(null);
  const leftTileRef = useRef<HTMLDivElement | null>(null);
  const rightTileRef = useRef<HTMLDivElement | null>(null);

  const [jumpActive, setJumpActive] = useState(false);

  // Keep latest callbacks & haptic flag in refs so native non-passive listeners never rebind or allocate
  const cbRef = useRef({
    onMove,
    onToggleSneak,
    onJumpChange,
    onLookDelta,
    onMiningChange,
    onInteract,
    onUseChange,
    onShieldChange,
    hapticEnabled: settings.hapticFeedback,
  });
  cbRef.current.onMove = onMove;
  cbRef.current.onToggleSneak = onToggleSneak;
  cbRef.current.onJumpChange = onJumpChange;
  cbRef.current.onLookDelta = onLookDelta;
  cbRef.current.onMiningChange = onMiningChange;
  cbRef.current.onInteract = onInteract;
  cbRef.current.onUseChange = onUseChange;
  cbRef.current.onShieldChange = onShieldChange;
  cbRef.current.hapticEnabled = settings.hapticFeedback;

  // 1. Zero-allocation full-viewport touch camera look + tap-to-place + hold-to-break layer
  useEffect(() => {
    const el = lookZoneRef.current;
    if (!el) return;

    _lookState.activeTouchId = null;
    _lookState.isMining = false;
    _lookState.holdTimer = null;

    const clearHoldTimer = () => {
      if (_lookState.holdTimer !== null) {
        window.clearTimeout(_lookState.holdTimer);
        _lookState.holdTimer = null;
      }
    };

    const stopMiningIfNeeded = () => {
      if (_lookState.isMining) {
        _lookState.isMining = false;
        cbRef.current.onMiningChange(false);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      if (_lookState.activeTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      _lookState.activeTouchId = t.identifier;
      _lookState.startX = t.clientX;
      _lookState.startY = t.clientY;
      _lookState.lastX = t.clientX;
      _lookState.lastY = t.clientY;
      _lookState.totalMove = 0;
      _lookState.startTime = performance.now();
      _lookState.isMining = false;

      clearHoldTimer();
      _lookState.holdTimer = window.setTimeout(() => {
        if (_lookState.activeTouchId !== null && _lookState.totalMove < TAP_MAX_MOVE_PX) {
          _lookState.isMining = true;
          triggerHaptic(12, cbRef.current.hapticEnabled);
          cbRef.current.onMiningChange(true);
        }
      }, HOLD_MINE_DELAY_MS);
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      const targetId = _lookState.activeTouchId;
      if (targetId === null) return;
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t.identifier !== targetId) continue;
        const dx = t.clientX - _lookState.lastX;
        const dy = t.clientY - _lookState.lastY;
        _lookState.lastX = t.clientX;
        _lookState.lastY = t.clientY;
        const dist = Math.hypot(t.clientX - _lookState.startX, t.clientY - _lookState.startY);
        if (dist > _lookState.totalMove) {
          _lookState.totalMove = dist;
        }
        if (_lookState.totalMove >= TAP_MAX_MOVE_PX && !_lookState.isMining) {
          clearHoldTimer();
        }
        cbRef.current.onLookDelta(dx, dy);
        break;
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      e.preventDefault();
      const targetId = _lookState.activeTouchId;
      if (targetId === null) return;
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t.identifier !== targetId) continue;
        const elapsed = performance.now() - _lookState.startTime;
        const wasQuickTap =
          !_lookState.isMining &&
          elapsed < HOLD_MINE_DELAY_MS &&
          _lookState.totalMove < TAP_MAX_MOVE_PX;
        clearHoldTimer();
        stopMiningIfNeeded();
        _lookState.activeTouchId = null;

        if (wasQuickTap) {
          triggerHaptic(8, cbRef.current.hapticEnabled);
          cbRef.current.onInteract();
        }
        break;
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEndOrCancel, { passive: false });
    el.addEventListener('touchcancel', onTouchEndOrCancel, { passive: false });

    return () => {
      clearHoldTimer();
      stopMiningIfNeeded();
      _lookState.activeTouchId = null;
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEndOrCancel);
      el.removeEventListener('touchcancel', onTouchEndOrCancel);
    };
  }, []);

  // 2. Zero-allocation Virtual D-Pad listener (cached rect on touchstart, direct tile highlight updates)
  useEffect(() => {
    const el = dpadRef.current;
    if (!el) return;

    _dpadState.touchId = null;
    _dpadState.lastMask = 0;

    const applyDpadHighlightMask = (mask: number) => {
      if (mask === _dpadState.lastMask) return;
      _dpadState.lastMask = mask;
      if (upTileRef.current) {
        upTileRef.current.style.backgroundColor =
          (mask & 1) !== 0 ? 'rgba(255,255,255,0.4)' : 'rgba(20,23,29,0.58)';
      }
      if (downTileRef.current) {
        downTileRef.current.style.backgroundColor =
          (mask & 2) !== 0 ? 'rgba(255,255,255,0.4)' : 'rgba(20,23,29,0.58)';
      }
      if (leftTileRef.current) {
        leftTileRef.current.style.backgroundColor =
          (mask & 4) !== 0 ? 'rgba(255,255,255,0.4)' : 'rgba(20,23,29,0.58)';
      }
      if (rightTileRef.current) {
        rightTileRef.current.style.backgroundColor =
          (mask & 8) !== 0 ? 'rgba(255,255,255,0.4)' : 'rgba(20,23,29,0.58)';
      }
    };

    const updateFromClientXY = (clientX: number, clientY: number) => {
      computeDpadInputInto(
        clientX - _dpadState.cx,
        clientY - _dpadState.cy,
        _dpadState.radius,
        0.2,
        _dpadVecScratch,
      );
      const mask =
        (_dpadVecScratch.z > 0.25 ? 1 : 0) |
        (_dpadVecScratch.z < -0.25 ? 2 : 0) |
        (_dpadVecScratch.x < -0.25 ? 4 : 0) |
        (_dpadVecScratch.x > 0.25 ? 8 : 0);
      applyDpadHighlightMask(mask);
      cbRef.current.onMove(_dpadVecScratch.x, _dpadVecScratch.z);
    };

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (_dpadState.touchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      const rect = el.getBoundingClientRect();
      _dpadState.touchId = t.identifier;
      _dpadState.cx = rect.left + rect.width * 0.5;
      _dpadState.cy = rect.top + rect.height * 0.5;
      _dpadState.radius = Math.max(12, rect.width * 0.44);
      updateFromClientXY(t.clientX, t.clientY);
    };

    const onTouchMove = (e: TouchEvent) => {
      const targetId = _dpadState.touchId;
      if (targetId === null) return;
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        const t = list[i];
        if (t.identifier === targetId) {
          updateFromClientXY(t.clientX, t.clientY);
          break;
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      const targetId = _dpadState.touchId;
      if (targetId === null) return;
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === targetId) {
          _dpadState.touchId = null;
          applyDpadHighlightMask(0);
          cbRef.current.onMove(0, 0);
          break;
        }
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });

    return () => {
      _dpadState.touchId = null;
      applyDpadHighlightMask(0);
      cbRef.current.onMove(0, 0);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // 3. Sneak button non-passive touch listener
  useEffect(() => {
    const el = sneakBtnRef.current;
    if (!el) return;
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerHaptic(10, cbRef.current.hapticEnabled);
      cbRef.current.onToggleSneak();
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => el.removeEventListener('touchstart', onTouchStart);
  }, []);

  // 4. Jump button non-passive hold/tap touch listener
  useEffect(() => {
    const el = jumpBtnRef.current;
    if (!el) return;
    _jumpState.touchId = null;

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const t = e.changedTouches[0];
      if (!t) return;
      _jumpState.touchId = t.identifier;
      setJumpActive(true);
      triggerHaptic(10, cbRef.current.hapticEnabled);
      cbRef.current.onJumpChange(true);
    };

    const onTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const list = e.changedTouches;
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === _jumpState.touchId || _jumpState.touchId === null) {
          _jumpState.touchId = null;
          setJumpActive(false);
          cbRef.current.onJumpChange(false);
          break;
        }
      }
    };

    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });

    return () => {
      _jumpState.touchId = null;
      cbRef.current.onJumpChange(false);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // 5. Place / Use quick-action button non-passive touch listener (tap places/interacts, hold draws Bow / raises Shield / eats Food)
  useEffect(() => {
    const el = placeBtnRef.current;
    if (!el) return;
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerHaptic(8, cbRef.current.hapticEnabled);
      if (cbRef.current.onUseChange) {
        cbRef.current.onUseChange(true);
      } else {
        cbRef.current.onInteract();
      }
    };
    const onTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      cbRef.current.onUseChange?.(false);
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    return () => {
      cbRef.current.onUseChange?.(false);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // 6. Shield Guard hold button non-passive touch listener
  useEffect(() => {
    const el = shieldBtnRef.current;
    if (!el || !hasShieldEquipped) return;
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerHaptic(8, cbRef.current.hapticEnabled);
      cbRef.current.onShieldChange?.(true);
    };
    const onTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      cbRef.current.onShieldChange?.(false);
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    el.addEventListener('touchend', onTouchEnd, { passive: false });
    el.addEventListener('touchcancel', onTouchEnd, { passive: false });
    return () => {
      cbRef.current.onShieldChange?.(false);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [hasShieldEquipped]);

  const insets = readSafeAreaInsets(6);
  const hudOpacity = Math.max(0.2, Math.min(1, settings.touchHudOpacity / 100));
  const dpadScale = (settings.dpadSize / 100) * guiScale;
  const actionScale = (settings.actionButtonSize / 100) * guiScale;
  const topBtnScale = Math.max(0.85, Math.min(1.15, settings.actionButtonSize / 100)) * guiScale;

  const dpadRect = resolveTouchHudElementRect(
    settings.touchLayout.dpad,
    TOUCH_HUD_BASE_DIMS.dpad.width,
    TOUCH_HUD_BASE_DIMS.dpad.height,
    dpadScale,
    viewport.width,
    viewport.height,
    insets,
  );
  const sneakRect = resolveTouchHudElementRect(
    settings.touchLayout.sneak,
    TOUCH_HUD_BASE_DIMS.sneak.width,
    TOUCH_HUD_BASE_DIMS.sneak.height,
    actionScale,
    viewport.width,
    viewport.height,
    insets,
  );
  const useRect = resolveTouchHudElementRect(
    settings.touchLayout.use,
    TOUCH_HUD_BASE_DIMS.use.width,
    TOUCH_HUD_BASE_DIMS.use.height,
    actionScale,
    viewport.width,
    viewport.height,
    insets,
  );
  const jumpRect = resolveTouchHudElementRect(
    settings.touchLayout.jump,
    TOUCH_HUD_BASE_DIMS.jump.width,
    TOUCH_HUD_BASE_DIMS.jump.height,
    actionScale,
    viewport.width,
    viewport.height,
    insets,
  );
  const invRect = resolveTouchHudElementRect(
    settings.touchLayout.inventory,
    TOUCH_HUD_BASE_DIMS.inventory.width,
    TOUCH_HUD_BASE_DIMS.inventory.height,
    topBtnScale,
    viewport.width,
    viewport.height,
    insets,
  );
  const chatRect = resolveTouchHudElementRect(
    settings.touchLayout.chat,
    TOUCH_HUD_BASE_DIMS.chat.width,
    TOUCH_HUD_BASE_DIMS.chat.height,
    topBtnScale,
    viewport.width,
    viewport.height,
    insets,
  );
  const pauseRect = resolveTouchHudElementRect(
    settings.touchLayout.pause,
    TOUCH_HUD_BASE_DIMS.pause.width,
    TOUCH_HUD_BASE_DIMS.pause.height,
    topBtnScale,
    viewport.width,
    viewport.height,
    insets,
  );

  return (
    <>
      {/* Full-canvas touch look / tap-place / hold-break layer UNDER GameHud (z-[5]) */}
      <div
        ref={lookZoneRef}
        data-testid="touch-look-zone"
        className="fixed inset-0 z-[5] pointer-events-auto select-none"
        aria-label="Camera look and block interaction area"
      />

      {/* Interactive Draggable Touch Controls Layer ABOVE GameHud (z-20) */}
      <div
        data-testid="touch-controls"
        className="fixed inset-0 z-20 pointer-events-none select-none"
      >
        {/* Inventory (E) Button */}
        <button
          type="button"
          data-testid="touch-btn-inventory"
          onClick={(e) => {
            e.stopPropagation();
            onOpenInventory();
          }}
          style={{
            left: invRect.left,
            top: invRect.top,
            width: TOUCH_HUD_BASE_DIMS.inventory.width,
            height: TOUCH_HUD_BASE_DIMS.inventory.height,
            transform: topBtnScale !== 1 ? `scale(${topBtnScale})` : undefined,
            transformOrigin: 'center center',
            opacity: hudOpacity,
          }}
          className="fixed pointer-events-auto flex items-center justify-center gap-1.5 bg-[#14171d]/80 active:bg-[#2a3140]/95 border border-white/35 text-[11px] font-bold text-white mc-text-shadow cursor-pointer"
        >
          <Package className="w-3.5 h-3.5 text-[#ffd94a]" />
          <span>Inventory</span>
        </button>

        {/* Chat Button */}
        {onOpenChat && (
          <button
            type="button"
            data-testid="touch-btn-chat"
            onClick={(e) => {
              e.stopPropagation();
              onOpenChat();
            }}
            style={{
              left: chatRect.left,
              top: chatRect.top,
              width: TOUCH_HUD_BASE_DIMS.chat.width,
              height: TOUCH_HUD_BASE_DIMS.chat.height,
              transform: topBtnScale !== 1 ? `scale(${topBtnScale})` : undefined,
              transformOrigin: 'center center',
              opacity: hudOpacity,
            }}
            className="fixed pointer-events-auto flex items-center justify-center gap-1.5 bg-[#14171d]/80 active:bg-[#2a3140]/95 border border-white/35 text-[11px] font-bold text-white mc-text-shadow cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#8ed4ff]" />
            <span>Chat</span>
          </button>
        )}

        {/* Pause Menu Button */}
        <button
          type="button"
          data-testid="touch-btn-pause"
          onClick={(e) => {
            e.stopPropagation();
            onPause();
          }}
          style={{
            left: pauseRect.left,
            top: pauseRect.top,
            width: TOUCH_HUD_BASE_DIMS.pause.width,
            height: TOUCH_HUD_BASE_DIMS.pause.height,
            transform: topBtnScale !== 1 ? `scale(${topBtnScale})` : undefined,
            transformOrigin: 'center center',
            opacity: hudOpacity,
          }}
          className="fixed pointer-events-auto flex items-center justify-center gap-1.5 bg-[#14171d]/80 active:bg-[#2a3140]/95 border border-white/35 text-[11px] font-bold text-white mc-text-shadow cursor-pointer"
        >
          <Pause className="w-3.5 h-3.5" />
          <span>Pause</span>
        </button>

        {/* Virtual D-Pad / Joystick */}
        <div
          ref={dpadRef}
          data-testid="touch-dpad"
          style={{
            left: dpadRect.left,
            top: dpadRect.top,
            width: TOUCH_HUD_BASE_DIMS.dpad.width,
            height: TOUCH_HUD_BASE_DIMS.dpad.height,
            transform: dpadScale !== 1 ? `scale(${dpadScale})` : undefined,
            transformOrigin: 'center center',
            opacity: hudOpacity,
          }}
          className="fixed pointer-events-auto grid grid-cols-3 grid-rows-3 gap-1"
        >
          <div />
          <div
            ref={upTileRef}
            style={{ backgroundColor: 'rgba(20,23,29,0.58)' }}
            className="flex items-center justify-center border border-white/35 text-white/90"
          >
            <ArrowUp className="w-5 h-5" />
          </div>
          <div />

          <div
            ref={leftTileRef}
            style={{ backgroundColor: 'rgba(20,23,29,0.58)' }}
            className="flex items-center justify-center border border-white/35 text-white/90"
          >
            <ArrowLeft className="w-5 h-5" />
          </div>

          {/* Center neutral D-pad pivot */}
          <div className="flex items-center justify-center border border-white/25 bg-[#14171d]/40">
            <div className="w-2.5 h-2.5 bg-white/45" />
          </div>

          <div
            ref={rightTileRef}
            style={{ backgroundColor: 'rgba(20,23,29,0.58)' }}
            className="flex items-center justify-center border border-white/35 text-white/90"
          >
            <ArrowRight className="w-5 h-5" />
          </div>

          <div />
          <div
            ref={downTileRef}
            style={{ backgroundColor: 'rgba(20,23,29,0.58)' }}
            className="flex items-center justify-center border border-white/35 text-white/90"
          >
            <ArrowDown className="w-5 h-5" />
          </div>
          <div />
        </div>

        {/* Independent Draggable Sneak / Crouch Button */}
        <button
          ref={sneakBtnRef}
          type="button"
          data-testid="touch-btn-sneak"
          onClick={onToggleSneak}
          title="Toggle Sneak / Crouch"
          style={{
            left: sneakRect.left,
            top: sneakRect.top,
            width: TOUCH_HUD_BASE_DIMS.sneak.width,
            height: TOUCH_HUD_BASE_DIMS.sneak.height,
            transform: actionScale !== 1 ? `scale(${actionScale})` : undefined,
            transformOrigin: 'center center',
            opacity: hudOpacity,
          }}
          className={`fixed pointer-events-auto rounded-lg border-2 flex items-center justify-center text-[10px] font-extrabold uppercase tracking-tight cursor-pointer shadow-[0_4px_14px_rgba(0,0,0,0.65)] ${
            sneaking
              ? 'bg-[#e6b43c]/90 border-[#fff0a8] text-[#14120c]'
              : 'bg-[#14171d]/75 border-white/40 text-stone-100'
          }`}
        >
          {sneaking ? 'Crouch' : 'Sneak'}
        </button>

        {/* Independent Draggable Place / Use Button */}
        <button
          ref={placeBtnRef}
          type="button"
          data-testid="touch-btn-use"
          onClick={onInteract}
          title="Place / Use / Open"
          style={{
            left: useRect.left,
            top: useRect.top,
            width: TOUCH_HUD_BASE_DIMS.use.width,
            height: TOUCH_HUD_BASE_DIMS.use.height,
            transform: actionScale !== 1 ? `scale(${actionScale})` : undefined,
            transformOrigin: 'center center',
            opacity: hudOpacity,
          }}
          className="fixed pointer-events-auto rounded-full bg-[#14171d]/75 active:bg-white/35 border-2 border-white/40 flex flex-col items-center justify-center text-white shadow-[0_4px_14px_rgba(0,0,0,0.65)] cursor-pointer"
        >
          <Hand className="w-4 h-4" />
          <span className="text-[9px] font-bold leading-none mt-0.5">Use</span>
        </button>

        {/* Shield Guard Hold Button (visible when a Shield is in Mainhand or Offhand) */}
        {hasShieldEquipped && (
          <button
            ref={shieldBtnRef}
            type="button"
            data-testid="touch-btn-shield"
            onMouseDown={() => onShieldChange?.(true)}
            onMouseUp={() => onShieldChange?.(false)}
            onMouseLeave={() => onShieldChange?.(false)}
            title="Hold to Guard with Shield"
            style={{
              left: useRect.left,
              top: Math.max(insets.top + 8, useRect.top - TOUCH_HUD_BASE_DIMS.use.height * actionScale - 10),
              width: TOUCH_HUD_BASE_DIMS.use.width,
              height: TOUCH_HUD_BASE_DIMS.use.height,
              transform: actionScale !== 1 ? `scale(${actionScale})` : undefined,
              transformOrigin: 'center center',
              opacity: hudOpacity,
            }}
            className={`fixed pointer-events-auto rounded-full border-2 flex flex-col items-center justify-center text-white shadow-[0_4px_14px_rgba(0,0,0,0.65)] cursor-pointer ${
              isBlocking
                ? 'bg-[#2a6cb0]/90 border-[#9dd6ff]'
                : 'bg-[#14171d]/75 border-[#8ed4ff]/70'
            }`}
          >
            <Shield className="w-4 h-4 text-[#b8e4ff]" />
            <span className="text-[9px] font-bold leading-none mt-0.5">Guard</span>
          </button>
        )}

        {/* Independent Draggable Jump Button */}
        <button
          ref={jumpBtnRef}
          type="button"
          data-testid="touch-btn-jump"
          onMouseDown={() => onJumpChange(true)}
          onMouseUp={() => onJumpChange(false)}
          onMouseLeave={() => onJumpChange(false)}
          title={flying ? 'Ascend (Double-tap to stop flying)' : 'Jump (Double-tap in Creative to fly)'}
          style={{
            left: jumpRect.left,
            top: jumpRect.top,
            width: TOUCH_HUD_BASE_DIMS.jump.width,
            height: TOUCH_HUD_BASE_DIMS.jump.height,
            transform: actionScale !== 1 ? `scale(${actionScale})` : undefined,
            transformOrigin: 'center center',
            opacity: hudOpacity,
          }}
          className={`fixed pointer-events-auto rounded-full border-2 flex flex-col items-center justify-center text-white font-extrabold shadow-[0_6px_18px_rgba(0,0,0,0.7)] cursor-pointer transition-colors ${
            jumpActive
              ? 'bg-white/45 border-white'
              : flying
                ? 'bg-[#2a6cb0]/80 border-[#9dd6ff]'
                : 'bg-[#14171d]/75 border-white/45'
          }`}
        >
          <ArrowUp className="w-6 h-6" />
          <span className="text-[10px] uppercase leading-none">{flying ? 'Up' : 'Jump'}</span>
        </button>
      </div>
    </>
  );
};
