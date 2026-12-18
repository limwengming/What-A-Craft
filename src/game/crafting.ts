import { BlockId, createItemSlot, getBlockDef, getItemMaxStack, InventorySlot } from './blocks';

export interface CraftingRecipe {
  id: string;
  name: string;
  /** Compact 2D pattern rows where null represents an empty cell */
  pattern: Array<Array<BlockId | null>>;
  output: InventorySlot;
  /** If true, ingredients can be placed anywhere in the grid regardless of shape */
  shapeless?: boolean;
}

export const CRAFTING_RECIPES: CraftingRecipe[] = [
  // Basic 2x2 essentials
  {
    id: 'oak_planks',
    name: 'Oak Planks',
    shapeless: true,
    pattern: [[BlockId.OakLog]],
    output: { id: BlockId.OakPlanks, count: 4 },
  },
  {
    id: 'sticks',
    name: 'Sticks',
    pattern: [
      [BlockId.OakPlanks],
      [BlockId.OakPlanks],
    ],
    output: { id: BlockId.Stick, count: 4 },
  },
  {
    id: 'crafting_table',
    name: 'Crafting Table',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: { id: BlockId.CraftingTable, count: 1 },
  },
  {
    id: 'torches',
    name: 'Torches',
    pattern: [
      [BlockId.Coal],
      [BlockId.Stick],
    ],
    output: { id: BlockId.Torch, count: 4 },
  },
  {
    id: 'torches_oak',
    name: 'Torches (Timber)',
    pattern: [
      [BlockId.OakLog],
      [BlockId.Stick],
    ],
    output: { id: BlockId.Torch, count: 4 },
  },
  {
    id: 'lever',
    name: 'Lever',
    pattern: [
      [BlockId.Stick],
      [BlockId.Cobblestone],
    ],
    output: { id: BlockId.Lever, count: 1 },
  },
  {
    id: 'pressure_plate',
    name: 'Wooden Pressure Plate',
    pattern: [[BlockId.OakPlanks, BlockId.OakPlanks]],
    output: { id: BlockId.PressurePlate, count: 1 },
  },

  // 3x3 Utility Stations
  {
    id: 'furnace',
    name: 'Furnace',
    pattern: [
      [BlockId.Cobblestone, BlockId.Cobblestone, BlockId.Cobblestone],
      [BlockId.Cobblestone, null, BlockId.Cobblestone],
      [BlockId.Cobblestone, BlockId.Cobblestone, BlockId.Cobblestone],
    ],
    output: { id: BlockId.Furnace, count: 1 },
  },
  {
    id: 'chest',
    name: 'Chest',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.OakPlanks, null, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: { id: BlockId.Chest, count: 1 },
  },

  // 3x3 Pickaxes (Wood, Stone, Iron)
  {
    id: 'wood_pickaxe',
    name: 'Wooden Pickaxe',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
      [null, BlockId.Stick, null],
      [null, BlockId.Stick, null],
    ],
    output: createItemSlot(BlockId.WoodPickaxe, 1),
  },
  {
    id: 'stone_pickaxe',
    name: 'Stone Pickaxe',
    pattern: [
      [BlockId.Cobblestone, BlockId.Cobblestone, BlockId.Cobblestone],
      [null, BlockId.Stick, null],
      [null, BlockId.Stick, null],
    ],
    output: createItemSlot(BlockId.StonePickaxe, 1),
  },
  {
    id: 'iron_pickaxe',
    name: 'Iron Pickaxe',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
      [null, BlockId.Stick, null],
      [null, BlockId.Stick, null],
    ],
    output: createItemSlot(BlockId.IronPickaxe, 1),
  },

  // 3x3 Swords (Wood, Stone, Iron)
  {
    id: 'wood_sword',
    name: 'Wooden Sword',
    pattern: [
      [BlockId.OakPlanks],
      [BlockId.OakPlanks],
      [BlockId.Stick],
    ],
    output: createItemSlot(BlockId.WoodSword, 1),
  },
  {
    id: 'stone_sword',
    name: 'Stone Sword',
    pattern: [
      [BlockId.Cobblestone],
      [BlockId.Cobblestone],
      [BlockId.Stick],
    ],
    output: createItemSlot(BlockId.StoneSword, 1),
  },
  {
    id: 'iron_sword',
    name: 'Iron Sword',
    pattern: [
      [BlockId.IronIngot],
      [BlockId.IronIngot],
      [BlockId.Stick],
    ],
    output: createItemSlot(BlockId.IronSword, 1),
  },

  // 3x3 Shovels (Wood, Stone, Iron)
  {
    id: 'wood_shovel',
    name: 'Wooden Shovel',
    pattern: [
      [BlockId.OakPlanks],
      [BlockId.Stick],
      [BlockId.Stick],
    ],
    output: createItemSlot(BlockId.WoodShovel, 1),
  },
  {
    id: 'stone_shovel',
    name: 'Stone Shovel',
    pattern: [
      [BlockId.Cobblestone],
      [BlockId.Stick],
      [BlockId.Stick],
    ],
    output: createItemSlot(BlockId.StoneShovel, 1),
  },
  {
    id: 'iron_shovel',
    name: 'Iron Shovel',
    pattern: [
      [BlockId.IronIngot],
      [BlockId.Stick],
      [BlockId.Stick],
    ],
    output: createItemSlot(BlockId.IronShovel, 1),
  },

  // Redstone & Building
  {
    id: 'redstone_lamp',
    name: 'Redstone Lamp',
    pattern: [
      [null, BlockId.RedstoneDust, null],
      [BlockId.RedstoneDust, BlockId.Glowstone, BlockId.RedstoneDust],
      [null, BlockId.RedstoneDust, null],
    ],
    output: { id: BlockId.RedstoneLamp, count: 1 },
  },
  {
    id: 'redstone_lamp_torch',
    name: 'Redstone Lamp (Glass)',
    pattern: [
      [null, BlockId.RedstoneDust, null],
      [BlockId.RedstoneDust, BlockId.Torch, BlockId.RedstoneDust],
      [null, BlockId.Glass, null],
    ],
    output: { id: BlockId.RedstoneLamp, count: 1 },
  },
  {
    id: 'tnt',
    name: 'TNT',
    pattern: [
      [BlockId.Sand, BlockId.Coal, BlockId.Sand],
      [BlockId.Coal, BlockId.Sand, BlockId.Coal],
      [BlockId.Sand, BlockId.Coal, BlockId.Sand],
    ],
    output: { id: BlockId.TNT, count: 2 },
  },
  {
    id: 'bricks',
    name: 'Bricks',
    pattern: [
      [BlockId.Dirt, BlockId.Sand],
      [BlockId.Sand, BlockId.Dirt],
    ],
    output: { id: BlockId.Brick, count: 4 },
  },
  {
    id: 'glowstone',
    name: 'Glowstone',
    pattern: [
      [BlockId.Torch, BlockId.Glass],
      [BlockId.Glass, BlockId.Torch],
    ],
    output: { id: BlockId.Glowstone, count: 2 },
  },
  // Architectural Blocks & Shears
  {
    id: 'shears',
    name: 'Shears',
    pattern: [
      [null, BlockId.IronIngot],
      [BlockId.IronIngot, null],
    ],
    output: createItemSlot(BlockId.Shears, 1),
  },
  {
    id: 'shears_alt',
    name: 'Shears (Alt)',
    pattern: [
      [BlockId.IronIngot, null],
      [null, BlockId.IronIngot],
    ],
    output: createItemSlot(BlockId.Shears, 1),
  },
  {
    id: 'wooden_door',
    name: 'Oak Door',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: { id: BlockId.WoodenDoor, count: 3 },
  },
  {
    id: 'oak_stairs',
    name: 'Oak Stairs',
    pattern: [
      [BlockId.OakPlanks, null, null],
      [BlockId.OakPlanks, BlockId.OakPlanks, null],
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: { id: BlockId.OakStairs, count: 4 },
  },
  {
    id: 'stone_stairs',
    name: 'Stone Stairs',
    pattern: [
      [BlockId.Cobblestone, null, null],
      [BlockId.Cobblestone, BlockId.Cobblestone, null],
      [BlockId.Cobblestone, BlockId.Cobblestone, BlockId.Cobblestone],
    ],
    output: { id: BlockId.StoneStairs, count: 4 },
  },
  {
    id: 'oak_slab',
    name: 'Oak Slab',
    pattern: [[BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks]],
    output: { id: BlockId.OakSlab, count: 6 },
  },
  {
    id: 'cobblestone_slab',
    name: 'Cobblestone Slab',
    pattern: [[BlockId.Cobblestone, BlockId.Cobblestone, BlockId.Cobblestone]],
    output: { id: BlockId.CobblestoneSlab, count: 6 },
  },
  {
    id: 'oak_fence',
    name: 'Oak Fence',
    pattern: [
      [BlockId.OakPlanks, BlockId.Stick, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.Stick, BlockId.OakPlanks],
    ],
    output: { id: BlockId.OakFence, count: 3 },
  },
  {
    id: 'glass_pane',
    name: 'Glass Pane',
    pattern: [
      [BlockId.Glass, BlockId.Glass, BlockId.Glass],
      [BlockId.Glass, BlockId.Glass, BlockId.Glass],
    ],
    output: { id: BlockId.GlassPane, count: 16 },
  },
  {
    id: 'ladder',
    name: 'Ladder',
    pattern: [
      [BlockId.Stick, null, BlockId.Stick],
      [BlockId.Stick, BlockId.Stick, BlockId.Stick],
      [BlockId.Stick, null, BlockId.Stick],
    ],
    output: { id: BlockId.Ladder, count: 3 },
  },
  // Home & Living Furnishings
  {
    id: 'red_bed',
    name: 'Red Bed',
    pattern: [
      [BlockId.RedWool, BlockId.RedWool, BlockId.RedWool],
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: createItemSlot(BlockId.RedBed, 1),
  },
  {
    id: 'red_bed_wool',
    name: 'Red Bed (White Wool)',
    pattern: [
      [BlockId.Wool, BlockId.Wool, BlockId.Wool],
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: createItemSlot(BlockId.RedBed, 1),
  },
  {
    id: 'bookshelf',
    name: 'Bookshelf',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.Stick, BlockId.Stick, BlockId.Stick],
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
    ],
    output: { id: BlockId.Bookshelf, count: 1 },
  },
  {
    id: 'red_wool',
    name: 'Red Wool',
    shapeless: true,
    pattern: [[BlockId.Wool, BlockId.Apple]],
    output: { id: BlockId.RedWool, count: 2 },
  },
  {
    id: 'black_wool',
    name: 'Black Wool',
    shapeless: true,
    pattern: [[BlockId.Wool, BlockId.Coal]],
    output: { id: BlockId.BlackWool, count: 2 },
  },
  {
    id: 'green_wool',
    name: 'Green Wool',
    shapeless: true,
    pattern: [[BlockId.Wool, BlockId.OakLeaves]],
    output: { id: BlockId.GreenWool, count: 2 },
  },
  {
    id: 'white_carpet',
    name: 'White Carpet',
    pattern: [[BlockId.Wool, BlockId.Wool]],
    output: { id: BlockId.WhiteCarpet, count: 3 },
  },
  {
    id: 'red_carpet',
    name: 'Red Carpet',
    pattern: [[BlockId.RedWool, BlockId.RedWool]],
    output: { id: BlockId.RedCarpet, count: 3 },
  },
  {
    id: 'black_carpet',
    name: 'Black Carpet',
    pattern: [[BlockId.BlackWool, BlockId.BlackWool]],
    output: { id: BlockId.BlackCarpet, count: 3 },
  },
  {
    id: 'green_carpet',
    name: 'Green Carpet',
    pattern: [[BlockId.GreenWool, BlockId.GreenWool]],
    output: { id: BlockId.GreenCarpet, count: 3 },
  },
  // Decorative Masonry, Wood Variants & Lanterns
  {
    id: 'stone_bricks',
    name: 'Stone Bricks',
    pattern: [
      [BlockId.Stone, BlockId.Stone],
      [BlockId.Stone, BlockId.Stone],
    ],
    output: { id: BlockId.StoneBricks, count: 4 },
  },
  {
    id: 'birch_planks',
    name: 'Birch Planks',
    shapeless: true,
    pattern: [[BlockId.OakLog, BlockId.Sand]],
    output: { id: BlockId.BirchPlanks, count: 4 },
  },
  {
    id: 'spruce_planks',
    name: 'Spruce Planks',
    shapeless: true,
    pattern: [[BlockId.OakLog, BlockId.Dirt]],
    output: { id: BlockId.SprucePlanks, count: 4 },
  },
  {
    id: 'lantern',
    name: 'Lantern',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
      [BlockId.IronIngot, BlockId.Torch, BlockId.IronIngot],
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
    ],
    output: { id: BlockId.Lantern, count: 1 },
  },
];

