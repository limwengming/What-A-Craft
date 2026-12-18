import {
  BlockId,
  EnchantmentType,
  getBlockDef,
  InventorySlot,
  ItemEnchantment,
} from './blocks';

export interface EnchantmentOffer {
  tier: 1 | 2 | 3;
  costLevels: 1 | 2 | 3;
  enchantment: ItemEnchantment;
  runeText: string;
  label: string;
  effectSummary: string;
  canAfford: boolean;
}

export interface PlayerXpState {
  xpLevel: number;
  /** Fractional progress towards next level in [0, 1) */
  xpProgress: number;
  xpTotal: number;
}

const ROMAN: Record<1 | 2 | 3, string> = {
  1: 'I',
  2: 'II',
  3: 'III',
};

const RUNE_PHRASES: Record<EnchantmentType, [string, string, string]> = {
  sharpness: ['ᛊᚺᚨᚱᛈ ᛖᛞᚷᛖ', 'ᚦᛖ ᛒᛚᚨᛞᛖ ᛊᛟᚾᚷ', 'ᚹᚱᚨᚦ ᛟᚠ ᛊᛏᛖᛖᛚ'],
  efficiency: ['ᛊᚹᛁᚠᛏ ᛊᛏᛟᚾᛖ', 'ᚺᚨᛊᛏᛖ ᛟᚠ ᛞᛖᛖᛈ', 'ᛗᚨᛊᛏᛖᚱ ᛟᚠ ᛟᚱᛖ'],
  protection: ['ᚹᚨᚱᛞ ᛟᚠ ᛁᚱᛟᚾ', 'ᚨᛖᚷᛁᛊ ᛊᚺᛁᛖᛚᛞ', 'ᛒᚨᛊᛏᛁᛟᚾ ᛟᚠ ᛚᛁᚷᚺᛏ'],
  feather_falling: ['ᚹᛁᚾᛞ ᛟᚠ ᛈᛚᚢᛗᛖ', 'ᛊᛟᚠᛏ ᚨᛁᚱ ᛊᛏᛖᛈ', 'ᚷᚱᚨᚹᛁᛏᚤ ᛒᚨᚾᛖ'],
};

/** Vanilla-inspired XP needed to advance from `level` to `level + 1`. */
export function xpToNextLevel(level: number): number {
  const lv = Math.max(0, Math.floor(level));
  if (lv <= 15) return 2 * lv + 7;
  if (lv <= 30) return 5 * lv - 38;
  return 9 * lv - 158;
}

/** Adds raw XP points to player state and returns the updated state + whether level increased. */
export function addPlayerXp(
  state: PlayerXpState,
  xpGain: number,
): { next: PlayerXpState; leveledUp: boolean; levelsGained: number } {
  if (xpGain <= 0 || !Number.isFinite(xpGain)) {
    return { next: { ...state }, leveledUp: false, levelsGained: 0 };
  }

  let level = Math.max(0, Math.floor(state.xpLevel));
  let needed = xpToNextLevel(level);
  let currentPoints = Math.max(0, state.xpProgress) * needed + xpGain;
  let levelsGained = 0;

  while (currentPoints >= needed) {
    currentPoints -= needed;
    level += 1;
    levelsGained += 1;
    needed = xpToNextLevel(level);
  }

  return {
    next: {
      xpLevel: level,
      xpProgress: Math.max(0, Math.min(0.9999, currentPoints / needed)),
      xpTotal: Math.max(0, Math.floor(state.xpTotal + xpGain)),
    },
    leveledUp: levelsGained > 0,
    levelsGained,
  };
}

/** Spends whole XP levels (for Enchanting Table). */
export function consumeXpLevels(
  state: PlayerXpState,
  levelsCost: number,
): { next: PlayerXpState; ok: boolean } {
  const cost = Math.max(0, Math.floor(levelsCost));
  if (state.xpLevel < cost) {
    return { next: { ...state }, ok: false };
  }
  return {
    next: {
      xpLevel: state.xpLevel - cost,
      xpProgress: state.xpProgress,
      xpTotal: state.xpTotal,
    },
    ok: true,
  };
}

/** Determines which EnchantmentType an item is eligible for, or null if non-enchantable. */
export function getEligibleEnchantmentType(itemId: BlockId): EnchantmentType | null {
  const def = getBlockDef(itemId);
  if (def.toolKind === 'sword') return 'sharpness';
  if (def.toolKind === 'pickaxe' || def.toolKind === 'axe' || def.toolKind === 'shovel') {
    return 'efficiency';
  }
  if (def.armorSlot === 'boots') return 'feather_falling';
  if (def.armorSlot) return 'protection';
  return null;
}

