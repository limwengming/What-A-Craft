import { getItemMaxStack, InventorySlot } from './blocks';

export interface SlotActionResult {
  nextSlots: Array<InventorySlot | null>;
  nextCursor: InventorySlot | null;
  changed: boolean;
}

export interface OutsideDropResult {
  dropped: InventorySlot | null;
  nextCursor: InventorySlot | null;
}

function cloneSlot(slot: InventorySlot, countOverride?: number): InventorySlot {
  const out: InventorySlot = { id: slot.id, count: countOverride ?? slot.count };
  if (slot.durability !== undefined) out.durability = slot.durability;
  if (slot.enchantments && slot.enchantments.length > 0) {
    out.enchantments = slot.enchantments.map((e) => ({ ...e }));
  }
  return out;
}

function cloneSlots(slots: Array<InventorySlot | null>): Array<InventorySlot | null> {
  return slots.map((s) => (s ? cloneSlot(s) : null));
}

/**
 * Pure left-click interaction on an inventory / crafting / chest slot.
 * - If cursor is empty: picks up the slot's item stack into the cursor.
 * - If cursor holds an item and slot is empty: immediately transfers the entire held stack into the slot.
 * - If cursor holds an item and slot has the same stackable item: merges up to maxStack.
 * - If cursor holds a different item: swaps held stack with the slot.
 */
export function applySlotLeftClick(
  slots: Array<InventorySlot | null>,
  index: number,
  cursor: InventorySlot | null,
): SlotActionResult {
  if (index < 0 || index >= slots.length) {
    return { nextSlots: slots, nextCursor: cursor, changed: false };
  }

  const target = slots[index];
  if (!cursor) {
    if (!target) {
      return { nextSlots: slots, nextCursor: null, changed: false };
    }
    const nextSlots = cloneSlots(slots);
    nextSlots[index] = null;
    return { nextSlots, nextCursor: { ...target }, changed: true };
  }

  const nextSlots = cloneSlots(slots);
  const maxStack = getItemMaxStack(cursor.id);

  if (!target) {
    nextSlots[index] = { ...cursor };
    return { nextSlots, nextCursor: null, changed: true };
  }

  if (target.id === cursor.id && maxStack > 1 && target.count < maxStack) {
    const add = Math.min(cursor.count, maxStack - target.count);
    nextSlots[index] = { ...target, count: target.count + add };
    const rem = cursor.count - add;
    return {
      nextSlots,
      nextCursor: rem > 0 ? { ...cursor, count: rem } : null,
      changed: true,
    };
  }

  // Different item (or full / non-stackable): swap cleanly
  nextSlots[index] = { ...cursor };
  return { nextSlots, nextCursor: { ...target }, changed: true };
}

/**
 * Pure right-click interaction on an inventory / crafting / chest slot.
 * - If cursor is empty: splits the slot stack in half (ceil to cursor).
 * - If cursor holds an item: places exactly 1 item into an empty or matching stackable slot.
 */
export function applySlotRightClick(
  slots: Array<InventorySlot | null>,
  index: number,
  cursor: InventorySlot | null,
): SlotActionResult {
  if (index < 0 || index >= slots.length) {
    return { nextSlots: slots, nextCursor: cursor, changed: false };
  }

  const target = slots[index];
  if (!cursor) {
    if (!target) {
      return { nextSlots: slots, nextCursor: null, changed: false };
    }
    const nextSlots = cloneSlots(slots);
    if (target.count > 1) {
      const take = Math.ceil(target.count / 2);
      nextSlots[index] = { ...target, count: target.count - take };
      return { nextSlots, nextCursor: { ...target, count: take }, changed: true };
    }
    nextSlots[index] = null;
    return { nextSlots, nextCursor: { ...target }, changed: true };
  }

  const maxStack = getItemMaxStack(cursor.id);
  if (target && (target.id !== cursor.id || maxStack <= 1 || target.count >= maxStack)) {
    return { nextSlots: slots, nextCursor: cursor, changed: false };
  }

  const nextSlots = cloneSlots(slots);
  if (!target) {
    nextSlots[index] = { ...cursor, count: 1 };
  } else {
    nextSlots[index] = { ...target, count: target.count + 1 };
  }

  const rem = cursor.count - 1;
  return {
    nextSlots,
    nextCursor: rem > 0 ? { ...cursor, count: rem } : null,
    changed: true,
  };
}

