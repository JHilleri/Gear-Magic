import type { ActiveId, ActiveSkillDef, PassiveId, SkillOptionDef, XpCategory } from '../core/types';
import { augmentText } from './ranks';

/** Every kind of experience, in display order (DESIGN §4.7). */
export const XP_CATEGORIES: readonly XpCategory[] = ['melee', 'ranged', 'building', 'civic', 'explore', 'leader', 'magic'];

export const XP_CATEGORY_NAMES: Record<XpCategory, string> = {
  melee: 'Melee', ranged: 'Ranged', building: 'Building', civic: 'Civic', explore: 'Exploration', leader: 'Leadership', magic: 'Research & Magic',
};

/** A fresh all-zero XP tally (every category present, so sums and UI bars never meet undefined). */
export function zeroXp(): Record<XpCategory, number> {
  return { melee: 0, ranged: 0, building: 0, civic: 0, explore: 0, leader: 0, magic: 0 };
}

/** A passive. Its description is its rank-1 effect; data/ranks.ts states every rank (DESIGN §4.8). */
export interface PassiveDef { name: string; description: string; icon: string }

export const PASSIVES: Record<PassiveId, PassiveDef> = {
  regeneration: { name: 'Regeneration', description: augmentText('regeneration', 1), icon: 'skills/regeneration.png' },
  poison:       { name: 'Venom Blades', description: augmentText('poison', 1), icon: 'skills/poison.png' },
  skirmisher:   { name: 'Skirmisher', description: augmentText('skirmisher', 1), icon: 'skills/skirmisher.png' },
  pathfinder:   { name: 'Pathfinder', description: augmentText('pathfinder', 1), icon: 'skills/pathfinder.png' },
  ironskin:     { name: 'Iron Skin', description: augmentText('ironskin', 1), icon: 'skills/ironskin.png' },
  leadership:   { name: 'Leadership', description: augmentText('leadership', 1), icon: 'skills/leadership.png' },
  harvester:    { name: 'Harvester', description: augmentText('harvester', 1), icon: 'skills/harvester.png' },
  prospector:   { name: 'Prospector', description: augmentText('prospector', 1), icon: 'skills/prospector.png' },
  manaspring:   { name: 'Mana Spring', description: augmentText('manaspring', 1), icon: 'skills/manaspring.png' },
  scholar:      { name: 'Scholar', description: augmentText('scholar', 1), icon: 'skills/scholar.png' },
  marksman:     { name: 'Marksman', description: augmentText('marksman', 1), icon: 'skills/marksman.png' },
  berserker:    { name: 'Berserker', description: augmentText('berserker', 1), icon: 'skills/berserker.png' },
  vampiric:     { name: 'Life Drinker', description: augmentText('vampiric', 1), icon: 'skills/vampiric.png' },
  inspiring:    { name: 'Inspiring', description: augmentText('inspiring', 1), icon: 'skills/inspiring.png' },
  reflexes:     { name: 'Combat Reflexes', description: augmentText('reflexes', 1), icon: 'skills/reflexes.png' },
  fortify:      { name: 'Fortify', description: augmentText('fortify', 1), icon: 'skills/fortify.png' },
  industrious:  { name: 'Industrious', description: augmentText('industrious', 1), icon: 'skills/industrious.png' },
  firemagic:    { name: 'Fire Magic', description: augmentText('firemagic', 1), icon: 'skills/firemagic.png' },
  whitemagic:   { name: 'White Magic', description: augmentText('whitemagic', 1), icon: 'skills/whitemagic.png' },
  healaura:     { name: 'Healing Aura', description: augmentText('healaura', 1), icon: 'skills/healaura.png' },
  soulbinder:   { name: 'Soulbinder', description: augmentText('soulbinder', 1), icon: 'skills/soulbinder.png' },
};

