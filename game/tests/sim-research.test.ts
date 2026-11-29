import { describe, expect, it } from 'vitest';
import { makeTestState, makeTestUnit, makeTestBuilding, at } from './helpers';
import {
  hasTech, availableTechs, canResearch, setResearch, progressResearch, itemUnlocked, buildingUnlocked,
  presetUnlocked, resourceMult, killRewardMult, summonHealOf, techDamageMult, researchRemaining, techProgress, missingTechNeeds, needsResearchChoice } from '../src/sim/research';
import { TECH_LIST, TECHS, techFor, techsOf } from '../src/data/research';

describe('research', () => {
  it('lists only techs whose prerequisites are met', () => {
    const s = makeTestState();
    s.factions.valen.techs = [];
    const roots = TECH_LIST.filter((t) => t.requires.length === 0 && techFor('valen', t.id)).map((t) => t.id);
    expect(new Set(availableTechs(s, 'valen'))).toEqual(new Set(roots));
    s.factions.valen.techs = ['mining'];
    expect(availableTechs(s, 'valen')).toContain('masonry');
    expect(availableTechs(s, 'valen')).not.toContain('mining');
    expect(availableTechs(s, 'valen')).not.toContain('platesmithing'); // needs shieldcraft too
    expect(hasTech(s, 'valen', 'mining')).toBe(true);
    expect(hasTech(s, 'thorn', 'mining')).toBe(false);
  });

  it('validates research choices', () => {
    const s = makeTestState();
    expect(canResearch(s, 'valen', 'mining')).toBeNull();
    expect(canResearch(s, 'valen', 'masonry')).toMatch(/Mining/);
    expect(canResearch(s, 'valen', 'grandarchitecture')).toMatch(/Architecture and Scholarship/);
    s.factions.valen.techs = ['mining'];
    expect(canResearch(s, 'valen', 'mining')).toMatch(/already/);
    expect(canResearch(s, 'neutral', 'writing')).not.toBeNull();
    s.factions.thorn.alive = false;
    expect(canResearch(s, 'thorn', 'writing')).toMatch(/eliminated/);
  });

  it('progress stays with its project on a switch; completion leaves leftovers banked', () => {
    const s = makeTestState();
    const fs = s.factions.valen;
    fs.techs = [];
    const ev = setResearch(s, 'valen', 'mining');
    expect(fs.researching).toBe('mining');
    expect(ev.some((e) => e.type === 'log')).toBe(true);
    progressResearch(s, 'valen', 20);
    setResearch(s, 'valen', 'writing');
    // Mining keeps its 20 points; Writing starts from nothing.
    expect(fs.researchProgress).toBe(0);
    expect(techProgress(s, 'valen', 'mining')).toBe(20);
    expect(researchRemaining(s, 'valen')).toBe(30);
    progressResearch(s, 'valen', 12);
    // Going back picks Mining up where it was left, and shelves Writing in turn.
    setResearch(s, 'valen', 'mining');
    expect(fs.researchProgress).toBe(20);
    expect(techProgress(s, 'valen', 'writing')).toBe(12);
    setResearch(s, 'valen', 'writing');
    expect(fs.researchProgress).toBe(12);
    expect(techProgress(s, 'valen', 'mining')).toBe(20);
    const done = progressResearch(s, 'valen', 23);
    expect(done[0]).toEqual({ type: 'researchCompleted', faction: 'valen', tech: 'writing' });
    expect(fs.techs).toEqual(['writing']);
    expect(fs.researching).toBeNull();
    expect(fs.researchProgress).toBe(5);
    expect(fs.stats.researched).toBe(1);
    // Points with no project are banked...
    expect(progressResearch(s, 'valen', 40)).toEqual([]);
    expect(fs.researchProgress).toBe(45);
    // ...and go into the next project chosen, on top of what it had (45 + 20 shelved, cost 30).
    setResearch(s, 'valen', 'mining');
    expect(fs.researchProgress).toBe(65);
    const ev2 = progressResearch(s, 'valen', 0);
    expect(ev2[0]).toEqual({ type: 'researchCompleted', faction: 'valen', tech: 'mining' });
    expect(fs.researchProgress).toBe(35);
    expect(techProgress(s, 'valen', 'mining')).toBe(0);
  });

  it('refuses illegal projects and keeps AI choices out of the log', () => {
    const s = makeTestState();
    expect(setResearch(s, 'valen', 'masonry')).toEqual([]);
    expect(s.factions.valen.researching).toBeNull();
    expect(setResearch(s, 'thorn', 'mining')).toEqual([]);
    expect(s.factions.thorn.researching).toBe('mining');
    expect(s.log).toEqual([]);
  });

  it('keeps AI discoveries out of the chronicle (the event still fires)', () => {
    const s = makeTestState();
    setResearch(s, 'thorn', 'mining');
    const evs = progressResearch(s, 'thorn', 30);
    expect(evs).toContainEqual({ type: 'researchCompleted', faction: 'thorn', tech: 'mining' });
    expect(evs.some((e) => e.type === 'log')).toBe(false);
    expect(s.log).toEqual([]);
    expect(s.factions.thorn.techs).toContain('mining');
    setResearch(s, 'valen', 'mining');
    const mine = progressResearch(s, 'valen', 30);
    expect(mine.filter((e) => e.type === 'log')).toHaveLength(1);
    expect(s.log.map((l) => l.text)).toContain('Mining discovered.');
  });

  it('tracks fractional points without drift', () => {
    const s = makeTestState();
    setResearch(s, 'valen', 'mining');
    for (let i = 0; i < 10; i++) progressResearch(s, 'valen', 0.1);
    expect(s.factions.valen.researchProgress).toBe(1);
  });

  it('answers unlock queries for items, buildings and presets', () => {
    const s = makeTestState();
    // A house that has learned nothing fights with wood: clubs and wooden shields, no iron, no bows.
    s.factions.valen.techs = [];
    expect(itemUnlocked(s, 'valen', 'club')).toBe(true);
    expect(itemUnlocked(s, 'valen', 'woodshield')).toBe(true);
    expect(presetUnlocked(s, 'valen', 'militia')).toBe(true);
    expect(itemUnlocked(s, 'valen', 'sword')).toBe(false);
    expect(itemUnlocked(s, 'valen', 'bow')).toBe(false);
    expect(presetUnlocked(s, 'valen', 'swordsman')).toBe(false);
    s.factions.valen.techs = ['ironworking'];
    expect(itemUnlocked(s, 'valen', 'sword')).toBe(true);
    expect(itemUnlocked(s, 'valen', 'spear')).toBe(false);
    expect(presetUnlocked(s, 'valen', 'swordsman')).toBe(true);
    expect(presetUnlocked(s, 'valen', 'knight')).toBe(false);
    expect(buildingUnlocked(s, 'valen', 'farm')).toBe(true);
    expect(buildingUnlocked(s, 'valen', 'mine')).toBe(false);
    s.factions.valen.techs = ['polearms', 'tanning', 'ironworking', 'shieldcraft', 'mining', 'platesmithing', 'horsemanship'];
    expect(itemUnlocked(s, 'valen', 'spear')).toBe(true);
    expect(presetUnlocked(s, 'valen', 'knight')).toBe(true);
    expect(buildingUnlocked(s, 'valen', 'mine')).toBe(true);
    // Skill buildings need a unit that knows the skill.
    const u = makeTestUnit(s, 'valen', at(1, 1));
    expect(buildingUnlocked(s, 'valen', 'shrine', u)).toBe(false);
    expect(buildingUnlocked(s, 'valen', 'shrine')).toBe(false);
    u.actives.push('devotion');
    expect(buildingUnlocked(s, 'valen', 'shrine', u)).toBe(true);
    expect(buildingUnlocked(s, 'valen', 'shrine')).toBe(true); // some unit of the faction knows it
    expect(buildingUnlocked(s, 'thorn', 'shrine')).toBe(false);
  });

  it('some technologies are studied in a building: a Forge, a level 2 Forge, a Mage Tower', () => {
    const s = makeTestState();
    const fs = s.factions.valen;
    fs.techs = ['mining'];
    expect(TECHS.ironworking.needs).toEqual([{ building: 'forge' }]);
    expect(availableTechs(s, 'valen')).not.toContain('ironworking');
    expect(canResearch(s, 'valen', 'ironworking')).toBe('Needs a Forge.');
    // A forge still under construction does not count, nor does a rival's.
    const rising = makeTestBuilding(s, 'forge', 'valen', at(2, 2));
    rising.buildLeft = 2;
    makeTestBuilding(s, 'forge', 'thorn', at(6, 6));
    expect(canResearch(s, 'valen', 'ironworking')).toBe('Needs a Forge.');
    rising.buildLeft = 0;
    expect(canResearch(s, 'valen', 'ironworking')).toBeNull();
    expect(availableTechs(s, 'valen')).toContain('ironworking');
    // Steel needs hotter fires; the enchanted blade a tower as well.
    fs.techs = ['mining', 'masonry', 'architecture', 'ironworking', 'crystallore', 'arcana', 'steelworking'];
    expect(canResearch(s, 'valen', 'enchanting')).toBe('Needs a level 2 Forge and a Mage Tower.');
    rising.level = 2;
    expect(canResearch(s, 'valen', 'enchanting')).toBe('Needs a Mage Tower.');
    expect(missingTechNeeds(s, 'valen', 'enchanting')).toEqual([{ building: 'magetower' }]);
    makeTestBuilding(s, 'magetower', 'valen', at(4, 4));
    expect(canResearch(s, 'valen', 'enchanting')).toBeNull();
    expect(TECHS.enchanting.unlocksItems).toEqual(['runesword']);
    // What is learned is kept: losing the tower takes nothing back.
    fs.techs.push('enchanting');
    for (const b of Object.values(s.buildings)) if (b.type === 'magetower') delete s.buildings[String(b.id)];
    expect(itemUnlocked(s, 'valen', 'runesword')).toBe(true);
    // A missing building never blocks the end of the turn: only researchable techs count as a choice.
    fs.techs = TECH_LIST.map((t) => t.id).filter((t) => t !== 'enchanting');
    expect(availableTechs(s, 'valen')).toEqual([]);
    expect(needsResearchChoice(s, 'valen')).toBe(false);
  });

  it('house trees differ: the undead have Soul Harvest where the living have Crop Rotation', () => {
    const s = makeTestState();
    s.factions.ashen = { ...s.factions.thorn, id: 'ashen', techs: [], stats: { ...s.factions.thorn.stats } };
    expect(techFor('ashen', 'croprotation')).toBe(false);
    expect(techFor('ashen', 'soulharvest')).toBe(true);
    for (const f of ['valen', 'thorn'] as const) {
      expect(techFor(f, 'croprotation')).toBe(true);
      expect(techFor(f, 'soulharvest')).toBe(false);
      expect(availableTechs(s, f)).not.toContain('soulharvest');
      expect(canResearch(s, f, 'soulharvest')).toMatch(/not for your house/);
    }
    expect(availableTechs(s, 'ashen')).toContain('soulharvest');
    expect(availableTechs(s, 'ashen')).not.toContain('croprotation');
    expect(canResearch(s, 'ashen', 'croprotation')).toMatch(/not for your house/);
    // Same place in the tree, same price; every house's tree is the same size.
    expect([TECHS.soulharvest.tier, TECHS.soulharvest.row, TECHS.soulharvest.cost]).toEqual([TECHS.croprotation.tier, TECHS.croprotation.row, TECHS.croprotation.cost]);
    // Its own necromancy (Necromancy, Bone Mending, Grave Legion, Mend the Bound): 39 techs to 35.
    expect(techsOf('ashen')).toHaveLength(39);
    expect(techsOf('valen')).toHaveLength(35);
    // Soul Harvest multiplies kill rewards, not the mana of buildings.
    expect(killRewardMult(s, 'ashen')).toBe(1);
    s.factions.ashen.techs.push('soulharvest');
    expect(killRewardMult(s, 'ashen')).toBe(1.5);
    expect(resourceMult(s, 'ashen', 'mana')).toBe(1);
  });

  it('the Thornwild research a quarter slower', () => {
    const s = makeTestState();
    expect(resourceMult(s, 'thorn', 'research')).toBeCloseTo(0.75);
    expect(resourceMult(s, 'valen', 'research')).toBe(1);
    expect(resourceMult(s, 'thorn', 'wood')).toBe(1);
    s.factions.valen.techs.push('forestry');
    expect(resourceMult(s, 'valen', 'wood')).toBe(1.25);
  });

  it('computes resource and damage multipliers', () => {
    const s = makeTestState();
    expect(resourceMult(s, 'valen', 'food')).toBe(1);
    expect(techDamageMult(s, 'valen')).toBe(1);
    s.factions.valen.techs = ['croprotation', 'guilds', 'scholarship', 'tactics'];
    expect(resourceMult(s, 'valen', 'food')).toBe(1.25);
    expect(resourceMult(s, 'valen', 'gold')).toBe(1.2);
    expect(resourceMult(s, 'valen', 'research')).toBe(1.25);
    expect(resourceMult(s, 'valen', 'wood')).toBe(1);
    expect(techDamageMult(s, 'valen')).toBe(1.1);
  });
});

