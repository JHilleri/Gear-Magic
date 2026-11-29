// AI for a house that raises its dead (DESIGN §2, §9): raising bound skeletons within the summon
// limit, promoting them into revenants on or next to a castle or mage tower, elite augments in mana, the summon limit
// for the Stone Elemental, Mend the Bound, and mindless workers. Small hand-built states only.
import { describe, expect, it } from 'vitest';
import type { Action, GameState, Hex, PresetId, Unit } from '../src/core/types';
import { hexDistance, hexEq } from '../src/core/hex';
import { applyAction, validateAction } from '../src/sim/actions';
import { AI_STEP_CAP, aiNextAction, buildCtx, createAiMemory } from '../src/sim/ai/index';
import { aggression } from '../src/sim/ai/tactics';
import { promoReserve, promotionPending, promotionWalk } from '../src/sim/ai/undead';
import { currentFaction } from '../src/sim/state';
import { createUnit } from '../src/sim/units';
import { isPromotionSite, PROMOTE_COST, PROMOTE_MANA } from '../src/sim/elites';
import { SUMMON_BASE, summonLimit, summonSlotsUsed } from '../src/sim/summons';
import { FACTIONS } from '../src/data/factions';

/** The Ashen summon limit with no perks or techs. */
const LIMIT = SUMMON_BASE + (FACTIONS.ashen.summonSlots ?? 0);
import { addAshen, at, makeTestBuilding, makeTestState, makeTestUnit, setTerrain } from './helpers';

/** An Ashen test map on Ashen's turn (round 30), with the given treasury. */
function ashenAi(resources: Record<string, number> = {}, w = 18, h = 14): GameState {
  const s = addAshen(makeTestState(w, h), { gold: 200, mana: 100, wood: 100, stone: 100, iron: 40, crystal: 40, ...resources });
  s.currentTurn = s.turnOrder.indexOf('ashen');
  s.round = 30;
  s.factions.ashen.researching = 'writing';
  return s;
}

/** A bound skeleton (createUnit's default for the Ashen), armed by `preset`. */
const skeleton = (s: GameState, pos: Hex, preset?: PresetId): Unit => createUnit(s, { faction: 'ashen', pos, preset });

/** Play Ashen's whole turn without ending it; returns the actions it took. */
function playTurn(s: GameState): Action[] {
  const f = currentFaction(s);
  const mem = createAiMemory(s, f);
  const acts: Action[] = [];
  for (let i = 0; i < AI_STEP_CAP + 5; i++) {
    const a = aiNextAction(s, mem);
    if (!a) return acts;
    expect(validateAction(s, a)).toBeNull();
    const r = applyAction(s, a);
    expect(r.ok).toBe(true);
    acts.push(a);
    if (s.gameOver || currentFaction(s) !== f) return acts;
  }
  throw new Error('AI turn did not terminate');
}

const MAGE_PRESETS: PresetId[] = ['apprentice', 'battlemage', 'whitemage'];

describe('raising the dead', () => {
  /** Castle with the lich on it, a second recruit site (a house), a skeleton builder and `n` skeleton swordsmen. */
  function host(n: number): GameState {
    // Mana enough to raise but not to promote: a skeleton raised next to the castle would otherwise
    // be promoted at once (it stands on a promotion site), freeing its slot again.
    const s = ashenAi({ mana: PROMOTE_MANA - 5 });
    s.round = 60; // late enough that the army target is the summon limit, not the round
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    makeTestBuilding(s, 'house', 'ashen', at(6, 3));
    makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    skeleton(s, at(1, 8), 'builder');
    for (let i = 0; i < n; i++) skeleton(s, at(10 + (i % 4), 9 + Math.floor(i / 4)), 'swordsman');
    return s;
  }

  it('raises skeletons while summon slots are free and stops when the limit is full', () => {
    const s = host(LIMIT - 2); // + the builder: one slot free
    const limit = summonLimit(s, 'ashen');
    expect(summonSlotsUsed(s, 'ashen')).toBe(limit - 1);
    const raised = playTurn(s).filter((a) => a.type === 'recruit');
    // Two sites could recruit, but only one slot was free.
    expect(raised).toHaveLength(1);
    expect(summonSlotsUsed(s, 'ashen')).toBe(limit);
    expect(Object.values(s.units).filter((u) => u.faction === 'ashen' && !u.isLeader).every((u) => u.bound)).toBe(true);
  });

  it('does not try to raise anything with the limit already full', () => {
    const s = host(LIMIT - 1);
    expect(summonSlotsUsed(s, 'ashen')).toBe(summonLimit(s, 'ashen'));
    expect(playTurn(s).some((a) => a.type === 'recruit')).toBe(false);
  });

  it('never raises a mage preset as a skeleton, even with a tower short of its channeler', () => {
    const s = ashenAi();
    const fs = s.factions.ashen;
    fs.techs = ['ironworking', 'archery', 'crystallore', 'arcana', 'wandcraft'];
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    makeTestBuilding(s, 'magetower', 'ashen', at(7, 4));
    makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    skeleton(s, at(1, 8), 'builder');
    const recruits = playTurn(s).filter((a): a is Extract<Action, { type: 'recruit' }> => a.type === 'recruit');
    expect(recruits.length).toBeGreaterThan(0);
    for (const r of recruits) expect(MAGE_PRESETS).not.toContain(r.preset);
  });
});

