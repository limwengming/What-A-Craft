import React, { useState } from 'react';
import { Award, CheckCircle2, Lock, X } from 'lucide-react';
import {
  ADVANCEMENT_TIER_META,
  ADVANCEMENTS,
  AdvancementTier,
  BlockId,
} from '../game/blocks';

interface AdvancementsModalProps {
  unlockedAdvancements: string[];
  blockIcons: Record<BlockId, string>;
  onUiClick: () => void;
  onClose: () => void;
}

const TIER_ORDER: AdvancementTier[] = ['bronze', 'silver', 'gold', 'diamond'];

const stopEvents = {
  onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
  onMouseUp: (e: React.MouseEvent) => e.stopPropagation(),
  onClick: (e: React.MouseEvent) => e.stopPropagation(),
  onContextMenu: (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
  },
};

export const AdvancementsModal: React.FC<AdvancementsModalProps> = ({
  unlockedAdvancements,
  blockIcons,
  onUiClick,
  onClose,
}) => {
  const [tierFilter, setTierFilter] = useState<'all' | AdvancementTier>('all');

  const unlockedSet = new Set(unlockedAdvancements);
  const filtered =
    tierFilter === 'all'
      ? ADVANCEMENTS
      : ADVANCEMENTS.filter((a) => a.tier === tierFilter);

  return (
    <div
      data-testid="advancements-modal"
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 px-3 py-4 select-none"
      {...stopEvents}
    >
      <div className="w-full max-w-3xl max-h-[88vh] flex flex-col bg-[#22252c] border-2 border-[#5c626e] text-white shadow-[0_20px_54px_rgba(0,0,0,0.85)]">
        {/* Header */}
        <div className="flex items-center justify-between px-5 py-3.5 bg-[#191c22] border-b border-white/12">
          <div className="flex items-center gap-2.5">
            <Award className="w-5 h-5 text-[#ffd94a]" />
            <div>
              <h2 className="text-base sm:text-lg font-bold mc-text-shadow leading-tight">
                Advancements
              </h2>
              <p className="text-[11px] text-stone-400">
                Complete milestones across Bronze, Silver, Gold, and Diamond tiers
              </p>
            </div>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs font-bold text-[#ffd94a] tabular-nums">
              {unlockedAdvancements.length} / {ADVANCEMENTS.length} Unlocked
            </span>
            <button
              type="button"
              data-testid="btn-close-advancements"
              onClick={() => {
                onUiClick();
                onClose();
              }}
              className="mc-btn p-1.5 cursor-pointer"
              title="Close (L or Esc)"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Tier Summary & Filter Tabs */}
        <div className="px-5 py-2.5 bg-[#1c1f26] border-b border-white/10 flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => {
              onUiClick();
              setTierFilter('all');
            }}
            className={`px-2.5 py-1 text-xs font-bold border cursor-pointer ${
              tierFilter === 'all'
                ? 'bg-[#3c4352] border-white text-white'
                : 'bg-[#171a20] border-[#3d424d] text-stone-300 hover:text-white'
            }`}
          >
            All ({unlockedAdvancements.length}/{ADVANCEMENTS.length})
          </button>

          {TIER_ORDER.map((tier) => {
            const meta = ADVANCEMENT_TIER_META[tier];
            const total = ADVANCEMENTS.filter((a) => a.tier === tier).length;
            const done = ADVANCEMENTS.filter((a) => a.tier === tier && unlockedSet.has(a.id)).length;
            const active = tierFilter === tier;
            return (
              <button
                key={tier}
                type="button"
                data-testid={`adv-filter-${tier}`}
                onClick={() => {
                  onUiClick();
                  setTierFilter(tier);
                }}
                style={{
                  borderColor: active ? meta.accentHex : meta.borderHex,
                  backgroundColor: active ? meta.bgHex : '#171a20',
                  color: meta.accentHex,
                }}
                className="px-2.5 py-1 text-xs font-bold border cursor-pointer tabular-nums"
              >
                {meta.label} ({done}/{total})
              </button>
            );
          })}
        </div>

        {/* Advancement Cards Grid */}
        <div className="p-4 sm:p-5 overflow-y-auto grid grid-cols-1 sm:grid-cols-2 gap-3">
          {filtered.map((adv) => {
            const unlocked = unlockedSet.has(adv.id);
            const meta = ADVANCEMENT_TIER_META[adv.tier];
            const icon = blockIcons[adv.iconBlock];

            return (
              <div
                key={adv.id}
                data-testid={`advancement-card-${adv.id}`}
                data-unlocked={unlocked ? 'true' : 'false'}
                data-tier={adv.tier}
                style={{
                  borderColor: unlocked ? meta.borderHex : '#3a3f4a',
                  backgroundColor: unlocked ? meta.bgHex : '#181b21',
                }}
                className={`flex items-start gap-3 p-3 border-2 transition-opacity ${
                  unlocked ? 'opacity-100' : 'opacity-82'
                }`}
              >
                <div
                  style={{
                    borderColor: unlocked ? meta.accentHex : '#464b56',
                  }}
                  className="w-11 h-11 shrink-0 flex items-center justify-center bg-black/45 border-2"
                >
                  {icon && (
                    <img
                      src={icon}
                      alt=""
                      className={`w-8 h-8 pixelated ${unlocked ? '' : 'grayscale opacity-65'}`}
                      draggable={false}
                    />
                  )}
                </div>

                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-sm font-bold text-white mc-text-shadow truncate">
                      {adv.title}
                    </span>
                    {unlocked ? (
                      <CheckCircle2 className="w-4 h-4 shrink-0" style={{ color: meta.accentHex }} />
                    ) : (
                      <Lock className="w-3.5 h-3.5 text-stone-400 shrink-0" />
                    )}
                  </div>

                  <div className="mt-0.5 flex items-center gap-2">
                    <span
                      className="text-[10px] font-bold uppercase tracking-wider"
                      style={{ color: meta.accentHex }}
                    >
                      {meta.label} · {meta.difficulty}
                    </span>
                    {unlocked && (
                      <span className="text-[10px] font-bold text-[#7ef28d] uppercase">
                        Completed
                      </span>
                    )}
                  </div>

                  <p className="mt-1 text-xs text-stone-300 leading-snug">{adv.description}</p>
                </div>
              </div>
            );
          })}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 bg-[#191c22] border-t border-white/12 flex items-center justify-between gap-3">
          <span className="text-[11px] text-stone-400">Press L or Esc to resume playing</span>
          <button
            type="button"
            onClick={() => {
              onUiClick();
              onClose();
            }}
            className="mc-btn px-6 py-2 text-xs sm:text-sm font-bold cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
