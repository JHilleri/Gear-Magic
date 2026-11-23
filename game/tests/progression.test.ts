import { describe, expect, it } from 'vitest';
import { makeTestState, makeTestUnit, at } from './helpers';
import { grantXp, rollLevelOptions, applyLevelOption, aiChooseLevelOption, canApplyLevelOption, optionEligible, techMet, unitRole } from '../src/sim/progression';
import { TECHS } from '../src/data/research';
import { createUnit, effectiveStats } from '../src/sim/units';
import { reactionsPerTurn } from '../src/sim/combat';
import { LEVEL_OPTIONS, LEVEL_OPTION_BY_ID, xpToNext } from '../src/data/skills';
import { augmentRank } from '../src/data/ranks';
import { COMMONER_STATS } from '../src/data/presets';
import { buildingUnlocked } from '../src/sim/research';
import type { GameState, Unit } from '../src/core/types';

function levelUp(s: GameState, u: Unit, cat: Parameters<typeof grantXp>[2] = 'melee'): void {
  grantXp(s, u, cat, xpToNext(u.level) - u.xp);
}

describe('grantXp', () => {
  it('tracks totals per category without leveling below the threshold', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1));
    expect(grantXp(s, u, 'civic', 10)).toEqual([]);
    expect(u.xp).toBe(10);
    expect(u.xpByCat.civic).toBe(10);
    expect(u.levelXpByCat.civic).toBe(10);
    expect(grantXp(s, u, 'melee', 0)).toEqual([]);
    expect(grantXp(s, u, 'melee', -5)).toEqual([]);
    expect(u.xp).toBe(10);
  });

  it('multiplies leader XP by 1.3, carrying fractions so small grants keep the bonus', () => {
    const s = makeTestState();
    const l = makeTestUnit(s, 'valen', at(1, 1), { isLeader: true, level: 2 });
    grantXp(s, l, 'leader', 10);
    expect(l.xp).toBe(13);
    expect(l.xpByCat.leader).toBe(13);
    grantXp(s, l, 'leader', 1);
    expect(l.xp).toBe(14);
    expect(l.xpFrac).toBeCloseTo(0.3);
    // Ten 1-XP grants (exploration, allied kills…) are worth 13, not 10.
    const m = makeTestUnit(s, 'valen', at(2, 1), { isLeader: true, level: 2 });
    for (let i = 0; i < 10; i++) grantXp(s, m, 'explore', 1);
    expect(m.xp).toBe(13);
    expect(m.xpFrac ?? 0).toBeCloseTo(0);
    // Old saves without the field behave as a zero carry.
    const n = makeTestUnit(s, 'valen', at(3, 1), { isLeader: true, level: 2 });
    delete n.xpFrac;
    grantXp(s, n, 'melee', 2);
    expect(n.xp).toBe(2);
    expect(n.xpFrac).toBeCloseTo(0.6);
  });

  it('starts the next level\'s XP tally at level-up, so XP earned while the pick waits counts', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1));
    grantXp(s, u, 'civic', xpToNext(1) + 4);
    expect(u.pendingLevelUps).toBe(1);
    // The overflow opens the new tally; the offer keeps the mix it was rolled from.
    expect(u.levelXpByCat).toEqual({ melee: 0, ranged: 0, building: 0, civic: 4, explore: 0, leader: 0, magic: 0 });
    expect(u.levelUpXp).toEqual([{ melee: 0, ranged: 0, building: 0, civic: xpToNext(1) + 4, explore: 0, leader: 0, magic: 0 }]);
    grantXp(s, u, 'melee', 20); // e.g. defending during the enemy turn before the choice
    applyLevelOption(s, u, u.levelUpOptions[0][0]);
    expect(u.levelXpByCat.melee).toBe(20);
    expect(u.levelXpByCat.civic).toBe(4);
    expect(u.levelUpXp).toBeUndefined();
  });

  it('levels up: +4 max hp, heal 4, queue options, emit unitLeveled (+ log for humans)', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1), { hp: 10 });
    const ev = grantXp(s, u, 'melee', xpToNext(1) + 3);
    expect(ev[0]).toEqual({ type: 'unitLeveled', unit: u.id, level: 2 });
    expect(ev.some((e) => e.type === 'log')).toBe(true);
    expect(u.level).toBe(2);
    expect(u.xp).toBe(3);
    expect(u.base.maxHp).toBe(COMMONER_STATS.maxHp + 4);
    expect(u.hp).toBe(14);
    expect(u.pendingLevelUps).toBe(1);
    expect(u.levelUpOptions).toHaveLength(1);
    expect(new Set(u.levelUpOptions[0]).size).toBe(3);
    // AI units don't spam the shared log.
    const t = makeTestUnit(s, 'thorn', at(2, 1));
    const ev2 = grantXp(s, t, 'melee', 40);
    expect(ev2.filter((e) => e.type === 'log')).toEqual([]);
    expect(ev2.filter((e) => e.type === 'unitLeveled')).toHaveLength(1);
  });

  it('handles several level-ups from one big grant', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1));
    const total = xpToNext(1) + xpToNext(2) + xpToNext(3) + 1;
    const ev = grantXp(s, u, 'magic', total);
    expect(ev.filter((e) => e.type === 'unitLeveled').map((e) => (e as { level: number }).level)).toEqual([2, 3, 4]);
    expect(u.pendingLevelUps).toBe(3);
    expect(u.levelUpOptions).toHaveLength(3);
    expect(u.xp).toBe(1);
  });

  it('has no level cap: XP keeps buying levels past 10', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1), { level: 9 });
    grantXp(s, u, 'melee', 10_000);
    // 110 + 120 + … per level from level 9: 10 000 XP buys 35 levels (to 44) with 200 left over.
    expect(u.level).toBe(44);
    expect(u.xp).toBe(200);
    let spent = 0;
    for (let l = 9; l < u.level; l++) spent += xpToNext(l);
    expect(spent + u.xp).toBe(10_000);
    expect(u.pendingLevelUps).toBe(35);
    expect(u.levelUpOptions).toHaveLength(35);
    expect(u.levelUpOptions.every((o) => o.length === 3)).toBe(true); // never runs out of rewards
    const before = u.level;
    expect(grantXp(s, u, 'melee', xpToNext(u.level) - u.xp).some((e) => e.type === 'unitLeveled')).toBe(true);
    expect(u.level).toBe(before + 1);
    expect(u.xpByCat.melee).toBe(10_000 + xpToNext(before) - 200);
  });

  it('every augment can be learned again: each pick is one more rank (Combat Reflexes: one more riposte)', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1), {
      passives: ['reflexes'], actives: ['firebolt'], pendingLevelUps: 3,
      levelUpOptions: [['passive_reflexes', 'stat_hp', 'stat_str'], ['passive_reflexes', 'active_firebolt', 'stat_str'], ['active_firebolt', 'stat_hp', 'stat_str']],
    });
    expect(optionEligible(u, LEVEL_OPTION_BY_ID.passive_reflexes)).toBe(true); // owned, still on offer
    expect(optionEligible(u, LEVEL_OPTION_BY_ID.active_firebolt)).toBe(true);
    applyLevelOption(s, u, 'passive_reflexes');
    expect(augmentRank(u, 'reflexes')).toBe(2);
    expect(u.passives).toEqual(['reflexes']); // one entry; the rank lives in u.ranks
    expect(u.ranks).toEqual({ reflexes: 2 });
    // The queued offers keep the augments just learned (an upgrade is not stale).
    expect(u.levelUpOptions[0]).toContain('passive_reflexes');
    applyLevelOption(s, u, 'passive_reflexes');
    applyLevelOption(s, u, 'active_firebolt');
    expect(augmentRank(u, 'reflexes')).toBe(3);
    expect(augmentRank(u, 'firebolt')).toBe(2);
    expect(u.actives).toEqual(['firebolt']);
    expect(reactionsPerTurn(u)).toBe(4);
    expect(u.learned!.map((l) => l.option)).toEqual(['passive_reflexes', 'passive_reflexes', 'active_firebolt']);
  });

  it('building unlocks (Masonry, Devotion) are learned once; owned augments are offered a little less per rank', () => {
    const s = makeTestState();
    const mason = makeTestUnit(s, 'valen', at(1, 1), { actives: ['masonry', 'devotion'] });
    expect(optionEligible(mason, LEVEL_OPTION_BY_ID.active_masonry)).toBe(false);
    expect(optionEligible(mason, LEVEL_OPTION_BY_ID.active_devotion)).toBe(false);
    // A fifth-rank Iron Skin turns up less often than a fresh one would.
    const fresh = makeTestUnit(s, 'valen', at(2, 2));
    const veteran = makeTestUnit(s, 'valen', at(3, 3), { passives: ['ironskin'], ranks: { ironskin: 5 } });
    const count = (u: Unit) => {
      let n = 0;
      for (let i = 0; i < 400; i++) if (rollLevelOptions(s, u).includes('passive_ironskin')) n++;
      return n;
    };
    expect(count(veteran)).toBeLessThan(count(fresh));
    expect(count(veteran)).toBeGreaterThan(0);
  });

  it('ignores dead units', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1), { hp: 0 });
    expect(grantXp(s, u, 'melee', 100)).toEqual([]);
    expect(u.level).toBe(1);
  });
});