describe('promotion and the mana pool', () => {
  /** A castle with the lich, a mage tower with a skeleton mage on it; Fireball known (a 30 mana war reserve). */
  function towerMage(mana: number): { s: GameState; mage: Unit } {
    const s = ashenAi({ mana });
    s.factions.ashen.techs = ['ironworking', 'archery', 'crystallore', 'arcana', 'wandcraft', 'pyromancy', 'spell_fireball'];
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    const tower = makeTestBuilding(s, 'magetower', 'ashen', at(8, 6));
    makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    skeleton(s, at(1, 8), 'builder');
    const mage = skeleton(s, tower.pos, 'apprentice');
    expect(mage.bound).toBe(true);
    return { s, mage };
  }

  it('promotes a skeleton mage standing on its tower when the pool pays for it and a Fireball', () => {
    const { s, mage } = towerMage(PROMOTE_MANA + 30 + 10);
    expect(aiNextAction(s, createAiMemory(s, 'ashen'))).toEqual({ type: 'promote', unit: mage.id });
    expect(applyAction(s, { type: 'promote', unit: mage.id }).ok).toBe(true);
    expect(s.units[String(mage.id)].bound).toBeUndefined();
  });

  it('keeps a spell reserve: no promotion that would leave less than a Fireball', () => {
    const { s, mage } = towerMage(PROMOTE_MANA + 20);
    const acts = playTurn(s);
    expect(acts.some((a) => a.type === 'promote')).toBe(false);
    // Nor does an augment eat the mana the promotion is waiting for.
    expect(acts.some((a) => a.type === 'empower')).toBe(false);
    expect(s.units[String(mage.id)].bound).toBe(true);
  });

  it('walks a skeleton mage to a free tower to be promoted', () => {
    const s = ashenAi({ mana: 120 });
    s.factions.ashen.techs = ['ironworking', 'archery', 'crystallore', 'arcana', 'wandcraft'];
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    const tower = makeTestBuilding(s, 'magetower', 'ashen', at(8, 6));
    makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    skeleton(s, at(1, 8), 'builder');
    const mage = skeleton(s, at(8, 9), 'apprentice');
    const acts = playTurn(s);
    expect(hexEq(s.units[String(mage.id)].pos, tower.pos)).toBe(true);
    expect(acts).toContainEqual({ type: 'promote', unit: mage.id });
    expect(s.units[String(mage.id)].bound).toBeUndefined();
  });

  it('empowers only units that are not bound, paying in mana', () => {
    const s = ashenAi({ mana: 100 });
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    const t1 = makeTestBuilding(s, 'magetower', 'ashen', at(8, 6));
    const t2 = makeTestBuilding(s, 'magetower', 'ashen', at(12, 6));
    const lich = makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    const bound = skeleton(s, t1.pos, 'builder');
    const revenant = createUnit(s, { faction: 'ashen', pos: t2.pos, preset: 'swordsman', bound: false });
    const acts = playTurn(s).filter((a): a is Extract<Action, { type: 'empower' }> => a.type === 'empower');
    expect(acts.length).toBeGreaterThan(0);
    expect(acts.every((a) => a.unit !== bound.id)).toBe(true);
    expect(acts.some((a) => a.unit === lich.id || a.unit === revenant.id)).toBe(true);
    expect(bound.elite).toBeUndefined();
    expect(s.factions.ashen.resources.mana).toBeLessThan(100);
  });
});

