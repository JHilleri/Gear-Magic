// The raised dead and the house summon limit (DESIGN §2): bound skeletons raised with mana, promoted
// into revenants, a house-wide summon limit shared with the Stone Elemental, summon healing and the
// rules 4 save migration.
import { describe, expect, it } from 'vitest';
import type { GameState, Unit } from '../src/core/types';
import { addAshen, at, makeTestBuilding, makeTestState, makeTestUnit } from './helpers';
import { COMMONER_STATS, SKELETON_STATS } from '../src/data/presets';
import { FACTIONS } from '../src/data/factions';
import { LEVEL_OPTION_BY_ID } from '../src/data/skills';
import { createUnit, effectiveStats, houseBody, statBreakdown } from '../src/sim/units';
import { canRecruit, presetCost } from '../src/sim/economy';
import { presetTechs, presetUnlocked } from '../src/sim/research';
import { checkStandingOrders } from '../src/sim/orders';
import { unitUpkeep } from '../src/sim/houses';
import { applyAction, validateAction } from '../src/sim/actions';
import { canEmpower, isPromotionSite, PROMOTE_COST, promoteError } from '../src/sim/elites';
import { giveXp } from '../src/sim/ruleutil';
import { canCast, castSpell, MEND_BOUND_HP, previewSpell } from '../src/sim/spells';
import { REST_HEAL, startTurn, unbindExcess } from '../src/sim/turn';
import { optionEligible } from '../src/sim/progression';
import { createGame, DARK_OVERFLOW_COIN, deserialize, serialize } from '../src/sim/state';
import {
  isSummoned, raisesDead, SOULBINDER_SLOTS, SUMMON_BASE, summonLimit, summonLimitBreakdown, summonRoomError, summonSlotsOf,
  summonSlotsUsed, UNBINDING_DAMAGE,
} from '../src/sim/summons';
import { TECHS } from '../src/data/research';

/** The Ashen house slots, its limit with no perk or tech, and Grave Legion's slots. */
const HOUSE = FACTIONS.ashen.summonSlots ?? 0;
const L0 = SUMMON_BASE + HOUSE;
const LEGION = TECHS.gravelegion.bonus?.summonSlots ?? 0;

/** A test map with the Ashen Covenant, on its turn, its castle at (5,5) with the lich on it. */
function ashenGame(mana = 100): { s: GameState; castle: ReturnType<typeof makeTestBuilding>; lich: Unit } {
  const s = addAshen(makeTestState(16, 14), { gold: 100, mana, wood: 50, stone: 50, iron: 30, crystal: 20 });
  s.currentTurn = s.turnOrder.indexOf('ashen');
  const castle = makeTestBuilding(s, 'castle', 'ashen', at(5, 5));
  const lich = makeTestUnit(s, 'ashen', castle.pos, { isLeader: true });
  return { s, castle, lich };
}

const skeleton = (s: GameState, pos = at(1, 1)): Unit => createUnit(s, { faction: 'ashen', pos });

