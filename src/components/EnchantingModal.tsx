import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Sparkles, X } from 'lucide-react';
import { BlockId, getBlockDef, InventorySlot } from '../game/blocks';
import {
  EnchantmentOffer,
  formatEnchantmentName,
  getEnchantmentOffers,
  isSlotEnchanted,
  performEnchantTransaction,
} from '../game/enchanting';

interface EnchantingModalProps {
  pos: [number, number, number];
  inventory: Array<InventorySlot | null>;
  xpLevel: number;
  blockIcons: Record<BlockId, string>;
  guiScale?: number;
  onUpdateInventory: (next: Array<InventorySlot | null>) => void;
  onApplyEnchantResult: (nextSlot: InventorySlot, nextXpLevel: number) => void;
  onRegisterCloseFlush?: (fn: (() => void) | null) => void;
  onUiClick: () => void;
  onClose: () => void;
}

const RUNE_TEXTS = [
  'ᛟ ᚲ ᚱ ᚨ ᚠ ᛏ   ᚨ ᚱ ᚲ ᚨ ᚾ ᚨ',
  'ᛊ ᚺ ᚨ ᚱ ᛈ   ᚹ ᛁ ᛚ ᛚ   ᛟ ᚠ   ᛊ ᛏ ᛟ ᚾ ᛖ',
  'ᛖ ᚾ ᛞ ᛖ ᚱ   ᚹ ᛟ ᛁ ᛞ   ᛖ ᛗ ᛈ ᛟ ᚹ ᛖ ᚱ',
];

