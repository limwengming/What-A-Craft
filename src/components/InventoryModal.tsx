import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { X } from 'lucide-react';
import {
  ARMOR_SLOT_ORDER,
  BlockCategory,
  BlockId,
  computeTotalArmorPoints,
  CREATIVE_CATALOG,
  createEmptyArmorSlots,
  createItemSlot,
  GameMode,
  getBlockDef,
  getItemMaxStack,
  InventorySlot,
} from '../game/blocks';
import {
  addItemToSlots,
  CRAFTING_RECIPES,
  CraftingRecipe,
  matchCraftingRecipe,
  quickCraftRecipe,
} from '../game/crafting';
import {
  applyArmorSlotClick,
  applyOffhandSlotClick,
  applyOutsideInventoryDrop,
  applySlotLeftClick,
  applySlotRightClick,
  canPlaceInArmorSlot,
  flushContainerItemsToInventory,
  quickTransferSlot,
  swapSlots,
  transferBetweenLists,
  tryShiftEquipFromInventory,
} from '../game/inventoryActions';
import { formatEnchantmentName, isSlotEnchanted } from '../game/enchanting';
import { OpenContainerState } from '../game/VoxelEngine';
import { PlayerPaperdoll3D } from './PlayerPaperdoll3D';

type SlotSource = 'inventory' | 'craft' | 'chest';

interface InventoryModalProps {
  container: Exclude<
    OpenContainerState,
    | null
    | { type: 'furnace'; pos: [number, number, number] }
    | { type: 'enchanting'; pos: [number, number, number] }
    | { type: 'advancements' }
  >;
  gameMode: GameMode;
  inventory: Array<InventorySlot | null>;
  armorSlots?: Array<InventorySlot | null>;
  offhandSlot?: InventorySlot | null;
  activeHotbarSlot?: number;
  chestSlots: Array<InventorySlot | null> | null;
  blockIcons: Record<BlockId, string>;
  guiScale?: number;
  onUpdateInventory: (next: Array<InventorySlot | null>) => void;
  onUpdateEquipment?: (nextArmor: Array<InventorySlot | null>, nextOffhand: InventorySlot | null) => void;
  onUpdateChest: (pos: [number, number, number], next: Array<InventorySlot | null>) => void;
  onDropItemToWorld?: (item: InventorySlot) => void;
  onItemCrafted: (craftedId: BlockId) => void;
  onRegisterCloseFlush?: (fn: (() => void) | null) => void;
  onUiClick: () => void;
  onClose: () => void;
}

interface RightPaintDragState {
  visited: Set<string>;
}

interface PickupDragOrigin {
  source: SlotSource;
  index: number;
}

const CATEGORIES: Array<'All' | BlockCategory> = [
  'All',
  'Natural',
  'Building',
  'Functional',
  'Minerals',
  'Tools',
  'Redstone',
];

function durabilityColor(ratio: number): string {
  if (ratio > 0.55) return '#52d43b';
  if (ratio > 0.25) return '#e8c431';
  return '#e03636';
}

const ARMOR_SLOT_LABELS = ['Helmet', 'Chestplate', 'Leggings', 'Boots'] as const;

