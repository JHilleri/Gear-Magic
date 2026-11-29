import type { FactionDef, FactionId, MonsterKind, ResourceCost, TechId, UnitStats } from '../core/types';
import { SKELETON_STATS } from './presets';

export const FACTIONS: Record<FactionId, FactionDef> = {
  valen: {
    id: 'valen', name: 'House Valen', race: 'human', color: '#2f6fd6', accent: '#e8c35a',
    statMods: { dex: 1 }, rangedMult: 1.1, leaderName: 'Queen Aldra Valen', leaderGender: 'female',
    // Gold and food: the full economy (DESIGN §2).
    coin: 'gold', eats: true, upkeep: { food: 1 }, recruitCost: { gold: 15, food: 5 },
    // Humans are born workers: the base perk of the civil trades (DESIGN §4.7).
    innatePassives: ['industrious'],
    unitNames: ['Edric', 'Aldric', 'Tobin', 'Godwin', 'Garrick', 'Hal', 'Osric', 'Bryn', 'Cael', 'Leofric', 'Rowan', 'Brand', 'Wendel', 'Cedric', 'Aldous', 'Oswin', 'Piers', 'Jory', 'Wulfric', 'Corwin'],
    femaleUnitNames: ['Aelis', 'Edith', 'Maud', 'Isolde', 'Rowena', 'Elswyth', 'Matilda', 'Avelina', 'Aldith', 'Elinor', 'Wynne', 'Hilde', 'Sibyl', 'Cecily', 'Alys', 'Agnes', 'Beatrix', 'Margery', 'Tamsin', 'Elspeth'],
    emblem: 'emblems/valen.png',
    startingTechs: ['archery', 'tanning'],
    researchPriority: ['archery', 'writing', 'mining', 'tanning', 'ironworking', 'polearms', 'crystallore', 'arcana', 'rites', 'spell_heal', 'shieldcraft', 'croprotation', 'mailsmithing', 'forestry', 'masonry', 'architecture', 'steelworking', 'horsemanship', 'spell_bless', 'spell_farsight', 'guilds', 'platesmithing', 'metallurgy', 'spell_haste', 'pyromancy', 'scholarship', 'mentorship', 'enchanting', 'spell_fireball', 'wandcraft', 'tactics', 'jewelcraft', 'grandarchitecture', 'spell_summon', 'spell_storm'],
    flavor: 'Disciplined knights and archers of the river kingdom, sworn to the Silver Crown.',
  },
  thorn: {
    id: 'thorn', name: 'Thornwild Clans', race: 'orc', color: '#c8342b', accent: '#d9c9a3',
    statMods: { maxHp: 5, str: 2, int: -1 }, meleeMult: 1.1, leaderName: 'Warchief Grukka Thornfist',
    // Food and honor: honor replaces gold, won by fighting and in the Arena (DESIGN §2).
    coin: 'honor', eats: true, upkeep: { food: 1, honor: 0.5 }, recruitCost: { honor: 15, food: 5 },
    innatePassives: ['regeneration'],
    // Warriors, not scholars: research comes a quarter slower (DESIGN §6).
    researchMult: 0.75,
    // A warband from the first turn: the clans rule the early game (DESIGN §2).
    startingUnits: ['militia', 'militia'],
    unitNames: ['Gash', 'Grakk', 'Urzog', 'Brakka', 'Throk', 'Durz', 'Dagrum', 'Skarn', 'Hrok', 'Krull', 'Narzh', 'Vorn', 'Zug', 'Brug', 'Borgo', 'Kazgar', 'Mogg', 'Taruk'],
    emblem: 'emblems/thorn.png',
    startingTechs: ['polearms'],
    researchPriority: ['polearms', 'mining', 'ironworking', 'tanning', 'croprotation', 'horsemanship', 'shieldcraft', 'archery', 'mailsmithing', 'masonry', 'crystallore', 'arcana', 'pyromancy', 'spell_fireball', 'writing', 'forestry', 'architecture', 'steelworking', 'platesmithing', 'rites', 'spell_heal', 'tactics', 'metallurgy', 'guilds', 'wandcraft', 'spell_storm', 'enchanting', 'jewelcraft', 'spell_farsight', 'scholarship', 'mentorship', 'spell_bless', 'spell_haste', 'grandarchitecture', 'spell_summon'],
    flavor: 'Wolf-riding warbands of the thorn forests. They value strength above all.',
  },
  ashen: {
    id: 'ashen', name: 'Ashen Covenant', race: 'undead', color: '#8a4fd6', accent: '#9aa0a6',
    statMods: { int: 2, armor: 5 }, magicMult: 1.1, leaderName: 'Lich-Lord Morvain',
    // Gold and mana, no food: many cheap bound skeletons raised with mana, a few revenants promoted
    // from them (DESIGN §2). Skeletons take summon slots (summonSlots on top of SUMMON_BASE) and pay no upkeep.
    coin: 'gold', eats: false, upkeep: { mana: 0.5 }, recruitCost: { mana: 5, gold: 2 },
    unitBase: SKELETON_STATS, raisesDead: true, summonSlots: 12, poisonImmune: true,
    unitNames: ['Vesper', 'Grimwald', 'Sorrow', 'Malek', 'Ilse', 'Mortis', 'Caskel', 'Nyx', 'Revna', 'Thane', 'Ossian', 'Lethe', 'Hollow', 'Vael', 'Duskan', 'Sepulka'],
    emblem: 'emblems/ashen.png',
    startingTechs: ['crystallore'],
    researchPriority: ['crystallore', 'writing', 'mining', 'soulharvest', 'necromancy', 'arcana', 'bonemending', 'masonry', 'gravelegion', 'pyromancy', 'spell_fireball', 'wandcraft', 'ironworking', 'rites', 'spell_heal', 'spell_mendbound', 'jewelcraft', 'spell_summon', 'tanning', 'polearms', 'spell_farsight', 'shieldcraft', 'archery', 'spell_storm', 'scholarship', 'guilds', 'mentorship', 'architecture', 'steelworking', 'enchanting', 'mailsmithing', 'spell_bless', 'spell_haste', 'platesmithing', 'metallurgy', 'forestry', 'horsemanship', 'tactics', 'grandarchitecture'],
    flavor: 'Revenants bound by the Covenant of Ash, hungering for the living crystal.',
  },
  neutral: {
    id: 'neutral', name: 'The Wilds', race: 'monster', color: '#8a8a8a', accent: '#5a5a5a',
    statMods: {}, coin: 'gold', eats: false, upkeep: {}, recruitCost: {}, leaderName: '', unitNames: [], emblem: 'emblems/neutral.png', researchPriority: [], startingTechs: [],
    flavor: 'Beasts and guardians of the old ruins.',
  },
};

