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
  RotateCcw,
  Save,
  X,
} from 'lucide-react';
import {
  clampTouchHudCenter,
  cloneDefaultTouchHudLayout,
  cloneTouchHudLayout,
  readSafeAreaInsets,
  resolveTouchHudElementRect,
  TOUCH_HUD_BASE_DIMS,
  TOUCH_HUD_ELEMENT_IDS,
  TouchHudElementId,
  TouchHudLayout,
} from '../game/mobile';
import { EngineSettings } from '../game/VoxelEngine';

interface TouchHudEditorProps {
  settings: EngineSettings;
  guiScale: number;
  viewport: { width: number; height: number };
  onSaveLayout: (next: {
    touchLayout: TouchHudLayout;
    dpadSize: number;
    actionButtonSize: number;
    touchHudOpacity: number;
  }) => void;
  onCancel: () => void;
}

interface DragSession {
  id: TouchHudElementId;
  pointerId: number;
  startClientX: number;
  startClientY: number;
  startCx: number;
  startCy: number;
  scaledW: number;
  scaledH: number;
}

export const TouchHudEditor: React.FC<TouchHudEditorProps> = ({
  settings,
  guiScale,
  viewport,
  onSaveLayout,
  onCancel,
}) => {
  const [draftLayout, setDraftLayout] = useState<TouchHudLayout>(() =>
    cloneTouchHudLayout(settings.touchLayout),
  );
  const [draftDpadSize, setDraftDpadSize] = useState(settings.dpadSize);
  const [draftActionSize, setDraftActionSize] = useState(settings.actionButtonSize);
  const [draftOpacity, setDraftOpacity] = useState(settings.touchHudOpacity);
  const [selectedId, setSelectedId] = useState<TouchHudElementId>('dpad');

  const dragRef = useRef<DragSession | null>(null);
  const insets = readSafeAreaInsets(6);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.code === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onCancel]);

  const getScaleForElement = (id: TouchHudElementId): number => {
    if (id === 'dpad') return (draftDpadSize / 100) * guiScale;
    if (id === 'inventory' || id === 'chat' || id === 'pause') {
      return Math.max(0.85, Math.min(1.15, draftActionSize / 100)) * guiScale;
    }
    return (draftActionSize / 100) * guiScale;
  };

  const handlePointerDown = (
    id: TouchHudElementId,
    rectInfo: { cx: number; cy: number; scaledW: number; scaledH: number },
    e: React.PointerEvent<HTMLDivElement>,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    setSelectedId(id);
    dragRef.current = {
      id,
      pointerId: e.pointerId,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startCx: rectInfo.cx,
      startCy: rectInfo.cy,
      scaledW: rectInfo.scaledW,
      scaledH: rectInfo.scaledH,
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    e.preventDefault();
    const dx = e.clientX - drag.startClientX;
    const dy = e.clientY - drag.startClientY;
    const clamped = clampTouchHudCenter(
      drag.startCx + dx,
      drag.startCy + dy,
      drag.scaledW,
      drag.scaledH,
      viewport.width,
      viewport.height,
      insets,
    );
    setDraftLayout((prev) => ({
      ...prev,
      [drag.id]: { x: clamped.normX, y: clamped.normY },
    }));
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    if (!drag || e.pointerId !== drag.pointerId) return;
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    dragRef.current = null;
  };

  const handleResetDefault = () => {
    setDraftLayout(cloneDefaultTouchHudLayout());
    setDraftDpadSize(100);
    setDraftActionSize(100);
    setDraftOpacity(85);
  };

  const handleSave = () => {
    onSaveLayout({
      touchLayout: cloneTouchHudLayout(draftLayout),
      dpadSize: draftDpadSize,
      actionButtonSize: draftActionSize,
      touchHudOpacity: draftOpacity,
    });
  };

  const selectedPos = draftLayout[selectedId];
  const selectedMeta = TOUCH_HUD_BASE_DIMS[selectedId];

  const renderPreviewContent = (id: TouchHudElementId) => {
    const dim = TOUCH_HUD_BASE_DIMS[id];
    const opacityVal = draftOpacity / 100;

    if (id === 'dpad') {
      return (
        <div
          style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
          className="grid grid-cols-3 grid-rows-3 gap-1 pointer-events-none"
        >
          <div />
          <div className="flex items-center justify-center border border-white/45 bg-[#14171d]/75 text-white">
            <ArrowUp className="w-5 h-5" />
          </div>
          <div />
          <div className="flex items-center justify-center border border-white/45 bg-[#14171d]/75 text-white">
            <ArrowLeft className="w-5 h-5" />
          </div>
          <div className="flex items-center justify-center border border-white/30 bg-[#14171d]/45">
            <div className="w-2.5 h-2.5 bg-white/60" />
          </div>
          <div className="flex items-center justify-center border border-white/45 bg-[#14171d]/75 text-white">
            <ArrowRight className="w-5 h-5" />
          </div>
          <div />
          <div className="flex items-center justify-center border border-white/45 bg-[#14171d]/75 text-white">
            <ArrowDown className="w-5 h-5" />
          </div>
          <div />
        </div>
      );
    }

    if (id === 'jump') {
      return (
        <div
          style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
          className="rounded-full border-2 border-white/55 bg-[#14171d]/75 flex flex-col items-center justify-center text-white font-extrabold pointer-events-none"
        >
          <ArrowUp className="w-6 h-6" />
          <span className="text-[10px] uppercase leading-none">Jump</span>
        </div>
      );
    }

    if (id === 'sneak') {
      return (
        <div
          style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
          className="rounded-lg border-2 border-white/50 bg-[#14171d]/75 flex flex-col items-center justify-center text-stone-100 text-[10px] font-extrabold uppercase pointer-events-none"
        >
          <span>Sneak</span>
        </div>
      );
    }

    if (id === 'use') {
      return (
        <div
          style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
          className="rounded-full border-2 border-white/50 bg-[#14171d]/75 flex flex-col items-center justify-center text-white pointer-events-none"
        >
          <Hand className="w-4 h-4" />
          <span className="text-[9px] font-bold leading-none mt-0.5">Use</span>
        </div>
      );
    }

    if (id === 'inventory') {
      return (
        <div
          style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
          className="flex items-center justify-center gap-1.5 bg-[#14171d]/80 border border-white/40 text-[11px] font-bold text-white pointer-events-none"
        >
          <Package className="w-3.5 h-3.5 text-[#ffd94a]" />
          <span>Inventory</span>
        </div>
      );
    }

    if (id === 'chat') {
      return (
        <div
          style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
          className="flex items-center justify-center gap-1.5 bg-[#14171d]/80 border border-white/40 text-[11px] font-bold text-white pointer-events-none"
        >
          <MessageSquare className="w-3.5 h-3.5 text-[#8ed4ff]" />
          <span>Chat</span>
        </div>
      );
    }

    return (
      <div
        style={{ width: dim.width, height: dim.height, opacity: opacityVal }}
        className="flex items-center justify-center gap-1.5 bg-[#14171d]/80 border border-white/40 text-[11px] font-bold text-white pointer-events-none"
      >
        <Pause className="w-3.5 h-3.5" />
        <span>Pause</span>
      </div>
    );
  };

  return (
    <div
      data-testid="touch-hud-editor"
      className="fixed inset-0 z-50 bg-black/58 select-none overflow-hidden"
      style={{ touchAction: 'none' }}
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      {/* Subtle 24px alignment grid */}
      <div
        className="pointer-events-none fixed inset-0 opacity-20"
        style={{
          backgroundImage:
            'linear-gradient(to right, rgba(255,255,255,0.18) 1px, transparent 1px), linear-gradient(to bottom, rgba(255,255,255,0.18) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />

      {/* Non-interactive reference guide showing where the 9-slot Hotbar sits */}
      <div
        className="fixed left-1/2 pointer-events-none border border-dashed border-white/40 bg-black/35 flex items-center justify-center text-[10px] font-bold text-stone-300"
        style={{
          bottom: 'max(8px, env(safe-area-inset-bottom))',
          width: 344,
          height: 44,
          transform: guiScale !== 1 ? `translateX(-50%) scale(${guiScale})` : 'translateX(-50%)',
          transformOrigin: 'bottom center',
        }}
      >
        Hotbar Reference Zone
      </div>

      {/* Compact Top/Center Editor Action Bar */}
      <div
        className="fixed left-1/2 -translate-x-1/2 z-50 flex flex-wrap items-center justify-center gap-2 bg-[#171a21]/95 border-2 border-[#4e5666] px-3 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.85)] max-w-[94vw]"
        style={{ top: 'max(46px, calc(env(safe-area-inset-top) + 40px))' }}
      >
        <div className="flex items-center gap-2 text-xs text-white pr-1">
          <span className="font-bold text-[#93c5fd] whitespace-nowrap">HUD Layout Editor</span>
          <span className="text-stone-400 hidden sm:inline">·</span>
          <span className="text-stone-200 tabular-nums whitespace-nowrap hidden sm:inline">
            {selectedMeta.label}: {Math.round(selectedPos.x * 100)}%, {Math.round(selectedPos.y * 100)}%
          </span>
        </div>

        <button
          type="button"
          data-testid="btn-hud-save"
          onClick={handleSave}
          className="mc-btn-green px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <Save className="w-3.5 h-3.5" />
          <span>Save Layout</span>
        </button>

        <button
          type="button"
          data-testid="btn-hud-reset"
          onClick={handleResetDefault}
          className="mc-btn px-3 py-1.5 text-xs font-bold flex items-center gap-1.5 cursor-pointer whitespace-nowrap"
        >
          <RotateCcw className="w-3.5 h-3.5" />
          <span>Reset to Default</span>
        </button>

        <button
          type="button"
          data-testid="btn-hud-cancel"
          onClick={onCancel}
          className="mc-btn-danger px-2.5 py-1.5 text-xs font-bold flex items-center gap-1 cursor-pointer whitespace-nowrap"
        >
          <X className="w-3.5 h-3.5" />
          <span>Cancel</span>
        </button>
      </div>

      {/* Draggable Interactive Blue Bounding Boxes */}
      {TOUCH_HUD_ELEMENT_IDS.map((id) => {
        const meta = TOUCH_HUD_BASE_DIMS[id];
        const scale = getScaleForElement(id);
        const rect = resolveTouchHudElementRect(
          draftLayout[id],
          meta.width,
          meta.height,
          scale,
          viewport.width,
          viewport.height,
          insets,
        );
        const isSelected = selectedId === id;

        return (
          <div
            key={id}
            data-testid={`hud-editor-item-${id}`}
            onPointerDown={(e) => handlePointerDown(id, rect, e)}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerEnd}
            onPointerCancel={handlePointerEnd}
            style={{
              left: rect.left,
              top: rect.top,
              width: meta.width,
              height: meta.height,
              transform: `scale(${scale})`,
              transformOrigin: 'center center',
              touchAction: 'none',
            }}
            className={`fixed cursor-grab active:cursor-grabbing flex items-center justify-center border-2 transition-colors ${
              isSelected
                ? 'border-[#60a5fa] bg-[#2563eb]/25 shadow-[0_0_0_2px_rgba(255,255,255,0.8)] z-40'
                : 'border-[#3b82f6] bg-[#3b82f6]/15 z-30'
            }`}
          >
            {renderPreviewContent(id)}

            {/* Blue bounding box label tag */}
            <span className="pointer-events-none absolute -top-4 left-0 bg-[#1d4ed8] border border-[#93c5fd] px-1 py-0 text-[9px] font-bold text-white leading-tight whitespace-nowrap">
              {meta.label}
            </span>
          </div>
        );
      })}
    </div>
  );
};