describe('bound units', () => {
  it('a skeleton stays mindless whatever it carries: wand and robe give it no Intellect', () => {
    const { s } = ashenGame();
    const sk = createUnit(s, { faction: 'ashen', pos: at(2, 2), preset: 'apprentice' });
    expect(sk.equipment.main).toBe('wand');
    expect(effectiveStats(s, sk).int).toBe(0);
    const bd = statBreakdown(s, sk);
    expect(bd.int.total).toBe(0);
    expect(bd.int.base + bd.int.contributions.reduce((a, c) => a + c.value, 0)).toBe(0);
    expect(bd.int.contributions).toContainEqual(expect.objectContaining({ source: 'Mindless (bound)' }));
    const rev = createUnit(s, { faction: 'ashen', pos: at(3, 3), preset: 'apprentice', bound: false });
    expect(effectiveStats(s, rev).int).toBeGreaterThan(3); // a revenant's mind takes the gear
  });

  it('an Ashen recruit is a bound skeleton: mindless, level 1, no preset perks, never gains XP', () => {
    const { s } = ashenGame();
    expect(raisesDead('ashen')).toBe(true);
    expect(raisesDead('valen')).toBe(false);
    const sk = createUnit(s, { faction: 'ashen', pos: at(1, 1), preset: 'swordsman' });
    expect(sk.bound).toBe(true);
    expect(sk.monster).toBeUndefined();
    expect(sk.summonTurns).toBeUndefined();
    expect(isSummoned(sk)).toBe(true);
    expect(summonSlotsOf(sk)).toBe(1);
    expect(sk.level).toBe(1);
    expect(sk.learned).toEqual([]); // the swordsman's Weapon Mastery is not learned
    expect(sk.efficiency).toEqual({});
    expect(sk.equipment.main).toBe('sword'); // the preset's items are
    expect(effectiveStats(s, sk).int).toBe(0);
    expect(sk.base).toEqual({ ...SKELETON_STATS, armor: 5 });
    expect(giveXp(s, sk, 'melee', 50)).toEqual([]);
    expect(sk.xp).toBe(0);
    expect(sk.pendingLevelUps).toBe(0);
    expect(unitUpkeep(sk)).toEqual({});
  });

  it('the Ashen start with two skeletons (builder and commoner) in their summon limit', () => {
    const g = createGame({ mapSize: 'small', seed: 5, playerFaction: 'ashen', aiCount: 1, difficulty: 'normal' });
    const dead = Object.values(g.units).filter((u) => u.faction === 'ashen' && !u.isLeader);
    expect(dead).toHaveLength(2);
    expect(dead.every((u) => u.bound)).toBe(true);
    expect(summonSlotsUsed(g, 'ashen')).toBe(2);
    expect(summonLimit(g, 'ashen')).toBe(SUMMON_BASE + FACTIONS.ashen.summonSlots!);
    // Other houses summon nothing yet.
    expect(summonSlotsUsed(g, 'valen')).toBe(0);
    expect(summonLimit(g, 'valen')).toBe(SUMMON_BASE);
  });
});

describe('raising the dead', () => {
  it('costs mana and gold, emits a raise event, and is refused once the summon limit is full', () => {
    const { s, castle } = ashenGame();
    expect(presetCost('commoner', 'ashen')).toEqual({ mana: 5, gold: 2 });
    expect(canRecruit(s, castle.id, 'commoner')).toBeNull();
    const before = { ...s.factions.ashen.resources };
    const r = applyAction(s, { type: 'recruit', site: castle.id, preset: 'commoner' });
    expect(r.ok).toBe(true);
    expect(r.events).toContainEqual(expect.objectContaining({ type: 'unitSpawned', reason: 'raise' }));
    expect(s.factions.ashen.resources.mana).toBe(before.mana - 5);
    expect(s.factions.ashen.resources.gold).toBe(before.gold - 2);
    const raised = Object.values(s.units).find((u) => u.faction === 'ashen' && !u.isLeader)!;
    expect(raised.bound).toBe(true);
    // Fill the limit (base + house slots).
    for (let i = 0; i < L0 - 1; i++) skeleton(s, at(10 + (i % 4), 1 + Math.floor(i / 4)));
    expect(summonSlotsUsed(s, 'ashen')).toBe(L0);
    castle.recruitedThisTurn = false;
    expect(canRecruit(s, castle.id, 'commoner')).toBe(`The summon limit is full (${L0}/${L0} bound)`);
    expect(summonRoomError(s, 'ashen', 1)).toMatch(/summon limit is full/);
    // Another house's recruit is no summon: no limit, an ordinary unit.
    const v = makeTestBuilding(s, 'castle', 'valen', at(1, 10));
    makeTestUnit(s, 'valen', v.pos, { isLeader: true });
    s.currentTurn = s.turnOrder.indexOf('valen');
    const rv = applyAction(s, { type: 'recruit', site: v.id, preset: 'commoner' });
    expect(rv.events).toContainEqual(expect.objectContaining({ type: 'unitSpawned', reason: 'recruit' }));
    expect(summonSlotsUsed(s, 'valen')).toBe(0);
  });
});

