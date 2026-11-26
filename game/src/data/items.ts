import type { ItemDef, ItemId } from '../core/types';

const FISTS = { kind: 'melee', name: 'Fists', base: 3, strikes: 2, range: 1 } as const;
export const FISTS_ATTACK = FISTS;

export const ITEMS: Record<ItemId, ItemDef> = {
  stonetools: {
    id: 'stonetools', name: 'Stone Tools', slot: 'main', cost: { wood: 4, stone: 2 }, unlock: null, tier: 0,
    attack: { kind: 'melee', name: 'Stone Hammer', base: 3, strikes: 2, range: 1 }, canBuild: true, workMult: 1.75, look: 'tools',
    description: 'A stone hammer, a flint adze and wedges. Allows building and upgrading. The building the unit works yields ×1.75 (×1.5 bare-handed).',
    icon: 'items/stonetools.png',
  },
  tools: {
    id: 'tools', name: 'Iron Tools', slot: 'main', cost: { wood: 5, iron: 2 }, unlock: null,
    attack: { kind: 'melee', name: 'Hammer', base: 4, strikes: 2, range: 1 }, canBuild: true, workMult: 2,
    description: 'Hammer, saw and chisel of iron. Allows building and upgrading. The building the unit works yields ×2 (×1.75 with Stone Tools, ×1.5 bare-handed).',
    icon: 'items/tools.png',
  },
  club: {
    id: 'club', name: 'Wooden Club', slot: 'main', cost: { wood: 6 }, unlock: null, tier: 0,
    attack: { kind: 'melee', name: 'Club', base: 5, strikes: 2, range: 1 },
    description: 'A length of hardwood: the weapon of a house without iron. Melee 5×2.', icon: 'items/club.png',
  },
  sword: {
    id: 'sword', name: 'Iron Sword', slot: 'main', cost: { wood: 4, iron: 6 }, unlock: 'ironworking',
    attack: { kind: 'melee', name: 'Sword', base: 7, strikes: 3, range: 1 },
    description: 'A reliable blade. Melee 7×3.', icon: 'items/sword.png',
  },
  steelsword: {
    id: 'steelsword', name: 'Steel Sword', slot: 'main', cost: { wood: 4, iron: 10, stone: 2 }, unlock: 'steelworking', tier: 2, look: 'sword',
    attack: { kind: 'melee', name: 'Steel Sword', base: 9, strikes: 3, range: 1 },
    description: 'Folded steel that keeps its edge. Melee 9×3.', icon: 'items/steelsword.png',
  },
  runesword: {
    id: 'runesword', name: 'Enchanted Sword', slot: 'main', cost: { iron: 10, crystal: 8, gold: 6 }, unlock: 'enchanting', tier: 3, look: 'sword',
    attack: { kind: 'melee', name: 'Runeblade', base: 11, strikes: 3, range: 1 },
    stats: { int: 1 }, manaPerTurn: 1,
    description: 'Steel quenched in aether, its runes alight. Melee 11×3, +1 Intellect, +1 mana per turn.', icon: 'items/runesword.png',
  },
  spear: {
    id: 'spear', name: 'Spear', slot: 'main', cost: { wood: 6, iron: 4 }, unlock: 'polearms',
    attack: { kind: 'melee', name: 'Spear', base: 6, strikes: 3, range: 1, firststrike: true, vsMounted: 1.5 },
    description: 'Melee 6×3. First strike: always strikes first, even when defending. +50% damage against mounted units.',
    icon: 'items/spear.png',
  },
  axe: {
    id: 'axe', name: 'War Axe', slot: 'main', cost: { wood: 4, iron: 7 }, unlock: 'ironworking',
    attack: { kind: 'melee', name: 'Axe', base: 10, strikes: 2, range: 1 },
    description: 'Heavy, brutal chops. Melee 10×2.', icon: 'items/axe.png',
  },
  bow: {
    id: 'bow', name: 'Longbow', slot: 'main', twoHanded: true, cost: { wood: 8, iron: 1 }, unlock: 'archery',
    attack: { kind: 'ranged', name: 'Longbow', base: 6, strikes: 3, range: 2 },
    meleeFallback: { kind: 'melee', name: 'Bow Bash', base: 2, strikes: 1, range: 1 },
    description: 'Ranged 6×3 at up to 2 hexes. Two-handed.', icon: 'items/bow.png',
  },
  staff: {
    id: 'staff', name: 'Magic Staff', slot: 'main', twoHanded: true, cost: { wood: 4, crystal: 4 }, unlock: 'arcana',
    attack: { kind: 'magic', name: 'Arcane Bolt', base: 8, strikes: 2, range: 2 },
    meleeFallback: { kind: 'melee', name: 'Staff', base: 3, strikes: 2, range: 1 },
    stats: { int: 2 },
    description: 'Magic 8×2 at range 2 (always 70% to hit). +2 Intellect. Two-handed.', icon: 'items/staff.png',
  },
  wand: {
    id: 'wand', name: 'Wand', slot: 'main', cost: { wood: 2, crystal: 3, iron: 1 }, unlock: 'wandcraft',
    attack: { kind: 'magic', name: 'Spark', base: 5, strikes: 3, range: 2 },
    stats: { int: 1 }, manaPerTurn: 1,
    description: 'Magic 5×3 at range 2. +1 Intellect, +1 mana per turn.', icon: 'items/wand.png',
  },
  woodshield: {
    id: 'woodshield', name: 'Wooden Shield', slot: 'off', cost: { wood: 6 }, unlock: null, tier: 0, look: 'shield',
    stats: { block: 1 }, terrainDefense: 5,
    description: 'Planks and hide. +1 block and +5% defense on any terrain. Cannot be used with two-handed weapons.', icon: 'items/woodshield.png',
  },
  shield: {
    id: 'shield', name: 'Iron Shield', slot: 'off', cost: { wood: 6, iron: 3 }, unlock: 'shieldcraft',
    stats: { block: 2, armor: 5 }, terrainDefense: 5,
    description: '+2 block, +5% armor and +5% defense on any terrain. Cannot be used with two-handed weapons.', icon: 'items/shield.png',
  },
  tunic: {
    id: 'tunic', name: 'Padded Tunic', slot: 'body', cost: { food: 4, gold: 2 }, unlock: null,
    stats: { block: 1, armor: 5 }, body: 'commoner',
    description: 'Quilted cloth. +1 block, +5% armor.', icon: 'items/tunic.png',
  },
  leather: {
    id: 'leather', name: 'Leather Armor', slot: 'body', cost: { food: 6, wood: 4 }, unlock: 'tanning',
    stats: { block: 2, armor: 10 }, body: 'light',
    description: 'Hardened leather. +2 block, +10% armor.', icon: 'items/leather.png',
  },
  mail: {
    id: 'mail', name: 'Chain Mail', slot: 'body', cost: { iron: 6, food: 2 }, unlock: 'mailsmithing', look: 'leather',
    stats: { block: 3, armor: 15 }, body: 'light',
    description: 'Riveted iron rings over padding. +3 block, +15% armor.', icon: 'items/mail.png',
  },
  plate: {
    id: 'plate', name: 'Plate Armor', slot: 'body', cost: { iron: 10, stone: 2 }, unlock: 'platesmithing',
    stats: { block: 3, armor: 25, mov: -1 }, body: 'heavy',
    description: 'Full steel plate. +3 block, +25% armor, −1 movement.', icon: 'items/plate.png',
  },
  robe: {
    id: 'robe', name: 'Mage Robe', slot: 'body', cost: { crystal: 3, gold: 4 }, unlock: 'arcana',
    stats: { armor: 5, int: 2 }, manaPerTurn: 1, body: 'robe',
    description: 'Runed silk. +5% armor, +2 Intellect, +1 mana per turn.', icon: 'items/robe.png',
  },
  amulet: {
    id: 'amulet', name: 'Amulet of Vigor', slot: 'trinket', cost: { crystal: 3, gold: 6 }, unlock: 'jewelcraft',
    stats: { maxHp: 10 }, regen: 3,
    description: '+10 max HP and regenerate 3 HP per turn.', icon: 'items/amulet.png',
  },
  ring: {
    id: 'ring', name: 'Ring of Focus', slot: 'trinket', cost: { crystal: 4, gold: 4 }, unlock: 'jewelcraft',
    stats: { int: 2 }, magicDamageMult: 1.15,
    description: '+2 Intellect and +15% magic damage.', icon: 'items/ring.png',
  },
  horse: {
    id: 'horse', name: 'Warmount', slot: 'mount', cost: { food: 10, gold: 6, iron: 2 }, unlock: 'horsemanship',
    stats: { mov: 3 }, mount: true,
    description: '+3 movement. Charge: +25% melee damage when attacking from flat terrain. −10% defense in forest, hills and swamp. (Humans ride warhorses, orcs dire wolves, the undead nightmares.)',
    icon: 'items/horse.png',
  },
};

export const ITEM_LIST: ItemDef[] = Object.values(ITEMS);

/** The item whose 3D model `id` is drawn with (itself unless it borrows another's). */
export function itemLook(id: ItemId): ItemId {
  return ITEMS[id]?.look ?? id;
}

/** Equipment tier: 0 wood, 1 iron, 2 steel, 3 enchanted. */
export function itemTier(id: ItemId): number {
  return ITEMS[id]?.tier ?? 1;
}