export const EnchantingModal: React.FC<EnchantingModalProps> = ({
  inventory,
  xpLevel,
  blockIcons,
  guiScale = 1,
  onUpdateInventory,
  onApplyEnchantResult,
  onRegisterCloseFlush,
  onUiClick,
  onClose,
}) => {
  const [targetSlot, setTargetSlot] = useState<InventorySlot | null>(null);
  const [sourceIndex, setSourceIndex] = useState<number | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const invRef = useRef(inventory);
  invRef.current = inventory;
  const targetRef = useRef<InventorySlot | null>(null);
  targetRef.current = targetSlot;
  const sourceIdxRef = useRef<number | null>(null);
  sourceIdxRef.current = sourceIndex;
  const flushRef = useRef<() => void>(() => {});

  const offers = useMemo<EnchantmentOffer[]>(
    () => getEnchantmentOffers(targetSlot, xpLevel),
    [targetSlot, xpLevel],
  );

  const returnTargetToInventory = useCallback(() => {
    const held = targetRef.current;
    if (!held) return;
    const nextInv: Array<InventorySlot | null> = invRef.current.map((s) =>
      s ? { ...s, enchantments: s.enchantments ? [...s.enchantments] : undefined } : null,
    );
    const prefIdx = sourceIdxRef.current;
    if (prefIdx !== null && prefIdx >= 0 && prefIdx < nextInv.length && !nextInv[prefIdx]) {
      nextInv[prefIdx] = held;
    } else {
      const emptyIdx = nextInv.findIndex((s) => s === null);
      if (emptyIdx >= 0) {
        nextInv[emptyIdx] = held;
      } else {
        // Fallback: replace slot 0 if somehow full (should not happen since item came from inventory)
        nextInv[0] = held;
      }
    }
    targetRef.current = null;
    sourceIdxRef.current = null;
    setTargetSlot(null);
    setSourceIndex(null);
    invRef.current = nextInv;
    onUpdateInventory(nextInv);
  }, [onUpdateInventory]);

  flushRef.current = returnTargetToInventory;

  useEffect(() => {
    onRegisterCloseFlush?.(returnTargetToInventory);
    return () => onRegisterCloseFlush?.(null);
  }, [onRegisterCloseFlush, returnTargetToInventory]);

  useEffect(() => {
    return () => {
      flushRef.current();
    };
  }, []);

  const handlePlaceFromInventory = (invIdx: number) => {
    const clicked = invRef.current[invIdx];
    if (!clicked) {
      // Empty slot clicked while an item is on the table -> return it directly to that slot
      const held = targetRef.current;
      if (!held) return;
      const nextInv: Array<InventorySlot | null> = invRef.current.map((s) =>
        s ? { ...s, enchantments: s.enchantments ? [...s.enchantments] : undefined } : null,
      );
      nextInv[invIdx] = held;
      targetRef.current = null;
      sourceIdxRef.current = null;
      setTargetSlot(null);
      setSourceIndex(null);
      invRef.current = nextInv;
      onUpdateInventory(nextInv);
      setStatusMessage(null);
      onUiClick();
      return;
    }

    const canOffer = getEnchantmentOffers(clicked, xpLevel).length > 0;
    if (!canOffer) {
      setStatusMessage(`${getBlockDef(clicked.id).name} cannot be enchanted. Place a Sword, Tool, or Armor piece.`);
      onUiClick();
      return;
    }

    const prevHeld = targetRef.current;
    const nextInv: Array<InventorySlot | null> = invRef.current.map((s) =>
      s ? { ...s, enchantments: s.enchantments ? [...s.enchantments] : undefined } : null,
    );
    nextInv[invIdx] = prevHeld;
    const nextTarget: InventorySlot = {
      ...clicked,
      enchantments: clicked.enchantments ? clicked.enchantments.map((e) => ({ ...e })) : undefined,
    };
    targetRef.current = nextTarget;
    sourceIdxRef.current = invIdx;
    setTargetSlot(nextTarget);
    setSourceIndex(invIdx);
    invRef.current = nextInv;
    onUpdateInventory(nextInv);
    setStatusMessage(null);
    onUiClick();
  };

  const handleReturnTarget = () => {
    if (!targetRef.current) return;
    returnTargetToInventory();
    setStatusMessage(null);
    onUiClick();
  };

  const handleSelectOffer = (offer: EnchantmentOffer) => {
    const held = targetRef.current;
    if (!held) return;
    const res = performEnchantTransaction(
      held,
      offer.tier,
      { xpLevel, xpProgress: 0, xpTotal: 0 },
      false,
    );
    if (!res.ok || !res.nextSlot) {
      setStatusMessage(res.reason ?? 'Cannot apply enchantment.');
      onUiClick();
      return;
    }
    targetRef.current = res.nextSlot;
    setTargetSlot(res.nextSlot);
    onApplyEnchantResult(res.nextSlot, res.nextXp.xpLevel);
    setStatusMessage(`Imbued ${offer.label}! (${offer.effectSummary})`);
  };

  const handleSafeClose = () => {
    returnTargetToInventory();
    onUiClick();
    onClose();
  };

  const targetDef = targetSlot ? getBlockDef(targetSlot.id) : null;
  const targetEnchanted = isSlotEnchanted(targetSlot);

  const renderInvSlot = (slot: InventorySlot | null, idx: number, prefix: string) => {
    const def = slot ? getBlockDef(slot.id) : null;
    const enchantable = slot ? getEnchantmentOffers(slot, xpLevel).length > 0 : false;
    const enchanted = isSlotEnchanted(slot);
    return (
      <button
        key={`${prefix}-${idx}`}
        type="button"
        data-testid={`enchant-inv-${idx}`}
        onClick={() => handlePlaceFromInventory(idx)}
        title={
          def
            ? enchanted && slot?.enchantments
              ? `${def.name} — ${slot.enchantments.map((e) => formatEnchantmentName(e.type, e.level)).join(', ')}`
              : enchantable
                ? `${def.name} (Click to place on Enchanting Table)`
                : def.name
            : 'Empty Slot'
        }
        className={`mc-slot relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center cursor-pointer select-none ${
          enchantable ? 'ring-1 ring-[#a855f7]/70' : ''
        } ${enchanted ? 'mc-glint-slot' : ''}`}
      >
        {slot && blockIcons[slot.id] && (
          <img
            src={blockIcons[slot.id]}
            alt={def?.name ?? 'Item'}
            className="w-7 h-7 pixelated pointer-events-none"
            draggable={false}
          />
        )}
        {enchanted && <span className="mc-glint" />}
        {slot && slot.count > 1 && (
          <span className="absolute bottom-0.5 right-1 text-[10px] font-bold text-white mc-text-shadow tabular-nums leading-none pointer-events-none">
            {slot.count}
          </span>
        )}
      </button>
    );
  };

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/70 px-3 py-4 select-none"
      data-testid="enchanting-modal"
      onMouseDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="mc-gui-panel w-full max-w-2xl max-h-[94vh] overflow-y-auto p-3 sm:p-4 text-[#262626]"
        style={{
          transform: guiScale < 1 ? `scale(${guiScale})` : undefined,
          transformOrigin: 'center center',
        }}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b-2 border-[#7b7b7b]">
          <div className="flex items-center gap-2">
            <Sparkles className="w-5 h-5 text-[#7e22ce]" />
            <h2 className="text-base sm:text-lg font-bold tracking-tight">Enchanting Table</h2>
            <span
              data-testid="enchant-xp-level"
              className="bg-[#1b2e14] border border-[#4d9c2a] text-[#9ef566] px-2 py-0.5 text-xs font-bold tabular-nums"
            >
              XP Level: {xpLevel}
            </span>
          </div>
          <button
            type="button"
            data-testid="btn-close-enchanting"
            onClick={handleSafeClose}
            className="mc-btn px-2 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
          >
            <X className="w-4 h-4" />
            <span>Close</span>
          </button>
        </div>

        {/* Table Top: Item Pedestal + 3 Tiered Enchantment Offers */}
        <div className="mt-3 grid grid-cols-1 sm:grid-cols-[150px_1fr] gap-3 items-stretch">
          {/* Pedestal Slot */}
          <div className="bg-[#23192d] border-2 border-[#4c1d95] p-3 flex flex-col items-center justify-center gap-2 text-center">
            <div className="text-[10px] font-bold uppercase tracking-wider text-[#d8b4fe]">
              Item To Enchant
            </div>
            <button
              type="button"
              data-testid="enchant-target-slot"
              onClick={handleReturnTarget}
              title={targetDef ? `${targetDef.name} (Click to return to inventory)` : 'Click a Sword, Tool, or Armor below'}
              className={`mc-slot relative w-14 h-14 flex items-center justify-center cursor-pointer ${
                targetEnchanted ? 'mc-glint-slot ring-2 ring-[#d946ef]' : 'ring-1 ring-[#7e22ce]'
              }`}
            >
              {targetSlot && blockIcons[targetSlot.id] ? (
                <img
                  src={blockIcons[targetSlot.id]}
                  alt={targetDef?.name ?? 'Item'}
                  className="w-10 h-10 pixelated pointer-events-none"
                  draggable={false}
                />
              ) : (
                <Sparkles className="w-6 h-6 text-[#6b21a8]/55 pointer-events-none" />
              )}
              {targetEnchanted && <span className="mc-glint" />}
            </button>
            <div className="min-h-[28px] flex flex-col items-center justify-center">
              {targetDef ? (
                <>
                  <span className="text-xs font-bold text-white leading-tight">{targetDef.name}</span>
                  {targetSlot?.enchantments && targetSlot.enchantments.length > 0 && (
                    <span className="text-[10px] font-bold text-[#e879f9] leading-tight mt-0.5">
                      {targetSlot.enchantments
                        .map((e) => formatEnchantmentName(e.type, e.level))
                        .join(' · ')}
                    </span>
                  )}
                </>
              ) : (
                <span className="text-[10px] text-stone-300 leading-tight">
                  Click any Sword, Tool, or Armor below
                </span>
              )}
            </div>
          </div>

          {/* 3 Enchantment Offer Tiers */}
          <div className="bg-[#3d3126] border-2 border-[#1f1812] p-2 flex flex-col gap-1.5 justify-center">
            {offers.length > 0 ? (
              offers.map((offer, idx) => {
                const canAfford = xpLevel >= offer.costLevels;
                const alreadyHas =
                  targetSlot?.enchantments?.some(
                    (e) =>
                      e.type === offer.enchantment.type &&
                      e.level >= offer.enchantment.level,
                  ) ?? false;
                const disabled = !canAfford || alreadyHas;
                return (
                  <button
                    key={offer.tier}
                    type="button"
                    data-testid={`enchant-offer-${offer.tier}`}
                    disabled={disabled}
                    onClick={() => handleSelectOffer(offer)}
                    className={`w-full flex items-center justify-between gap-2 px-3 py-2 border-2 text-left transition-colors ${
                      disabled
                        ? 'bg-[#4f4338] border-[#2e261f] text-[#9b8d7e] cursor-not-allowed'
                        : 'bg-[#6b5742] hover:bg-[#6d4e85] border-[#291f17] hover:border-[#e9d5ff] text-white cursor-pointer'
                    }`}
                  >
                    <div className="min-w-0">
                      <div className="text-[9px] tracking-widest text-[#d6c29f] opacity-80 truncate">
                        {RUNE_TEXTS[idx]}
                      </div>
                      <div className="text-xs sm:text-sm font-bold leading-tight">
                        {offer.label}
                        {alreadyHas && <span className="ml-1.5 text-[10px] text-[#d8b4fe]">(Active)</span>}
                      </div>
                      <div className="text-[11px] text-[#e7dfcf] opacity-90">{offer.effectSummary}</div>
                    </div>
                    <div
                      className={`shrink-0 px-2.5 py-1 border text-xs font-bold tabular-nums ${
                        canAfford
                          ? 'bg-[#1f3b14] border-[#66d938] text-[#9ef566]'
                          : 'bg-[#3b1515] border-[#a83232] text-[#ff9494]'
                      }`}
                    >
                      {offer.costLevels} LVL
                    </div>
                  </button>
                );
              })
            ) : (
              <div className="py-8 px-4 text-center text-xs text-[#d6c7b4]">
                Place a <span className="font-bold text-[#fde68a]">Sword</span> (Sharpness),{' '}
                <span className="font-bold text-[#fde68a]">Pickaxe / Axe / Shovel</span> (Efficiency), or{' '}
                <span className="font-bold text-[#fde68a]">Armor</span> (Protection) to reveal 3 enchantment tiers.
              </div>
            )}
          </div>
        </div>

        {/* Status Bar */}
        <div className="mt-2 min-h-[24px] bg-[#22242a] text-stone-100 px-3 py-1 text-xs flex items-center justify-between border border-black">
          <span className={statusMessage ? 'text-[#e879f9] font-bold' : 'text-stone-300'}>
            {statusMessage ?? 'Mine ores or defeat mobs to collect green EXP orbs and level up.'}
          </span>
        </div>

        {/* Backpack (Slots 9..35) */}
        <div className="mt-2.5">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#3b3b3b] mb-1">
            Inventory (Highlighted items can be enchanted)
          </div>
          <div className="grid grid-cols-9 gap-1 w-fit mx-auto">
            {inventory.slice(9, 36).map((slot, idx) => renderInvSlot(slot, idx + 9, 'inv'))}
          </div>
        </div>

        {/* Hotbar (Slots 0..8) */}
        <div className="mt-2 pt-1.5 border-t-2 border-[#7b7b7b]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#3b3b3b] mb-1">
            Hotbar
          </div>
          <div className="grid grid-cols-9 gap-1 w-fit mx-auto">
            {inventory.slice(0, 9).map((slot, idx) => renderInvSlot(slot, idx, 'hb'))}
          </div>
        </div>
      </div>
    </div>
  );
};
