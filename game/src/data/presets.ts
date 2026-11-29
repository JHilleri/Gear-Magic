import type { PresetDef, PresetId, ResourceCost, UnitStats } from '../core/types';

/** House Valen's commoner (each house has its own: FactionDef.recruitCost). */
export const COMMONER_COST: ResourceCost = { gold: 15, food: 5 };

export const COMMONER_STATS: UnitStats = { maxHp: 30, str: 4, dex: 4, int: 3, armor: 0, block: 0, mov: 5, vis: 4 };
/**
 * The Ashen Covenant's raised skeletons (bound units, DESIGN §2): two thirds of the commoner's hit
 * points, a little less Strength and Dexterity, and mindless (Intellect 0, the house's Intellect mod
 * skipped); they never level, so they stay this frail. A revenant promoted from
 * one gets the commoner's body and every house mod.
 */
export const SKELETON_STATS: UnitStats = { maxHp: 20, str: 3, dex: 3, int: 0, armor: 0, block: 0, mov: 5, vis: 4 };
export const LEADER_STATS: UnitStats = { maxHp: 46, str: 6, dex: 5, int: 5, armor: 10, block: 1, mov: 5, vis: 5 };

/** Every leader starts at level 2 knowing how to lead: the base perk of the command branch. */
export const LEADER_PERKS: readonly string[] = ['passive_leadership'];

export const PRESETS: Record<PresetId, PresetDef> = {
  commoner:   { id: 'commoner', name: 'Commoner', items: [], sites: ['house', 'castle', 'training'], description: 'An unequipped villager. Give them tools, weapons or armor to specialise.' },
  builder:    { id: 'builder', name: 'Builder', items: ['stonetools'], sites: ['house', 'castle'], description: "A commoner with Stone Tools: constructs and upgrades buildings, and works them at ×1.75 output (×2 with Iron Tools, ×1.5 bare-handed), more with the Industrious perk." },
  militia:    { id: 'militia', name: 'Militia', items: ['club', 'woodshield'], sites: ['training', 'castle'], description: 'Club and wooden shield: a levy any house can raise before it works iron.' },
  swordsman:  { id: 'swordsman', name: 'Swordsman', items: ['sword', 'tunic'], sites: ['training', 'castle'], perks: ['eff_attack'], description: 'Sword and padded tunic. Solid line infantry. Level 2: Weapon Mastery.' },
  spearman:   { id: 'spearman', name: 'Spearman', items: ['spear', 'leather'], sites: ['training', 'castle'], perks: ['eff_attack'], description: 'Spear and leather armor. First strike; deadly to cavalry. Level 2: Weapon Mastery.' },
  archer:     { id: 'archer', name: 'Archer', items: ['bow', 'leather'], sites: ['training', 'castle'], perks: ['eff_ranged'], description: 'Longbow and leather armor. Attacks from 2 hexes. Level 2: Keen Eye.' },
  knight:     { id: 'knight', name: 'Knight', items: ['sword', 'shield', 'plate', 'horse'], sites: ['castle'], perks: ['eff_attack'], description: 'Mounted, plated and shielded. Expensive and devastating on open ground. Level 2: Weapon Mastery.' },
  apprentice: { id: 'apprentice', name: 'Apprentice', items: ['wand', 'robe'], sites: ['magetower', 'castle'], perks: ['passive_firemagic'], description: 'Wand and robe. Ranged magic and a trickle of mana. Level 2: Fire Magic.' },
  battlemage: { id: 'battlemage', name: 'Battle Mage', items: ['staff', 'robe', 'ring'], sites: ['magetower'], perks: ['passive_firemagic'], description: 'Staff, robe and Ring of Focus. Heavy magical firepower. Level 2: Fire Magic.' },
  whitemage:  { id: 'whitemage', name: 'White Mage', items: ['wand', 'robe'], sites: ['magetower', 'castle'], perks: ['passive_whitemagic'], description: 'Wand and robe. Cures poison around it; its levels open Mend, the Healing Aura and Shrines. Level 2: White Magic.' },
};

export const PRESET_LIST = Object.values(PRESETS);