// ============================================================================
// Furnace Smelting System (Pure & Unit-Testable)
// ============================================================================

export const SMELT_DURATION_SEC = 3.5;

export interface FurnaceState {
  input: InventorySlot | null;
  fuel: InventorySlot | null;
  output: InventorySlot | null;
  burnTime: number;
  burnDuration: number;
  smeltProgress: number;
}

export function createInitialFurnaceState(): FurnaceState {
  return {
    input: null,
    fuel: null,
    output: null,
    burnTime: 0,
    burnDuration: 0,
    smeltProgress: 0,
  };
}

export function getSmeltResult(inputId: BlockId): BlockId | null {
  switch (inputId) {
    case BlockId.RawIron:
    case BlockId.IronOre:
      return BlockId.IronIngot;
    case BlockId.Cobblestone:
      return BlockId.Stone;
    case BlockId.Sand:
      return BlockId.Glass;
    case BlockId.RawPorkchop:
      return BlockId.CookedPorkchop;
    case BlockId.OakLog:
      return BlockId.Coal;
    default:
      return null;
  }
}

export function getFuelBurnTime(fuelId: BlockId): number {
  switch (fuelId) {
    case BlockId.Coal:
    case BlockId.CoalOre:
      return SMELT_DURATION_SEC * 8; // Smelts 8 items
    case BlockId.OakLog:
      return SMELT_DURATION_SEC * 3; // Smelts 3 items
    case BlockId.OakPlanks:
    case BlockId.BirchPlanks:
    case BlockId.SprucePlanks:
      return SMELT_DURATION_SEC * 2; // Smelts 2 items
    case BlockId.Stick:
      return SMELT_DURATION_SEC * 1; // Smelts 1 item
    default:
      return 0;
  }
}

