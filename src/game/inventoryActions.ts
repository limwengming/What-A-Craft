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

function cloneSlots(slots: Array<InventorySlot | null>): Array<InventorySlot | null> {
  return slots.map((s) => (s ? { ...s } : null));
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
