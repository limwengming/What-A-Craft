import React, { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Hand, MessageSquare, Package, Pause } from 'lucide-react';
import { computeDpadInput, triggerHaptic } from '../game/mobile';

interface TouchControlsProps {
  sneaking: boolean;
  flying: boolean;
  guiScale?: number;
  onMove: (x: number, z: number) => void;
  onToggleSneak: () => void;
  onJumpChange: (held: boolean) => void;
  onLookDelta: (dx: number, dy: number) => void;
  onMiningChange: (active: boolean) => void;
  onInteract: () => void;
  onOpenInventory: () => void;
  onOpenChat?: () => void;
  onPause: () => void;
}

const HOLD_MINE_DELAY_MS = 230;
const TAP_MAX_MOVE_PX = 12;

export const TouchControls: React.FC<TouchControlsProps> = ({
  sneaking,
  flying,
  guiScale = 1,
  onMove,
  onToggleSneak,
  onJumpChange,
  onLookDelta,
  onMiningChange,
  onInteract,
  onOpenInventory,
  onOpenChat,
  onPause,
}) => {
  const lookZoneRef = useRef<HTMLDivElement | null>(null);
  const dpadRef = useRef<HTMLDivElement | null>(null);
  const jumpBtnRef = useRef<HTMLButtonElement | null>(null);
  const placeBtnRef = useRef<HTMLButtonElement | null>(null);
  const sneakBtnRef = useRef<HTMLButtonElement | null>(null);

  const [dpadVec, setDpadVec] = useState({ x: 0, z: 0 });
  const [jumpActive, setJumpActive] = useState(false);

  // Keep latest callbacks in refs so native non-passive listeners never go stale
  const cbRef = useRef({
    onMove,
    onToggleSneak,
    onJumpChange,
    onLookDelta,
    onMiningChange,
    onInteract,
  });
  cbRef.current = {
    onMove,
    onToggleSneak,
    onJumpChange,
    onLookDelta,
    onMiningChange,
    onInteract,
  };

  // 1. Right-side touch camera look + tap-to-place + hold-to-break surface
  useEffect(() => {
    const el = lookZoneRef.current;
    if (!el) return;

    let activeTouchId: number | null = null;
    let startX = 0;
    let startY = 0;
    let lastX = 0;
    let lastY = 0;
    let totalMove = 0;
    let startTime = 0;
    let isMining = false;
    let holdTimer: number | null = null;

    const clearHoldTimer = () => {
      if (holdTimer !== null) {
        window.clearTimeout(holdTimer);
        holdTimer = null;
      }
    };

    const stopMiningIfNeeded = () => {
      if (isMining) {
        isMining = false;
        cbRef.current.onMiningChange(false);
      }
    };

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      if (activeTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      activeTouchId = t.identifier;
      startX = t.clientX;
      startY = t.clientY;
      lastX = t.clientX;
      lastY = t.clientY;
      totalMove = 0;
      startTime = performance.now();
      isMining = false;

      clearHoldTimer();
      holdTimer = window.setTimeout(() => {
        if (activeTouchId !== null && totalMove < TAP_MAX_MOVE_PX) {
          isMining = true;
          triggerHaptic(12);
          cbRef.current.onMiningChange(true);
        }
      }, HOLD_MINE_DELAY_MS);
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      if (activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier !== activeTouchId) continue;
        const dx = t.clientX - lastX;
        const dy = t.clientY - lastY;
        lastX = t.clientX;
        lastY = t.clientY;
        totalMove = Math.max(totalMove, Math.hypot(t.clientX - startX, t.clientY - startY));

        if (totalMove >= TAP_MAX_MOVE_PX && !isMining) {
          clearHoldTimer();
        }
        cbRef.current.onLookDelta(dx, dy);
        break;
      }
    };

    const onTouchEndOrCancel = (e: TouchEvent) => {
      e.preventDefault();
      if (activeTouchId === null) return;
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier !== activeTouchId) continue;
        const elapsed = performance.now() - startTime;
        const wasQuickTap = !isMining && elapsed < HOLD_MINE_DELAY_MS && totalMove < TAP_MAX_MOVE_PX;
        clearHoldTimer();
        stopMiningIfNeeded();
        activeTouchId = null;

        if (wasQuickTap) {
          triggerHaptic(8);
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
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEndOrCancel);
      el.removeEventListener('touchcancel', onTouchEndOrCancel);
    };
  }, []);

  // 2. Left-screen Virtual D-Pad / Joystick with non-passive touch handling
  useEffect(() => {
    const el = dpadRef.current;
    if (!el) return;

    let dpadTouchId: number | null = null;

    const updateFromTouch = (t: Touch) => {
      const rect = el.getBoundingClientRect();
      const cx = rect.left + rect.width * 0.5;
      const cy = rect.top + rect.height * 0.5;
      const radius = rect.width * 0.44;
      const vec = computeDpadInput(t.clientX - cx, t.clientY - cy, radius, 0.2);
      setDpadVec(vec);
      cbRef.current.onMove(vec.x, vec.z);
    };

    const onTouchStart = (e: TouchEvent) => {
      // Allow center sneak button to handle its own tap
      if (sneakBtnRef.current && sneakBtnRef.current.contains(e.target as Node)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      if (dpadTouchId !== null) return;
      const t = e.changedTouches[0];
      if (!t) return;
      dpadTouchId = t.identifier;
      updateFromTouch(t);
    };

    const onTouchMove = (e: TouchEvent) => {
      if (dpadTouchId === null) return;
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        const t = e.changedTouches[i];
        if (t.identifier === dpadTouchId) {
          updateFromTouch(t);
          break;
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (dpadTouchId === null) return;
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === dpadTouchId) {
          dpadTouchId = null;
          setDpadVec({ x: 0, z: 0 });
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
      cbRef.current.onMove(0, 0);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // 3. Sneak center button non-passive touch listener
  useEffect(() => {
    const el = sneakBtnRef.current;
    if (!el) return;
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerHaptic(10);
      cbRef.current.onToggleSneak();
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => el.removeEventListener('touchstart', onTouchStart);
  }, []);

  // 4. Jump button non-passive hold/tap touch listener
  useEffect(() => {
    const el = jumpBtnRef.current;
    if (!el) return;
    let jumpTouchId: number | null = null;

    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const t = e.changedTouches[0];
      if (!t) return;
      jumpTouchId = t.identifier;
      setJumpActive(true);
      triggerHaptic(10);
      cbRef.current.onJumpChange(true);
    };

    const onTouchEnd = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      for (let i = 0; i < e.changedTouches.length; i++) {
        if (e.changedTouches[i].identifier === jumpTouchId || jumpTouchId === null) {
          jumpTouchId = null;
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
      cbRef.current.onJumpChange(false);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
    };
  }, []);

  // 5. Place / Use quick-action button non-passive touch listener
  useEffect(() => {
    const el = placeBtnRef.current;
    if (!el) return;
    const onTouchStart = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      triggerHaptic(8);
      cbRef.current.onInteract();
    };
    el.addEventListener('touchstart', onTouchStart, { passive: false });
    return () => el.removeEventListener('touchstart', onTouchStart);
  }, []);

  const upActive = dpadVec.z > 0.25;
  const downActive = dpadVec.z < -0.25;
  const leftActive = dpadVec.x < -0.25;
  const rightActive = dpadVec.x > 0.25;

  return (
    <div
      data-testid="touch-controls"
      className="fixed inset-0 z-20 pointer-events-none select-none"
    >
      {/* Full-canvas touch look / tap-place / hold-break layer (under buttons) */}
      <div
        ref={lookZoneRef}
        data-testid="touch-look-zone"
        className="fixed inset-y-12 right-0 left-[38%] pointer-events-auto"
        aria-label="Camera look and block interaction area"
      />

      {/* Top-center dedicated mobile quick buttons: Inventory (E), Chat (T), and Pause */}
      <div
        className="fixed left-1/2 pointer-events-auto flex items-center gap-1.5"
        style={{
          top: 'max(6px, env(safe-area-inset-top))',
          transform: `translateX(-50%)${guiScale !== 1 ? ` scale(${guiScale})` : ''}`,
          transformOrigin: 'top center',
        }}
        onMouseDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          data-testid="touch-btn-inventory"
          onClick={onOpenInventory}
          className="flex items-center gap-1.5 bg-[#14171d]/75 active:bg-[#2a3140]/90 border border-white/30 px-3 py-1.5 text-[11px] font-bold text-white mc-text-shadow cursor-pointer"
        >
          <Package className="w-3.5 h-3.5 text-[#ffd94a]" />
          <span>Inventory</span>
        </button>
        {onOpenChat && (
          <button
            type="button"
            data-testid="touch-btn-chat"
            onClick={onOpenChat}
            className="flex items-center gap-1.5 bg-[#14171d]/75 active:bg-[#2a3140]/90 border border-white/30 px-3 py-1.5 text-[11px] font-bold text-white mc-text-shadow cursor-pointer"
          >
            <MessageSquare className="w-3.5 h-3.5 text-[#8ed4ff]" />
            <span>Chat</span>
          </button>
        )}
        <button
          type="button"
          data-testid="touch-btn-pause"
          onClick={onPause}
          className="flex items-center gap-1.5 bg-[#14171d]/75 active:bg-[#2a3140]/90 border border-white/30 px-3 py-1.5 text-[11px] font-bold text-white mc-text-shadow cursor-pointer"
        >
          <Pause className="w-3.5 h-3.5" />
          <span>Pause</span>
        </button>
      </div>

      {/* Bottom-Left: Minecraft PE-style Translucent Virtual D-Pad + Center Sneak Toggle */}
      <div
        ref={dpadRef}
        data-testid="touch-dpad"
        style={{
          left: 'max(10px, env(safe-area-inset-left))',
          bottom: 'max(10px, env(safe-area-inset-bottom))',
          transform: guiScale !== 1 ? `scale(${guiScale})` : undefined,
          transformOrigin: 'bottom left',
        }}
        className="fixed pointer-events-auto grid grid-cols-3 grid-rows-3 gap-1 w-[132px] h-[132px]"
      >
        <div />
        <div
          className={`flex items-center justify-center border border-white/35 transition-colors ${
            upActive ? 'bg-white/40 text-white' : 'bg-[#14171d]/55 text-white/85'
          }`}
        >
          <ArrowUp className="w-5 h-5" />
        </div>
        <div />

        <div
          className={`flex items-center justify-center border border-white/35 transition-colors ${
            leftActive ? 'bg-white/40 text-white' : 'bg-[#14171d]/55 text-white/85'
          }`}
        >
          <ArrowLeft className="w-5 h-5" />
        </div>

        {/* Center button toggles Sneak / Crouch */}
        <button
          ref={sneakBtnRef}
          type="button"
          data-testid="touch-btn-sneak"
          onClick={onToggleSneak}
          title="Toggle Sneak / Crouch"
          className={`flex items-center justify-center border text-[9px] font-extrabold uppercase tracking-tight cursor-pointer ${
            sneaking
              ? 'bg-[#e6b43c]/85 border-[#fff0a8] text-[#14120c]'
              : 'bg-[#14171d]/65 border-white/35 text-stone-200'
          }`}
        >
          {sneaking ? 'Crouch' : 'Sneak'}
        </button>

        <div
          className={`flex items-center justify-center border border-white/35 transition-colors ${
            rightActive ? 'bg-white/40 text-white' : 'bg-[#14171d]/55 text-white/85'
          }`}
        >
          <ArrowRight className="w-5 h-5" />
        </div>

        <div />
        <div
          className={`flex items-center justify-center border border-white/35 transition-colors ${
            downActive ? 'bg-white/40 text-white' : 'bg-[#14171d]/55 text-white/85'
          }`}
        >
          <ArrowDown className="w-5 h-5" />
        </div>
        <div />
      </div>

      {/* Bottom-Right: Prominent Round Jump Button + Quick Place/Use Button */}
      <div
        data-testid="touch-action-cluster"
        className="fixed pointer-events-auto flex items-end gap-3"
        style={{
          right: 'max(12px, env(safe-area-inset-right))',
          bottom: 'max(10px, env(safe-area-inset-bottom))',
          transform: guiScale !== 1 ? `scale(${guiScale})` : undefined,
          transformOrigin: 'bottom right',
        }}
      >
        <button
          ref={placeBtnRef}
          type="button"
          data-testid="touch-btn-use"
          onClick={onInteract}
          title="Place / Use / Open"
          className="w-12 h-12 rounded-full bg-[#14171d]/65 active:bg-white/35 border-2 border-white/40 flex flex-col items-center justify-center text-white shadow-[0_4px_14px_rgba(0,0,0,0.65)] cursor-pointer"
        >
          <Hand className="w-4 h-4" />
          <span className="text-[9px] font-bold leading-none mt-0.5">Use</span>
        </button>

        <button
          ref={jumpBtnRef}
          type="button"
          data-testid="touch-btn-jump"
          onMouseDown={() => onJumpChange(true)}
          onMouseUp={() => onJumpChange(false)}
          onMouseLeave={() => onJumpChange(false)}
          title={flying ? 'Ascend (Double-tap to stop flying)' : 'Jump (Double-tap in Creative to fly)'}
          className={`w-16 h-16 rounded-full border-2 flex flex-col items-center justify-center text-white font-extrabold shadow-[0_6px_18px_rgba(0,0,0,0.7)] cursor-pointer transition-colors ${
            jumpActive
              ? 'bg-white/45 border-white'
              : flying
                ? 'bg-[#2a6cb0]/75 border-[#9dd6ff]'
                : 'bg-[#14171d]/65 border-white/45'
          }`}
        >
          <ArrowUp className="w-6 h-6" />
          <span className="text-[10px] uppercase leading-none">{flying ? 'Up' : 'Jump'}</span>
        </button>
      </div>
    </div>
  );
};