export const PLAYABLE_FACTIONS: FactionId[] = ['valen', 'thorn', 'ashen'];

const STAT_LABEL: Record<keyof UnitStats, string> = {
  maxHp: 'HP', str: 'Strength', dex: 'Dexterity', int: 'Intellect', armor: 'armor', block: 'block', mov: 'movement', vis: 'vision',
};

/**
 * The house's real perks, built from its data (statMods, damage multipliers, upkeep, starting
 * techs) so the New Game card can never advertise something the rules do not do.
 */
export function factionPerks(def: FactionDef, techName: (t: TechId) => string = (t) => t): string[] {
  const out: string[] = [];
  const mods = Object.entries(def.statMods) as [keyof UnitStats, number][];
  if (mods.length) out.push(mods.map(([k, v]) => `${v > 0 ? '+' : ''}${v}${k === 'armor' ? '%' : ''} ${STAT_LABEL[k]}`).join(', '));
  const mult: string[] = [];
  if (def.meleeMult) mult.push(`+${Math.round((def.meleeMult - 1) * 100)}% melee`);
  if (def.rangedMult) mult.push(`+${Math.round((def.rangedMult - 1) * 100)}% ranged`);
  if (def.magicMult) mult.push(`+${Math.round((def.magicMult - 1) * 100)}% magic`);
  if (mult.length) out.push(`${mult.join(', ')} damage`);
  if (def.coin === 'honor') out.push('Honor instead of gold: won by fighting and in the Arena');
  if (!def.eats) out.push('Never eats: no food at all');
  out.push(`Upkeep per unit: ${upkeepText(def.upkeep)}`);
  if (def.innatePassives?.includes('regeneration')) out.push('Every unit regenerates (opens Second Wind)');
  if (def.innatePassives?.includes('industrious')) out.push('Every unit is Industrious: +25% work in buildings, opens the civil trades');
  if (def.researchMult && def.researchMult !== 1) out.push(`${def.researchMult > 1 ? '+' : '−'}${Math.round(Math.abs(def.researchMult - 1) * 100)}% research`);
  if (def.raisesDead) out.push('Raises the dead with mana: bound skeletons, promoted into revenants');
  if (def.poisonImmune) out.push('Immune to poison');
  if (def.startingUnits?.length) out.push(`Starts with a warband of ${def.startingUnits.length}`);
  for (const t of def.startingTechs ?? []) out.push(`Starts with ${techName(t)}`);
  return out;
}