export function isEnchantableSlot(slot: InventorySlot | null): boolean {
  if (!slot || slot.count <= 0) return false;
  return getEligibleEnchantmentType(slot.id) !== null;
}

export function isSlotEnchanted(slot: InventorySlot | null | undefined): boolean {
  return Boolean(slot && slot.enchantments && slot.enchantments.length > 0);
}

export function formatEnchantmentName(ench: ItemEnchantment): string;
export function formatEnchantmentName(type: EnchantmentType, level: 1 | 2 | 3): string;
export function formatEnchantmentName(
  enchOrType: ItemEnchantment | EnchantmentType,
  levelArg?: 1 | 2 | 3,
): string {
  const type = typeof enchOrType === 'string' ? enchOrType : enchOrType.type;
  const level = (typeof enchOrType === 'string' ? levelArg ?? 1 : enchOrType.level) as 1 | 2 | 3;
  const base =
    type === 'sharpness'
      ? 'Sharpness'
      : type === 'efficiency'
        ? 'Efficiency'
        : type === 'feather_falling'
          ? 'Feather Falling'
          : 'Protection';
  return `${base} ${ROMAN[level] ?? 'I'}`;
}

export function getEnchantmentEffectSummary(ench: ItemEnchantment): string {
  if (ench.type === 'sharpness') {
    const bonus = getSharpnessBonusFromLevel(ench.level);
    return `+${bonus.toFixed(1)} Melee Damage`;
  }
  if (ench.type === 'efficiency') {
    const mult = getEfficiencyMultiplierFromLevel(ench.level);
    return `${mult.toFixed(2)}x Mining Speed`;
  }
  if (ench.type === 'feather_falling') {
    const pct = Math.round(getFeatherFallingReductionFromLevel(ench.level) * 100);
    return `-${pct}% Fall & Pearl Damage`;
  }
  const pct = Math.round(getProtectionBonusFraction(ench.level) * 100);
  return `+${pct}% Damage Reduction`;
}

/** Generates 3 tiered Enchanting Table offers (Level 1, 2, 3) for a placed slot. */
export function getEnchantmentOffers(
  slot: InventorySlot | null,
  playerXpLevel: number,
  isCreative = false,
): EnchantmentOffer[] {
  if (!slot || slot.count <= 0) return [];
  const type = getEligibleEnchantmentType(slot.id);
  if (!type) return [];

  const existingLevel =
    slot.enchantments?.find((e) => e.type === type)?.level ?? 0;

  const tiers: Array<1 | 2 | 3> = [1, 2, 3];
  return tiers.map((tier) => {
    const enchantment: ItemEnchantment = { type, level: tier };
    const canUpgrade = tier > existingLevel;
    return {
      tier,
      costLevels: tier,
      enchantment,
      runeText: RUNE_PHRASES[type][tier - 1],
      label: formatEnchantmentName(enchantment),
      effectSummary: getEnchantmentEffectSummary(enchantment),
      canAfford: canUpgrade && (isCreative || playerXpLevel >= tier),
    };
  });
}

/** Applies or upgrades an enchantment on a cloned InventorySlot. */
export function applyEnchantmentToSlot(
  slot: InventorySlot,
  enchantment: ItemEnchantment,
): InventorySlot {
  const existing = slot.enchantments ? slot.enchantments.map((e) => ({ ...e })) : [];
  const idx = existing.findIndex((e) => e.type === enchantment.type);
  if (idx >= 0) {
    existing[idx] = {
      type: enchantment.type,
      level: Math.max(existing[idx].level, enchantment.level) as 1 | 2 | 3,
    };
  } else {
    existing.push({ ...enchantment });
  }
  return {
    ...slot,
    enchantments: existing,
  };
}

/** Performs an end-to-end Enchanting Table transaction (validates item, deducts 1-3 XP levels, applies buff). */
export function performEnchantTransaction(
  slot: InventorySlot | null,
  tier: 1 | 2 | 3,
  xpState: PlayerXpState,
  isCreative = false,
): {
  ok: boolean;
  nextSlot: InventorySlot | null;
  nextXp: PlayerXpState;
  applied: ItemEnchantment | null;
  reason?: string;
} {
  if (!slot || slot.count <= 0) {
    return { ok: false, nextSlot: slot, nextXp: xpState, applied: null, reason: 'Place a Sword, Tool, or Armor item first.' };
  }
  const offers = getEnchantmentOffers(slot, xpState.xpLevel, isCreative);
  const offer = offers.find((o) => o.tier === tier);
  if (!offer) {
    return { ok: false, nextSlot: slot, nextXp: xpState, applied: null, reason: 'This item cannot be enchanted.' };
  }
  const existing = slot.enchantments?.find((e) => e.type === offer.enchantment.type)?.level ?? 0;
  if (tier <= existing) {
    return { ok: false, nextSlot: slot, nextXp: xpState, applied: null, reason: 'Item already has this enchantment level or higher.' };
  }
  if (!isCreative && xpState.xpLevel < offer.costLevels) {
    return { ok: false, nextSlot: slot, nextXp: xpState, applied: null, reason: `Requires ${offer.costLevels} EXP levels.` };
  }

  const nextXp = isCreative ? { ...xpState } : consumeXpLevels(xpState, offer.costLevels).next;
  const nextSlot = applyEnchantmentToSlot(slot, offer.enchantment);
  return {
    ok: true,
    nextSlot,
    nextXp,
    applied: offer.enchantment,
  };
}

