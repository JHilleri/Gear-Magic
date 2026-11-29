// The raised dead and the shared mana pool (DESIGN §2, §9 "Spells"). A house that raises its dead pays
// for everything in mana: spells, raising skeletons, promoting them into revenants and elite augments.
// One arbiter keeps those from starving each other: upgrades (promotion, augments) leave the pool a
// war spell's worth (warReserve), and peacetime spells and augments leave a pending promotion its
// PROMOTE_MANA (promoReserve), but only while a promotion can really happen soon. Promotion itself
// (PROMOTE_COST: mana and gold): a bound skeleton standing on or next to an own castle or mage tower
// is promoted when the pool allows, and one chosen skeleton at a time walks to such a site.
import type { Action, Hex, Unit } from '../../core/types';
import { hexDistance, hexKey, inBounds, spiral, tileIndex } from '../../core/hex';
import { FACTIONS } from '../../data/factions';
import { SPELLS } from '../../data/spells';
import { isPromotionSite, PROMOTE_COST, PROMOTE_MANA, promoteError } from '../elites';
import { knownSpells, manaCap } from '../spells';
import { buildingOn, isFunctional, unitOn } from '../ruleutil';
import { isMounted } from '../units';
import { raisesDead } from '../summons';
import { loadoutQuality, trackOf } from './loadout';
import { getStrategy } from './strategy';
import type { Ctx } from './types';
import { attempt, claim, claimedByOther, distField, enterCost, incomeOf, isHeldSite, powerOf } from './util';

/** Mana of the dearest spell the house knows, Farsight aside (what a pool is saved up for). */
export function dearestSpell(ctx: Ctx): number {
  let r = 0;
  for (const sp of knownSpells(ctx.s, ctx.f)) if (sp !== 'farsight') r = Math.max(r, SPELLS[sp].mana);
  return r;
}

/** Share of the mana cap the pool holds (0..1+). */
export function manaFill(ctx: Ctx): number {
  return ctx.fs.resources.mana / Math.max(1, manaCap(ctx.s, ctx.f));
}

/** At war: the host marches, or hostile faction units raid our lands. */
export function atWar(ctx: Ctx): boolean {
  const st = getStrategy(ctx);
  return st.stance === 'attack' || st.intruders.some((e) => e.faction !== 'neutral');
}

/** Peacetime cap of the war reserve (a Fireball), and its cap at war (anything up to a Summon). */
const WAR_RESERVE_PEACE = 30;
const WAR_RESERVE_WAR = 50;

/**
 * Mana that promotion and elite augments leave in the pool for spells: the dearest spell the house
 * knows (Farsight aside), up to a Fireball's 30 in peace and 50 at war. None without a working tower
 * (no spell could be cast).
 */
export function warReserve(ctx: Ctx): number {
  if (!ctx.own.some((b) => b.type === 'magetower' && isFunctional(b))) return 0;
  return Math.min(atWar(ctx) ? WAR_RESERVE_WAR : WAR_RESERVE_PEACE, dearestSpell(ctx));
}

/** Pool fill above which a pending promotion no longer holds mana back (it would only overflow). */
const PROMO_RESERVE_FILL = 0.7;

/**
 * A promotion can happen soon: its mana (above the war reserve) and gold within two turns of income,
 * its upkeep carried, and a skeleton worth it either walking to a promotion site (promotionWalk) or
 * already standing on one. Only then do spells cast in peace and augments keep PROMOTE_MANA for it,
 * so the reserve never locks mana for a promotion that cannot happen.
 */
export function promotionPending(ctx: Ctx): boolean {
  if (!raisesDead(ctx.f) || !promotionInSight(ctx)) return false;
  const w = promotionWalk(ctx);
  if (w !== null && ctx.s.units[String(w.unit)]?.bound) return true;
  // (a skeleton marching with the host is never walked, but promoted where it stands)
  return ctx.units.some((u) => u.hp > 0 && promotionEligible(ctx, u) && isPromotionSite(ctx.s, ctx.f, u.pos));
}

/** Mana peacetime spells and elite augments leave for a pending promotion (none once the pool is 70% full). */
export function promoReserve(ctx: Ctx): number {
  return promotionPending(ctx) && manaFill(ctx) < PROMO_RESERVE_FILL ? PROMOTE_MANA : 0;
}

/**
 * Can the house's mana income carry `extra` more upkeep a turn (a revenant's house upkeep, an elite
 * rank)? Income after it ≥ 0, or the pool still holds 40 after paying `cost`.
 */
export function manaUpkeepOk(ctx: Ctx, extra: number, cost: number): boolean {
  const inc = incomeOf(ctx).mana ?? 0;
  return inc - extra >= 0 || ctx.fs.resources.mana - cost >= 40;
}

/** Mana a promotion adds to the house's upkeep (the revenant pays the house upkeep). */
const promoUpkeep = (ctx: Ctx): number => FACTIONS[ctx.f].upkeep.mana ?? 0;

