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

  // 3x3 Axes (Wood, Stone, Iron — left and mirrored shapes)
  {
    id: 'wood_axe',
    name: 'Wooden Axe',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.Stick],
      [null, BlockId.Stick],
    ],
    output: createItemSlot(BlockId.WoodAxe, 1),
  },
  {
    id: 'wood_axe_mirror',
    name: 'Wooden Axe (Alt)',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks],
      [BlockId.Stick, BlockId.OakPlanks],
      [BlockId.Stick, null],
    ],
    output: createItemSlot(BlockId.WoodAxe, 1),
  },
  {
    id: 'stone_axe',
    name: 'Stone Axe',
    pattern: [
      [BlockId.Cobblestone, BlockId.Cobblestone],
      [BlockId.Cobblestone, BlockId.Stick],
      [null, BlockId.Stick],
    ],
    output: createItemSlot(BlockId.StoneAxe, 1),
  },
  {
    id: 'stone_axe_mirror',
    name: 'Stone Axe (Alt)',
    pattern: [
      [BlockId.Cobblestone, BlockId.Cobblestone],
      [BlockId.Stick, BlockId.Cobblestone],
      [BlockId.Stick, null],
    ],
    output: createItemSlot(BlockId.StoneAxe, 1),
  },
  {
    id: 'iron_axe',
    name: 'Iron Axe',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot],
      [BlockId.IronIngot, BlockId.Stick],
      [null, BlockId.Stick],
    ],
    output: createItemSlot(BlockId.IronAxe, 1),
  },
  {
    id: 'iron_axe_mirror',
    name: 'Iron Axe (Alt)',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot],
      [BlockId.Stick, BlockId.IronIngot],
      [BlockId.Stick, null],
    ],
    output: createItemSlot(BlockId.IronAxe, 1),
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
  // Survival Armory & Ranged Combat
  {
    id: 'bow',
    name: 'Bow',
    pattern: [
      [null, BlockId.Stick, BlockId.String],
      [BlockId.Stick, null, BlockId.String],
      [null, BlockId.Stick, BlockId.String],
    ],
    output: createItemSlot(BlockId.Bow, 1),
  },
  {
    id: 'arrows_feather',
    name: 'Arrows',
    pattern: [[BlockId.Cobblestone], [BlockId.Stick], [BlockId.Feather]],
    output: { id: BlockId.Arrow, count: 4 },
  },
  {
    id: 'arrows_iron',
    name: 'Arrows (Iron-Tipped)',
    pattern: [[BlockId.IronIngot], [BlockId.Stick], [BlockId.Stick]],
    output: { id: BlockId.Arrow, count: 4 },
  },
  {
    id: 'shield',
    name: 'Shield',
    pattern: [
      [BlockId.OakPlanks, BlockId.IronIngot, BlockId.OakPlanks],
      [BlockId.OakPlanks, BlockId.OakPlanks, BlockId.OakPlanks],
      [null, BlockId.OakPlanks, null],
    ],
    output: createItemSlot(BlockId.Shield, 1),
  },
  {
    id: 'bread_grass',
    name: 'Bread',
    pattern: [[BlockId.TallGrass, BlockId.TallGrass, BlockId.TallGrass]],
    output: { id: BlockId.Bread, count: 1 },
  },
  {
    id: 'bread_cane',
    name: 'Bread (Cane)',
    pattern: [[BlockId.SugarCane, BlockId.SugarCane, BlockId.SugarCane]],
    output: { id: BlockId.Bread, count: 1 },
  },
  {
    id: 'tnt_gunpowder',
    name: 'TNT (Gunpowder)',
    pattern: [
      [BlockId.Gunpowder, BlockId.Sand, BlockId.Gunpowder],
      [BlockId.Sand, BlockId.Gunpowder, BlockId.Sand],
      [BlockId.Gunpowder, BlockId.Sand, BlockId.Gunpowder],
    ],
    output: { id: BlockId.TNT, count: 1 },
  },
  {
    id: 'wool_from_string',
    name: 'White Wool (String)',
    pattern: [
      [BlockId.String, BlockId.String],
      [BlockId.String, BlockId.String],
    ],
    output: { id: BlockId.Wool, count: 1 },
  },
  // Leather, Iron & Diamond Armor Sets
  {
    id: 'leather_helmet',
    name: 'Leather Cap',
    pattern: [
      [BlockId.Leather, BlockId.Leather, BlockId.Leather],
      [BlockId.Leather, null, BlockId.Leather],
    ],
    output: createItemSlot(BlockId.LeatherHelmet, 1),
  },
  {
    id: 'leather_chestplate',
    name: 'Leather Tunic',
    pattern: [
      [BlockId.Leather, null, BlockId.Leather],
      [BlockId.Leather, BlockId.Leather, BlockId.Leather],
      [BlockId.Leather, BlockId.Leather, BlockId.Leather],
    ],
    output: createItemSlot(BlockId.LeatherChestplate, 1),
  },
  {
    id: 'leather_leggings',
    name: 'Leather Pants',
    pattern: [
      [BlockId.Leather, BlockId.Leather, BlockId.Leather],
      [BlockId.Leather, null, BlockId.Leather],
      [BlockId.Leather, null, BlockId.Leather],
    ],
    output: createItemSlot(BlockId.LeatherLeggings, 1),
  },
  {
    id: 'leather_boots',
    name: 'Leather Boots',
    pattern: [
      [BlockId.Leather, null, BlockId.Leather],
      [BlockId.Leather, null, BlockId.Leather],
    ],
    output: createItemSlot(BlockId.LeatherBoots, 1),
  },
  {
    id: 'iron_helmet',
    name: 'Iron Helmet',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
      [BlockId.IronIngot, null, BlockId.IronIngot],
    ],
    output: createItemSlot(BlockId.IronHelmet, 1),
  },
  {
    id: 'iron_chestplate',
    name: 'Iron Chestplate',
    pattern: [
      [BlockId.IronIngot, null, BlockId.IronIngot],
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
    ],
    output: createItemSlot(BlockId.IronChestplate, 1),
  },
  {
    id: 'iron_leggings',
    name: 'Iron Leggings',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot, BlockId.IronIngot],
      [BlockId.IronIngot, null, BlockId.IronIngot],
      [BlockId.IronIngot, null, BlockId.IronIngot],
    ],
    output: createItemSlot(BlockId.IronLeggings, 1),
  },
  {
    id: 'iron_boots',
    name: 'Iron Boots',
    pattern: [
      [BlockId.IronIngot, null, BlockId.IronIngot],
      [BlockId.IronIngot, null, BlockId.IronIngot],
    ],
    output: createItemSlot(BlockId.IronBoots, 1),
  },
  {
    id: 'diamond_helmet',
    name: 'Diamond Helmet',
    pattern: [
      [BlockId.Diamond, BlockId.Diamond, BlockId.Diamond],
      [BlockId.Diamond, null, BlockId.Diamond],
    ],
    output: createItemSlot(BlockId.DiamondHelmet, 1),
  },
  {
    id: 'diamond_chestplate',
    name: 'Diamond Chestplate',
    pattern: [
      [BlockId.Diamond, null, BlockId.Diamond],
      [BlockId.Diamond, BlockId.Diamond, BlockId.Diamond],
      [BlockId.Diamond, BlockId.Diamond, BlockId.Diamond],
    ],
    output: createItemSlot(BlockId.DiamondChestplate, 1),
  },
  {
    id: 'diamond_leggings',
    name: 'Diamond Leggings',
    pattern: [
      [BlockId.Diamond, BlockId.Diamond, BlockId.Diamond],
      [BlockId.Diamond, null, BlockId.Diamond],
      [BlockId.Diamond, null, BlockId.Diamond],
    ],
    output: createItemSlot(BlockId.DiamondLeggings, 1),
  },
  {
    id: 'diamond_boots',
    name: 'Diamond Boots',
    pattern: [
      [BlockId.Diamond, null, BlockId.Diamond],
      [BlockId.Diamond, null, BlockId.Diamond],
    ],
    output: createItemSlot(BlockId.DiamondBoots, 1),
  },
  // Endgame, Enchanting, Farming & Fluid Tools
  {
    id: 'book',
    name: 'Book',
    shapeless: true,
    pattern: [[BlockId.SugarCane, BlockId.SugarCane, BlockId.SugarCane, BlockId.Leather]],
    output: { id: BlockId.Book, count: 1 },
  },
  {
    id: 'enchanting_table',
    name: 'Enchanting Table',
    pattern: [
      [null, BlockId.Book, null],
      [BlockId.Diamond, BlockId.Obsidian, BlockId.Diamond],
      [BlockId.Obsidian, BlockId.Obsidian, BlockId.Obsidian],
    ],
    output: { id: BlockId.EnchantingTable, count: 1 },
  },
  {
    id: 'flint_and_steel',
    name: 'Flint and Steel',
    shapeless: true,
    pattern: [[BlockId.IronIngot, BlockId.Gravel]],
    output: createItemSlot(BlockId.FlintAndSteel, 1),
  },
  {
    id: 'eye_of_ender',
    name: 'Eye of Ender',
    shapeless: true,
    pattern: [[BlockId.EnderPearl, BlockId.Glowstone]],
    output: { id: BlockId.EyeOfEnder, count: 1 },
  },
  {
    id: 'eye_of_ender_coal',
    name: 'Eye of Ender (Ember)',
    shapeless: true,
    pattern: [[BlockId.EnderPearl, BlockId.Coal]],
    output: { id: BlockId.EyeOfEnder, count: 1 },
  },
  {
    id: 'end_portal_frame',
    name: 'End Portal Frame',
    pattern: [
      [BlockId.Obsidian, BlockId.EyeOfEnder, BlockId.Obsidian],
      [BlockId.StoneBricks, BlockId.StoneBricks, BlockId.StoneBricks],
    ],
    output: { id: BlockId.EndPortalFrame, count: 3 },
  },
  {
    id: 'bread_wheat',
    name: 'Bread (Wheat)',
    pattern: [[BlockId.Wheat, BlockId.Wheat, BlockId.Wheat]],
    output: { id: BlockId.Bread, count: 1 },
  },
  {
    id: 'wood_hoe',
    name: 'Wooden Hoe',
    pattern: [
      [BlockId.OakPlanks, BlockId.OakPlanks],
      [null, BlockId.Stick],
      [null, BlockId.Stick],
    ],
    output: createItemSlot(BlockId.WoodHoe, 1),
  },
  {
    id: 'stone_hoe',
    name: 'Stone Hoe',
    pattern: [
      [BlockId.Cobblestone, BlockId.Cobblestone],
      [null, BlockId.Stick],
      [null, BlockId.Stick],
    ],
    output: createItemSlot(BlockId.StoneHoe, 1),
  },
  {
    id: 'iron_hoe',
    name: 'Iron Hoe',
    pattern: [
      [BlockId.IronIngot, BlockId.IronIngot],
      [null, BlockId.Stick],
      [null, BlockId.Stick],
    ],
    output: createItemSlot(BlockId.IronHoe, 1),
  },
  {
    id: 'bucket',
    name: 'Bucket',
    pattern: [
      [BlockId.IronIngot, null, BlockId.IronIngot],
      [null, BlockId.IronIngot, null],
    ],
    output: { id: BlockId.Bucket, count: 1 },
  },
];