/**
 * Pure outside-inventory drop handler.
 * Left-click outside drops the full held stack into the 3D world; right-click drops 1 item.
 */
export function applyOutsideInventoryDrop(
  cursor: InventorySlot | null,
  button: 0 | 2 = 0,
): OutsideDropResult {
  if (!cursor || cursor.count <= 0) {
    return { dropped: null, nextCursor: null };
  }
  if (button === 2 && cursor.count > 1) {
    return {
      dropped: { ...cursor, count: 1 },
      nextCursor: { ...cursor, count: cursor.count - 1 },
    };
  }
  return {
    dropped: { ...cursor },
    nextCursor: null,
  };
}

/** Swaps two slots cleanly (used for 1-9 hover hotbar swapping). */
export function swapSlots(
  slots: Array<InventorySlot | null>,
  idxA: number,
  idxB: number,
): Array<InventorySlot | null> {
  if (idxA === idxB || idxA < 0 || idxB < 0 || idxA >= slots.length || idxB >= slots.length) {
    return slots;
  }
  const next = cloneSlots(slots);
  const tmp = next[idxA];
  next[idxA] = next[idxB];
  next[idxB] = tmp;
  return next;
}

/** Moves as much of `fromSlots[fromIndex]` into `toSlots` as possible (merging stacks first, then empty slots). */
export function transferBetweenLists(
  fromSlots: Array<InventorySlot | null>,
  fromIndex: number,
  toSlots: Array<InventorySlot | null>,
  targetStart = 0,
  targetEndExclusive = toSlots.length,
): {
  nextFrom: Array<InventorySlot | null>;
  nextTo: Array<InventorySlot | null>;
  movedCount: number;
} {
  const src = fromSlots[fromIndex];
  if (!src || src.count <= 0) {
    return { nextFrom: fromSlots, nextTo: toSlots, movedCount: 0 };
  }

  const maxStack = getItemMaxStack(src.id);
  const nextTo = cloneSlots(toSlots);
  let remaining = src.count;

  if (maxStack > 1) {
    for (let i = targetStart; i < targetEndExclusive && remaining > 0; i++) {
      const dst = nextTo[i];
      if (dst && dst.id === src.id && dst.count < maxStack) {
        const add = Math.min(maxStack - dst.count, remaining);
        dst.count += add;
        remaining -= add;
      }
    }
  }

  for (let i = targetStart; i < targetEndExclusive && remaining > 0; i++) {
    if (nextTo[i] === null) {
      const add = Math.min(maxStack, remaining);
      nextTo[i] = cloneSlot(src, add);
      remaining -= add;
    }
  }

  const movedCount = src.count - remaining;
  if (movedCount === 0) {
    return { nextFrom: fromSlots, nextTo: toSlots, movedCount: 0 };
  }

  const nextFrom = cloneSlots(fromSlots);
  nextFrom[fromIndex] = remaining > 0 ? cloneSlot(src, remaining) : null;

  return { nextFrom, nextTo, movedCount };
}

/** Shift+Click quick transfer between two ranges inside a slot array (e.g. hotbar 0..9 <-> backpack 9..36). */
export function quickTransferSlot(
  slots: Array<InventorySlot | null>,
  index: number,
  rangeAStart = 0,
  rangeAEnd = 9,
  rangeBStart = 9,
  rangeBEnd = 36,
): Array<InventorySlot | null> {
  const src = slots[index];
  if (!src || src.count <= 0) return slots;

  const inA = index >= rangeAStart && index < rangeAEnd;
  const dstStart = inA ? rangeBStart : rangeAStart;
  const dstEnd = inA ? rangeBEnd : rangeAEnd;

  const next = cloneSlots(slots);
  const maxStack = getItemMaxStack(src.id);
  let remaining = src.count;

  if (maxStack > 1) {
    for (let i = dstStart; i < dstEnd && remaining > 0; i++) {
      const dst = next[i];
      if (dst && dst.id === src.id && dst.count < maxStack) {
        const add = Math.min(maxStack - dst.count, remaining);
        dst.count += add;
        remaining -= add;
      }
    }
  }

  for (let i = dstStart; i < dstEnd && remaining > 0; i++) {
    if (next[i] === null) {
      const add = Math.min(maxStack, remaining);
      next[i] = cloneSlot(src, add);
      remaining -= add;
    }
  }

  if (remaining === src.count) return slots;
  next[index] = remaining > 0 ? cloneSlot(src, remaining) : null;
  return next;
}

