import React from 'react';
import { WorldStats } from '../game/blocks';

interface DeathModalProps {
  stats: WorldStats;
  onRespawn: () => void;
  onQuitToTitle: () => void;
  onUiHover: () => void;
  onUiClick: () => void;
}

export const DeathModal: React.FC<DeathModalProps> = ({
  stats,
  onRespawn,
  onQuitToTitle,
  onUiHover,
  onUiClick,
}) => {
  return (
    <div
      className="fixed inset-0 z-40 flex flex-col items-center justify-center bg-[#5a1414]/78 px-4 text-center"
      data-testid="death-screen"
      onMouseDown={(e) => e.stopPropagation()}
      onMouseUp={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <h2 className="text-4xl sm:text-5xl font-black text-white mc-text-shadow tracking-wide">
        You Died!
      </h2>

      <p className="mt-3 text-sm sm:text-base text-stone-100 mc-text-shadow">
        Score:{' '}
        <span className="text-[#ffff66] font-bold tabular-nums">
          {stats.blocksBroken * 10 + stats.blocksPlaced * 5 + stats.itemsCrafted * 25}
        </span>
      </p>

      <div className="mt-8 w-full max-w-[340px] space-y-3">
        <button
          type="button"
          data-start="true"
          data-testid="btn-respawn"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            onRespawn();
          }}
          className="mc-btn w-full py-3 text-base font-bold cursor-pointer"
        >
          Respawn
        </button>

        <button
          type="button"
          data-testid="btn-death-title"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            onQuitToTitle();
          }}
          className="mc-btn w-full py-2.5 text-sm font-bold cursor-pointer"
        >
          Back to Title Screen
        </button>
      </div>
    </div>
  );
};