describe('raising presets', () => {
  it('a raising house is gated by the preset items\' techs only: its skeletons never get the perk', () => {
    const { s } = ashenGame();
    const tower = makeTestBuilding(s, 'magetower', 'ashen', at(9, 9));
    s.factions.ashen.techs = ['crystallore'];
    expect(presetTechs('apprentice', true).sort()).toEqual(['arcana', 'wandcraft']);
    const why = canRecruit(s, tower.id, 'apprentice');
    expect(why).toMatch(/Requires research/);
    expect(why).not.toMatch(new RegExp(TECHS.pyromancy.name));
    s.factions.ashen.techs.push('arcana', 'wandcraft');
    expect(presetUnlocked(s, 'ashen', 'apprentice')).toBe(true); // no Pyromancy needed
    expect(presetUnlocked(s, 'ashen', 'whitemage')).toBe(true); // nor Rites of Light
    expect(canRecruit(s, tower.id, 'apprentice')).toBeNull();
    // A house that trains living mages still needs the perk's school.
    s.factions.valen.techs.push('arcana', 'wandcraft');
    expect(presetUnlocked(s, 'valen', 'apprentice')).toBe(false);
  });
});

describe('promotion', () => {
  it('a skeleton is promoted on or next to its castle or a mage tower; elites still need the site itself', () => {
    const { s, castle } = ashenGame(100);
    const sk = createUnit(s, { faction: 'ashen', pos: at(6, 5) }); // next to the castle
    expect(isPromotionSite(s, 'ashen', sk.pos)).toBe(true);
    expect(promoteError(s, sk)).toBeNull();
    sk.pos = at(7, 5); // two hexes away
    expect(isPromotionSite(s, 'ashen', sk.pos)).toBe(false);
    expect(promoteError(s, sk)).toBe('Stand on or next to your castle or a mage tower to be promoted');
    expect(isPromotionSite(s, 'valen', at(6, 5))).toBe(false); // someone else's castle is no site
    const site = makeTestBuilding(s, 'magetower', 'ashen', at(10, 10), { buildLeft: 2 });
    expect(isPromotionSite(s, 'ashen', at(10, 11))).toBe(false); // still under construction
    site.buildLeft = 0;
    expect(isPromotionSite(s, 'ashen', at(10, 11))).toBe(true);
    expect(isPromotionSite(s, 'ashen', castle.pos)).toBe(true);
    const rev = makeTestUnit(s, 'ashen', at(6, 5));
    expect(canEmpower(s, rev, 'vigor')).toMatch(/Stand on your castle or a mage tower/);
    rev.pos = { ...castle.pos };
    expect(canEmpower(s, rev, 'vigor')).toBeNull();
  });


  it('a skeleton on its castle or a mage tower becomes a revenant for 25 mana and 20 gold: body, upkeep, slot, XP', () => {
    const { s, castle } = ashenGame(50);
    const sk = createUnit(s, { faction: 'ashen', pos: at(1, 1), preset: 'swordsman' });
    sk.hp = 10; // wounded (of 20)
    expect(promoteError(s, sk)).toMatch(/castle or a mage tower/);
    sk.pos = { ...castle.pos };
    s.units[String(s.factions.ashen.leaderId)].pos = at(2, 2);
    expect(PROMOTE_COST).toEqual({ mana: 25, gold: 20 });
    expect(summonSlotsUsed(s, 'ashen')).toBe(1);
    const r = applyAction(s, { type: 'promote', unit: sk.id });
    expect(r.ok).toBe(true);
    expect(r.events).toContainEqual({ type: 'unitPromoted', unit: sk.id });
    expect(s.factions.ashen.resources.mana).toBe(25);
    expect(s.factions.ashen.resources.gold).toBe(80);
    expect(sk.bound).toBeUndefined();
    expect(sk.base).toEqual({ ...COMMONER_STATS, int: COMMONER_STATS.int + 2, armor: 5 });
    expect(sk.hp).toBe(10 + (COMMONER_STATS.maxHp - SKELETON_STATS.maxHp)); // the wound is kept
    expect(sk.equipment.main).toBe('sword');
    expect(sk.level).toBe(1);
    expect(summonSlotsUsed(s, 'ashen')).toBe(0);
    expect(unitUpkeep(sk)).toEqual({ mana: 0.5 });
    giveXp(s, sk, 'melee', 5);
    expect(sk.xp).toBe(5); // it learns now
    // Refused: no longer bound, not enough mana, another house, a creature.
    expect(validateAction(s, { type: 'promote', unit: sk.id })).toMatch(/no skeleton/);
    const sk2 = createUnit(s, { faction: 'ashen', pos: { ...castle.pos } });
    s.factions.ashen.resources.mana = 15;
    expect(promoteError(s, sk2)).toMatch(/need 10 mana more/);
    const tower = makeTestBuilding(s, 'magetower', 'ashen', at(8, 8));
    s.factions.ashen.resources.mana = 30;
    sk2.pos = { ...tower.pos };
    expect(promoteError(s, sk2)).toBeNull(); // a mage tower is as good as the castle
    const v = makeTestUnit(s, 'valen', at(12, 12), { bound: true });
    expect(promoteError(s, v)).toMatch(/raises its dead/);
    const el = createUnit(s, { faction: 'ashen', pos: { ...tower.pos }, monster: 'elemental' });
    expect(promoteError(s, el)).toMatch(/Creatures/);
  });
});