export interface FlushContainerResult {
  nextInventory: Array<InventorySlot | null>;
  overflowDrops: InventorySlot[];
  changed: boolean;
}

/**
 * Refunds a held cursor item and any transient container slots (e.g. crafting grid)
 * back into the player's inventory. Any items that cannot fit are returned in `overflowDrops`
 * so the caller drops them into the 3D world — ensuring zero lost or ghost cursor items on close.
 */
export function flushContainerItemsToInventory(
  inventory: Array<InventorySlot | null>,
  cursorItem: InventorySlot | null,
  transientSlots: ReadonlyArray<InventorySlot | null> = [],
): FlushContainerResult {
  let nextInventory = cloneSlots(inventory);
  const overflowDrops: InventorySlot[] = [];
  let changed = false;

  const refundOne = (item: InventorySlot | null) => {
    if (!item || item.count <= 0) return;
    const maxStack = getItemMaxStack(item.id);
    let remaining = item.count;

    if (maxStack > 1) {
      for (let i = 0; i < nextInventory.length && remaining > 0; i++) {
        const dst = nextInventory[i];
        if (dst && dst.id === item.id && dst.count < maxStack) {
          const add = Math.min(maxStack - dst.count, remaining);
          dst.count += add;
          remaining -= add;
        }
      }
    }

    for (let i = 0; i < nextInventory.length && remaining > 0; i++) {
      if (nextInventory[i] === null) {
        const add = Math.min(maxStack, remaining);
        nextInventory[i] = cloneSlot(item, add);
        remaining -= add;
      }
    }

    if (remaining > 0) {
      overflowDrops.push(cloneSlot(item, remaining));
    }
    changed = true;
  };

  refundOne(cursorItem);
  for (let i = 0; i < transientSlots.length; i++) {
    refundOne(transientSlots[i]);
  }

  return {
    nextInventory: changed ? nextInventory : inventory,
    overflowDrops,
    changed,
  };
}

import { ARMOR_SLOT_ORDER, getArmorSlotIndex, getBlockDef } from './blocks';

export function canPlaceInArmorSlot(slotIndex: number, item: InventorySlot | null): boolean {
  if (!item) return true;
  if (slotIndex < 0 || slotIndex >= ARMOR_SLOT_ORDER.length) return false;
  const def = getBlockDef(item.id);
  return def.armorSlot === ARMOR_SLOT_ORDER[slotIndex];
}

export function applyArmorSlotClick(
  armorSlots: ReadonlyArray<InventorySlot | null>,
  armorIdx: number,
  cursor: InventorySlot | null,
): SlotActionResult {
  if (armorIdx < 0 || armorIdx >= ARMOR_SLOT_ORDER.length) {
    return { nextSlots: [...armorSlots], nextCursor: cursor, changed: false };
  }
  const current = armorSlots[armorIdx] ?? null;
  if (!cursor) {
    if (!current) return { nextSlots: [...armorSlots], nextCursor: null, changed: false };
    const nextSlots = cloneSlots([...armorSlots]);
    nextSlots[armorIdx] = null;
    return { nextSlots, nextCursor: { ...current }, changed: true };
  }
  if (!canPlaceInArmorSlot(armorIdx, cursor)) {
    return { nextSlots: [...armorSlots], nextCursor: cursor, changed: false };
  }
  const nextSlots = cloneSlots([...armorSlots]);
  nextSlots[armorIdx] = { ...cursor, count: 1 };
  if (cursor.count > 1) {
    if (current) {
      return { nextSlots: [...armorSlots], nextCursor: cursor, changed: false };
    }
    return {
      nextSlots,
      nextCursor: { ...cursor, count: cursor.count - 1 },
      changed: true,
    };
  }
  return {
    nextSlots,
    nextCursor: current ? { ...current } : null,
    changed: true,
  };
}

