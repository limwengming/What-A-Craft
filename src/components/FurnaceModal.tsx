import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Flame, X } from 'lucide-react';
import { BlockId, getBlockDef, getItemMaxStack, InventorySlot } from '../game/blocks';
import {
  addItemToSlots,
  FurnaceState,
  getFuelBurnTime,
  getSmeltResult,
  SMELT_DURATION_SEC,
} from '../game/crafting';

import {
  applyOutsideInventoryDrop,
  applySlotLeftClick,
  applySlotRightClick,
  flushContainerItemsToInventory,
  quickTransferSlot,
  swapSlots,
} from '../game/inventoryActions';

interface FurnaceModalProps {
  pos: [number, number, number];
  furnace: FurnaceState;
  inventory: Array<InventorySlot | null>;
  blockIcons: Record<BlockId, string>;
  onUpdateInventory: (next: Array<InventorySlot | null>) => void;
  onUpdateFurnace: (pos: [number, number, number], next: FurnaceState) => void;
  onDropItemToWorld?: (item: InventorySlot) => void;
  onRegisterCloseFlush?: (fn: (() => void) | null) => void;
  onUiClick: () => void;
  onClose: () => void;
}

interface RightPaintDragState {
  visited: Set<number>;
}

interface PickupDragOrigin {
  type: 'inventory' | 'furnace';
  index?: number;
  key?: 'input' | 'fuel' | 'output';
}

function durabilityColor(ratio: number): string {
  if (ratio > 0.55) return '#52d43b';
  if (ratio > 0.25) return '#e8c431';
  return '#e03636';
}