describe('rollLevelOptions', () => {
  it('returns 3 distinct, valid, eligible ids and is deterministic for the RNG state', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1));
    for (let i = 0; i < 200; i++) {
      const o = rollLevelOptions(s, u);
      expect(o).toHaveLength(3);
      expect(new Set(o).size).toBe(3);
      for (const id of o) expect(LEVEL_OPTION_BY_ID[id]).toBeDefined();
    }
    const a = makeTestState();
    const b = makeTestState();
    const ua = makeTestUnit(a, 'valen', at(1, 1));
    const ub = makeTestUnit(b, 'valen', at(1, 1));
    expect(rollLevelOptions(a, ua)).toEqual(rollLevelOptions(b, ub));
    expect(a.rngState).toBe(b.rngState);
  });

  it('keeps owned passives and actives on offer (their next rank), never the building unlocks', () => {
    const s = makeTestState();
    const owned = LEVEL_OPTIONS.filter((o) => o.kind === 'passive').map((o) => o.passive!);
    const acts = LEVEL_OPTIONS.filter((o) => o.kind === 'active').map((o) => o.active!);
    const u = makeTestUnit(s, 'valen', at(1, 1), { passives: owned, actives: acts });
    const seen = new Set<string>();
    for (let i = 0; i < 200; i++) {
      for (const id of rollLevelOptions(s, u)) {
        expect(id === 'active_masonry' || id === 'active_devotion').toBe(false);
        seen.add(LEVEL_OPTION_BY_ID[id].kind);
      }
    }
    expect(seen.has('passive') && seen.has('active')).toBe(true);
  });

  it('biases toward the categories the unit earned XP in', () => {
    const s = makeTestState();
    // (White Magic, a civic and magic base perk, is taught by Rites of Light.)
    s.factions.valen.techs.push('rites');
    const civ = makeTestUnit(s, 'valen', at(1, 1));
    civ.levelXpByCat = { melee: 0, ranged: 0, building: 0, civic: 60, explore: 0, leader: 0, magic: 0 };
    const mag = makeTestUnit(s, 'valen', at(2, 1));
    mag.levelXpByCat = { melee: 0, ranged: 0, building: 0, civic: 0, explore: 0, leader: 0, magic: 60 };
    let civHits = 0, magHits = 0;
    const N = 400;
    for (let i = 0; i < N; i++) {
      civHits += rollLevelOptions(s, civ).filter((id) => LEVEL_OPTION_BY_ID[id].categories.includes('civic')).length;
      magHits += rollLevelOptions(s, mag).filter((id) => LEVEL_OPTION_BY_ID[id].categories.includes('magic')).length;
    }
    // Uniform draws would land ~0.8 civic / ~0.9 magic options per roll.
    expect(civHits / N).toBeGreaterThan(1.9);
    expect(magHits / N).toBeGreaterThan(1.6);
  });

  it('spreads an offer across kinds and offers at most one wildcard outside the level\'s trades', () => {
    const s = makeTestState();
    const knight = makeTestUnit(s, 'valen', at(1, 1), { items: ['sword', 'shield'] });
    knight.levelXpByCat = { melee: 60, ranged: 0, building: 0, civic: 0, explore: 0, leader: 0, magic: 0 };
    const off = (id: string) => !LEVEL_OPTION_BY_ID[id].categories.includes('melee');
    const N = 2000;
    let sameKind = 0, twoWild = 0, oneWild = 0, twoActives = 0, bowOpts = 0;
    for (let i = 0; i < N; i++) {
      const o = rollLevelOptions(s, knight);
      expect(o).toHaveLength(3);
      const kinds = o.map((id) => LEVEL_OPTION_BY_ID[id].kind);
      if (new Set(kinds).size === 1) sameKind++;
      if (kinds.filter((k) => k === 'active').length >= 2) twoActives++;
      const w = o.filter(off).length;
      if (w >= 2) twoWild++;
      if (w === 1) oneWild++;
      bowOpts += o.filter((id) => ['active_volley', 'eff_ranged', 'passive_marksman'].includes(id)).length;
    }
    expect(sameKind / N).toBeLessThan(0.01);
    expect(twoWild).toBe(0);
    expect(oneWild).toBeGreaterThan(0); // the cross-trade wildcard survives (e.g. Firebolt)
    expect(twoActives / N).toBeLessThan(0.03);
    // Bow skills are rarer without a bow (but still possible: the unit may take one up).
    const archer = makeTestUnit(s, 'valen', at(2, 1), { items: ['bow'] });
    archer.levelXpByCat = { melee: 60, ranged: 0, building: 0, civic: 0, explore: 0, leader: 0, magic: 0 };
    let archerBow = 0;
    for (let i = 0; i < N; i++) archerBow += rollLevelOptions(s, archer).filter((id) => ['active_volley', 'eff_ranged', 'passive_marksman'].includes(id)).length;
    expect(bowOpts).toBeGreaterThan(0);
    expect(bowOpts).toBeLessThan(archerBow * 0.7);
  });

  it('an archer earning ranged XP is rarely offered melee-only options; a swordsman earning melee XP often is', () => {
    const s = makeTestState();
    const meleeOnly = ['stat_str', 'eff_attack', 'passive_poison', 'passive_berserker', 'active_powerstrike'];
    const archer = makeTestUnit(s, 'valen', at(1, 1), { items: ['bow', 'leather'] });
    archer.levelXpByCat = { melee: 0, ranged: 60, building: 0, civic: 0, explore: 0, leader: 0, magic: 0 };
    const sword = makeTestUnit(s, 'valen', at(2, 1), { items: ['sword', 'shield'] });
    sword.levelXpByCat = { melee: 60, ranged: 0, building: 0, civic: 0, explore: 0, leader: 0, magic: 0 };
    const N = 3000;
    let archerMelee = 0, swordMelee = 0, archerRanged = 0;
    for (let seed = 1; seed <= N; seed++) {
      s.rngState = seed * 7919;
      const a = rollLevelOptions(s, archer);
      archerMelee += a.filter((id) => meleeOnly.includes(id)).length;
      archerRanged += a.filter((id) => LEVEL_OPTION_BY_ID[id].categories.includes('ranged')).length;
      swordMelee += rollLevelOptions(s, sword).filter((id) => meleeOnly.includes(id)).length;
    }
    expect(archerMelee / N).toBeLessThan(0.3);
    expect(archerMelee / N).toBeLessThan(0.1);
    expect(swordMelee / N).toBeGreaterThan(0.8);
    expect(archerRanged / N).toBeGreaterThanOrEqual(2); // at most one wildcard per offer
    // The weapon alone also steers: with the same melee XP, an archer meets fewer melee-only options.
    const bowMelee = makeTestUnit(s, 'valen', at(3, 1), { items: ['bow'] });
    bowMelee.levelXpByCat = { ...sword.levelXpByCat };
    let bm = 0, sm = 0;
    for (let i = 0; i < N; i++) {
      bm += rollLevelOptions(s, bowMelee).filter((id) => meleeOnly.includes(id)).length;
      sm += rollLevelOptions(s, sword).filter((id) => meleeOnly.includes(id)).length;
    }
    expect(bm).toBeLessThan(sm * 0.75);
  });

  it('only offers monsters options they can use', () => {
    const s = makeTestState();
    const w = createUnit(s, { faction: 'neutral', pos: at(1, 1), monster: 'wolf' });
    for (let i = 0; i < 200; i++) {
      for (const id of rollLevelOptions(s, w)) {
        const o = LEVEL_OPTION_BY_ID[id];
        expect(optionEligible(w, o)).toBe(true);
        expect(['eff_farming', 'eff_building', 'eff_mining', 'eff_research', 'eff_trade', 'eff_mana', 'eff_gathering', 'eff_ranged', 'eff_magic',
          'passive_harvester', 'passive_scholar', 'passive_marksman', 'active_masonry', 'active_heal', 'active_volley']).not.toContain(id);
      }
    }
  });

  it('returns fewer only when there are fewer eligible options', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(1, 1));
    expect(LEVEL_OPTIONS.filter((o) => optionEligible(u, o)).length).toBeGreaterThan(3);
    expect(rollLevelOptions(s, u)).toHaveLength(3);
  });
});