export const ACTIVES: Record<ActiveId, ActiveSkillDef> = {
  powerstrike: { id: 'powerstrike', name: 'Power Strike', description: augmentText('powerstrike', 1), cooldown: 3, range: 0, target: 'none', icon: 'skills/powerstrike.png' },
  volley:      { id: 'volley', name: 'Volley', description: augmentText('volley', 1), cooldown: 4, range: 2, target: 'hex', icon: 'skills/volley.png' },
  heal:        { id: 'heal', name: 'Mend', description: augmentText('heal', 1), cooldown: 2, range: 1, target: 'ally', icon: 'skills/heal.png' },
  firebolt:    { id: 'firebolt', name: 'Firebolt', description: augmentText('firebolt', 1), cooldown: 3, range: 3, target: 'enemy', icon: 'skills/firebolt.png' },
  rally:       { id: 'rally', name: 'Rally', description: augmentText('rally', 1), cooldown: 4, range: 0, target: 'none', icon: 'skills/rally.png' },
  whirlwind:   { id: 'whirlwind', name: 'Whirlwind', description: augmentText('whirlwind', 1), cooldown: 3, range: 0, target: 'none', icon: 'skills/whirlwind.png' },
  recover:     { id: 'recover', name: 'Second Wind', description: augmentText('recover', 1), cooldown: 3, range: 0, target: 'none', icon: 'skills/recover.png' },
  blink:       { id: 'blink', name: 'Blink', description: augmentText('blink', 1), cooldown: 4, range: 3, target: 'hex', icon: 'skills/blink.png' },
  masonry:     { id: 'masonry', name: 'Masonry', description: augmentText('masonry', 1), cooldown: 0, range: 0, target: 'none', unlocksBuilding: 'watchtower', icon: 'skills/masonry.png' },
  devotion:    { id: 'devotion', name: 'Devotion', description: augmentText('devotion', 1), cooldown: 0, range: 0, target: 'none', unlocksBuilding: 'shrine', icon: 'skills/devotion.png' },
};

const S = (id: string, name: string, description: string, categories: SkillOptionDef['categories'], extra: Partial<SkillOptionDef>, weight = 1): SkillOptionDef => ({
  id, name, description, categories, weight, kind: 'stat', icon: `skills/${id}.png`, ...extra,
});

// The gateways of the perk tree (DESIGN §4.7): base perks whose holders are offered the advanced ones.
const MELEE = ['eff_attack'];
const ARCHERY = ['eff_ranged'];
const CIVIL = ['passive_industrious'];
const COMMAND = ['passive_leadership'];
const FIRE = ['passive_firemagic'];
const WHITE = ['passive_whitemagic'];

/**
 * Every option a level-up can offer. Categories drive the weighting; `requires` makes an option an
 * advanced perk, only offered once the unit holds one of the listed base perks (DESIGN §4.7).
 */
