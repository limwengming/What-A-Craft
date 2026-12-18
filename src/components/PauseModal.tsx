import React, { useState } from 'react';
import { Award, CheckCircle2, Lock } from 'lucide-react';
import {
  ADVANCEMENT_TIER_META,
  ADVANCEMENTS,
  BlockId,
  Difficulty,
  getDifficultyLabel,
  WorldStats,
} from '../game/blocks';
import { EngineSettings } from '../game/VoxelEngine';
import { OptionsPanel } from './OptionsPanel';

type PauseSubView = 'menu' | 'advancements' | 'statistics' | 'options';

interface PauseModalProps {
  worldName: string;
  seed: string;
  settings: EngineSettings;
  difficulty?: Difficulty;
  difficultyDisabled?: boolean;
  onChangeDifficulty?: (next: Difficulty) => void;
  isFullscreen: boolean;
  stats: WorldStats;
  unlockedAdvancements: string[];
  blockIcons: Record<BlockId, string>;
  hidden?: boolean;
  onResume: () => void;
  onUpdateSettings: (partial: Partial<EngineSettings>) => void;
  onToggleFullscreen: () => void;
  onOpenHudEditor?: () => void;
  onSaveAndQuit: () => void;
  onUiHover: () => void;
  onUiClick: () => void;
}

function formatDuration(sec: number): string {
  const s = Math.max(0, Math.floor(sec));
  const mins = Math.floor(s / 60);
  const rem = s % 60;
  return mins > 0 ? `${mins}m ${rem}s` : `${rem}s`;
}

const stopEvents = {
  onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
  onMouseUp: (e: React.MouseEvent) => e.stopPropagation(),
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
  onContextMenu: (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  },
};