describe('applyLevelOption', () => {
  function pending(s: GameState, ids: string[]): Unit {
    const u = makeTestUnit(s, 'valen', at(1, 1));
    u.level = 2;
    u.pendingLevelUps = 1;
    u.levelUpOptions = [ids];
    u.levelXpByCat = { melee: 20, ranged: 0, building: 0, civic: 5, explore: 3, leader: 0, magic: 0 };
    return u;
  }

  it('applies stats (max hp also heals)', () => {
    const s = makeTestState();
    const u = pending(s, ['stat_hp', 'stat_str', 'stat_dex']);
    u.hp = 10;
    expect(canApplyLevelOption(s, u, 'stat_int')).toMatch(/offered/);
    expect(applyLevelOption(s, u, 'stat_int')).toEqual([]);
    applyLevelOption(s, u, 'stat_hp');
    expect(u.base.maxHp).toBe(COMMONER_STATS.maxHp + 8);
    expect(u.hp).toBe(18); // 10 + 8
    expect(u.pendingLevelUps).toBe(0);
    expect(u.levelUpOptions).toEqual([]);
    // The pick leaves the tally alone: it already counts toward the next level.
    expect(u.levelXpByCat).toEqual({ melee: 20, ranged: 0, building: 0, civic: 5, explore: 3, leader: 0, magic: 0 });
    expect(canApplyLevelOption(s, u, 'stat_hp')).toMatch(/pending/);
    // +Armor is +1 block and +5% armor.
    const s2 = makeTestState();
    const v = pending(s2, ['stat_armor', 'stat_str', 'stat_dex']);
    applyLevelOption(s2, v, 'stat_armor');
    expect(v.base.block).toBe(COMMONER_STATS.block + 1);
    expect(v.base.armor).toBe(COMMONER_STATS.armor + 5);
  });

  it('multiplies efficiencies by 1.25 each time', () => {
    const s = makeTestState();
    const u = pending(s, ['eff_farming', 'stat_str', 'stat_dex']);
    applyLevelOption(s, u, 'eff_farming');
    expect(u.efficiency.farming).toBe(1.25);
    u.pendingLevelUps = 1;
    u.levelUpOptions = [['eff_farming', 'stat_str', 'stat_dex']];
    applyLevelOption(s, u, 'eff_farming');
    expect(u.efficiency.farming).toBeCloseTo(1.5625, 6);
  });

  it('grants passives and actives; masonry/devotion unlock buildings permanently', () => {
    const s = makeTestState();
    const u = pending(s, ['passive_ironskin', 'active_masonry', 'stat_dex']);
    applyLevelOption(s, u, 'passive_ironskin');
    expect(u.passives).toContain('ironskin');
    expect(effectiveStats(s, u).block).toBe(1); // Iron Skin: +1 block per rank, no armor
    expect(effectiveStats(s, u).armor).toBe(0);
    expect(buildingUnlocked(s, 'valen', 'watchtower', u)).toBe(false);
    u.pendingLevelUps = 1;
    u.levelUpOptions = [['active_masonry', 'active_devotion', 'stat_dex']];
    applyLevelOption(s, u, 'active_masonry');
    expect(u.actives).toContain('masonry');
    expect(buildingUnlocked(s, 'valen', 'watchtower', u)).toBe(true);
    expect(buildingUnlocked(s, 'valen', 'shrine', u)).toBe(false);
  });

  it('consumes queued level-ups in order and refreshes stale later offers', () => {
    const s = makeTestState();
    const u = pending(s, ['active_masonry', 'stat_str', 'stat_dex']);
    u.pendingLevelUps = 3;
    u.efficiency.attack = 1.25; // Weapon Mastery: the melee branch (Venom Blades) is open
    u.levelUpOptions = [['active_masonry', 'stat_str', 'stat_dex'], ['active_masonry', 'stat_hp', 'stat_mov'], ['passive_poison', 'stat_hp', 'stat_mov']];
    applyLevelOption(s, u, 'active_masonry');
    expect(u.pendingLevelUps).toBe(2);
    expect(u.levelUpOptions).toHaveLength(2);
    // Masonry is learned once: the later offer that held it gets a fresh option instead.
    const next = u.levelUpOptions[0];
    expect(next).toHaveLength(3);
    expect(next).not.toContain('active_masonry');
    expect(next).toContain('stat_hp');
    expect(new Set(next).size).toBe(3);
    // An augment just learned is not stale: offered again, it is the next rank.
    applyLevelOption(s, u, next[0] === 'passive_poison' ? next[0] : 'stat_hp');
    expect(u.levelUpOptions[0]).toContain('passive_poison');
    // levelXpByCat is kept until the queue empties.
    expect(u.levelXpByCat.melee).toBe(20);
  });

  it('a vision pick refreshes the fog immediately', () => {
    const s = makeTestState(30, 30);
    for (const f of Object.values(s.factions)) { f.visible.fill(0); f.explored.fill(0); }
    const u = pending(s, ['stat_vis', 'stat_str', 'stat_dex']);
    u.pos = at(15, 15);
    applyLevelOption(s, u, 'stat_vis');
    const seen = s.factions.valen.visible.filter((v) => v === 1).length;
    expect(seen).toBe(1 + 3 * (COMMONER_STATS.vis + 1) * (COMMONER_STATS.vis + 2));
  });
});