export const LEVEL_OPTIONS: SkillOptionDef[] = [
  // ── stats ──
  S('stat_str', '+3 Strength', 'Hit harder in melee.', ['melee'], { kind: 'stat', stat: { str: 3 }, icon: 'skills/stat_str.png' }, 1.2),
  S('stat_dex', '+3 Dexterity', 'Sharper aim with ranged weapons.', ['ranged', 'explore'], { kind: 'stat', stat: { dex: 3 }, icon: 'skills/stat_dex.png' }, 1.1),
  S('stat_int', '+3 Intellect', 'Stronger magic and spellcasting.', ['magic'], { kind: 'stat', stat: { int: 3 }, icon: 'skills/stat_int.png' }, 1.2),
  S('stat_hp', '+8 Max HP', 'Tougher in every fight.', ['melee', 'building', 'leader'], { kind: 'stat', stat: { maxHp: 8 }, icon: 'skills/stat_hp.png' }, 1.2),
  S('stat_armor', '+1 Block, +5% Armor', 'Shrug off blows.', ['melee', 'leader'], { kind: 'stat', stat: { block: 1, armor: 5 }, icon: 'skills/stat_armor.png' }, 1),
  S('stat_mov', '+1 Movement', 'Cover more ground each turn.', ['explore'], { kind: 'stat', stat: { mov: 1 }, icon: 'skills/stat_mov.png' }, 1),
  S('stat_vis', '+1 Vision', 'See further.', ['explore', 'ranged'], { kind: 'stat', stat: { vis: 1 }, icon: 'skills/stat_vis.png' }, 0.8),

  // ── base perks: each opens a branch ──
  S('eff_attack', 'Weapon Mastery', '+25% melee damage.', ['melee'], { kind: 'efficiency', efficiency: 'attack', icon: 'skills/eff_attack.png' }, 1.3),
  S('eff_ranged', 'Keen Eye', '+25% ranged damage.', ['ranged'], { kind: 'efficiency', efficiency: 'ranged', icon: 'skills/eff_ranged.png' }, 1.3),
  S('eff_magic', 'Arcane Focus', '+25% magic damage.', ['magic'], { kind: 'efficiency', efficiency: 'magic', icon: 'skills/eff_magic.png' }),
  S('passive_firemagic', 'Fire Magic', 'Magic attacks deal 15% more damage (15% more per rank).', ['magic'], { kind: 'passive', passive: 'firemagic', tech: 'pyromancy' }, 1.2),
  S('passive_whitemagic', 'White Magic', 'Cures this unit and adjacent allies of poison every turn.', ['magic', 'civic', 'leader'], { kind: 'passive', passive: 'whitemagic', tech: 'rites' }, 1.1),
  S('passive_manaspring', 'Mana Spring', '+1 mana per turn.', ['magic'], { kind: 'passive', passive: 'manaspring' }, 0.9),
  S('passive_industrious', 'Industrious', '+25% output of the worked building and +25% build speed (25% more per rank).', ['building', 'civic'], { kind: 'passive', passive: 'industrious' }, 1.4),
  S('passive_leadership', 'Leadership', 'Adjacent allies +15% damage.', ['leader', 'melee'], { kind: 'passive', passive: 'leadership' }, 0.9),
  S('passive_regeneration', 'Regeneration', 'Heals 2 HP each turn (2 more per rank).', ['melee', 'magic'], { kind: 'passive', passive: 'regeneration' }, 0.7),
  S('passive_ironskin', 'Iron Skin', '+1 block (1 more per rank).', ['melee'], { kind: 'passive', passive: 'ironskin' }, 0.7),
  S('passive_fortify', 'Fortify', '+10% armor (10% more per rank) on any turn the unit has not moved.', ['melee', 'building', 'leader'], { kind: 'passive', passive: 'fortify' }, 0.8),
  S('passive_pathfinder', 'Pathfinder', 'Forest and hills cost 1 movement.', ['explore'], { kind: 'passive', passive: 'pathfinder' }, 0.9),
  // Necromancy (DESIGN §2): a house-wide summon limit raised by the holder (bound units never learn it).
  S('passive_soulbinder', 'Soulbinder', '+2 summon slots for the house while this unit lives (2 more per rank, up to 3 ranks).', ['magic', 'leader'], { kind: 'passive', passive: 'soulbinder', tech: 'necromancy' }, 0.9),

  // ── melee (Weapon Mastery) ──
  S('active_powerstrike', 'Power Strike', 'Active: next melee attack +15% damage, 15% more per rank (cd 3).', ['melee'], { kind: 'active', active: 'powerstrike', requires: MELEE }, 0.9),
  S('active_whirlwind', 'Whirlwind', 'Active: strike every adjacent enemy at 60% damage, no retaliation (cd 3).', ['melee'], { kind: 'active', active: 'whirlwind', requires: MELEE }, 0.8),
  S('passive_poison', 'Venom Blades', 'Melee hits poison targets.', ['melee'], { kind: 'passive', passive: 'poison', requires: MELEE }, 0.7),
  S('passive_berserker', 'Berserker', '+25% melee damage below half HP.', ['melee'], { kind: 'passive', passive: 'berserker', requires: MELEE }, 0.6),
  S('passive_vampiric', 'Life Drinker', 'Heal 30% of melee damage dealt.', ['melee', 'magic'], { kind: 'passive', passive: 'vampiric', requires: MELEE }, 0.5),
  S('passive_reflexes', 'Combat Reflexes', 'Retaliate one more time per turn. Can be learned again: each rank adds one.', ['melee', 'ranged', 'leader'], { kind: 'passive', passive: 'reflexes', requires: [...MELEE, ...ARCHERY, ...COMMAND] }, 0.8),

  // ── archery (Keen Eye) ──
  S('active_volley', 'Volley', 'Active: area arrow barrage (cd 4).', ['ranged'], { kind: 'active', active: 'volley', requires: ARCHERY, tech: 'archery' }, 0.8),
  S('passive_marksman', 'Marksman', 'Ranged hit chance at least 60%.', ['ranged'], { kind: 'passive', passive: 'marksman', requires: ARCHERY, tech: 'archery' }, 0.8),
  S('passive_skirmisher', 'Skirmisher', 'Ignore zones of control.', ['explore', 'ranged'], { kind: 'passive', passive: 'skirmisher', requires: [...ARCHERY, 'passive_pathfinder'] }, 0.7),

  // ── vigour (Regeneration: every orc is born with it) ──
  S('active_recover', 'Second Wind', 'Active: heal yourself 8 HP and cure poison (cd 3).', ['melee', 'explore', 'building'], { kind: 'active', active: 'recover', requires: ['passive_regeneration'] }, 0.8),

  // ── fire magic ──
  S('active_firebolt', 'Firebolt', 'Active: 18 damage at range 3, ignoring block and armor (cd 3).', ['magic'], { kind: 'active', active: 'firebolt', requires: FIRE }, 1),

  // ── white magic ──
  S('active_heal', 'Mend', 'Active: heal an adjacent ally 15 HP (cd 2).', ['magic', 'civic', 'leader'], { kind: 'active', active: 'heal', requires: WHITE }, 1),
  S('passive_healaura', 'Healing Aura', 'Adjacent allies heal 2 HP each turn (2 more per rank).', ['magic', 'leader'], { kind: 'passive', passive: 'healaura', requires: WHITE }, 0.9),
  S('active_devotion', 'Devotion', 'Learn to build Shrines.', ['magic', 'building'], { kind: 'active', active: 'devotion', requires: WHITE }, 0.7),

  // ── arcane (Arcane Focus, Mana Spring) ──
  S('active_blink', 'Blink', 'Active: teleport up to 3 hexes (cd 4).', ['magic', 'explore'], { kind: 'active', active: 'blink', requires: ['eff_magic', 'passive_manaspring'], tech: 'arcana' }, 0.6),
  S('eff_mana', 'Mana Channeler', '+25% mana from own equipment (wand, robe) and from the building it works.', ['magic', 'civic'], { kind: 'efficiency', efficiency: 'mana', icon: 'skills/eff_mana.png', requires: ['passive_manaspring', 'eff_magic'], tech: 'arcana' }),

  // ── command (Leadership) ──
  S('active_rally', 'Rally', 'Active: nearby allies that have not attacked +2 movement (cd 4).', ['leader'], { kind: 'active', active: 'rally', requires: COMMAND }, 0.8),
  S('passive_inspiring', 'Inspiring', 'Adjacent allies gain 3 XP per turn (in their own trade; 3 more per rank).', ['leader', 'civic'], { kind: 'passive', passive: 'inspiring', requires: COMMAND }, 0.7),

  // ── civil trades (Industrious: every human is born with it) ──
  S('eff_building', 'Master Builder', '+25% build speed and +25% output of the worked building (while working it).', ['building'], { kind: 'efficiency', efficiency: 'building', icon: 'skills/eff_building.png', requires: CIVIL }, 1.2),
  S('eff_farming', 'Green Thumb', '+25% food from the building this unit works (while working it).', ['civic'], { kind: 'efficiency', efficiency: 'farming', icon: 'skills/eff_farming.png', requires: CIVIL }),
  S('eff_mining', 'Deep Delver', '+25% stone, iron and crystal from the worked building (while working it).', ['civic', 'explore'], { kind: 'efficiency', efficiency: 'mining', icon: 'skills/eff_mining.png', requires: CIVIL, tech: 'mining' }),
  S('eff_gathering', 'Woodsman', '+25% wood from the worked building (while working it).', ['civic', 'explore'], { kind: 'efficiency', efficiency: 'gathering', icon: 'skills/eff_gathering.png', requires: CIVIL }),
  S('eff_research', 'Erudite', '+25% research from the worked building (while working it).', ['magic', 'civic'], { kind: 'efficiency', efficiency: 'research', icon: 'skills/eff_research.png', requires: [...CIVIL, 'eff_magic'], tech: 'writing' }),
  S('eff_trade', 'Merchant', '+25% gold from the worked building (while working it).', ['civic', 'leader'], { kind: 'efficiency', efficiency: 'trade', icon: 'skills/eff_trade.png', requires: [...CIVIL, ...COMMAND], tech: 'guilds' }),
  S('passive_harvester', 'Harvester', '+1 food per turn.', ['civic'], { kind: 'passive', passive: 'harvester', requires: CIVIL }, 0.8),
  S('passive_prospector', 'Prospector', '+1 iron per turn.', ['civic', 'explore'], { kind: 'passive', passive: 'prospector', requires: CIVIL, tech: 'mining' }, 0.8),
  S('passive_scholar', 'Scholar', '+1 research per turn.', ['magic', 'civic', 'leader'], { kind: 'passive', passive: 'scholar', requires: [...CIVIL, 'eff_magic', ...COMMAND], tech: 'writing' }, 0.8),
  S('active_masonry', 'Masonry', 'Learn to build Watchtowers.', ['building', 'explore'], { kind: 'active', active: 'masonry', requires: CIVIL, tech: 'masonry' }, 0.7),
];

export const LEVEL_OPTION_BY_ID: Record<string, SkillOptionDef> = Object.fromEntries(LEVEL_OPTIONS.map((o) => [o.id, o]));

/** The advanced perks that holding `id` opens (every option listing it in `requires`). */
export function unlockedBy(id: string): SkillOptionDef[] {
  return LEVEL_OPTIONS.filter((o) => o.requires?.includes(id));
}

/** XP from `level` to the next one. There is no level cap: the curve just keeps climbing. */
export const xpToNext = (level: number): number => 20 + 10 * level;
export const LEADER_XP_MULT = 1.3;