describe('the Ashen necromancy techs (DESIGN §6)', () => {
  it('fit the tree: Ashen only, prerequisites, a combined secondary tech, and no two techs of a house share a grid cell', () => {
    for (const t of ['necromancy', 'bonemending', 'gravelegion', 'spell_mendbound'] as const) {
      expect(techFor('ashen', t)).toBe(true);
      expect(techFor('valen', t)).toBe(false);
      expect(techFor('thorn', t)).toBe(false);
    }
    expect(TECHS.necromancy.requires).toEqual(['crystallore']);
    expect(TECHS.bonemending.requires).toEqual(['necromancy']);
    // Grave Legion: arcane (Necromancy) + civic (Masonry).
    expect(TECHS.gravelegion.requires).toEqual(['necromancy', 'masonry']);
    expect(new Set(TECHS.gravelegion.requires.map((r) => TECHS[r].branch)).size).toBe(2);
    expect(TECHS.spell_mendbound.unlocksSpell).toBe('mendbound');
    expect(TECHS.spell_mendbound.needs).toEqual([{ building: 'magetower' }]);
    for (const f of ['valen', 'thorn', 'ashen'] as const) {
      const cells = techsOf(f).map((t) => `${t.branch}:${t.tier}:${t.row}`);
      expect(new Set(cells).size, f).toBe(cells.length);
      // Every prerequisite is in the house's own tree.
      for (const t of techsOf(f)) for (const r of t.requires) expect(techFor(f, r), `${f} ${t.id} needs ${r}`).toBe(true);
    }
  });

  it('Bone Mending sets the summon heal; the bonuses sum over known techs', () => {
    const s = makeTestState();
    s.factions.ashen = { ...structuredClone(s.factions.thorn), id: 'ashen', techs: [] };
    expect(summonHealOf(s, 'ashen')).toBe(0);
    s.factions.ashen.techs.push('bonemending');
    expect(summonHealOf(s, 'ashen')).toBe(5);
  });
});