describe('aiChooseLevelOption', () => {
  it('picks by role', () => {
    const s = makeTestState();
    const ids = ['eff_building', 'stat_str', 'stat_dex'];
    const builder = makeTestUnit(s, 'thorn', at(1, 1), { items: ['tools'] });
    builder.pendingLevelUps = 1; builder.levelUpOptions = [ids];
    expect(unitRole(builder)).toBe('builder');
    expect(aiChooseLevelOption(s, builder)).toBe('eff_building');

    const fighter = makeTestUnit(s, 'thorn', at(2, 1), { items: ['axe'] });
    fighter.pendingLevelUps = 1; fighter.levelUpOptions = [ids];
    expect(unitRole(fighter)).toBe('fighter');
    expect(aiChooseLevelOption(s, fighter)).toBe('stat_str');

    const archer = makeTestUnit(s, 'thorn', at(3, 1), { items: ['bow'] });
    archer.pendingLevelUps = 1; archer.levelUpOptions = [ids];
    expect(unitRole(archer)).toBe('archer');
    expect(aiChooseLevelOption(s, archer)).toBe('stat_dex');

    const mage = makeTestUnit(s, 'thorn', at(4, 1), { items: ['wand'] });
    mage.pendingLevelUps = 1; mage.levelUpOptions = [['stat_str', 'eff_magic', 'stat_hp']];
    expect(unitRole(mage)).toBe('mage');
    expect(aiChooseLevelOption(s, mage)).toBe('eff_magic');

    const leader = makeTestUnit(s, 'thorn', at(5, 1), { isLeader: true, items: ['sword'] });
    leader.pendingLevelUps = 1; leader.levelUpOptions = [['stat_dex', 'passive_leadership', 'eff_farming']];
    expect(unitRole(leader)).toBe('leader');
    expect(aiChooseLevelOption(s, leader)).toBe('passive_leadership');
  });

  it('takes its first combat active over a primary stat', () => {
    const s = makeTestState();
    const archer = makeTestUnit(s, 'thorn', at(3, 1), { items: ['bow'] });
    archer.pendingLevelUps = 1; archer.levelUpOptions = [['stat_dex', 'active_volley', 'stat_hp']];
    expect(aiChooseLevelOption(s, archer)).toBe('active_volley');
    // Once it has one, the stat wins again; building unlocks do not count as combat actives.
    archer.actives = ['volley'];
    archer.levelUpOptions = [['stat_dex', 'active_fortify', 'stat_hp']];
    expect(aiChooseLevelOption(s, archer)).toBe('stat_dex');
    const builder = makeTestUnit(s, 'thorn', at(4, 1), { items: ['axe'], actives: ['masonry'] });
    builder.pendingLevelUps = 1; builder.levelUpOptions = [['stat_str', 'active_powerstrike', 'stat_hp']];
    expect(aiChooseLevelOption(s, builder)).toBe('active_powerstrike');
  });

  it('always returns one of the offered ids (or empty when nothing is pending)', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'thorn', at(1, 1));
    expect(aiChooseLevelOption(s, u)).toBe('');
    for (let i = 0; i < 50; i++) {
      u.levelUpOptions = [rollLevelOptions(s, u)];
      u.pendingLevelUps = 1;
      expect(u.levelUpOptions[0]).toContain(aiChooseLevelOption(s, u));
    }
  });
});

