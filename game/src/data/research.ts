import type { FactionId, TechDef, TechId } from '../core/types';

const T = (d: TechDef) => d;

export const TECHS: Record<TechId, TechDef> = {
  // ── Civic ──
  mining:            T({ id: 'mining', name: 'Mining', branch: 'civic', cost: 30, requires: [], unlocksBuildings: ['mine'], description: 'Dig shafts into iron deposits. Unlocks the Iron Mine.', icon: 'techs/mining.png', tier: 0, row: 0 }),
  writing:           T({ id: 'writing', name: 'Writing', branch: 'civic', cost: 30, requires: [], unlocksBuildings: ['library'], description: 'Unlocks the Library: +3 research a turn each, doubling the castle\'s pace. Research it first to speed up everything else.', icon: 'techs/writing.png', tier: 0, row: 1 }),
  croprotation:      T({ id: 'croprotation', name: 'Crop Rotation', branch: 'civic', cost: 60, requires: [], except: ['ashen'], bonus: { resource: 'food', mult: 1.25 }, description: '+25% food from all buildings.', icon: 'techs/croprotation.png', tier: 0, row: 2 }),
  masonry:           T({ id: 'masonry', name: 'Masonry', branch: 'civic', cost: 60, requires: ['mining'], unlocksBuildings: ['wall'], description: 'Cut and set stone. Unlocks Fortified Walls.', icon: 'techs/masonry.png', tier: 1, row: 0 }),
  architecture:      T({ id: 'architecture', name: 'Architecture', branch: 'civic', cost: 90, requires: ['masonry'], bonus: { maxBuildingLevel: 2 }, description: 'Buildings can be upgraded to level 2 (+50% output).', icon: 'techs/architecture.png', tier: 2, row: 0 }),
  guilds:            T({ id: 'guilds', name: 'Guilds', branch: 'civic', cost: 90, requires: ['writing'], bonus: { resource: 'gold', mult: 1.2 }, description: '+20% gold from all buildings.', icon: 'techs/guilds.png', tier: 1, row: 1 }),
  scholarship:       T({ id: 'scholarship', name: 'Scholarship', branch: 'civic', cost: 110, requires: ['guilds'], bonus: { resource: 'research', mult: 1.25 }, description: '+25% research.', icon: 'techs/scholarship.png', tier: 2, row: 1 }),
  grandarchitecture: T({ id: 'grandarchitecture', name: 'Grand Architecture', branch: 'civic', cost: 160, requires: ['architecture', 'scholarship'], bonus: { maxBuildingLevel: 3 }, description: 'Buildings can be upgraded to level 3 (+100% output).', icon: 'techs/grandarchitecture.png', tier: 3, row: 0 }),
  // The Ashen Covenant's own: it stands where Crop Rotation does in the trees of the houses that eat.
  soulharvest:       T({ id: 'soulharvest', name: 'Soul Harvest', branch: 'civic', cost: 60, requires: [], only: ['ashen'], bonus: { killMult: 1.5 }, description: 'Bind the last breath of the slain. +50% mana from kills.', icon: 'techs/soulharvest.png', tier: 0, row: 2 }),
  mentorship:        T({ id: 'mentorship', name: 'Mentorship', branch: 'civic', cost: 130, requires: ['scholarship'], bonus: { levelOptions: 1 }, description: 'Veterans teach the young. Every level-up offers a fourth option to choose from.', icon: 'techs/mentorship.png', tier: 3, row: 1 }),
  forestry:          T({ id: 'forestry', name: 'Forestry', branch: 'civic', cost: 50, requires: [], bonus: { resource: 'wood', mult: 1.25 }, description: '+25% wood from all buildings.', icon: 'techs/forestry.png', tier: 0, row: 3 }),
  metallurgy:        T({ id: 'metallurgy', name: 'Metallurgy', branch: 'civic', cost: 90, requires: ['mining'], needs: [{ building: 'mine' }], bonus: { resource: 'iron', mult: 1.25 }, description: '+25% iron from all buildings. Needs an Iron Mine to study the ore.', icon: 'techs/metallurgy.png', tier: 1, row: 2 }),
  // The Ashen Covenant's ossuaries (DESIGN §6): a combined secondary tech, arcane (Necromancy) + civic (Masonry).
  gravelegion:       T({ id: 'gravelegion', name: 'Grave Legion', branch: 'civic', cost: 100, requires: ['necromancy', 'masonry'], only: ['ashen'], bonus: { summonSlots: 6 }, description: 'Ossuaries hold the bound. +6 summon slots.', icon: 'techs/gravelegion.png', tier: 2, row: 2 }),
  // ── Military ──
  tanning:           T({ id: 'tanning', name: 'Tanning', branch: 'military', cost: 30, requires: [], unlocksItems: ['leather'], description: 'Cure hides into armor. Unlocks Leather Armor.', icon: 'techs/tanning.png', tier: 0, row: 0 }),
  archery:           T({ id: 'archery', name: 'Archery', branch: 'military', cost: 40, requires: [], unlocksItems: ['bow'], description: 'Bowyers and fletchers. Unlocks the Longbow, and the Volley and Marksman perks.', icon: 'techs/archery.png', tier: 0, row: 1 }),
  polearms:          T({ id: 'polearms', name: 'Polearms', branch: 'military', cost: 50, requires: [], unlocksItems: ['spear'], description: 'Unlocks Spears.', icon: 'techs/polearms.png', tier: 0, row: 2 }),
  ironworking:       T({ id: 'ironworking', name: 'Ironworking', branch: 'military', cost: 60, requires: ['mining'], needs: [{ building: 'forge' }], unlocksItems: ['sword', 'axe'], description: 'Smelt ore into blades. Unlocks Iron Swords and War Axes. Needs a Forge.', icon: 'techs/ironworking.png', tier: 1, row: 0 }),
  shieldcraft:       T({ id: 'shieldcraft', name: 'Shieldcraft', branch: 'military', cost: 60, requires: ['ironworking'], unlocksItems: ['shield'], description: 'Rim and boss the planks with iron. Unlocks Iron Shields.', icon: 'techs/shieldcraft.png', tier: 2, row: 0 }),
  mailsmithing:      T({ id: 'mailsmithing', name: 'Mailsmithing', branch: 'military', cost: 80, requires: ['ironworking', 'tanning'], unlocksItems: ['mail'], description: 'Draw wire and rivet rings. Unlocks Chain Mail.', icon: 'techs/mailsmithing.png', tier: 2, row: 1 }),
  horsemanship:      T({ id: 'horsemanship', name: 'Horsemanship', branch: 'military', cost: 100, requires: ['polearms'], unlocksItems: ['horse'], description: 'Unlocks Warmounts.', icon: 'techs/horsemanship.png', tier: 1, row: 2 }),
  steelworking:      T({ id: 'steelworking', name: 'Steelworking', branch: 'military', cost: 120, requires: ['ironworking', 'architecture'], needs: [{ building: 'forge', level: 2 }], unlocksItems: ['steelsword'], description: 'Hotter fires, harder metal. Unlocks Steel Swords. Needs a level 2 Forge.', icon: 'techs/steelworking.png', tier: 3, row: 0 }),
  platesmithing:     T({ id: 'platesmithing', name: 'Plate Smithing', branch: 'military', cost: 130, requires: ['steelworking', 'mailsmithing'], unlocksItems: ['plate'], description: 'Unlocks Plate Armor.', icon: 'techs/platesmithing.png', tier: 4, row: 0 }),
  enchanting:        T({ id: 'enchanting', name: 'Enchanting', branch: 'military', cost: 160, requires: ['steelworking', 'arcana'], needs: [{ building: 'forge', level: 2 }, { building: 'magetower' }], unlocksItems: ['runesword'], description: 'Bind aether into steel. Unlocks Enchanted Swords. Needs a level 2 Forge and a Mage Tower.', icon: 'techs/enchanting.png', tier: 4, row: 1 }),
  tactics:           T({ id: 'tactics', name: 'Tactics', branch: 'military', cost: 140, requires: ['steelworking', 'horsemanship'], bonus: { damageMult: 1.1 }, description: 'All your units deal 10% more damage.', icon: 'techs/tactics.png', tier: 4, row: 2 }),
  // ── Arcane ──
  crystallore:       T({ id: 'crystallore', name: 'Crystal Lore', branch: 'arcane', cost: 50, requires: [], unlocksBuildings: ['crystalmine'], description: 'Unlocks the Crystal Mine.', icon: 'techs/crystallore.png', tier: 0, row: 0 }),
  arcana:            T({ id: 'arcana', name: 'Arcana', branch: 'arcane', cost: 80, requires: ['crystallore'], unlocksBuildings: ['magetower'], unlocksItems: ['staff', 'robe'], description: 'Unlocks the Mage Tower, Magic Staves and Mage Robes.', icon: 'techs/arcana.png', tier: 1, row: 0 }),
  wandcraft:         T({ id: 'wandcraft', name: 'Wandcraft', branch: 'arcane', cost: 60, requires: ['crystallore'], unlocksItems: ['wand'], description: 'Unlocks Wands.', icon: 'techs/wandcraft.png', tier: 1, row: 1 }),
  jewelcraft:        T({ id: 'jewelcraft', name: 'Jewelcraft', branch: 'arcane', cost: 80, requires: ['wandcraft'], unlocksItems: ['amulet', 'ring'], description: 'Unlocks Amulets and Rings.', icon: 'techs/jewelcraft.png', tier: 2, row: 1 }),
  pyromancy:         T({ id: 'pyromancy', name: 'Pyromancy', branch: 'arcane', cost: 70, requires: ['arcana'], needs: [{ building: 'magetower' }], description: 'The school of fire. Units can learn the Fire Magic perk (and Firebolt after it); opens Fireball. Needs a Mage Tower.', icon: 'techs/pyromancy.png', tier: 2, row: 0 }),
  rites:             T({ id: 'rites', name: 'Rites of Light', branch: 'arcane', cost: 70, requires: ['arcana'], needs: [{ building: 'magetower' }], description: 'The school of mending. Units can learn the White Magic perk (Mend, Healing Aura, Devotion after it); opens Healing Light. Needs a Mage Tower.', icon: 'techs/rites.png', tier: 2, row: 3 }),
  spell_farsight:    T({ id: 'spell_farsight', name: 'Farsight', branch: 'arcane', cost: 60, requires: ['arcana'], unlocksSpell: 'farsight', description: 'Spell: reveal a distant area for 3 turns.', icon: 'spells/farsight.png', tier: 2, row: 2 }),
  spell_heal:        T({ id: 'spell_heal', name: 'Healing Light', branch: 'arcane', cost: 70, requires: ['rites'], unlocksSpell: 'heal', description: 'Spell: heal allies in an area.', icon: 'spells/heal.png', tier: 3, row: 3 }),
  spell_haste:       T({ id: 'spell_haste', name: 'Haste', branch: 'arcane', cost: 90, requires: ['spell_farsight'], unlocksSpell: 'haste', description: 'Spell: grant an ally +3 movement.', icon: 'spells/haste.png', tier: 3, row: 2 }),
  spell_bless:       T({ id: 'spell_bless', name: 'Blessing', branch: 'arcane', cost: 90, requires: ['spell_heal'], unlocksSpell: 'bless', description: 'Spell: allies in an area deal +20% damage and gain +10% armor.', icon: 'spells/bless.png', tier: 4, row: 3 }),
  spell_fireball:    T({ id: 'spell_fireball', name: 'Fireball', branch: 'arcane', cost: 110, requires: ['pyromancy'], unlocksSpell: 'fireball', description: 'Spell: explosive fire damage in an area.', icon: 'spells/fireball.png', tier: 3, row: 0 }),
  spell_summon:      T({ id: 'spell_summon', name: 'Summon Elemental', branch: 'arcane', cost: 150, requires: ['spell_fireball', 'jewelcraft'], unlocksSpell: 'summon', description: 'Spell: summon a Stone Elemental for 8 turns.', icon: 'spells/summon.png', tier: 4, row: 1 }),
  // The Ashen Covenant's necromancy (DESIGN §6); the effects are generic over summoned units.
  necromancy:        T({ id: 'necromancy', name: 'Necromancy', branch: 'arcane', cost: 60, requires: ['crystallore'], only: ['ashen'], description: 'Bind more of the dead. Units can learn Soulbinder (+2 summon slots a rank).', icon: 'techs/necromancy.png', tier: 1, row: 2 }),
  bonemending:       T({ id: 'bonemending', name: 'Bone Mending', branch: 'arcane', cost: 70, requires: ['necromancy'], only: ['ashen'], bonus: { summonHeal: 5 }, description: 'Summoned units mend 5 HP each turn.', icon: 'techs/bonemending.png', tier: 3, row: 1 }),
  spell_mendbound:   T({ id: 'spell_mendbound', name: 'Mend the Bound', branch: 'arcane', cost: 80, requires: ['bonemending', 'arcana'], only: ['ashen'], needs: [{ building: 'magetower' }], unlocksSpell: 'mendbound', description: 'Spell: your summoned units within 1 hex of the target heal 25 HP. Needs a Mage Tower.', icon: 'spells/mendbound.png', tier: 4, row: 2 }),
  spell_storm:       T({ id: 'spell_storm', name: 'Storm of Ruin', branch: 'arcane', cost: 180, requires: ['spell_fireball'], unlocksSpell: 'storm', description: 'Spell: lightning strikes enemies across a wide area.', icon: 'spells/storm.png', tier: 4, row: 0 }),
};

export const TECH_LIST = Object.values(TECHS);

/** Is `tech` part of house `faction`'s tree at all (Soul Harvest: the undead only; Crop Rotation: not theirs)? */
export function techFor(faction: FactionId, tech: TechId): boolean {
  const d = TECHS[tech];
  if (!d) return false;
  if (d.only && !d.only.includes(faction)) return false;
  return !d.except?.includes(faction);
}

/** The techs of `faction`'s tree. */
export function techsOf(faction: FactionId): TechDef[] {
  return TECH_LIST.filter((t) => techFor(faction, t.id));
}