describe('promotion sites and the promotion reserve', () => {
  /**
   * The review scenario: the lich holds the castle, the only mage tower holds a revenant channeler,
   * and an armed skeleton fighter waits near home. Fireball known (a 30 mana war reserve).
   */
  function homeFighter(res: Record<string, number>, fighterAt: Hex = at(4, 6)): { s: GameState; lich: Unit; fighter: Unit; castle: Hex } {
    const s = ashenAi(res);
    s.factions.ashen.techs = ['ironworking', 'archery', 'crystallore', 'arcana', 'wandcraft', 'pyromancy', 'spell_fireball'];
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    const tower = makeTestBuilding(s, 'magetower', 'ashen', at(14, 9));
    const lich = makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    createUnit(s, { faction: 'ashen', pos: tower.pos, preset: 'apprentice', bound: false });
    skeleton(s, at(1, 8), 'builder');
    const fighter = skeleton(s, fighterAt, 'swordsman');
    expect(fighter.bound).toBe(true);
    return { s, lich, fighter, castle: castle.pos };
  }

  it('promotes a skeleton fighter next to the castle while the lich stands on it', () => {
    const { s, lich, fighter, castle } = homeFighter({ mana: 100, gold: 200 });
    const acts = playTurn(s);
    expect(acts).toContainEqual({ type: 'promote', unit: fighter.id });
    const f = s.units[String(fighter.id)];
    expect(f.bound).toBeUndefined();
    expect(hexDistance(f.pos, castle)).toBe(1);
    expect(hexEq(s.units[String(lich.id)].pos, castle)).toBe(true);
  });

  it('walks to a free hex on or next to a castle or mage tower, never onto the lich', () => {
    const { s, fighter, castle } = homeFighter({ mana: 100, gold: 200 }, at(4, 9));
    const w = promotionWalk(buildCtx(s, createAiMemory(s, 'ashen')));
    expect(w?.unit).toBe(fighter.id);
    expect(isPromotionSite(s, 'ashen', w!.site)).toBe(true);
    expect(hexEq(w!.site, castle)).toBe(false);
  });

  it('holds no reserve when gold for the promotion is out of reach', () => {
    const { s, fighter } = homeFighter({ mana: 60, gold: 0 }, at(4, 4));
    const ctx = buildCtx(s, createAiMemory(s, 'ashen'));
    expect(isPromotionSite(s, 'ashen', fighter.pos)).toBe(true);
    expect((PROMOTE_COST.gold ?? 0)).toBeGreaterThan(0);
    expect(promotionWalk(ctx)).toBeNull();
    expect(promotionPending(ctx)).toBe(false);
    expect(promoReserve(ctx)).toBe(0);
    // With the gold there, the same skeleton on its site is a pending promotion.
    s.factions.ashen.resources.gold = 200;
    const ctx2 = buildCtx(s, createAiMemory(s, 'ashen'));
    expect(promotionPending(ctx2)).toBe(true);
    expect(promoReserve(ctx2)).toBe(PROMOTE_MANA);
  });

  it('holds no reserve when no promotion site can be reached', () => {
    const { s, fighter } = homeFighter({ mana: 60, gold: 200 }, at(10, 10));
    // Wall the skeleton in with deep water.
    for (const h of [at(9, 10), at(11, 10), at(9, 9), at(10, 9), at(9, 11), at(10, 11)]) {
      expect(hexDistance(h, fighter.pos)).toBe(1);
      setTerrain(s, h, 'water');
    }
    const ctx = buildCtx(s, createAiMemory(s, 'ashen'));
    expect(promotionWalk(ctx)).toBeNull();
    expect(promotionPending(ctx)).toBe(false);
    expect(promoReserve(ctx)).toBe(0);
  });
});