describe('the summon limit', () => {
  it('the Stone Elemental takes 3 slots and is refused when they are not free', () => {
    const s = addAshen(makeTestState(16, 14));
    s.factions.valen.techs.push('spell_summon');
    s.factions.valen.resources.mana = 200;
    const tower = makeTestBuilding(s, 'magetower', 'valen', at(5, 5));
    const target = at(6, 5);
    expect(canCast(s, 'valen', 'summon', tower.id, target)).toBeNull();
    expect(previewSpell(s, 'valen', 'summon', target).notes).toContain('Takes 3 summon slots');
    castSpell(s, 'valen', 'summon', tower.id, target);
    expect(summonSlotsUsed(s, 'valen')).toBe(3);
    expect(summonLimit(s, 'valen')).toBe(3);
    s.factions.valen.spellCooldowns = {};
    expect(canCast(s, 'valen', 'summon', tower.id, at(7, 5))).toMatch(/summon limit is full \(3\/3 bound\)/);
    // A neutral monster is nobody's summon.
    const wolf = createUnit(s, { faction: 'neutral', pos: at(1, 12), monster: 'wolf' });
    expect(summonSlotsOf(wolf)).toBe(0);
  });

  it('Soulbinder ranks and Grave Legion raise the limit; Soulbinder is taught by Necromancy, up to rank 3', () => {
    const { s } = ashenGame();
    expect(summonLimitBreakdown(s, 'ashen')).toEqual({ base: SUMMON_BASE, house: HOUSE, perks: 0, techs: 0, total: L0 });
    const opt = LEVEL_OPTION_BY_ID.passive_soulbinder;
    const rev = makeTestUnit(s, 'ashen', at(2, 2));
    expect(optionEligible(rev, opt, s)).toBe(false); // no Necromancy yet
    s.factions.ashen.techs.push('necromancy');
    expect(optionEligible(rev, opt, s)).toBe(true);
    rev.passives.push('soulbinder');
    expect(summonLimit(s, 'ashen')).toBe(L0 + SOULBINDER_SLOTS);
    rev.ranks = { soulbinder: 3 };
    expect(summonLimit(s, 'ashen')).toBe(L0 + 3 * SOULBINDER_SLOTS);
    expect(optionEligible(rev, opt, s)).toBe(false); // rank 3 is the top
    s.factions.ashen.techs.push('gravelegion');
    expect(summonLimitBreakdown(s, 'ashen')).toEqual({ base: SUMMON_BASE, house: HOUSE, perks: 3 * SOULBINDER_SLOTS, techs: LEGION, total: L0 + 3 * SOULBINDER_SLOTS + LEGION });
    // The holder's death takes its slots with it.
    rev.hp = 0;
    expect(summonLimit(s, 'ashen')).toBe(L0 + LEGION);
  });

  it('over the limit, the newest bound units lose their hold at the turn start and crumble at 0', () => {
    const { s } = ashenGame();
    const rev = makeTestUnit(s, 'ashen', at(2, 2), { passives: ['soulbinder'] });
    const sks = Array.from({ length: L0 + SOULBINDER_SLOTS }, (_, i) => skeleton(s, at(8 + (i % 6), 1 + Math.floor(i / 6))));
    expect(summonSlotsUsed(s, 'ashen')).toBe(L0 + SOULBINDER_SLOTS);
    expect(summonLimit(s, 'ashen')).toBe(L0 + SOULBINDER_SLOTS);
    expect(unbindExcess(s, 'ashen')).toEqual([]);
    delete s.units[String(rev.id)]; // the Soulbinder falls: two bound too many
    const newest = sks.slice(-2);
    newest[1].hp = UNBINDING_DAMAGE; // this one crumbles
    const evs = unbindExcess(s, 'ashen');
    expect(newest[0].hp).toBe(SKELETON_STATS.maxHp - UNBINDING_DAMAGE);
    expect(s.units[String(newest[1].id)]).toBeUndefined();
    expect(evs).toContainEqual(expect.objectContaining({ type: 'unitDied', unit: newest[1].id, killer: null }));
    expect(sks[0].hp).toBe(SKELETON_STATS.maxHp); // the older ones are spared
    expect(summonSlotsUsed(s, 'ashen')).toBe(L0 + 1);
  });
});