/** Can the pool pay a promotion now, leaving the war reserve, with the upkeep carried? */
function promotionAffordable(ctx: Ctx): boolean {
  const mana = ctx.fs.resources.mana;
  if (ctx.fs.resources.gold + 1e-9 < (PROMOTE_COST.gold ?? 0)) return false;
  return mana - PROMOTE_MANA + 1e-9 >= warReserve(ctx) && manaUpkeepOk(ctx, promoUpkeep(ctx), PROMOTE_MANA);
}

/** Turns of income a promotion may wait for its mana and gold (the walk there takes about as long). */
const PROMO_SOON = 2;

/**
 * Will the pool pay a promotion within PROMO_SOON turns of income: its mana with the war reserve left,
 * and its gold, with the house's mana income carrying the revenant's upkeep?
 */
function promotionInSight(ctx: Ctx): boolean {
  const res = ctx.fs.resources;
  const inc = incomeOf(ctx);
  const soon = (have: number, rate: number | undefined, need: number): boolean =>
    have + Math.max(0, rate ?? 0) * PROMO_SOON + 1e-9 >= need;
  if (!soon(res.mana, inc.mana, PROMOTE_MANA + warReserve(ctx))) return false;
  if (!soon(res.gold, inc.gold, PROMOTE_COST.gold ?? 0)) return false;
  return manaUpkeepOk(ctx, promoUpkeep(ctx), PROMOTE_MANA);
}

/** Pool fill from which a well-geared bound fighter (not only a mage) is worth a promotion. */
const FIGHTER_PROMO_FILL = 0.25;

/** Revenants the host wants by `round`: a core of strong units that grows through the game. */
export function revenantTarget(round: number): number {
  return 2 + Math.floor(round / 10);
}

/**
 * Fewer revenants than the target: promotion comes before elite ranks (augments keep PROMOTE_MANA for
 * it) and an armed skeleton is worth it whatever the pool's fill.
 */
export function wantsRevenants(ctx: Ctx): boolean {
  if (!raisesDead(ctx.f)) return false;
  const rev = ctx.units.filter((u) => !u.isLeader && !u.bound && !u.monster && u.summonTurns === undefined).length;
  return rev < revenantTarget(ctx.s.round);
}

/** Worth of promoting `u` (null: not a candidate). Mages first (they become channelers), then the best-geared fighter. */
function promotionValue(ctx: Ctx, u: Unit): number | null {
  if (!u.bound) return null;
  const tr = trackOf(u);
  if (tr === 'mage') return 100;
  if (tr !== 'melee' && tr !== 'archer') return null;   // builders and the unarmed stay bound
  return loadoutQuality(Object.values(u.equipment)) + powerOf(ctx.s, u) * 0.05;
}

/**
 * Is promoting `u` worth it now? A mage-track skeleton always (it becomes a channeler); a well-geared
 * fighter only from FIGHTER_PROMO_FILL of the pool (a quarter), or at any fill while the house has
 * fewer revenants than revenantTarget(round) (wantsRevenants).
 */
function promotionEligible(ctx: Ctx, u: Unit): boolean {
  const pv = promotionValue(ctx, u);
  if (pv === null) return false;
  return pv >= 100 || manaFill(ctx) >= FIGHTER_PROMO_FILL || wantsRevenants(ctx);
}

/** One skeleton walking to a promotion site (on or next to an own castle or mage tower) to be promoted there. */
export interface PromotionWalk { unit: number; site: Hex }

/**
 * The best promotion site for `u` within `maxDist` hexes (DESIGN §2: on or next to an own functional
 * castle or mage tower, elites.isPromotionSite), or null. A site is a hex `u` can enter and reach,
 * that no other unit stands on, no other unit claimed, no builder plans to build on, and that is not
 * another channeler's tower. Nearest first; a mage-track skeleton prefers a tower itself (it channels
 * there once promoted), a fighter keeps off towers (they are the mages' posts) and everyone keeps
 * off the castle hex (the leader's seat).
 */
function promotionSiteFor(ctx: Ctx, u: Unit, maxDist: number): Hex | null {
  const s = ctx.s;
  const posts = getStrategy(ctx).channelers;
  const held = new Set([...posts.entries()].filter(([id]) => id !== u.id).map(([, h]) => hexKey(h)));
  const mage = trackOf(u) === 'mage';
  const mounted = isMounted(u);
  const pathfinder = u.passives.includes('pathfinder');
  const seen = new Set<string>();
  let best: Hex | null = null;
  let bv = -Infinity;
  for (const b of ctx.own) {
    if (!(b.type === 'castle' || b.type === 'magetower') || !isFunctional(b)) continue;
    if (hexDistance(b.pos, u.pos) > maxDist + 1) continue;
    // Reachable at all (occupancy aside): the building's own distance field, cached per turn.
    if (!Number.isFinite(distField(ctx, b.pos, mounted, pathfinder)[tileIndex(u.pos, s.width)])) continue;
    for (const h of spiral(b.pos, 1)) {
      const k = hexKey(h);
      if (seen.has(k)) continue;
      seen.add(k);
      const d = hexDistance(h, u.pos);
      if (d > maxDist || !inBounds(h, s.width, s.height)) continue;
      if (!Number.isFinite(enterCost(s.tiles[tileIndex(h, s.width)].terrain, mounted, pathfinder))) continue;
      if (!isPromotionSite(s, ctx.f, h) || held.has(k) || isHeldSite(ctx, h, u)) continue;
      const occ = unitOn(s, h);
      if ((occ && occ.id !== u.id) || claimedByOther(ctx, `post:${k}`, u.id)) continue;
      const on = buildingOn(s, h);
      const tower = on?.owner === ctx.f && on.type === 'magetower';
      let v = -d;
      if (tower) v += mage ? 3 : -2;
      if (on?.owner === ctx.f && on.type === 'castle') v -= 3;
      else if (on && !tower) v -= 1;   // (keeps a worker's post free)
      if (v > bv) { bv = v; best = { ...h }; }
    }
  }
  return best;
}