/**
 * Advances a furnace simulation by `dt` seconds.
 * Returns whether smelting completed an item and whether burning state changed.
 */
export function stepFurnace(
  state: FurnaceState,
  dt: number,
): { smelted: boolean; burningChanged: boolean; isBurning: boolean } {
  const wasBurning = state.burnTime > 0;
  let smelted = false;

  if (state.burnTime > 0) {
    state.burnTime = Math.max(0, state.burnTime - dt);
  }

  const outId = state.input && state.input.count > 0 ? getSmeltResult(state.input.id) : null;
  const canOutput =
    outId !== null &&
    (state.output === null || (state.output.id === outId && state.output.count < getItemMaxStack(outId)));

  // Ignite a new fuel item if needed and there's valid smelt work
  if (state.burnTime <= 0 && canOutput && state.fuel && state.fuel.count > 0) {
    const dur = getFuelBurnTime(state.fuel.id);
    if (dur > 0) {
      state.burnTime = dur;
      state.burnDuration = dur;
      state.fuel.count -= 1;
      if (state.fuel.count <= 0) state.fuel = null;
    }
  }

  if (state.burnTime > 0 && canOutput && outId !== null && state.input) {
    state.smeltProgress += dt;
    if (state.smeltProgress >= SMELT_DURATION_SEC) {
      state.smeltProgress = 0;
      state.input.count -= 1;
      if (state.input.count <= 0) state.input = null;

      if (state.output) {
        state.output.count += 1;
      } else {
        state.output = createItemSlot(outId, 1);
      }
      smelted = true;
    }
  } else {
    state.smeltProgress = Math.max(0, state.smeltProgress - dt * 2.0);
  }

  const isBurning = state.burnTime > 0;
  return {
    smelted,
    burningChanged: wasBurning !== isBurning,
    isBurning,
  };
}