export const FurnaceModal: React.FC<FurnaceModalProps> = ({
  pos,
  furnace,
  inventory,
  blockIcons,
  onUpdateInventory,
  onUpdateFurnace,
  onDropItemToWorld,
  onRegisterCloseFlush,
  onUiClick,
  onClose,
}) => {
  const [cursorItem, setCursorItem] = useState<InventorySlot | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredId, setHoveredId] = useState<BlockId | null>(null);

  const cursorRef = useRef<InventorySlot | null>(null);
  cursorRef.current = cursorItem;
  const invRef = useRef(inventory);
  invRef.current = inventory;
  const furnaceRef = useRef(furnace);
  furnaceRef.current = furnace;
  const rightPaintDragRef = useRef<RightPaintDragState | null>(null);
  const pickupDragOriginRef = useRef<PickupDragOrigin | null>(null);
  const hoveredSlotRef = useRef<
    | { type: 'inventory'; index: number }
    | { type: 'furnace'; key: 'input' | 'fuel' | 'output' }
    | null
  >(null);
  const flushRef = useRef<() => void>(() => {});

  const setCursorSync = useCallback((next: InventorySlot | null) => {
    cursorRef.current = next;
    setCursorItem(next);
  }, []);

  const flushItemsOnClose = useCallback(() => {
    rightPaintDragRef.current = null;
    pickupDragOriginRef.current = null;
    const held = cursorRef.current;
    const res = flushContainerItemsToInventory(invRef.current, held);
    if (!res.changed) return;

    setCursorSync(null);
    invRef.current = res.nextInventory;
    onUpdateInventory(res.nextInventory);
    for (let i = 0; i < res.overflowDrops.length; i++) {
      onDropItemToWorld?.(res.overflowDrops[i]);
    }
  }, [onDropItemToWorld, onUpdateInventory, setCursorSync]);

  flushRef.current = flushItemsOnClose;

  useEffect(() => {
    onRegisterCloseFlush?.(flushItemsOnClose);
    return () => onRegisterCloseFlush?.(null);
  }, [flushItemsOnClose, onRegisterCloseFlush]);

  // Safety net: always refund cursor item if FurnaceModal unmounts unexpectedly
  useEffect(() => {
    return () => {
      flushRef.current();
    };
  }, []);

  const handleSafeClose = () => {
    flushItemsOnClose();
    onUiClick();
    onClose();
  };

  const cloneFurnace = (): FurnaceState => {
    const f = furnaceRef.current;
    return {
      input: f.input ? { ...f.input } : null,
      fuel: f.fuel ? { ...f.fuel } : null,
      output: f.output ? { ...f.output } : null,
      burnTime: f.burnTime,
      burnDuration: f.burnDuration,
      smeltProgress: f.smeltProgress,
    };
  };

  const placeOneInInventory = useCallback(
    (index: number): boolean => {
      const held = cursorRef.current;
      if (!held || held.count <= 0) return false;
      const res = applySlotRightClick(invRef.current, index, held);
      if (!res.changed) return false;
      setCursorSync(res.nextCursor);
      invRef.current = res.nextSlots;
      onUpdateInventory(res.nextSlots);
      onUiClick();
      return true;
    },
    [onUiClick, onUpdateInventory, setCursorSync],
  );

  const placeOrSwapInInventory = useCallback(
    (index: number): boolean => {
      const held = cursorRef.current;
      if (!held) return false;
      const res = applySlotLeftClick(invRef.current, index, held);
      if (!res.changed) return false;
      setCursorSync(res.nextCursor);
      invRef.current = res.nextSlots;
      onUpdateInventory(res.nextSlots);
      onUiClick();
      return true;
    },
    [onUiClick, onUpdateInventory, setCursorSync],
  );

  useEffect(() => {
    const onUp = () => {
      rightPaintDragRef.current = null;
      pickupDragOriginRef.current = null;
    };
    window.addEventListener('mouseup', onUp);
    return () => window.removeEventListener('mouseup', onUp);
  }, []);

  useEffect(() => {
    const onHotbarSwap = (e: KeyboardEvent) => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (!e.code.startsWith('Digit')) return;
      const num = Number(e.code.replace('Digit', ''));
      if (num < 1 || num > 9) return;
      const hovered = hoveredSlotRef.current;
      if (!hovered) return;
      const hbIdx = num - 1;
      e.preventDefault();
      e.stopPropagation();

      if (hovered.type === 'inventory') {
        const nextInv = swapSlots(invRef.current, hovered.index, hbIdx);
        if (nextInv !== invRef.current) {
          invRef.current = nextInv;
          onUpdateInventory(nextInv);
          onUiClick();
        }
      } else if (hovered.key === 'input' || hovered.key === 'fuel') {
        const nextInv = invRef.current.map((s) => (s ? { ...s } : null));
        const hbItem = nextInv[hbIdx];
        if (hovered.key === 'fuel' && hbItem && getFuelBurnTime(hbItem.id) <= 0) {
          return;
        }
        const curF = furnaceRef.current;
        const nextF: FurnaceState = {
          input: curF.input ? { ...curF.input } : null,
          fuel: curF.fuel ? { ...curF.fuel } : null,
          output: curF.output ? { ...curF.output } : null,
          burnTime: curF.burnTime,
          burnDuration: curF.burnDuration,
          smeltProgress: curF.smeltProgress,
        };
        const slotVal = nextF[hovered.key];
        nextF[hovered.key] = hbItem ? { ...hbItem } : null;
        nextInv[hbIdx] = slotVal ? { ...slotVal } : null;
        invRef.current = nextInv;
        onUpdateInventory(nextInv);
        onUpdateFurnace(pos, nextF);
        onUiClick();
      }
    };
    window.addEventListener('keydown', onHotbarSwap);
    return () => window.removeEventListener('keydown', onHotbarSwap);
  }, [onUiClick, onUpdateFurnace, onUpdateInventory, pos]);

  const handleFurnaceSlot = (
    e: React.MouseEvent,
    slotKey: 'input' | 'fuel' | 'output',
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });
    const isRightClick = e.button === 2;
    if (e.button !== 0 && !isRightClick) return;

    const nextF = cloneFurnace();
    const target = nextF[slotKey];
    const held = cursorRef.current;

    if (e.shiftKey && !held && target) {
      const res = addItemToSlots(invRef.current, target.id, target.count, target.durability);
      if (res.remaining < target.count) {
        invRef.current = res.nextSlots;
        onUpdateInventory(res.nextSlots);
        nextF[slotKey] = res.remaining > 0 ? { ...target, count: res.remaining } : null;
        onUpdateFurnace(pos, nextF);
        onUiClick();
      }
      return;
    }

    if (slotKey === 'output') {
      if (!target) return;
      if (!held) {
        setCursorSync({ ...target });
        nextF.output = null;
      } else if (
        held.id === target.id &&
        held.count + target.count <= getItemMaxStack(target.id)
      ) {
        setCursorSync({ ...held, count: held.count + target.count });
        nextF.output = null;
      } else {
        const res = addItemToSlots(invRef.current, target.id, target.count, target.durability);
        if (res.remaining < target.count) {
          invRef.current = res.nextSlots;
          onUpdateInventory(res.nextSlots);
          nextF.output = res.remaining > 0 ? { ...target, count: res.remaining } : null;
        }
      }
      onUiClick();
      onUpdateFurnace(pos, nextF);
      return;
    }

    if (!held) {
      if (!target) return;
      if (isRightClick && target.count > 1) {
        const take = Math.ceil(target.count / 2);
        setCursorSync({ ...target, count: take });
        target.count -= take;
        if (target.count <= 0) nextF[slotKey] = null;
      } else {
        setCursorSync({ ...target });
        nextF[slotKey] = null;
        if (!isRightClick) {
          pickupDragOriginRef.current = { type: 'furnace', key: slotKey };
        }
      }
    } else {
      pickupDragOriginRef.current = null;
      rightPaintDragRef.current = null;
      if (slotKey === 'fuel' && getFuelBurnTime(held.id) <= 0) return;

      const maxStack = getItemMaxStack(held.id);
      if (!target) {
        if (isRightClick && held.count > 1) {
          nextF[slotKey] = { ...held, count: 1 };
          setCursorSync({ ...held, count: held.count - 1 });
        } else {
          nextF[slotKey] = { ...held };
          setCursorSync(null);
        }
      } else if (target.id === held.id && maxStack > 1 && target.count < maxStack) {
        if (isRightClick) {
          target.count += 1;
          const rem = held.count - 1;
          setCursorSync(rem > 0 ? { ...held, count: rem } : null);
        } else {
          const add = Math.min(held.count, maxStack - target.count);
          target.count += add;
          const rem = held.count - add;
          setCursorSync(rem > 0 ? { ...held, count: rem } : null);
        }
      } else {
        const swapped = { ...target };
        nextF[slotKey] = { ...held };
        setCursorSync(swapped);
      }
    }

    onUiClick();
    onUpdateFurnace(pos, nextF);
  };

  const handleFurnaceSlotMouseUp = (
    e: React.MouseEvent,
    slotKey: 'input' | 'fuel' | 'output',
  ) => {
    e.stopPropagation();
    const origin = pickupDragOriginRef.current;
    pickupDragOriginRef.current = null;
    rightPaintDragRef.current = null;
    if (
      e.button === 0 &&
      slotKey !== 'output' &&
      origin &&
      cursorRef.current &&
      (origin.type !== 'furnace' || origin.key !== slotKey)
    ) {
      handleFurnaceSlot(e, slotKey);
    }
  };

  const handleInventoryMouseDown = (e: React.MouseEvent, index: number) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });
    const isRight = e.button === 2;
    const isLeft = e.button === 0;
    if (!isLeft && !isRight) return;

    const held = cursorRef.current;
    const list = invRef.current;
    const target = list[index];

    if (e.shiftKey && !held && target) {
      const nextF = cloneFurnace();
      const nextInv = list.map((s) => (s ? { ...s } : null));
      let movedToFurnace = false;

      if (getSmeltResult(target.id) !== null) {
        if (!nextF.input) {
          nextF.input = { ...target };
          nextInv[index] = null;
          movedToFurnace = true;
        } else if (nextF.input.id === target.id) {
          const maxStack = getItemMaxStack(target.id);
          const add = Math.min(target.count, maxStack - nextF.input.count);
          if (add > 0) {
            nextF.input.count += add;
            const rem = target.count - add;
            nextInv[index] = rem > 0 ? { ...target, count: rem } : null;
            movedToFurnace = true;
          }
        }
      } else if (getFuelBurnTime(target.id) > 0) {
        if (!nextF.fuel) {
          nextF.fuel = { ...target };
          nextInv[index] = null;
          movedToFurnace = true;
        } else if (nextF.fuel.id === target.id) {
          const maxStack = getItemMaxStack(target.id);
          const add = Math.min(target.count, maxStack - nextF.fuel.count);
          if (add > 0) {
            nextF.fuel.count += add;
            const rem = target.count - add;
            nextInv[index] = rem > 0 ? { ...target, count: rem } : null;
            movedToFurnace = true;
          }
        }
      }

      if (movedToFurnace) {
        invRef.current = nextInv;
        onUpdateInventory(nextInv);
        onUpdateFurnace(pos, nextF);
        onUiClick();
        return;
      }

      const transferred = quickTransferSlot(list, index, 0, 9, 9, 36);
      if (transferred !== list) {
        invRef.current = transferred;
        onUpdateInventory(transferred);
        onUiClick();
      }
      return;
    }

    if (!held) {
      const res = isRight
        ? applySlotRightClick(list, index, null)
        : applySlotLeftClick(list, index, null);
      if (!res.changed) return;
      setCursorSync(res.nextCursor);
      invRef.current = res.nextSlots;
      onUpdateInventory(res.nextSlots);
      if (isLeft && res.nextCursor) {
        pickupDragOriginRef.current = { type: 'inventory', index };
      }
      onUiClick();
      return;
    }

    if (isRight) {
      // Right-click places exactly 1 item and starts right-drag 1-by-1 distribution
      pickupDragOriginRef.current = null;
      placeOneInInventory(index);
      rightPaintDragRef.current = { visited: new Set<number>([index]) };
      return;
    }

    // Left-click while holding a stack IMMEDIATELY deposits the entire stack (or merges/swaps)
    pickupDragOriginRef.current = null;
    rightPaintDragRef.current = null;
    placeOrSwapInInventory(index);
  };

  const handleInventoryMouseUp = (e: React.MouseEvent, index: number) => {
    e.stopPropagation();
    const origin = pickupDragOriginRef.current;
    pickupDragOriginRef.current = null;
    rightPaintDragRef.current = null;

    if (
      e.button === 0 &&
      origin &&
      cursorRef.current &&
      (origin.type !== 'inventory' || origin.index !== index)
    ) {
      placeOrSwapInInventory(index);
    }
  };

  const handleInventoryMouseEnter = (
    e: React.MouseEvent,
    index: number,
    slot: InventorySlot | null,
  ) => {
    hoveredSlotRef.current = { type: 'inventory', index };
    setHoveredId(slot ? slot.id : null);
    const paintDrag = rightPaintDragRef.current;
    if (!paintDrag || !cursorRef.current) return;

    if ((e.buttons & 2) === 0) {
      rightPaintDragRef.current = null;
      return;
    }
    if (paintDrag.visited.has(index)) return;
    paintDrag.visited.add(index);
    placeOneInInventory(index);
  };

  /** One-click helper to load a smeltable ore/item and coal/wood fuel from inventory */
  const handleQuickLoad = () => {
    const nextF = cloneFurnace();
    const nextInv = invRef.current.map((s) => (s ? { ...s } : null));
    let changed = false;

    if (!nextF.input) {
      const idx = nextInv.findIndex((s) => s && getSmeltResult(s.id) !== null);
      if (idx !== -1 && nextInv[idx]) {
        nextF.input = { ...nextInv[idx]! };
        nextInv[idx] = null;
        changed = true;
      }
    }

    if (!nextF.fuel) {
      const idx = nextInv.findIndex((s) => s && getFuelBurnTime(s.id) > 0);
      if (idx !== -1 && nextInv[idx]) {
        nextF.fuel = { ...nextInv[idx]! };
        nextInv[idx] = null;
        changed = true;
      }
    }

    if (changed) {
      onUiClick();
      invRef.current = nextInv;
      onUpdateInventory(nextInv);
      onUpdateFurnace(pos, nextF);
    }
  };

  const renderSlot = (
    slot: InventorySlot | null,
    key: string,
    onMouseDown: (e: React.MouseEvent) => void,
    onMouseUp: (e: React.MouseEvent) => void,
    onMouseEnter: (e: React.MouseEvent) => void,
    testId?: string,
    sizeClass = 'w-10 h-10 sm:w-11 sm:h-11',
  ) => {
    const def = slot ? getBlockDef(slot.id) : null;
    const maxDur = def?.maxDurability ?? 0;
    const durRatio =
      slot && maxDur > 0 && slot.durability !== undefined
        ? Math.max(0, Math.min(1, slot.durability / maxDur))
        : null;

    return (
      <button
        key={key}
        type="button"
        data-testid={testId}
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onMouseEnter={onMouseEnter}
        onMouseLeave={() => {
          hoveredSlotRef.current = null;
          setHoveredId(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        title={def ? def.name : 'Empty Slot'}
        className={`mc-slot relative ${sizeClass} flex items-center justify-center cursor-pointer select-none`}
      >
        {slot && blockIcons[slot.id] && (
          <img
            src={blockIcons[slot.id]}
            alt={def?.name ?? 'Item'}
            className="w-8 h-8 pixelated pointer-events-none"
            draggable={false}
          />
        )}
        {slot && slot.count > 1 && (
          <span className="absolute bottom-0.5 right-1 text-[11px] font-bold text-white mc-text-shadow tabular-nums leading-none pointer-events-none">
            {slot.count}
          </span>
        )}
        {durRatio !== null && (
          <div className="absolute bottom-1 left-1 right-1 h-1 bg-[#141414] pointer-events-none">
            <div
              className="h-full"
              style={{
                width: `${Math.max(5, Math.round(durRatio * 100))}%`,
                backgroundColor: durabilityColor(durRatio),
              }}
            />
          </div>
        )}
      </button>
    );
  };

  const burnPct =
    furnace.burnDuration > 0 ? Math.min(100, Math.round((furnace.burnTime / furnace.burnDuration) * 100)) : 0;
  const smeltPct = Math.min(100, Math.round((furnace.smeltProgress / SMELT_DURATION_SEC) * 100));
  const hoveredDef = hoveredId ? getBlockDef(hoveredId) : null;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/68 px-3 py-4 select-none"
      data-testid="furnace-modal"
      onMouseMove={(e) => setCursorPos({ x: e.clientX, y: e.clientY })}
      onMouseDown={(e) => {
        e.stopPropagation();
        setCursorPos({ x: e.clientX, y: e.clientY });
        if (e.target === e.currentTarget && cursorRef.current) {
          e.preventDefault();
          if (e.button === 0 || e.button === 2) {
            const res = applyOutsideInventoryDrop(cursorRef.current, e.button);
            if (res.dropped) {
              setCursorSync(res.nextCursor);
              onDropItemToWorld?.(res.dropped);
            }
          }
        }
      }}
      onMouseUp={(e) => {
        e.stopPropagation();
        const origin = pickupDragOriginRef.current;
        pickupDragOriginRef.current = null;
        rightPaintDragRef.current = null;
        if (e.target === e.currentTarget && origin && cursorRef.current && e.button === 0) {
          const res = applyOutsideInventoryDrop(cursorRef.current, 0);
          if (res.dropped) {
            setCursorSync(res.nextCursor);
            onDropItemToWorld?.(res.dropped);
          }
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div className="mc-gui-panel w-full max-w-2xl max-h-[92vh] overflow-y-auto p-4 sm:p-5 text-[#2d2d2d]">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b-2 border-[#7b7b7b]">
          <div className="flex items-center gap-2">
            <Flame className={`w-5 h-5 ${burnPct > 0 ? 'text-[#e85d1a]' : 'text-[#555]'}`} />
            <h2 className="text-base sm:text-lg font-bold tracking-tight">Furnace</h2>
            <span className="text-xs font-bold text-[#4a4a4a] ml-1">
              {burnPct > 0 ? 'Smelting...' : 'Idle'}
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              data-testid="btn-furnace-quickload"
              onClick={handleQuickLoad}
              className="mc-btn px-2.5 py-1 text-xs font-bold cursor-pointer"
            >
              Quick Load
            </button>
            <button
              type="button"
              onClick={handleSafeClose}
              aria-label="Close Furnace"
              className="mc-btn px-2 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Smelting Chamber */}
        <div className="mt-4 bg-[#b4b4b4] border-2 border-[#757575] p-4 flex flex-col items-center gap-3">
          <div className="flex items-center justify-center gap-6 sm:gap-8">
            <div className="flex flex-col items-center gap-2">
              <div className="flex flex-col items-center">
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#3d3d3d] mb-1">
                  Input
                </span>
                {renderSlot(
                  furnace.input,
                  'furnace-input',
                  (e) => handleFurnaceSlot(e, 'input'),
                  (e) => handleFurnaceSlotMouseUp(e, 'input'),
                  () => {
                    hoveredSlotRef.current = { type: 'furnace', key: 'input' };
                    setHoveredId(furnace.input ? furnace.input.id : null);
                  },
                  'furnace-input',
                  'w-12 h-12',
                )}
              </div>

              <div
                className="relative w-8 h-8 bg-[#3a3a3a] border-2 border-[#5a5a5a] overflow-hidden flex items-center justify-center"
                title={`Fuel remaining: ${burnPct}%`}
              >
                <div
                  className="absolute bottom-0 inset-x-0 bg-gradient-to-t from-[#e84a12] via-[#ff8c1a] to-[#ffe14d]"
                  style={{ height: `${burnPct}%` }}
                />
                <Flame
                  className={`relative z-10 w-5 h-5 ${burnPct > 0 ? 'text-white drop-shadow' : 'text-[#6c6c6c]'}`}
                />
              </div>

              <div className="flex flex-col items-center">
                {renderSlot(
                  furnace.fuel,
                  'furnace-fuel',
                  (e) => handleFurnaceSlot(e, 'fuel'),
                  (e) => handleFurnaceSlotMouseUp(e, 'fuel'),
                  () => {
                    hoveredSlotRef.current = { type: 'furnace', key: 'fuel' };
                    setHoveredId(furnace.fuel ? furnace.fuel.id : null);
                  },
                  'furnace-fuel',
                  'w-12 h-12',
                )}
                <span className="text-[10px] font-bold uppercase tracking-wider text-[#3d3d3d] mt-1">
                  Fuel
                </span>
              </div>
            </div>

            <div className="flex flex-col items-center gap-1">
              <div className="w-24 sm:w-28 h-5 bg-[#5a5a5a] border-2 border-[#353535] overflow-hidden relative">
                <div
                  className="h-full bg-[#e69b24] transition-[width] duration-100"
                  style={{ width: `${smeltPct}%` }}
                />
                <span className="absolute inset-0 flex items-center justify-center text-[10px] font-bold text-white mc-text-shadow tabular-nums">
                  {smeltPct}%
                </span>
              </div>
              <span className="text-[10px] font-bold text-[#444]">Smelting</span>
            </div>

            <div className="flex flex-col items-center">
              <span className="text-[10px] font-bold uppercase tracking-wider text-[#3d3d3d] mb-1">
                Output
              </span>
              {renderSlot(
                furnace.output,
                'furnace-output',
                (e) => handleFurnaceSlot(e, 'output'),
                (e) => handleFurnaceSlotMouseUp(e, 'output'),
                () => {
                  hoveredSlotRef.current = { type: 'furnace', key: 'output' };
                  setHoveredId(furnace.output ? furnace.output.id : null);
                },
                'furnace-output',
                'w-14 h-14',
              )}
            </div>
          </div>

          <div className="text-[11px] text-[#3a3a3a] text-center font-medium">
            Raw Iron → Iron Ingot · Cobblestone → Stone · Sand → Glass · Raw Porkchop → Cooked Porkchop · Fuel: Coal / Wood
          </div>
        </div>

        {/* Tooltip Strip */}
        <div className="mt-3 min-h-[26px] bg-[#22242a] text-stone-100 px-3 py-1 text-xs flex items-center justify-between border border-black">
          {cursorItem ? (
            <span className="font-bold text-[#8ef29e]">
              Holding: {getBlockDef(cursorItem.id).name} ×{cursorItem.count}
            </span>
          ) : hoveredDef ? (
            <>
              <span className="font-bold text-[#ffff88]">{hoveredDef.name}</span>
              <span className="text-stone-300 truncate ml-2">{hoveredDef.description}</span>
            </>
          ) : (
            <span className="text-stone-400">
              Place Ore/Food in Input and Coal/Wood in Fuel · Press E or Esc to close
            </span>
          )}
        </div>

        {/* Backpack (9..35) */}
        <div className="mt-3">
          <div className="text-xs font-bold uppercase tracking-wider text-[#3b3b3b] mb-1.5">
            Inventory
          </div>
          <div className="grid grid-cols-9 gap-1 w-fit mx-auto">
            {inventory.slice(9, 36).map((slot, idx) =>
              renderSlot(
                slot,
                `f-inv-${idx + 9}`,
                (e) => handleInventoryMouseDown(e, idx + 9),
                (e) => handleInventoryMouseUp(e, idx + 9),
                (e) => handleInventoryMouseEnter(e, idx + 9, slot),
              ),
            )}
          </div>
        </div>

        {/* Hotbar (0..8) */}
        <div className="mt-3 pt-2 border-t-2 border-[#7b7b7b]">
          <div className="text-xs font-bold uppercase tracking-wider text-[#3b3b3b] mb-1.5">
            Hotbar
          </div>
          <div className="grid grid-cols-9 gap-1 w-fit mx-auto">
            {inventory.slice(0, 9).map((slot, idx) =>
              renderSlot(
                slot,
                `f-hb-${idx}`,
                (e) => handleInventoryMouseDown(e, idx),
                (e) => handleInventoryMouseUp(e, idx),
                (e) => handleInventoryMouseEnter(e, idx, slot),
              ),
            )}
          </div>
        </div>
      </div>

      {/* Floating Cursor Item Stack */}
      {cursorItem && cursorPos && blockIcons[cursorItem.id] && (
        <div
          data-testid="floating-cursor-item"
          className="fixed z-50 pointer-events-none select-none flex items-center justify-center w-11 h-11"
          style={{
            left: `${cursorPos.x}px`,
            top: `${cursorPos.y}px`,
            transform: 'translate(-50%, -50%)',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        >
          <img
            src={blockIcons[cursorItem.id]}
            alt={getBlockDef(cursorItem.id).name}
            className="w-9 h-9 pixelated pointer-events-none select-none drop-shadow-[0_4px_6px_rgba(0,0,0,0.85)]"
            draggable={false}
          />
          {cursorItem.count > 1 && (
            <span className="absolute bottom-0 right-0.5 text-xs font-bold text-white mc-text-shadow tabular-nums leading-none pointer-events-none select-none">
              {cursorItem.count}
            </span>
          )}
        </div>
      )}
    </div>
  );
};
