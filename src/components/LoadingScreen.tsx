import React from 'react';

interface LoadingScreenProps {
  progress: number;
  label: string;
  dirtBg: string;
}

export const LoadingScreen: React.FC<LoadingScreenProps> = ({ progress, label, dirtBg }) => {
  const clamped = Math.max(0, Math.min(100, Math.round(progress)));
  const bgStyle: React.CSSProperties | undefined = dirtBg
    ? {
        backgroundImage: `linear-gradient(rgba(12, 10, 9, 0.72), rgba(12, 10, 9, 0.82)), url(${dirtBg})`,
        backgroundRepeat: 'repeat',
        backgroundSize: '64px 64px',
      }
    : undefined;

  return (
    <div
      data-testid="loading-screen"
      style={bgStyle}
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
      className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-[#1c1612] px-6 text-white select-none pixelated"
    >
      <div className="w-full max-w-md flex flex-col items-center">
        <div className="text-3xl sm:text-4xl font-black tracking-[0.16em] text-[#e6e6e1] mc-text-shadow mb-6">
          WHAT A CRAFT
        </div>

        <p className="text-xs sm:text-sm font-bold text-stone-200 mc-text-shadow text-center">
          {label}
        </p>

        {/* Classic dark-bordered Minecraft progress bar */}
        <div className="w-full h-4 mt-3 bg-[#101216] border-2 border-[#6e737c] p-0.5 shadow-[0_6px_18px_rgba(0,0,0,0.7)]">
          <div
            className="h-full bg-[#5ab841] transition-[width] duration-150"
            style={{ width: `${clamped}%` }}
          />
        </div>

        <div className="mt-2 text-[11px] font-bold text-stone-400 tabular-nums mc-text-shadow">
          {clamped}%
        </div>
      </div>
    </div>
  );
};