/**
 * Matches a flattened 2x2 (len 4) or 3x3 (len 9) crafting grid against all recipes.
 * Supports shifted placement anywhere within the grid.
 */
export function matchCraftingRecipe(
  grid: Array<InventorySlot | null>,
  gridSize: 2 | 3,
): CraftingRecipe | null {
  let minR: number = gridSize;
  let maxR = -1;
  let minC: number = gridSize;
  let maxC = -1;
  const presentIds: BlockId[] = [];

  for (let r = 0; r < gridSize; r++) {
    for (let c = 0; c < gridSize; c++) {
      const slot = grid[r * gridSize + c];
      if (slot && slot.count > 0) {
        if (r < minR) minR = r;
        if (r > maxR) maxR = r;
        if (c < minC) minC = c;
        if (c > maxC) maxC = c;
        presentIds.push(slot.id);
      }
    }
  }

  if (presentIds.length === 0) return null;

  const h = maxR - minR + 1;
  const w = maxC - minC + 1;

  for (const recipe of CRAFTING_RECIPES) {
    if (recipe.shapeless) {
      const flat = recipe.pattern.flat().filter((x): x is BlockId => x !== null);
      if (flat.length !== presentIds.length) continue;
      const a = [...flat].sort((x, y) => x - y);
      const b = [...presentIds].sort((x, y) => x - y);
      if (a.every((val, i) => val === b[i])) {
        return recipe;
      }
      continue;
    }

    const rh = recipe.pattern.length;
    const rw = recipe.pattern[0]?.length ?? 0;
    if (rh !== h || rw !== w) continue;

    let ok = true;
    for (let r = 0; r < rh && ok; r++) {
      for (let c = 0; c < rw && ok; c++) {
        const expected = recipe.pattern[r][c];
        const actual = grid[(minR + r) * gridSize + (minC + c)]?.id ?? null;
        if (expected !== actual) {
          ok = false;
        }
      }
    }
    if (ok) return recipe;
  }

  return null;
}