// ============================================================================
// Furnace Smelting System (Pure & Unit-Testable)
// ============================================================================

export const SMELT_DURATION_SEC = 10.0;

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
    case BlockId.RawBeef:
      return BlockId.CookedBeef;
    case BlockId.RawChicken:
      return BlockId.CookedChicken;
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
      return SMELT_DURATION_SEC * 8; // Smelts 8 items (80s)
    case BlockId.OakLog:
    case BlockId.OakPlanks:
    case BlockId.BirchPlanks:
    case BlockId.SprucePlanks:
    case BlockId.Bookshelf:
    case BlockId.CraftingTable:
    case BlockId.Chest:
      return SMELT_DURATION_SEC * 1.5; // Smelts 1.5 items (15s)
    case BlockId.Stick:
    case BlockId.OakSlab:
    case BlockId.Ladder:
    case BlockId.OakFence:
      return SMELT_DURATION_SEC * 0.5; // Smelts 0.5 items (5s)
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
    if (state.smeltProgress >= SMELT_DURATION_SEC - 1e-6) {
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

  const next = slots.map((s) =>
    s ? { ...s, ...(s.enchantments ? { enchantments: s.enchantments.map((e) => ({ ...e })) } : {}) } : null,
  );
  const slot = next[index]!;
  const remaining = (slot.durability ?? def.maxDurability) - amount;
  if (remaining <= 0) {
    next[index] = null;
    return { nextSlots: next, broke: true, toolName: def.name };
  }
  slot.durability = remaining;
  return { nextSlots: next, broke: false, toolName: def.name };
}