describe('perk tree', () => {
  const offered = (u: Unit) => LEVEL_OPTIONS.filter((o) => optionEligible(u, o)).map((o) => o.id);

  it('every requirement names a real option, and every base perk is reachable from nothing', () => {
    for (const o of LEVEL_OPTIONS) for (const r of o.requires ?? []) expect(LEVEL_OPTION_BY_ID[r], `${o.id} requires ${r}`).toBeDefined();
    // Whatever a perk requires, one of those is itself a base perk (the tree is one step deep).
    for (const o of LEVEL_OPTIONS) if (o.requires) expect(o.requires.some((r) => !LEVEL_OPTION_BY_ID[r].requires)).toBe(true);
  });

  it('a perk taught by a school waits for its technology (White Magic: Rites of Light)', () => {
    const s = makeTestState();
    const fs = s.factions.valen;
    fs.techs = [];
    const u = makeTestUnit(s, 'valen', at(2, 2));
    const open = () => LEVEL_OPTIONS.filter((o) => optionEligible(u, o, s)).map((o) => o.id);
    for (const o of LEVEL_OPTIONS) if (o.tech) expect(TECHS[o.tech], `${o.id} needs ${o.tech}`).toBeDefined();
    expect(LEVEL_OPTION_BY_ID.passive_whitemagic.tech).toBe('rites');
    expect(LEVEL_OPTION_BY_ID.passive_firemagic.tech).toBe('pyromancy');
    expect(open()).not.toContain('passive_whitemagic');
    expect(open()).not.toContain('passive_firemagic');
    expect(open()).toContain('eff_attack');
    // Never drawn while the school is unknown.
    for (let i = 0; i < 200; i++) expect(rollLevelOptions(s, u)).not.toContain('passive_whitemagic');
    fs.techs.push('rites');
    expect(open()).toContain('passive_whitemagic');
    expect(open()).not.toContain('passive_firemagic');
    // The tree still applies on top: Volley needs Archery and Keen Eye.
    fs.techs.push('archery');
    expect(open()).not.toContain('active_volley');
    u.efficiency.ranged = 1.25;
    expect(open()).toContain('active_volley');
    fs.techs = [];
    expect(open()).not.toContain('active_volley');
    // A perk already held keeps ranking up, and beasts follow no school.
    u.passives.push('firemagic');
    expect(techMet(s, u, LEVEL_OPTION_BY_ID.passive_firemagic)).toBe(true);
    expect(open()).toContain('passive_firemagic');
  });

  it('the undead are never offered the food perks; houses that eat are', () => {
    const s = makeTestState();
    s.factions.ashen = { ...s.factions.thorn, id: 'ashen', techs: [], stats: { ...s.factions.thorn.stats } };
    const dead = makeTestUnit(s, 'ashen', at(2, 2));
    const man = makeTestUnit(s, 'valen', at(3, 2));
    for (const u of [dead, man]) u.passives.push('industrious'); // the civil trades are open to both
    const open = (u: Unit) => LEVEL_OPTIONS.filter((o) => optionEligible(u, o, s)).map((o) => o.id);
    expect(open(man)).toEqual(expect.arrayContaining(['eff_farming', 'passive_harvester']));
    expect(open(dead)).not.toContain('eff_farming');
    expect(open(dead)).not.toContain('passive_harvester');
    expect(open(dead)).toContain('eff_gathering');
    dead.levelXpByCat = { melee: 0, ranged: 0, building: 0, civic: 60, explore: 0, leader: 0, magic: 0 };
    for (let i = 0; i < 300; i++) {
      const got = rollLevelOptions(s, dead);
      expect(got).not.toContain('eff_farming');
      expect(got).not.toContain('passive_harvester');
    }
  });

  it('Mentorship: every level-up offers a fourth option', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'valen', at(2, 2));
    const foe = makeTestUnit(s, 'thorn', at(4, 2));
    expect(rollLevelOptions(s, u)).toHaveLength(3);
    s.factions.valen.techs.push('mentorship');
    const four = rollLevelOptions(s, u);
    expect(four).toHaveLength(4);
    expect(new Set(four).size).toBe(4);
    expect(rollLevelOptions(s, foe)).toHaveLength(3); // the house's own research only
    // A real level-up queues four, and any of them can be taken.
    grantXp(s, u, 'melee', xpToNext(u.level));
    expect(u.levelUpOptions[0]).toHaveLength(4);
    expect(canApplyLevelOption(s, u, u.levelUpOptions[0][3])).toBeNull();
    expect(aiChooseLevelOption(s, u)).toBeDefined();
  });

  it('advanced perks are offered only to a unit holding one of the required perks', () => {
    const s = makeTestState();
    const u = makeTestUnit(s, 'thorn', at(2, 2));
    const none = offered(u);
    for (const id of ['active_powerstrike', 'active_whirlwind', 'active_firebolt', 'active_heal', 'passive_healaura', 'eff_farming', 'active_masonry', 'active_volley', 'active_recover', 'active_rally']) expect(none).not.toContain(id);
    for (const id of ['eff_attack', 'eff_ranged', 'passive_firemagic', 'passive_whitemagic', 'passive_industrious', 'passive_regeneration', 'passive_leadership', 'passive_fortify', 'stat_str']) expect(none).toContain(id);
    u.efficiency.attack = 1.25; // Weapon Mastery
    expect(offered(u)).toEqual(expect.arrayContaining(['active_powerstrike', 'active_whirlwind', 'passive_berserker', 'passive_reflexes']));
    expect(offered(u)).not.toContain('active_firebolt');
    u.passives.push('firemagic', 'whitemagic', 'regeneration', 'industrious');
    expect(offered(u)).toEqual(expect.arrayContaining(['active_firebolt', 'active_heal', 'passive_healaura', 'active_devotion', 'active_recover', 'eff_farming', 'active_masonry']));
  });

  it('a perk the unit already has keeps ranking up without its base perk; monsters skip the tree', () => {
    const s = makeTestState();
    const old = makeTestUnit(s, 'thorn', at(2, 2), { actives: ['firebolt'] }); // from a save before the tree
    expect(optionEligible(old, LEVEL_OPTION_BY_ID.active_firebolt)).toBe(true);
    const wolf = createUnit(s, { faction: 'neutral', pos: at(4, 4), monster: 'wolf' });
    expect(optionEligible(wolf, LEVEL_OPTION_BY_ID.active_powerstrike)).toBe(true);
    expect(optionEligible(wolf, LEVEL_OPTION_BY_ID.passive_industrious)).toBe(false);
  });

  it('races lean: humans are born Industrious, orcs with Regeneration', () => {
    const s = makeTestState();
    const human = createUnit(s, { faction: 'valen', pos: at(2, 2) });
    const orc = createUnit(s, { faction: 'thorn', pos: at(3, 2) });
    expect(human.passives).toEqual(['industrious']);
    expect(orc.passives).toEqual(['regeneration']);
    expect(offered(human)).toContain('eff_farming');
    expect(offered(human)).not.toContain('active_recover');
    expect(offered(orc)).toContain('active_recover');
    expect(offered(orc)).not.toContain('eff_farming');
    expect(offered(orc)).toContain('passive_industrious'); // not forbidden: one level away
  });

  it('trained presets start at level 2 with their base perk; commoners and builders at level 1', () => {
    const s = makeTestState();
    const mk = (preset: Parameters<typeof createUnit>[1]['preset'], q: number) => createUnit(s, { faction: 'thorn', pos: at(q, 3), preset });
    const sword = mk('swordsman', 1);
    expect(sword.level).toBe(2);
    expect(sword.efficiency.attack).toBe(1.25);
    expect(sword.learned).toEqual([{ level: 2, option: 'eff_attack' }]);
    expect(sword.pendingLevelUps).toBe(0);
    expect(effectiveStats(s, sword).maxHp).toBe(effectiveStats(s, mk('commoner', 2)).maxHp + 4);
    expect(mk('archer', 3).efficiency.ranged).toBe(1.25);
    expect(mk('apprentice', 4).passives).toContain('firemagic');
    expect(mk('battlemage', 5).passives).toContain('firemagic');
    const white = mk('whitemage', 6);
    expect(white.passives).toContain('whitemagic');
    expect(offered(white)).toEqual(expect.arrayContaining(['active_heal', 'passive_healaura']));
    expect(mk('builder', 7).level).toBe(1);
    const leader = createUnit(s, { faction: 'thorn', pos: at(8, 3), isLeader: true });
    expect(leader.level).toBe(2);
    expect(leader.passives).toContain('leadership');
  });
});