export function addItemToSlots(
  slots: Array<InventorySlot | null>,
  id: BlockId,
  amount: number,
  durability?: number,
): { nextSlots: Array<InventorySlot | null>; remaining: number } {
  const next = slots.map((s) => (s ? { ...s } : null));
  const maxStack = getItemMaxStack(id);
  let rem = amount;

  // Stack onto existing slots first (only if stackable > 1)
  if (maxStack > 1) {
    for (let i = 0; i < next.length && rem > 0; i++) {
      const slot = next[i];
      if (slot && slot.id === id && slot.count < maxStack) {
        const add = Math.min(rem, maxStack - slot.count);
        slot.count += add;
        rem -= add;
      }
    }
  }

  // Fill empty slots next
  for (let i = 0; i < next.length && rem > 0; i++) {
    if (!next[i]) {
      const add = Math.min(rem, maxStack);
      next[i] = createItemSlot(id, add, durability);
      rem -= add;
    }
  }

  return { nextSlots: next, remaining: rem };
}

export function consumeItemFromSlot(
  slots: Array<InventorySlot | null>,
  index: number,
  amount = 1,
): Array<InventorySlot | null> {
  const next = slots.map((s) => (s ? { ...s } : null));
  const slot = next[index];
  if (!slot) return next;
  slot.count -= amount;
  if (slot.count <= 0) {
    next[index] = null;
  }
  return next;
}

/**
 * Reduces durability on a tool in `slots[index]`.
 * Returns the updated slots array and whether the tool broke.
 */
export function damageToolInSlot(
  slots: Array<InventorySlot | null>,
  index: number,
  amount = 1,
): { nextSlots: Array<InventorySlot | null>; broke: boolean; toolName: string | null } {
  const current = slots[index];
  if (!current) return { nextSlots: slots, broke: false, toolName: null };
  const def = getBlockDef(current.id);
  if (!def.maxDurability) return { nextSlots: slots, broke: false, toolName: null };

  const next = slots.map((s) => (s ? { ...s } : null));
  const slot = next[index]!;
  const remaining = (slot.durability ?? def.maxDurability) - amount;
  if (remaining <= 0) {
    next[index] = null;
    return { nextSlots: next, broke: true, toolName: def.name };
  }
  slot.durability = remaining;
  return { nextSlots: next, broke: false, toolName: def.name };
}

export function countItemInSlots(slots: Array<InventorySlot | null>, id: BlockId): number {
  let total = 0;
  for (const slot of slots) {
    if (slot && slot.id === id) total += slot.count;
  }
  return total;
}

/** Checks if player inventory has enough materials for a recipe and consumes them to craft 1 output */
export function quickCraftRecipe(
  slots: Array<InventorySlot | null>,
  recipe: CraftingRecipe,
): { nextSlots: Array<InventorySlot | null>; crafted: boolean } {
  const needed = new Map<BlockId, number>();
  for (const row of recipe.pattern) {
    for (const cell of row) {
      if (cell !== null) {
        needed.set(cell, (needed.get(cell) ?? 0) + 1);
      }
    }
  }

  for (const [id, qty] of needed) {
    if (countItemInSlots(slots, id) < qty) {
      return { nextSlots: slots, crafted: false };
    }
  }

  let next = slots.map((s) => (s ? { ...s } : null));
  for (const [id, qty] of needed) {
    let rem = qty;
    for (let i = 0; i < next.length && rem > 0; i++) {
      const s = next[i];
      if (s && s.id === id) {
        const take = Math.min(rem, s.count);
        s.count -= take;
        rem -= take;
        if (s.count <= 0) next[i] = null;
      }
    }
  }

  const added = addItemToSlots(next, recipe.output.id, recipe.output.count, recipe.output.durability);
  return { nextSlots: added.nextSlots, crafted: added.remaining === 0 };
}