describe('unbinding', () => {
  it('Bone Mending does not hold an over-limit skeleton: a fraying unit heals nothing and crumbles', () => {
    const { s } = ashenGame();
    s.factions.ashen.techs.push('bonemending');
    const sks = Array.from({ length: L0 + 1 }, (_, i) => skeleton(s, at(8 + (i % 6), 1 + Math.floor(i / 6))));
    const newest = sks[sks.length - 1];
    const older = sks[0];
    older.hp = 10;
    for (let turn = 1; turn <= 3; turn++) {
      startTurn(s, 'ashen');
      expect(newest.hp).toBe(SKELETON_STATS.maxHp - turn * UNBINDING_DAMAGE);
    }
    startTurn(s, 'ashen');
    expect(s.units[String(newest.id)]).toBeUndefined(); // 20 → 15 → 10 → 5 → dust
    expect(older.hp).toBe(SKELETON_STATS.maxHp); // the rest still mend
    expect(summonSlotsUsed(s, 'ashen')).toBe(L0);
  });
});

describe('summon healing', () => {
  it('summoned units do not rest or heal in buildings; Bone Mending mends them 5 HP a turn', () => {
    const { s, castle } = ashenGame();
    const sk = skeleton(s, castle.pos);
    s.units[String(s.factions.ashen.leaderId)].pos = at(2, 2);
    const rev = makeTestUnit(s, 'ashen', at(9, 9));
    sk.hp = 5; sk.restedLastTurn = true;
    rev.hp = 5; rev.restedLastTurn = true;
    startTurn(s, 'ashen');
    expect(sk.hp).toBe(5); // no rest, no castle heal
    expect(rev.hp).toBe(5 + REST_HEAL);
    s.factions.ashen.techs.push('bonemending');
    sk.restedLastTurn = true;
    startTurn(s, 'ashen');
    expect(sk.hp).toBe(10);
  });

  it('Mend the Bound heals own summoned units within 1 hex of the target by 25 HP', () => {
    const { s } = ashenGame();
    s.factions.ashen.techs.push('spell_mendbound');
    const tower = makeTestBuilding(s, 'magetower', 'ashen', at(9, 6));
    const target = at(10, 8);
    const rev = makeTestUnit(s, 'ashen', target, { hp: 5 });
    expect(canCast(s, 'ashen', 'mendbound', tower.id, target)).toBe('No summoned units in the area');
    const sk = skeleton(s, at(11, 8));
    expect(canCast(s, 'ashen', 'mendbound', tower.id, target)).toBe('No wounded summoned units in the area');
    sk.hp = 1;
    const el = createUnit(s, { faction: 'ashen', pos: at(9, 8), monster: 'elemental' });
    el.hp = 10;
    expect(canCast(s, 'ashen', 'mendbound', tower.id, target)).toBeNull();
    expect(previewSpell(s, 'ashen', 'mendbound', target).entries.map((e) => e.unit).sort()).toEqual([sk.id, el.id].sort());
    const mana = s.factions.ashen.resources.mana;
    castSpell(s, 'ashen', 'mendbound', tower.id, target);
    expect(s.factions.ashen.resources.mana).toBe(mana - 15);
    expect(sk.hp).toBe(SKELETON_STATS.maxHp); // capped at its max
    expect(el.hp).toBe(10 + MEND_BOUND_HP);
    expect(rev.hp).toBe(5); // a revenant is no summon
  });
});