describe('tactics of the bound', () => {
  it('skeletons fight as boldly as anyone (0.35) near a leader in mortal danger, else at 0.45', () => {
    const s = ashenAi();
    const castle = makeTestBuilding(s, 'castle', 'ashen', at(3, 3));
    const lich = makeTestUnit(s, 'ashen', castle.pos, { isLeader: true, items: ['sword'] });
    const sk = skeleton(s, at(5, 4), 'swordsman');
    const calm = buildCtx(s, createAiMemory(s, 'ashen'));
    expect(aggression(calm, sk)).toBe(0.45);
    // Valen swordsmen close in on a badly wounded lich.
    for (const h of [at(4, 2), at(2, 2), at(4, 4), at(2, 4)]) makeTestUnit(s, 'valen', h, { items: ['sword'] });
    lich.hp = 4;
    const danger = buildCtx(s, createAiMemory(s, 'ashen'));
    expect(aggression(danger, sk)).toBe(0.35);
  });
});

describe('spells and the summon limit', () => {
  /** Ashen with a tower, a lumber camp raided by two valen swordsmen, and `n` skeletons far away. */
  function raided(n: number): { s: GameState; camp: Hex } {
    const s = ashenAi({ mana: 60 }, 20, 14);
    s.factions.ashen.techs = ['ironworking', 'archery', 'crystallore', 'arcana', 'spell_fireball', 'wandcraft', 'jewelcraft', 'spell_summon'];
    makeTestBuilding(s, 'magetower', 'ashen', at(3, 5));
    const camp = makeTestBuilding(s, 'lumber', 'ashen', at(6, 5));
    makeTestUnit(s, 'ashen', at(1, 1), { isLeader: true });
    for (const h of [at(7, 5), at(7, 6)]) makeTestUnit(s, 'valen', h, { items: ['sword'] });
    for (let i = 0; i < n; i++) skeleton(s, at(14 + (i % 4), 11 + Math.floor(i / 4)), 'swordsman');
    return { s, camp: camp.pos };
  }

  it('summons a Stone Elemental at raiders when three summon slots are free', () => {
    const { s, camp } = raided(LIMIT - 3);
    expect(summonLimit(s, 'ashen') - summonSlotsUsed(s, 'ashen')).toBe(3);
    const cast = playTurn(s).find((a): a is Extract<Action, { type: 'cast' }> => a.type === 'cast');
    expect(cast?.spell).toBe('summon');
    expect(hexDistance(cast!.target, camp)).toBeLessThanOrEqual(3);
  });

  it('casts no Summon Elemental without three free summon slots', () => {
    const { s } = raided(LIMIT - 2);
    expect(summonLimit(s, 'ashen') - summonSlotsUsed(s, 'ashen')).toBe(2);
    expect(playTurn(s).some((a) => a.type === 'cast' && a.spell === 'summon')).toBe(false);
  });

  it('casts Mend the Bound on a cluster of wounded skeletons', () => {
    const s = ashenAi({ mana: 60 });
    s.factions.ashen.techs = ['ironworking', 'archery', 'crystallore', 'arcana', 'necromancy', 'bonemending', 'spell_mendbound'];
    makeTestBuilding(s, 'magetower', 'ashen', at(5, 5));
    makeTestUnit(s, 'ashen', at(1, 1), { isLeader: true });
    const spots = [at(7, 5), at(7, 6), at(8, 5)];
    const hurt = spots.map((h) => { const u = skeleton(s, h, 'swordsman'); u.hp = 5; return u; });
    const cast = playTurn(s).find((a): a is Extract<Action, { type: 'cast' }> => a.type === 'cast');
    expect(cast?.spell).toBe('mendbound');
    expect(spots.filter((h) => hexDistance(h, cast!.target) <= 1).length).toBeGreaterThanOrEqual(2);
    expect(hurt.some((u) => u.hp > 5)).toBe(true);
  });
});

describe('mindless workers', () => {
  it('an unarmed skeleton works a quarry rather than the nearer library (Intellect drives research)', () => {
    const s = ashenAi();
    makeTestUnit(s, 'ashen', at(1, 1), { isLeader: true });
    makeTestBuilding(s, 'library', 'ashen', at(6, 5));
    const quarry = makeTestBuilding(s, 'quarry', 'ashen', at(5, 9));
    const sk = skeleton(s, at(5, 5));
    expect(sk.equipment.main).toBeNull();
    playTurn(s);
    expect(hexDistance(sk.pos, quarry.pos)).toBeLessThan(hexDistance(at(5, 5), quarry.pos));
  });
});