/**
 * The skeleton that should walk to a promotion site this turn (one at a time), and its site; null when
 * none (promotionInSight fails, nobody is worth it, no site in reach). Chosen once per AI turn. A
 * mage-track skeleton is always worth it (up to 14 hexes away); a fighter only from FIGHTER_PROMO_FILL
 * of the pool (a quarter), or at any fill while the house has fewer revenants than revenantTarget
 * (wantsRevenants), up to 10 hexes away. Units marching with the host keep marching.
 */
export function promotionWalk(ctx: Ctx): PromotionWalk | null {
  if (ctx.t.promo !== undefined) return refreshWalk(ctx, ctx.t.promo);
  ctx.t.promo = null;
  if (!raisesDead(ctx.f) || !promotionInSight(ctx)) return null;
  const strat = getStrategy(ctx);
  let best: PromotionWalk | null = null;
  let bv = -Infinity;
  for (const u of ctx.military) {
    if (u.hp <= 0 || (strat.stance === 'attack' && strat.army.has(u.id))) continue;
    if (!promotionEligible(ctx, u)) continue;
    const pv = promotionValue(ctx, u)!;
    const site = promotionSiteFor(ctx, u, pv >= 100 ? 14 : 10);
    if (!site) continue;
    const d = hexDistance(site, u.pos);
    const v = pv - d + (d === 0 ? 50 : 0);
    if (v > bv) { bv = v; best = { unit: u.id, site }; }
  }
  if (best) claim(ctx, `post:${hexKey(best.site)}`, best.unit);
  ctx.t.promo = best;
  return best;
}

/**
 * The turn's walk, its site re-picked when another unit took it since it was chosen (a builder that
 * planned a construction there later in the turn, a raise next to the castle); dropped when the walker
 * finds no other site.
 */
function refreshWalk(ctx: Ctx, w: PromotionWalk | null): PromotionWalk | null {
  if (!w) return null;
  const u = ctx.s.units[String(w.unit)];
  if (!u?.bound) return w;
  const occ = unitOn(ctx.s, w.site);
  if (!(occ && occ.id !== u.id) && !isHeldSite(ctx, w.site, u)) return w;
  const old = `post:${hexKey(w.site)}`;
  if (ctx.t.claims.get(old) === u.id) ctx.t.claims.delete(old);
  const pv = promotionValue(ctx, u);
  const site = pv === null ? null : promotionSiteFor(ctx, u, pv >= 100 ? 14 : 10);
  ctx.t.promo = site ? { unit: u.id, site } : null;
  if (site) claim(ctx, `post:${hexKey(site)}`, u.id);
  return ctx.t.promo;
}

/**
 * Promote a bound skeleton standing on or next to an own castle or mage tower (DESIGN §2) when the
 * pool pays PROMOTE_COST (mana and gold) and still holds the war reserve, and the mana income carries
 * its upkeep. Mages first (they become the towers' channelers), then the best-geared fighter (when it
 * was walked there, or the pool is at least FIGHTER_PROMO_FILL full, or wantsRevenants).
 */
export function promotePhase(ctx: Ctx): Action | null {
  if (!raisesDead(ctx.f) || !promotionAffordable(ctx)) return null;
  const walk = promotionWalk(ctx);
  const cands: { u: Unit; v: number }[] = [];
  for (const u of ctx.units) {
    if (!u.bound || promoteError(ctx.s, u) !== null) continue;
    const v = promotionValue(ctx, u);
    if (v === null) continue;
    if (walk?.unit !== u.id && !promotionEligible(ctx, u)) continue;
    cands.push({ u, v });
  }
  cands.sort((a, b) => b.v - a.v || a.u.id - b.u.id);
  for (const { u } of cands) {
    const a = attempt(ctx, { type: 'promote', unit: u.id });
    if (a) return a;
  }
  return null;
}

/** The site `u` walks to (or waits on) to be promoted, when it is the chosen skeleton; else null. */
export function promotionSiteOf(ctx: Ctx, u: Unit): Hex | null {
  if (!u.bound) return null;
  const w = promotionWalk(ctx);
  return w && w.unit === u.id ? w.site : null;
}