// ============================================================================
// Quantitative Gameplay Stat Buffs
// ============================================================================

export function getSlotEnchantmentLevel(
  slot: InventorySlot | null | undefined,
  type: EnchantmentType,
): number {
  if (!slot || !slot.enchantments) return 0;
  const found = slot.enchantments.find((e) => e.type === type);
  return found ? found.level : 0;
}

export function getSharpnessBonusFromLevel(level: number): number {
  if (level <= 0) return 0;
  // Sharpness I = +2.5, II = +5.0, III = +7.5 melee damage
  return level * 2.5;
}

/** Quantifiable melee damage bonus from Sharpness I-III on a held Sword/weapon. */
export function getSharpnessBonus(slot: InventorySlot | null | undefined): number {
  return getSharpnessBonusFromLevel(getSlotEnchantmentLevel(slot, 'sharpness'));
}

export function getEfficiencyMultiplierFromLevel(level: number): number {
  if (level <= 0) return 1.0;
  // Efficiency I = 1.45x, II = 1.95x, III = 2.6x block-breaking speed
  if (level === 1) return 1.45;
  if (level === 2) return 1.95;
  return 2.6;
}

/** Mining speed multiplier from Efficiency I-III on Pickaxes / Axes / Shovels. */
export function getEfficiencyMultiplier(slot: InventorySlot | null | undefined): number {
  return getEfficiencyMultiplierFromLevel(getSlotEnchantmentLevel(slot, 'efficiency'));
}

export function getProtectionBonusFraction(level: number): number {
  if (level <= 0) return 0;
  // Per piece: Protection I = 8%, II = 15%, III = 22%
  if (level === 1) return 0.08;
  if (level === 2) return 0.15;
  return 0.22;
}

/**
 * Total additional percentage damage reduction from Protection I-III across all equipped armor slots.
 * Capped at 64% additional reduction on top of base armor defense.
 */
export function computeArmorProtectionReduction(
  armorSlots: ReadonlyArray<InventorySlot | null>,
): number {
  let sum = 0;
  for (let i = 0; i < armorSlots.length; i++) {
    const lv = getSlotEnchantmentLevel(armorSlots[i], 'protection');
    if (lv > 0) sum += getProtectionBonusFraction(lv);
  }
  return Math.max(0, Math.min(0.64, sum));
}

export function getFeatherFallingReductionFromLevel(level: number): number {
  if (level <= 0) return 0;
  // Feather Falling I = 45%, II = 75%, III = 100% fall/pearl mitigation
  if (level === 1) return 0.45;
  if (level === 2) return 0.75;
  return 1.0;
}

export function getEquippedFeatherFallingLevel(
  armorSlots: ReadonlyArray<InventorySlot | null>,
): number {
  let maxLv = 0;
  for (let i = 0; i < armorSlots.length; i++) {
    const lv = getSlotEnchantmentLevel(armorSlots[i], 'feather_falling');
    if (lv > maxLv) maxLv = lv;
  }
  return maxLv;
}

/**
 * Computes Survival Ender Pearl landing damage (5 HP = 2.5 hearts base).
 * Wearing Boots with Feather Falling completely negates (Lv III) or heavily reduces it.
 */
export function computeEnderPearlDamage(
  armorSlots: ReadonlyArray<InventorySlot | null>,
): number {
  const ffLevel = getEquippedFeatherFallingLevel(armorSlots);
  if (ffLevel <= 0) return 5;
  if (ffLevel === 1) return 2;
  if (ffLevel === 2) return 1;
  return 0;
}

/** EXP reward for mining mineral ores in Survival mode. */
export function getOreXpReward(blockId: BlockId): number {
  switch (blockId) {
    case BlockId.CoalOre:
      return 2;
    case BlockId.IronOre:
      return 3;
    case BlockId.GoldOre:
      return 4;
    case BlockId.DiamondOre:
      return 7;
    default:
      return 0;
  }
}
