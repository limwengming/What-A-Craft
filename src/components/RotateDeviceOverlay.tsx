import React from 'react';
import { Maximize2, X } from 'lucide-react';

interface RotateDeviceOverlayProps {
  visible: boolean;
}

export const RotateDeviceOverlay: React.FC<RotateDeviceOverlayProps> = ({ visible }) => {
  if (!visible) return null;

  return (
    <div
      data-testid="rotate-device-overlay"
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#0c0e13]/96 px-6 text-center select-none"
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.preventDefault()}
    >
      <div className="mc-panel max-w-sm w-full px-6 py-7 flex flex-col items-center gap-5 border-2 border-[#4d535e]">
        {/* Animated rotate-phone icon */}
        <div className="relative w-20 h-20 flex items-center justify-center">
          <div className="animate-rotate-phone">
            <svg
              viewBox="0 0 48 64"
              className="w-14 h-16 drop-shadow-[0_4px_12px_rgba(0,0,0,0.85)]"
              aria-hidden="true"
            >
              <rect x="6" y="4" width="36" height="56" rx="5" fill="#1e222b" stroke="#c8d0dc" strokeWidth="3" />
              <rect x="11" y="12" width="26" height="38" fill="#4f9b42" />
              <rect x="11" y="12" width="26" height="16" fill="#6ab5f2" />
              <rect x="11" y="28" width="26" height="6" fill="#5aa844" />
              <rect x="11" y="34" width="26" height="16" fill="#7c5636" />
              <rect x="20" y="7" width="8" height="2" rx="1" fill="#9ca3af" />
              <circle cx="24" cy="55" r="2.2" fill="#d1d5db" />
            </svg>
          </div>
        </div>

        <div className="space-y-2">
          <div className="text-xs font-extrabold uppercase tracking-[0.22em] text-[#ffd94a] mc-text-shadow">
            Landscape Required
          </div>
          <h2 className="text-lg font-extrabold text-white mc-text-shadow leading-snug">
            Please rotate your device to landscape to play What a Craft
          </h2>
          <p className="text-xs text-stone-300 leading-relaxed">
            Turn your phone sideways to unlock the full widescreen viewport and touch controls.
          </p>
        </div>
      </div>
    </div>
  );
};

interface MobileFullscreenPromptProps {
  visible: boolean;
  onEnterFullscreen: () => void;
  onDismiss: () => void;
}

export const MobileFullscreenPrompt: React.FC<MobileFullscreenPromptProps> = ({
  visible,
  onEnterFullscreen,
  onDismiss,
}) => {
  if (!visible) return null;

  return (
    <div
      data-testid="mobile-fullscreen-prompt"
      className="fixed top-2.5 left-1/2 -translate-x-1/2 z-40 pointer-events-auto flex items-center gap-2 bg-[#14171d]/94 border-2 border-[#6b7280] px-3 py-1.5 shadow-[0_8px_24px_rgba(0,0,0,0.75)] max-w-[92vw]"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
    >
      <Maximize2 className="w-4 h-4 text-[#ffd94a] shrink-0" />
      <span className="text-xs font-bold text-stone-100 mc-text-shadow whitespace-nowrap">
        Landscape ready — play in Fullscreen?
      </span>
      <button
        type="button"
        data-testid="mobile-fullscreen-enter-btn"
        onClick={onEnterFullscreen}
        className="mc-btn px-2.5 py-1 text-[11px] font-bold text-[#ffff90] cursor-pointer shrink-0"
      >
        Enter Fullscreen
      </button>
      <button
        type="button"
        aria-label="Dismiss fullscreen prompt"
        onClick={onDismiss}
        className="p-1 text-stone-300 hover:text-white cursor-pointer shrink-0"
      >
        <X className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