const EquipmentWatermark: React.FC<{ kind: 'helmet' | 'chestplate' | 'leggings' | 'boots' | 'shield' }> = ({
  kind,
}) => {
  if (kind === 'helmet') {
    return (
      <svg viewBox="0 0 16 16" className="w-6 h-6 opacity-35 pointer-events-none" aria-hidden="true">
        <path d="M3 5h10v7h-3V9H6v3H3V5zm1-2h8v2H4V3z" fill="#242424" />
      </svg>
    );
  }
  if (kind === 'chestplate') {
    return (
      <svg viewBox="0 0 16 16" className="w-6 h-6 opacity-35 pointer-events-none" aria-hidden="true">
        <path d="M2 3h4l2 2 2-2h4v4h-2v6H4V7H2V3z" fill="#242424" />
      </svg>
    );
  }
  if (kind === 'leggings') {
    return (
      <svg viewBox="0 0 16 16" className="w-6 h-6 opacity-35 pointer-events-none" aria-hidden="true">
        <path d="M3 2h10v4h-2v8H9V7H7v7H5V6H3V2z" fill="#242424" />
      </svg>
    );
  }
  if (kind === 'boots') {
    return (
      <svg viewBox="0 0 16 16" className="w-6 h-6 opacity-35 pointer-events-none" aria-hidden="true">
        <path d="M3 5h3v5h2v3H2v-2h1V5zm7 0h3v6h1v2H8v-3h2V5z" fill="#242424" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 16 16" className="w-6 h-6 opacity-35 pointer-events-none" aria-hidden="true">
      <path d="M3 2h10v7l-5 5-5-5V2z" fill="#242424" />
    </svg>
  );
};

export const InventoryModal: React.FC<InventoryModalProps> = ({
  container,
  gameMode,
  inventory,
  armorSlots: armorProp,
  offhandSlot: offhandProp = null,
  activeHotbarSlot = 0,
  chestSlots,
  blockIcons,
  guiScale = 1,
  onUpdateInventory,
  onUpdateEquipment,
  onUpdateChest,
  onDropItemToWorld,
  onItemCrafted,
  onRegisterCloseFlush,
  onUiClick,
  onClose,
}) => {
  const armorSlots = armorProp ?? createEmptyArmorSlots();
  const gridSize: 2 | 3 = container.type === 'crafting_table' ? 3 : 2;
  const [craftGrid, setCraftGrid] = useState<Array<InventorySlot | null>>(() =>
    Array.from({ length: gridSize * gridSize }, () => null),
  );
  const [cursorItem, setCursorItem] = useState<InventorySlot | null>(null);
  const [cursorPos, setCursorPos] = useState<{ x: number; y: number } | null>(null);
  const [hoveredId, setHoveredId] = useState<BlockId | null>(null);
  const [hoveredSlot, setHoveredSlot] = useState<InventorySlot | null>(null);
  const [activeTab, setActiveTab] = useState<'crafting' | 'creative'>('crafting');
  const [category, setCategory] = useState<'All' | BlockCategory>('All');

  // Latest-state refs so synchronous drag-enter & mouseup handlers never read stale closures
  const cursorRef = useRef<InventorySlot | null>(null);
  cursorRef.current = cursorItem;
  const invRef = useRef(inventory);
  invRef.current = inventory;
  const armorRef = useRef(armorSlots);
  armorRef.current = armorSlots;
  const offhandRef = useRef<InventorySlot | null>(offhandProp);
  offhandRef.current = offhandProp;
  const craftRef = useRef(craftGrid);
  craftRef.current = craftGrid;
  const chestRef = useRef(chestSlots);
  chestRef.current = chestSlots;
  const rightPaintDragRef = useRef<RightPaintDragState | null>(null);
  const pickupDragOriginRef = useRef<PickupDragOrigin | null>(null);
  const hoveredSlotRef = useRef<{ source: SlotSource; index: number } | null>(null);
  const flushRef = useRef<() => void>(() => {});

  // Reset crafting grid if container type switches
  useEffect(() => {
    setCraftGrid(Array.from({ length: gridSize * gridSize }, () => null));
  }, [gridSize, container.type]);

  const matchedRecipe = useMemo(() => {
    if (container.type === 'chest') return null;
    return matchCraftingRecipe(craftGrid, gridSize);
  }, [craftGrid, gridSize, container.type]);

  const availableRecipes = useMemo(() => {
    return CRAFTING_RECIPES.filter((r) => {
      if (gridSize === 3) return true;
      const rh = r.pattern.length;
      const rw = r.pattern[0]?.length ?? 0;
      return rh <= 2 && rw <= 2;
    });
  }, [gridSize]);

  const filteredCatalog = useMemo(() => {
    if (category === 'All') return CREATIVE_CATALOG;
    return CREATIVE_CATALOG.filter((id) => getBlockDef(id).category === category);
  }, [category]);

  const getSlotList = useCallback((source: SlotSource): Array<InventorySlot | null> => {
    if (source === 'inventory') return invRef.current;
    if (source === 'craft') return craftRef.current;
    return chestRef.current ?? [];
  }, []);

  const commitSlotList = useCallback(
    (source: SlotSource, next: Array<InventorySlot | null>) => {
      if (source === 'inventory') {
        invRef.current = next;
        onUpdateInventory(next);
      } else if (source === 'craft') {
        craftRef.current = next;
        setCraftGrid(next);
      } else if (source === 'chest' && container.type === 'chest') {
        chestRef.current = next;
        onUpdateChest(container.pos, next);
      }
    },
    [container, onUpdateChest, onUpdateInventory],
  );

  const setCursorSync = useCallback((next: InventorySlot | null) => {
    cursorRef.current = next;
    setCursorItem(next);
  }, []);

  /** Place exactly 1 item from cursor into a target slot if empty or matching stackable item */
  const placeOneFromCursor = useCallback(
    (source: SlotSource, index: number): boolean => {
      const held = cursorRef.current;
      if (!held || held.count <= 0) return false;

      const res = applySlotRightClick(getSlotList(source), index, held);
      if (!res.changed) return false;
      setCursorSync(res.nextCursor);
      commitSlotList(source, res.nextSlots);
      onUiClick();
      return true;
    },
    [commitSlotList, getSlotList, onUiClick, setCursorSync],
  );

  /** Full-stack place into empty slot, merge into matching stack, or swap on left-click */
  const placeOrSwapAllFromCursor = useCallback(
    (source: SlotSource, index: number): boolean => {
      const held = cursorRef.current;
      if (!held) return false;

      const res = applySlotLeftClick(getSlotList(source), index, held);
      if (!res.changed) return false;
      setCursorSync(res.nextCursor);
      commitSlotList(source, res.nextSlots);
      onUiClick();
      return true;
    },
    [commitSlotList, getSlotList, onUiClick, setCursorSync],
  );

  // Clear active drag tracking on global mouseup
  useEffect(() => {
    const handleWindowMouseUp = () => {
      rightPaintDragRef.current = null;
      pickupDragOriginRef.current = null;
    };
    window.addEventListener('mouseup', handleWindowMouseUp);
    return () => window.removeEventListener('mouseup', handleWindowMouseUp);
  }, []);

  // 1-9 hover hotbar swap shortcut while Inventory / Chest / Crafting Table is open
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

      if (hovered.source === 'inventory') {
        const nextInv = swapSlots(invRef.current, hovered.index, hbIdx);
        if (nextInv !== invRef.current) {
          commitSlotList('inventory', nextInv);
          onUiClick();
        }
      } else if (hovered.source === 'chest' && chestRef.current) {
        const nextChest = chestRef.current.map((s) => (s ? { ...s } : null));
        const nextInv = invRef.current.map((s) => (s ? { ...s } : null));
        const tmp = nextChest[hovered.index] ?? null;
        nextChest[hovered.index] = nextInv[hbIdx] ?? null;
        nextInv[hbIdx] = tmp;
        commitSlotList('chest', nextChest);
        commitSlotList('inventory', nextInv);
        onUiClick();
      } else if (hovered.source === 'craft') {
        const nextCraft = craftRef.current.map((s) => (s ? { ...s } : null));
        const nextInv = invRef.current.map((s) => (s ? { ...s } : null));
        const tmp = nextCraft[hovered.index] ?? null;
        nextCraft[hovered.index] = nextInv[hbIdx] ?? null;
        nextInv[hbIdx] = tmp;
        commitSlotList('craft', nextCraft);
        commitSlotList('inventory', nextInv);
        onUiClick();
      }
    };
    window.addEventListener('keydown', onHotbarSwap);
    return () => window.removeEventListener('keydown', onHotbarSwap);
  }, [commitSlotList, onUiClick]);

  const handleSlotMouseDown = (
    e: React.MouseEvent,
    source: SlotSource,
    index: number,
  ) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });

    const isRight = e.button === 2;
    const isLeft = e.button === 0;
    if (!isLeft && !isRight) return;

    const held = cursorRef.current;
    const list = getSlotList(source);

    // Shift+Click quick transfer
    if (e.shiftKey && !held) {
      if (container.type === 'chest' && chestRef.current) {
        if (source === 'chest') {
          const res = transferBetweenLists(chestRef.current, index, invRef.current);
          if (res.movedCount > 0) {
            commitSlotList('chest', res.nextFrom);
            commitSlotList('inventory', res.nextTo);
            onUiClick();
          }
        } else if (source === 'inventory') {
          const res = transferBetweenLists(invRef.current, index, chestRef.current);
          if (res.movedCount > 0) {
            commitSlotList('inventory', res.nextFrom);
            commitSlotList('chest', res.nextTo);
            onUiClick();
          }
        }
        return;
      }

      if (source === 'inventory') {
        if (container.type === 'inventory' && onUpdateEquipment) {
          const equipRes = tryShiftEquipFromInventory(
            invRef.current,
            index,
            armorRef.current,
            offhandRef.current,
          );
          if (equipRes.equipped) {
            armorRef.current = equipRes.nextArmor;
            offhandRef.current = equipRes.nextOffhand;
            commitSlotList('inventory', equipRes.nextInventory);
            onUpdateEquipment(equipRes.nextArmor, equipRes.nextOffhand);
            onUiClick();
            return;
          }
        }
        const nextInv = quickTransferSlot(invRef.current, index, 0, 9, 9, 36);
        if (nextInv !== invRef.current) {
          commitSlotList('inventory', nextInv);
          onUiClick();
        }
        return;
      }

      if (source === 'craft') {
        const res = transferBetweenLists(craftRef.current, index, invRef.current);
        if (res.movedCount > 0) {
          commitSlotList('craft', res.nextFrom);
          commitSlotList('inventory', res.nextTo);
          onUiClick();
        }
        return;
      }
    }

    if (!held) {
      const res = isRight
        ? applySlotRightClick(list, index, null)
        : applySlotLeftClick(list, index, null);
      if (!res.changed) return;
      setCursorSync(res.nextCursor);
      commitSlotList(source, res.nextSlots);
      if (isLeft && res.nextCursor) {
        // Track drag origin so releasing on another empty slot completes classic drag-and-drop
        pickupDragOriginRef.current = { source, index };
      }
      onUiClick();
      return;
    }

    // Holding an item stack on cursor:
    if (isRight) {
      // Right-click immediately places exactly 1 item into an empty or matching slot and allows right-drag painting
      pickupDragOriginRef.current = null;
      const slotKey = `${source}:${index}`;
      placeOneFromCursor(source, index);
      rightPaintDragRef.current = { visited: new Set<string>([slotKey]) };
      return;
    }

    // Left-click while holding an item stack: IMMEDIATELY transfer entire stack into empty slot (or merge/swap)
    pickupDragOriginRef.current = null;
    rightPaintDragRef.current = null;
    placeOrSwapAllFromCursor(source, index);
  };

  /** Supports classic press-drag-release onto an empty (or different) slot */
  const handleSlotMouseUp = (
    e: React.MouseEvent,
    source: SlotSource,
    index: number,
  ) => {
    e.stopPropagation();
    const origin = pickupDragOriginRef.current;
    pickupDragOriginRef.current = null;
    rightPaintDragRef.current = null;

    if (
      e.button === 0 &&
      origin &&
      cursorRef.current &&
      (origin.source !== source || origin.index !== index)
    ) {
      placeOrSwapAllFromCursor(source, index);
    }
  };

  const handleSlotMouseEnter = (
    e: React.MouseEvent,
    source: SlotSource,
    index: number,
    slot: InventorySlot | null,
  ) => {
    hoveredSlotRef.current = { source, index };
    setHoveredId(slot ? slot.id : null);
    setHoveredSlot(slot ?? null);
    const paintDrag = rightPaintDragRef.current;
    if (!paintDrag || !cursorRef.current) return;

    // Guard against stale drag state if RMB was released outside the window/iframe
    if ((e.buttons & 2) === 0) {
      rightPaintDragRef.current = null;
      return;
    }

    const slotKey = `${source}:${index}`;
    if (paintDrag.visited.has(slotKey)) return;
    paintDrag.visited.add(slotKey);
    placeOneFromCursor(source, index);
  };

  /** Clicking or releasing outside the inventory panel boundary drops the held stack into the 3D world */
  const dropHeldOutside = useCallback(
    (button: 0 | 2) => {
      const held = cursorRef.current;
      if (!held) return;
      const { dropped, nextCursor } = applyOutsideInventoryDrop(held, button);
      if (!dropped) return;
      setCursorSync(nextCursor);
      onDropItemToWorld?.(dropped);
    },
    [onDropItemToWorld, setCursorSync],
  );

  // Return any items left in cursor or crafting grid back to player inventory (dropping overflow to 3D world)
  const flushItemsOnClose = useCallback(() => {
    rightPaintDragRef.current = null;
    pickupDragOriginRef.current = null;
    const held = cursorRef.current;
    const craft = craftRef.current;
    const res = flushContainerItemsToInventory(invRef.current, held, craft);
    if (!res.changed) return;

    // Clear refs synchronously first so repeated calls (e.g. safeClose + unmount) are 100% idempotent
    setCursorSync(null);
    const emptyCraft = Array.from({ length: gridSize * gridSize }, () => null as InventorySlot | null);
    craftRef.current = emptyCraft;
    setCraftGrid(emptyCraft);

    invRef.current = res.nextInventory;
    onUpdateInventory(res.nextInventory);
    for (let i = 0; i < res.overflowDrops.length; i++) {
      onDropItemToWorld?.(res.overflowDrops[i]);
    }
  }, [gridSize, onDropItemToWorld, onUpdateInventory, setCursorSync]);

  flushRef.current = flushItemsOnClose;

  useEffect(() => {
    onRegisterCloseFlush?.(flushItemsOnClose);
    return () => onRegisterCloseFlush?.(null);
  }, [flushItemsOnClose, onRegisterCloseFlush]);

  // Safety net: if modal unmounts unexpectedly (e.g. player death, pause, or disconnect), always refund items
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

  const handleTakeCraftOutput = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });
    if (!matchedRecipe) return;
    const out = matchedRecipe.output;
    const maxStack = getItemMaxStack(out.id);

    if (e.shiftKey) {
      let nextGrid = craftRef.current.map((c) => (c ? { ...c } : null));
      let nextInv = invRef.current.map((s) => (s ? { ...s } : null));
      let craftedAny = false;
      for (let iter = 0; iter < 64; iter++) {
        const currentMatch = matchCraftingRecipe(nextGrid, gridSize);
        if (!currentMatch || currentMatch.output.id !== out.id) break;
        const craftedSlot = createItemSlot(currentMatch.output.id, currentMatch.output.count);
        const added = addItemToSlots(nextInv, craftedSlot.id, craftedSlot.count, craftedSlot.durability);
        if (added.remaining > 0) break;
        nextInv = added.nextSlots;
        nextGrid = nextGrid.map((cell) => {
          if (!cell) return null;
          const rem = cell.count - 1;
          return rem > 0 ? { ...cell, count: rem } : null;
        });
        craftedAny = true;
      }
      if (craftedAny) {
        craftRef.current = nextGrid;
        setCraftGrid(nextGrid);
        invRef.current = nextInv;
        onUpdateInventory(nextInv);
        onItemCrafted(out.id);
        onUiClick();
      }
      return;
    }

    const held = cursorRef.current;
    if (held && (held.id !== out.id || maxStack === 1 || held.count + out.count > maxStack)) {
      return;
    }

    const nextGrid = craftRef.current.map((cell) => {
      if (!cell) return null;
      const rem = cell.count - 1;
      return rem > 0 ? { ...cell, count: rem } : null;
    });
    craftRef.current = nextGrid;
    setCraftGrid(nextGrid);

    if (held) {
      setCursorSync({ ...held, count: held.count + out.count });
    } else {
      setCursorSync(createItemSlot(out.id, out.count));
    }
    onItemCrafted(out.id);
  };

  const handleQuickCraft = (recipe: CraftingRecipe) => {
    const res = quickCraftRecipe(invRef.current, recipe);
    if (!res.crafted) return;
    invRef.current = res.nextSlots;
    onUpdateInventory(res.nextSlots);
    onItemCrafted(recipe.output.id);
  };

  const handleCreativePick = (e: React.MouseEvent, id: BlockId) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });
    const stackSize = getItemMaxStack(id);
    const created = createItemSlot(id, stackSize);

    if (e.shiftKey) {
      const res = addItemToSlots(invRef.current, created.id, created.count, created.durability);
      invRef.current = res.nextSlots;
      onUpdateInventory(res.nextSlots);
    } else if (cursorRef.current && cursorRef.current.id === id) {
      // Clicking the same catalog item clears the creative cursor cleanly
      setCursorSync(null);
    } else {
      setCursorSync(created);
    }
    onUiClick();
  };

  const handleArmorSlotMouseDown = (e: React.MouseEvent, armorIdx: number) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });
    if (e.button !== 0 && e.button !== 2) return;

    const held = cursorRef.current;
    if (e.shiftKey && !held) {
      const target = armorRef.current[armorIdx];
      if (!target) return;
      const added = addItemToSlots(invRef.current, target.id, 1, target.durability);
      if (added.remaining === 0) {
        const nextArmor = armorRef.current.map((s, i) => (i === armorIdx ? null : s ? { ...s } : null));
        armorRef.current = nextArmor;
        commitSlotList('inventory', added.nextSlots);
        onUpdateEquipment?.(nextArmor, offhandRef.current);
        onUiClick();
      }
      return;
    }

    const res = applyArmorSlotClick(armorRef.current, armorIdx, held);
    if (!res.changed) return;
    setCursorSync(res.nextCursor);
    armorRef.current = res.nextSlots;
    onUpdateEquipment?.(res.nextSlots, offhandRef.current);
    onUiClick();
  };

  const handleOffhandSlotMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setCursorPos({ x: e.clientX, y: e.clientY });
    if (e.button !== 0 && e.button !== 2) return;

    const held = cursorRef.current;
    if (e.shiftKey && !held) {
      const target = offhandRef.current;
      if (!target) return;
      const added = addItemToSlots(invRef.current, target.id, target.count, target.durability);
      if (added.remaining < target.count) {
        const nextOffhand =
          added.remaining > 0 ? { ...target, count: added.remaining } : null;
        offhandRef.current = nextOffhand;
        commitSlotList('inventory', added.nextSlots);
        onUpdateEquipment?.(armorRef.current, nextOffhand);
        onUiClick();
      }
      return;
    }

    const btn: 0 | 2 = e.button === 2 ? 2 : 0;
    const res = applyOffhandSlotClick(offhandRef.current, held, btn);
    if (!res.changed) return;
    setCursorSync(res.nextCursor);
    offhandRef.current = res.nextOffhand;
    onUpdateEquipment?.(armorRef.current, res.nextOffhand);
    onUiClick();
  };

  const renderSlotButton = (
    slot: InventorySlot | null,
    source: SlotSource,
    index: number,
    testId: string,
    extraClass = '',
  ) => {
    const def = slot ? getBlockDef(slot.id) : null;
    const maxDur = def?.maxDurability ?? 0;
    const durRatio =
      slot && maxDur > 0 && slot.durability !== undefined
        ? Math.max(0, Math.min(1, slot.durability / maxDur))
        : null;

    return (
      <button
        key={testId}
        type="button"
        data-testid={testId}
        onMouseDown={(e) => handleSlotMouseDown(e, source, index)}
        onMouseUp={(e) => handleSlotMouseUp(e, source, index)}
        onMouseEnter={(e) => handleSlotMouseEnter(e, source, index, slot)}
        onMouseLeave={() => {
          hoveredSlotRef.current = null;
          setHoveredId(null);
          setHoveredSlot(null);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
        }}
        title={
          def
            ? durRatio !== null && slot?.durability !== undefined
              ? `${def.name} (${slot.durability}/${maxDur})`
              : def.name
            : 'Empty Slot'
        }
        className={`mc-slot relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center cursor-pointer select-none ${
          isSlotEnchanted(slot) ? 'mc-glint-slot' : ''
        } ${extraClass}`}
      >
        {slot && blockIcons[slot.id] && (
          <img
            src={blockIcons[slot.id]}
            alt={def?.name ?? 'Item'}
            className="w-7 h-7 pixelated pointer-events-none"
            draggable={false}
          />
        )}
        {isSlotEnchanted(slot) && <span className="mc-glint" />}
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

  const hoveredDef = hoveredId ? getBlockDef(hoveredId) : null;
  const isDoubleChest = container.type === 'chest' && (chestSlots?.length ?? 0) > 27;
  const titleText =
    container.type === 'crafting_table'
      ? 'Crafting Table (3x3)'
      : container.type === 'chest'
        ? isDoubleChest
          ? 'Large Chest (Double Storage)'
          : 'Chest Storage'
        : 'Inventory & Crafting';

  const cursorDef = cursorItem ? getBlockDef(cursorItem.id) : null;
  const cursorMaxDur = cursorDef?.maxDurability ?? 0;
  const cursorDurRatio =
    cursorItem && cursorMaxDur > 0 && cursorItem.durability !== undefined
      ? Math.max(0, Math.min(1, cursorItem.durability / cursorMaxDur))
      : null;

  return (
    <div
      className="fixed inset-0 z-30 flex items-center justify-center bg-black/68 px-3 py-4 select-none"
      data-testid="inventory-modal"
      onMouseMove={(e) => setCursorPos({ x: e.clientX, y: e.clientY })}
      onMouseDown={(e) => {
        e.stopPropagation();
        setCursorPos({ x: e.clientX, y: e.clientY });
        if (e.target === e.currentTarget && cursorRef.current) {
          e.preventDefault();
          if (e.button === 0 || e.button === 2) {
            dropHeldOutside(e.button);
          }
        }
      }}
      onMouseUp={(e) => {
        e.stopPropagation();
        const origin = pickupDragOriginRef.current;
        pickupDragOriginRef.current = null;
        rightPaintDragRef.current = null;
        if (e.target === e.currentTarget && origin && cursorRef.current && e.button === 0) {
          dropHeldOutside(0);
        }
      }}
      onClick={(e) => e.stopPropagation()}
      onContextMenu={(e) => {
        e.preventDefault();
        e.stopPropagation();
      }}
    >
      <div
        className="mc-gui-panel w-full max-w-3xl max-h-[95vh] overflow-y-auto p-3 sm:p-4 text-[#2d2d2d]"
        data-testid="inventory-panel"
        style={{
          transform: guiScale < 1 ? `scale(${guiScale})` : undefined,
          transformOrigin: 'center center',
        }}
      >
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b-2 border-[#7b7b7b]">
          <div className="flex items-center gap-3">
            <h2 className="text-base sm:text-lg font-bold tracking-tight">{titleText}</h2>
            {container.type === 'inventory' && gameMode === 'creative' && (
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => {
                    onUiClick();
                    setActiveTab('crafting');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold border-2 cursor-pointer ${
                    activeTab === 'crafting'
                      ? 'bg-[#6b6f76] text-white border-[#1f2124]'
                      : 'bg-[#a6a6a6] text-[#2b2b2b] border-[#595959]'
                  }`}
                >
                  Survival Grid
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onUiClick();
                    setActiveTab('creative');
                  }}
                  className={`px-2.5 py-1 text-xs font-bold border-2 cursor-pointer ${
                    activeTab === 'creative'
                      ? 'bg-[#5c9940] text-white border-[#1b3312]'
                      : 'bg-[#a6a6a6] text-[#2b2b2b] border-[#595959]'
                  }`}
                >
                  Creative Catalog
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-3">
            {cursorItem && (
              <div className="flex items-center gap-1.5 bg-[#33363d] text-white px-2.5 py-1 text-xs font-bold border border-black">
                <img src={blockIcons[cursorItem.id]} alt="" className="w-4 h-4 pixelated" />
                <span>
                  Holding: {getBlockDef(cursorItem.id).name} ×{cursorItem.count}
                </span>
              </div>
            )}
            <button
              type="button"
              data-testid="btn-close-inventory"
              onClick={handleSafeClose}
              aria-label="Close Inventory"
              className="mc-btn px-2 py-1 text-xs font-bold flex items-center gap-1 cursor-pointer"
            >
              <X className="w-4 h-4" />
              <span>Close</span>
            </button>
          </div>
        </div>

        {/* Top Section: Chest OR Crafting Grid + Recipe Book OR Creative Catalog */}
        <div className="mt-2.5">
          {container.type === 'chest' && chestSlots ? (
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-[#3b3b3b] mb-2">
                {chestSlots.length > 27 ? 'Large Chest (54 Slots)' : 'Chest (27 Slots)'} — Left-click move/swap · Right-click or drag to place 1
              </div>
              <div className="grid grid-cols-9 gap-1 w-fit mx-auto" data-testid="chest-grid">
                {chestSlots.map((slot, i) => renderSlotButton(slot, 'chest', i, `chest-${i}`))}
              </div>
            </div>
          ) : activeTab === 'creative' && gameMode === 'creative' ? (
            <div>
              <div className="flex flex-wrap gap-1.5 mb-3">
                {CATEGORIES.map((cat) => (
                  <button
                    key={cat}
                    type="button"
                    onClick={() => {
                      onUiClick();
                      setCategory(cat);
                    }}
                    className={`px-2.5 py-1 text-xs font-bold border-2 cursor-pointer ${
                      category === cat
                        ? 'bg-[#4f8735] text-white border-[#1b3312]'
                        : 'bg-[#a6a6a6] text-[#2b2b2b] border-[#595959]'
                    }`}
                  >
                    {cat}
                  </button>
                ))}
              </div>
              <div className="grid grid-cols-6 sm:grid-cols-9 gap-1.5 max-h-44 overflow-y-auto p-1 bg-[#a8a8a8] border-2 border-[#6e6e6e]">
                {filteredCatalog.map((id) => {
                  const def = getBlockDef(id);
                  return (
                    <button
                      key={id}
                      type="button"
                      onMouseDown={(e) => handleCreativePick(e, id)}
                      onMouseEnter={() => setHoveredId(id)}
                      onMouseLeave={() => setHoveredId(null)}
                      title={`${def.name} — Click to grab stack (Shift-click to add directly)`}
                      className="mc-slot w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center cursor-pointer"
                    >
                      <img
                        src={blockIcons[id]}
                        alt={def.name}
                        className="w-8 h-8 pixelated pointer-events-none"
                        draggable={false}
                      />
                    </button>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] gap-3 items-start">
              {/* Armor Slots + Interactive 3D Character Paperdoll + Dedicated Offhand Slot */}
              {container.type === 'inventory' && (
                <div
                  data-testid="equipment-panel"
                  className="bg-[#b4b4b4] border-2 border-[#757575] p-2.5 flex items-center gap-2.5 mx-auto md:mx-0"
                >
                  {/* 4 Armor Slots */}
                  <div className="flex flex-col gap-1" data-testid="armor-slots-column">
                    {ARMOR_SLOT_ORDER.map((slotType, armorIdx) => {
                      const slot = armorSlots[armorIdx];
                      const def = slot ? getBlockDef(slot.id) : null;
                      const maxDur = def?.maxDurability ?? 0;
                      const durRatio =
                        slot && maxDur > 0 && slot.durability !== undefined
                          ? Math.max(0, Math.min(1, slot.durability / maxDur))
                          : null;
                      const cursorMatches = cursorItem ? canPlaceInArmorSlot(armorIdx, cursorItem) : false;

                      return (
                        <button
                          key={slotType}
                          type="button"
                          data-testid={`armor-slot-${armorIdx}`}
                          onMouseDown={(e) => handleArmorSlotMouseDown(e, armorIdx)}
                          onMouseEnter={() => {
                            setHoveredId(slot ? slot.id : null);
                            setHoveredSlot(slot ?? null);
                          }}
                          onMouseLeave={() => {
                            setHoveredId(null);
                            setHoveredSlot(null);
                          }}
                          onContextMenu={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                          }}
                          title={
                            def
                              ? durRatio !== null && slot?.durability !== undefined
                                ? `${def.name} (${slot.durability}/${maxDur})`
                                : def.name
                              : `${ARMOR_SLOT_LABELS[armorIdx]} Slot`
                          }
                          className={`mc-slot relative w-9 h-9 sm:w-10 sm:h-10 flex items-center justify-center cursor-pointer select-none ${
                            cursorMatches ? 'ring-2 ring-[#5ab841]' : ''
                          } ${isSlotEnchanted(slot) ? 'mc-glint-slot' : ''}`}
                        >
                          {slot && blockIcons[slot.id] ? (
                            <img
                              src={blockIcons[slot.id]}
                              alt={def?.name ?? ARMOR_SLOT_LABELS[armorIdx]}
                              className="w-7 h-7 pixelated pointer-events-none"
                              draggable={false}
                            />
                          ) : (
                            <EquipmentWatermark kind={slotType} />
                          )}
                          {isSlotEnchanted(slot) && <span className="mc-glint" />}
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
                    })}
                  </div>

                  {/* Live Interactive 3D Character Preview */}
                  <div className="flex flex-col items-center gap-0.5">
                    <PlayerPaperdoll3D
                      armorSlots={armorSlots}
                      offhandSlot={offhandProp}
                      mainhandSlot={inventory[activeHotbarSlot] ?? null}
                      className="w-[112px] h-[148px] sm:w-[128px] sm:h-[160px]"
                    />
                    <span
                      data-testid="armor-rating-label"
                      className="text-[11px] font-bold text-[#2b2b2b] tabular-nums"
                    >
                      Armor: {computeTotalArmorPoints(armorSlots)}/20
                    </span>
                  </div>

                  {/* Dedicated Offhand Slot (Shield / Torch / Utility) */}
                  <div className="flex flex-col items-center justify-end self-end gap-1">
                    <button
                      type="button"
                      data-testid="offhand-slot"
                      onMouseDown={handleOffhandSlotMouseDown}
                      onMouseEnter={() => {
                        setHoveredId(offhandProp ? offhandProp.id : null);
                        setHoveredSlot(offhandProp ?? null);
                      }}
                      onMouseLeave={() => {
                        setHoveredId(null);
                        setHoveredSlot(null);
                      }}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                      }}
                      title={
                        offhandProp
                          ? `Offhand: ${getBlockDef(offhandProp.id).name}`
                          : 'Offhand Slot (Shield / Utility)'
                      }
                      className={`mc-slot relative w-10 h-10 sm:w-11 sm:h-11 flex items-center justify-center cursor-pointer select-none ${
                        isSlotEnchanted(offhandProp) ? 'mc-glint-slot' : ''
                      }`}
                    >
                      {offhandProp && blockIcons[offhandProp.id] ? (
                        <img
                          src={blockIcons[offhandProp.id]}
                          alt={getBlockDef(offhandProp.id).name}
                          className="w-8 h-8 pixelated pointer-events-none"
                          draggable={false}
                        />
                      ) : (
                        <EquipmentWatermark kind="shield" />
                      )}
                      {isSlotEnchanted(offhandProp) && <span className="mc-glint" />}
                      {offhandProp && offhandProp.count > 1 && (
                        <span className="absolute bottom-0.5 right-1 text-[11px] font-bold text-white mc-text-shadow tabular-nums leading-none pointer-events-none">
                          {offhandProp.count}
                        </span>
                      )}
                    </button>
                    <span className="text-[10px] font-bold uppercase text-[#3b3b3b]">Offhand</span>
                  </div>
                </div>
              )}

              <div className={`grid grid-cols-1 ${container.type === 'inventory' ? 'gap-2' : 'sm:grid-cols-2 gap-4 col-span-full'} items-start`}>
              {/* Interactive 2x2 or 3x3 Crafting Grid */}
              <div className="bg-[#b4b4b4] border-2 border-[#757575] p-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#383838] mb-1.5">
                  Crafting ({gridSize}×{gridSize})
                </div>
                <div className="flex items-center justify-center gap-4">
                  <div
                    className={`grid gap-1 ${gridSize === 3 ? 'grid-cols-3' : 'grid-cols-2'}`}
                    data-testid="crafting-grid"
                  >
                    {craftGrid.map((cell, i) => renderSlotButton(cell, 'craft', i, `craft-${i}`))}
                  </div>

                  <div className="text-2xl font-bold text-[#4a4a4a] select-none">→</div>

                  <button
                    type="button"
                    data-testid="crafting-output"
                    onMouseDown={handleTakeCraftOutput}
                    onMouseEnter={() => setHoveredId(matchedRecipe ? matchedRecipe.output.id : null)}
                    onMouseLeave={() => setHoveredId(null)}
                    className={`mc-slot relative w-11 h-11 flex items-center justify-center cursor-pointer ${
                      matchedRecipe ? 'ring-2 ring-[#3c8026]' : ''
                    }`}
                  >
                    {matchedRecipe && blockIcons[matchedRecipe.output.id] && (
                      <>
                        <img
                          src={blockIcons[matchedRecipe.output.id]}
                          alt={matchedRecipe.name}
                          className="w-8 h-8 pixelated pointer-events-none"
                          draggable={false}
                        />
                        {matchedRecipe.output.count > 1 && (
                          <span className="absolute bottom-0.5 right-1 text-xs font-bold text-white mc-text-shadow tabular-nums pointer-events-none">
                            {matchedRecipe.output.count}
                          </span>
                        )}
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Recipe Book Quick-Craft List */}
              <div className="bg-[#b4b4b4] border-2 border-[#757575] p-2.5">
                <div className="text-xs font-bold uppercase tracking-wider text-[#383838] mb-1.5">
                  Recipe Book (1-Click Craft)
                </div>
                <div className="space-y-1 max-h-24 overflow-y-auto pr-1">
                  {availableRecipes.map((recipe) => {
                    const check = quickCraftRecipe(inventory, recipe);
                    const canCraft = check.crafted;
                    return (
                      <button
                        key={recipe.id}
                        type="button"
                        disabled={!canCraft}
                        data-testid={`quick-craft-${recipe.id}`}
                        onClick={() => handleQuickCraft(recipe)}
                        onMouseEnter={() => setHoveredId(recipe.output.id)}
                        onMouseLeave={() => setHoveredId(null)}
                        className={`w-full flex items-center justify-between gap-2 px-2 py-1 text-left border text-xs font-bold transition-colors ${
                          canCraft
                            ? 'bg-[#8b8b8b] hover:bg-[#759e64] text-white border-[#373737] cursor-pointer'
                            : 'bg-[#a3a3a3] text-[#555555] border-[#828282] cursor-not-allowed'
                        }`}
                      >
                        <span className="flex items-center gap-2 min-w-0">
                          <img
                            src={blockIcons[recipe.output.id]}
                            alt=""
                            className="w-5 h-5 pixelated shrink-0"
                          />
                          <span className="truncate">{recipe.name}</span>
                        </span>
                        <span className="shrink-0 tabular-nums">×{recipe.output.count}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
              </div>
            </div>
          )}
        </div>

        {/* Tooltip Strip */}
        <div className="mt-2 min-h-[24px] bg-[#22242a] text-stone-100 px-3 py-0.5 text-xs flex items-center justify-between border border-black">
          {hoveredDef ? (
            <>
              <span className="flex items-center gap-2 min-w-0">
                <span className={`font-bold ${isSlotEnchanted(hoveredSlot) ? 'text-[#e879f9]' : 'text-[#ffff88]'}`}>
                  {hoveredDef.name}
                </span>
                {hoveredSlot?.enchantments && hoveredSlot.enchantments.length > 0 && (
                  <span className="text-[11px] font-bold text-[#d8b4fe] truncate">
                    {hoveredSlot.enchantments.map((e) => formatEnchantmentName(e.type, e.level)).join(' · ')}
                  </span>
                )}
              </span>
              <span className="text-stone-300 truncate ml-2">{hoveredDef.description}</span>
            </>
          ) : (
            <span className="text-stone-400">
              Left-click pick/place/swap · Right-click place 1 · Drag across slots to distribute · E or Esc to close
            </span>
          )}
        </div>

        {/* Player Backpack (Slots 9..35) */}
        <div className="mt-2">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#3b3b3b] mb-1">
            Inventory
          </div>
          <div className="grid grid-cols-9 gap-1 w-fit mx-auto">
            {inventory
              .slice(9, 36)
              .map((slot, idx) => renderSlotButton(slot, 'inventory', idx + 9, `inv-${idx + 9}`))}
          </div>
        </div>

        {/* Player Hotbar (Slots 0..8) */}
        <div className="mt-2 pt-1.5 border-t-2 border-[#7b7b7b]">
          <div className="text-[11px] font-bold uppercase tracking-wider text-[#3b3b3b] mb-1">
            Hotbar
          </div>
          <div className="grid grid-cols-9 gap-1 w-fit mx-auto">
            {inventory
              .slice(0, 9)
              .map((slot, idx) => renderSlotButton(slot, 'inventory', idx, `hb-${idx}`))}
          </div>
        </div>
      </div>

      {/* Floating Cursor Item Stack following Mouse X/Y (strictly non-interactive so empty slots underneath receive clicks) */}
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
            alt={cursorDef?.name ?? 'Held Item'}
            className="w-9 h-9 pixelated pointer-events-none select-none drop-shadow-[0_4px_6px_rgba(0,0,0,0.85)]"
            draggable={false}
          />
          {isSlotEnchanted(cursorItem) && <span className="mc-glint" />}
          {cursorItem.count > 1 && (
            <span className="absolute bottom-0 right-0.5 text-xs font-bold text-white mc-text-shadow tabular-nums leading-none pointer-events-none select-none">
              {cursorItem.count}
            </span>
          )}
          {cursorDurRatio !== null && (
            <div className="absolute bottom-0.5 left-1 right-1 h-1 bg-[#141414] pointer-events-none select-none">
              <div
                className="h-full pointer-events-none"
                style={{
                  width: `${Math.max(5, Math.round(cursorDurRatio * 100))}%`,
                  backgroundColor: durabilityColor(cursorDurRatio),
                }}
              />
            </div>
          )}
        </div>
      )}
    </div>
  );
};