/** "1 food, 0.5 honor" (the house's upkeep in words). */
export function upkeepText(c: ResourceCost): string {
  const parts = Object.entries(c).filter(([, v]) => v).map(([k, v]) => `${v} ${k}`);
  return parts.length ? parts.join(', ') : 'none';
}

export interface MonsterDef {
  kind: MonsterKind;
  name: string;
  stats: UnitStats;
  attack: { kind: 'melee' | 'ranged' | 'magic'; name: string; base: number; strikes: number; range: number };
  level: number;
  passives?: ('poison' | 'regeneration' | 'skirmisher')[];
  /** Summon slots it takes when summoned by a house (sim/summons summonSlotsOf; default 1). */
  slots?: number;
  description: string;
}

export const MONSTERS: Record<MonsterKind, MonsterDef> = {
  wolf:      { kind: 'wolf', name: 'Grey Wolf', level: 1, stats: { maxHp: 28, str: 4, dex: 2, int: 0, armor: 0, block: 0, mov: 7, vis: 5 }, attack: { kind: 'melee', name: 'Fangs', base: 5, strikes: 2, range: 1 }, passives: ['skirmisher'], description: 'Hunts in packs near the ruins.' },
  spider:    { kind: 'spider', name: 'Giant Spider', level: 2, stats: { maxHp: 38, str: 5, dex: 4, int: 0, armor: 5, block: 1, mov: 5, vis: 4 }, attack: { kind: 'melee', name: 'Venom Bite', base: 6, strikes: 2, range: 1 }, passives: ['poison'], description: 'Its bite poisons.' },
  golem:     { kind: 'golem', name: 'Ruin Golem', level: 3, stats: { maxHp: 64, str: 8, dex: 0, int: 0, armor: 20, block: 3, mov: 3, vis: 3 }, attack: { kind: 'melee', name: 'Stone Fist', base: 11, strikes: 2, range: 1 }, passives: ['regeneration'], description: 'Ancient guardian of the ruins.' },
  elemental: { kind: 'elemental', name: 'Stone Elemental', level: 0, stats: { maxHp: 54, str: 6, dex: 0, int: 0, armor: 15, block: 2, mov: 4, vis: 3 }, attack: { kind: 'melee', name: 'Boulder Fist', base: 9, strikes: 2, range: 1 }, slots: 3, description: 'Summoned earth spirit. Crumbles after 8 turns. Takes 3 summon slots.' },
};