export const PauseModal: React.FC<PauseModalProps> = ({
  worldName,
  seed,
  settings,
  difficulty,
  difficultyDisabled = false,
  onChangeDifficulty,
  isFullscreen,
  stats,
  unlockedAdvancements,
  blockIcons,
  hidden = false,
  onResume,
  onUpdateSettings,
  onToggleFullscreen,
  onOpenHudEditor,
  onSaveAndQuit,
  onUiHover,
  onUiClick,
}) => {
  const [view, setView] = useState<PauseSubView>('menu');

  if (hidden) {
    return null;
  }

  if (view === 'advancements') {
    return (
      <div
        className="fixed inset-0 z-30 bg-black/72 mc-scroll-overlay mc-safe-area"
        data-testid="pause-advancements"
        {...stopEvents}
      >
        <div className="w-full min-h-full flex items-center justify-center py-2">
        <div className="mc-options-card w-full max-w-2xl bg-[#24272e] border-2 border-[#5c616b] p-3 sm:p-5 text-white shadow-[0_18px_48px_rgba(0,0,0,0.8)]">
          <div className="flex items-center justify-between pb-2 sm:pb-3 border-b border-white/15">
            <div className="flex items-center gap-2">
              <Award className="w-5 h-5 text-[#ffd94a]" />
              <h2 className="text-base sm:text-lg font-bold mc-text-shadow">Advancements</h2>
            </div>
            <span className="text-xs font-bold text-[#ffd94a] tabular-nums">
              {unlockedAdvancements.length} / {ADVANCEMENTS.length} Unlocked
            </span>
          </div>

          <div className="mt-2.5 sm:mt-4 grid grid-cols-1 sm:grid-cols-2 gap-2 sm:gap-2.5 max-h-[54dvh] overflow-y-auto pr-1">
            {ADVANCEMENTS.map((adv) => {
              const unlocked = unlockedAdvancements.includes(adv.id);
              const meta = ADVANCEMENT_TIER_META[adv.tier];
              return (
                <div
                  key={adv.id}
                  style={{
                    borderColor: unlocked ? meta.borderHex : '#3d414a',
                    backgroundColor: unlocked ? meta.bgHex : '#1a1d22',
                  }}
                  className={`flex items-start gap-3 p-3 border-2 ${
                    unlocked ? 'opacity-100' : 'opacity-80'
                  }`}
                >
                  <img
                    src={blockIcons[adv.iconBlock]}
                    alt=""
                    className={`w-8 h-8 pixelated shrink-0 mt-0.5 ${unlocked ? '' : 'grayscale opacity-70'}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-1">
                      <span className="text-xs font-bold text-white truncate">{adv.title}</span>
                      {unlocked ? (
                        <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: meta.accentHex }} />
                      ) : (
                        <Lock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                      )}
                    </div>
                    <div
                      className="text-[10px] font-bold uppercase tracking-wider mt-0.5"
                      style={{ color: meta.accentHex }}
                    >
                      {meta.label} · {meta.difficulty}
                    </div>
                    <p className="mt-0.5 text-[11px] text-stone-300 leading-snug">{adv.description}</p>
                  </div>
                </div>
              );
            })}
          </div>

          <button
            type="button"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('menu');
            }}
            className="mc-btn mc-modal-btn w-full mt-3 sm:mt-5 py-2.5 text-sm font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
        </div>
      </div>
    );
  }

  if (view === 'statistics') {
    const rows: Array<[string, string]> = [
      ['World Name', worldName],
      ['World Seed', seed],
      ['Difficulty', getDifficultyLabel(difficulty ?? settings.difficulty)],
      ['Blocks Broken', String(stats.blocksBroken)],
      ['Blocks Placed', String(stats.blocksPlaced)],
      ['Items Crafted', String(stats.itemsCrafted)],
      ['Items Smelted', String(stats.itemsSmelted ?? 0)],
      ['Mobs Slain', String(stats.mobsSlain ?? 0)],
      ['TNT Detonated', String(stats.tntDetonated)],
      ['Distance Walked', `${stats.distanceWalked.toFixed(1)} m`],
      ['Distance Sprinted', `${stats.distanceSprinted.toFixed(1)} m`],
      ['Time Played', formatDuration(stats.playTimeSec)],
    ];

    return (
      <div
        className="fixed inset-0 z-30 bg-black/72 mc-scroll-overlay mc-safe-area"
        data-testid="pause-statistics"
        {...stopEvents}
      >
        <div className="w-full min-h-full flex items-center justify-center py-2">
        <div className="mc-options-card w-full max-w-md bg-[#24272e] border-2 border-[#5c616b] p-3 sm:p-5 text-white shadow-[0_18px_48px_rgba(0,0,0,0.8)]">
          <h2 className="text-base sm:text-lg font-bold text-center mc-text-shadow pb-2 sm:pb-3 border-b border-white/15">
            Statistics
          </h2>

          <div className="mt-2 sm:mt-3 divide-y divide-white/10 max-h-[56dvh] overflow-y-auto pr-1">
            {rows.map(([label, val]) => (
              <div key={label} className="flex items-center justify-between py-1.5 sm:py-2 text-xs sm:text-sm">
                <span className="text-stone-300">{label}</span>
                <span className="font-bold text-white tabular-nums">{val}</span>
              </div>
            ))}
          </div>

          <button
            type="button"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('menu');
            }}
            className="mc-btn mc-modal-btn w-full mt-3 sm:mt-5 py-2.5 text-sm font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
        </div>
      </div>
    );
  }

  if (view === 'options') {
    return (
      <div
        className="fixed inset-0 z-30 bg-black/72 mc-scroll-overlay mc-safe-area"
        data-testid="pause-options"
        {...stopEvents}
      >
        <div className="w-full min-h-full flex items-center justify-center py-2">
        <div className="mc-options-card w-full max-w-2xl bg-[#24272e] border-2 border-[#5c616b] p-3 sm:p-5 text-white shadow-[0_18px_48px_rgba(0,0,0,0.8)]">
          <h2 className="text-base sm:text-lg font-bold text-center mc-text-shadow pb-2 sm:pb-3 border-b border-white/15">
            Options
          </h2>

          <div className="mt-2.5 sm:mt-4">
            <OptionsPanel
              settings={settings}
              difficulty={difficulty}
              difficultyDisabled={difficultyDisabled}
              onChangeDifficulty={onChangeDifficulty}
              isFullscreen={isFullscreen}
              onUpdateSettings={onUpdateSettings}
              onToggleFullscreen={onToggleFullscreen}
              onOpenHudEditor={onOpenHudEditor}
              onUiHover={onUiHover}
              onUiClick={onUiClick}
            />
          </div>

          <button
            type="button"
            data-testid="btn-pause-options-done"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('menu');
            }}
            className="mc-btn mc-modal-btn w-full mt-3 sm:mt-5 py-2.5 text-sm font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
        </div>
      </div>
    );
  }

  // Main Pause Screen (Classic Minecraft Game Menu)
  return (
    <div
      className="fixed inset-0 z-30 bg-black/68 mc-scroll-overlay mc-safe-area"
      data-testid="pause-menu"
      {...stopEvents}
    >
      <div className="w-full min-h-full flex flex-col items-center justify-center py-2">
      <div className="mc-pause-header text-center mb-4 sm:mb-6">
        <div className="mc-pause-brand text-2xl sm:text-3xl font-black tracking-[0.12em] text-[#f0f0ec] mc-text-shadow">
          WHAT A CRAFT
        </div>
        <h2 className="text-xs sm:text-sm font-bold text-stone-300 mc-text-shadow mt-0.5 tracking-wide uppercase">
          Game Menu
        </h2>
      </div>

      <div className="mc-pause-menu w-full max-w-[360px] space-y-2.5 sm:space-y-3">
        <button
          type="button"
          data-testid="btn-back-to-game"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            onResume();
          }}
          className="mc-btn mc-modal-btn w-full py-2.5 text-sm sm:text-base font-bold cursor-pointer"
        >
          Back to Game
        </button>

        <div className="grid grid-cols-2 gap-2 sm:gap-3">
          <button
            type="button"
            data-testid="btn-advancements"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('advancements');
            }}
            className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Advancements
          </button>

          <button
            type="button"
            data-testid="btn-statistics"
            onMouseEnter={onUiHover}
            onClick={() => {
              onUiClick();
              setView('statistics');
            }}
            className="mc-btn mc-modal-btn py-2.5 text-sm font-bold cursor-pointer"
          >
            Statistics
          </button>
        </div>

        <button
          type="button"
          data-testid="btn-pause-options"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            setView('options');
          }}
          className="mc-btn mc-modal-btn w-full py-2.5 text-sm sm:text-base font-bold cursor-pointer"
        >
          Options...
        </button>

        <button
          type="button"
          data-testid="btn-save-quit"
          onMouseEnter={onUiHover}
          onClick={() => {
            onUiClick();
            setView('menu');
            onSaveAndQuit();
          }}
          className="mc-btn mc-modal-btn w-full py-2.5 text-sm sm:text-base font-bold cursor-pointer"
        >
          Back to Title Screen
        </button>
      </div>
      </div>
    </div>
  );
};