/**
 * Reduces durability on every equipped armor piece when taking physical damage.
 */
export function damageArmorSlots(
  armorSlots: ReadonlyArray<InventorySlot | null>,
  amount = 1,
): { nextArmor: Array<InventorySlot | null>; brokeNames: string[]; changed: boolean } {
  if (amount <= 0) {
    return {
      nextArmor: armorSlots.map((s) =>
        s ? { ...s, ...(s.enchantments ? { enchantments: s.enchantments.map((e) => ({ ...e })) } : {}) } : null,
      ),
      brokeNames: [],
      changed: false,
    };
  }
  let changed = false;
  const brokeNames: string[] = [];
  const nextArmor = armorSlots.map((slot) => {
    if (!slot || slot.count <= 0) return null;
    const def = getBlockDef(slot.id);
    const clonedEnch = slot.enchantments ? { enchantments: slot.enchantments.map((e) => ({ ...e })) } : {};
    if (!def.maxDurability || !def.armorSlot) return { ...slot, ...clonedEnch };
    changed = true;
    const rem = (slot.durability ?? def.maxDurability) - amount;
    if (rem <= 0) {
      brokeNames.push(def.name);
      return null;
    }
    return { ...slot, ...clonedEnch, durability: rem };
  });
  return { nextArmor, brokeNames, changed };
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