describe('save migration (rules 4)', () => {
  it('old Ashen recruits become skeletons, or revenants when they had learned anything; dark energy turns to mana', () => {
    const s = addAshen(makeTestState());
    s.rules = 3;
    const OLD = { maxHp: 15, str: 2, dex: 2, int: 4, armor: 5, block: 0, mov: 5, vis: 4 }; // old body + house mods
    const fresh = makeTestUnit(s, 'ashen', at(1, 1), { base: { ...OLD }, hp: 12, xpByCat: { melee: 0, ranged: 0, building: 0, civic: 0, explore: 0, leader: 0, magic: 0 } });
    const vet = makeTestUnit(s, 'ashen', at(2, 1), { base: { ...OLD, maxHp: 19, str: 5 }, hp: 10, level: 2, learned: [{ level: 2, option: 'stat_str' }] });
    const elite = makeTestUnit(s, 'ashen', at(3, 1), { base: { ...OLD }, hp: 15, elite: { might: 1 } });
    const lich = makeTestUnit(s, 'ashen', at(4, 1), { isLeader: true });
    const lichBase = { ...lich.base };
    (s.factions.ashen.resources as unknown as Record<string, number>).dark = 12;
    s.factions.ashen.resources.mana = 30;
    const t = deserialize(serialize(s));
    const f = t.units[String(fresh.id)];
    expect(f.bound).toBe(true);
    expect(f.base).toEqual({ ...SKELETON_STATS, armor: 5 });
    expect(f.hp).toBe(12 + SKELETON_STATS.maxHp - OLD.maxHp); // the wound is kept, not deepened
    const v = t.units[String(vet.id)];
    expect(v.bound).toBeUndefined();
    expect(v.base).toEqual({ ...OLD, maxHp: 19 + 15, str: 5 + 2, dex: 4, int: 5 }); // level-up gains kept
    expect(v.hp).toBe(10 + 15);
    expect(t.units[String(elite.id)].bound).toBeUndefined();
    expect(t.units[String(lich.id)].base).toEqual(lichBase);
    expect(t.factions.ashen.resources.mana).toBe(42);
    expect(t.rules).toBe(4);
    // Loading it again changes nothing.
    const again = deserialize(serialize(t));
    expect(again.units[String(vet.id)].base).toEqual(v.base);
    expect(again.units[String(fresh.id)].base).toEqual(f.base);
  });

  it('a full-health recruit loads as a full-health skeleton, and a rest order it can no longer keep is dropped', () => {
    const s = addAshen(makeTestState());
    s.rules = 3;
    const OLD = { maxHp: 15, str: 2, dex: 2, int: 4, armor: 5, block: 0, mov: 5, vis: 4 };
    const full = makeTestUnit(s, 'ashen', at(1, 1), { base: { ...OLD }, hp: 15 });
    const resting = makeTestUnit(s, 'ashen', at(2, 1), { base: { ...OLD }, hp: 10, order: 'heal' });
    const t = deserialize(serialize(s));
    expect(t.units[String(full.id)].hp).toBe(SKELETON_STATS.maxHp);
    expect(t.units[String(resting.id)].bound).toBe(true);
    expect(t.units[String(resting.id)].order).toBeUndefined();
  });

  it('a unit already on the commoner body (a save from before the house economies) is not given the body twice', () => {
    const s = addAshen(makeTestState());
    s.rules = 3;
    const body = houseBody('ashen', false); // the commoner body + house mods: the revenant body already
    const worker = makeTestUnit(s, 'ashen', at(1, 1), { base: { ...body }, hp: 25, xp: 3 });
    const vet = makeTestUnit(s, 'ashen', at(2, 1), {
      base: { ...body, maxHp: body.maxHp + 4 + 8, str: body.str + 3 }, hp: 30, level: 2,
      learned: [{ level: 2, option: 'stat_str' }, { level: 2, option: 'stat_hp' }],
    });
    // Older still: no block stat (the balance pass), 22 HP then.
    const pre = makeTestUnit(s, 'ashen', at(3, 1), { base: { ...body, maxHp: 22 }, hp: 22, xp: 3 });
    delete (pre.base as Partial<typeof body>).block;
    const t = deserialize(serialize(s));
    const w = t.units[String(worker.id)];
    expect(w.bound).toBeUndefined();
    expect(w.base).toEqual(body);
    expect(w.hp).toBe(25);
    expect(t.units[String(vet.id)].base).toEqual(vet.base);
    expect(t.units[String(vet.id)].hp).toBe(30);
    expect(t.units[String(pre.id)].base).toEqual(body); // the balance pass's 30 HP, no undead delta
  });

  it('an old army over the new summon limit has its best-equipped (then oldest) excess promoted, not unbound', () => {
    const s = addAshen(makeTestState(16, 14));
    s.rules = 3;
    const OLD = { maxHp: 15, str: 2, dex: 2, int: 4, armor: 5, block: 0, mov: 5, vis: 4 };
    const army = Array.from({ length: L0 + 3 }, (_, i) => makeTestUnit(s, 'ashen', at(1 + (i % 8), 1 + Math.floor(i / 8)), { base: { ...OLD }, hp: 15 }));
    const armed = army[army.length - 1];
    armed.equipment.main = 'sword';
    const t = deserialize(serialize(s));
    expect(summonSlotsUsed(t, 'ashen')).toBe(L0);
    const revenants = army.map((u) => t.units[String(u.id)]).filter((u) => !u.bound);
    expect(revenants.map((u) => u.id).sort((a, b) => a - b)).toEqual([army[0].id, army[1].id, armed.id]);
    for (const r of revenants) {
      expect(r.base).toEqual(houseBody('ashen', false));
      expect(r.hp).toBe(effectiveStats(t, r).maxHp); // full health stays full
    }
    // Nothing frays at the house's next turn.
    t.currentTurn = t.turnOrder.indexOf('ashen');
    expect(startTurn(t, 'ashen').some((e) => e.type === 'unitDamaged')).toBe(false);
  });

  it('dark energy merged past the mana cap is paid in gold instead of vanishing', () => {
    const s = addAshen(makeTestState());
    s.rules = 3;
    s.factions.ashen.resources.mana = 90;
    s.factions.ashen.resources.gold = 100;
    (s.factions.ashen.resources as unknown as Record<string, number>).dark = 30;
    const t = deserialize(serialize(s));
    expect(t.factions.ashen.resources.mana).toBe(100); // the cap with no tower
    expect(t.factions.ashen.resources.gold).toBe(100 + 20 * DARK_OVERFLOW_COIN);
  });
});

describe('standing orders of summoned units', () => {
  it('a rest order lapses once the unit no longer mends standing still', () => {
    const { s } = ashenGame();
    const sk = skeleton(s, at(10, 10));
    sk.equipment.trinket = 'amulet';
    sk.hp = 5;
    sk.order = 'heal';
    expect(checkStandingOrders(s, 'ashen')).toEqual([]);
    expect(sk.order).toBe('heal'); // the amulet regenerates
    sk.equipment.trinket = null;
    checkStandingOrders(s, 'ashen');
    expect(sk.order).toBeUndefined();
  });
});