export function applyOffhandSlotClick(
  offhand: InventorySlot | null,
  cursor: InventorySlot | null,
  button: 0 | 2 = 0,
): { nextOffhand: InventorySlot | null; nextCursor: InventorySlot | null; changed: boolean } {
  if (!cursor) {
    if (!offhand) return { nextOffhand: null, nextCursor: null, changed: false };
    if (button === 2 && offhand.count > 1) {
      const take = Math.ceil(offhand.count / 2);
      return {
        nextOffhand: { ...offhand, count: offhand.count - take },
        nextCursor: { ...offhand, count: take },
        changed: true,
      };
    }
    return { nextOffhand: null, nextCursor: { ...offhand }, changed: true };
  }

  const maxStack = getItemMaxStack(cursor.id);
  if (button === 2) {
    if (offhand && (offhand.id !== cursor.id || maxStack <= 1 || offhand.count >= maxStack)) {
      return { nextOffhand: offhand, nextCursor: cursor, changed: false };
    }
    const nextOffhand = offhand
      ? { ...offhand, count: offhand.count + 1 }
      : { ...cursor, count: 1 };
    const rem = cursor.count - 1;
    return {
      nextOffhand,
      nextCursor: rem > 0 ? { ...cursor, count: rem } : null,
      changed: true,
    };
  }

  if (offhand && offhand.id === cursor.id && maxStack > 1 && offhand.count < maxStack) {
    const add = Math.min(cursor.count, maxStack - offhand.count);
    const rem = cursor.count - add;
    return {
      nextOffhand: { ...offhand, count: offhand.count + add },
      nextCursor: rem > 0 ? { ...cursor, count: rem } : null,
      changed: true,
    };
  }

  return {
    nextOffhand: { ...cursor },
    nextCursor: offhand ? { ...offhand } : null,
    changed: true,
  };
}

export function tryShiftEquipFromInventory(
  inventory: ReadonlyArray<InventorySlot | null>,
  invIndex: number,
  armorSlots: ReadonlyArray<InventorySlot | null>,
  offhandSlot: InventorySlot | null,
): {
  nextInventory: Array<InventorySlot | null>;
  nextArmor: Array<InventorySlot | null>;
  nextOffhand: InventorySlot | null;
  equipped: boolean;
} {
  const item = inventory[invIndex];
  if (!item || item.count <= 0) {
    return {
      nextInventory: [...inventory],
      nextArmor: [...armorSlots],
      nextOffhand: offhandSlot,
      equipped: false,
    };
  }

  const def = getBlockDef(item.id);
  if (def.armorSlot) {
    const slotIdx = getArmorSlotIndex(def.armorSlot);
    if (slotIdx >= 0 && !armorSlots[slotIdx]) {
      const nextInventory = cloneSlots([...inventory]);
      const nextArmor = cloneSlots([...armorSlots]);
      nextArmor[slotIdx] = { ...item, count: 1 };
      nextInventory[invIndex] = item.count > 1 ? { ...item, count: item.count - 1 } : null;
      return {
        nextInventory,
        nextArmor,
        nextOffhand: offhandSlot,
        equipped: true,
      };
    }
  }

  if (def.toolKind === 'shield' && !offhandSlot) {
    const nextInventory = cloneSlots([...inventory]);
    nextInventory[invIndex] = null;
    return {
      nextInventory,
      nextArmor: [...armorSlots],
      nextOffhand: { ...item },
      equipped: true,
    };
  }

  return {
    nextInventory: [...inventory],
    nextArmor: [...armorSlots],
    nextOffhand: offhandSlot,
    equipped: false,
  };
}


