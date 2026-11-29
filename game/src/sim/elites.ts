// Undead elite augments and promotion (DESIGN §2). A unit of a house that raises its dead may:
//  * be promoted, when it is a bound skeleton standing on or next to its own castle or a mage tower
//    (isPromotionSite): PROMOTE_COST (mana and gold) turns it into a revenant (the full commoner body
//    and every house mod, XP and levels, house upkeep), freeing its summon slot;
//  * buy ranks of Unholy Vigor, Grave Might, Deadeye or Dark Wisdom with mana, when it is not bound
//    (revenants, the leader) and stands ON its castle or a mage tower; each rank adds mana upkeep
//    (sim/houses unitUpkeep).
// Both are free (no movement or action), any time on the owner's turn.
import type { EliteId, FactionId, GameEvent, GameState, Hex, ResourceCost, Unit } from '../core/types';
import { neighbors } from '../core/hex';
import { ELITES, eliteCost } from '../data/elites';
import { rankedName } from '../data/ranks';
import { buildingOn, isFunctional, logFor, round2 } from './ruleutil';
import { canAfford, missing, pay } from './economy';
import { raisesDead } from './summons';
import { effectiveStats, houseBody } from './units';

/** Buildings where the dead are empowered and promoted. */
export const EMPOWER_SITES = ['castle', 'magetower'] as const;
/**
 * What promotes a bound skeleton into a revenant (DESIGN §2): mana, the pool spells and augments also
 * draw on, and gold, which the capped host of the dead would otherwise leave idle.
 */
export const PROMOTE_COST: ResourceCost = { mana: 25, gold: 20 };
/** The mana part of PROMOTE_COST (the AI's mana reserves). */
export const PROMOTE_MANA = PROMOTE_COST.mana ?? 0;

/** True when house `f` raises elites (with mana): the house that raises its dead. */
export function raisesElites(f: Unit['faction']): boolean {
  return raisesDead(f);
}

/** The rank `u` holds of elite `e` (0: none). */
export function eliteRank(u: Pick<Unit, 'elite'>, e: EliteId): number {
  return Math.max(0, Math.floor(u.elite?.[e] ?? 0));
}

/** Mana the next rank of elite `e` costs `u`. */
export function nextEliteCost(u: Pick<Unit, 'elite'>, e: EliteId): number {
  return eliteCost(eliteRank(u, e) + 1);
}

/** True when `h` holds a functional castle or mage tower of house `f`. */
function isEmpowerSite(state: GameState, f: FactionId, h: Hex): boolean {
  const b = buildingOn(state, h);
  return isFunctional(b) && b.owner === f && (EMPOWER_SITES as readonly string[]).includes(b.type);
}

/**
 * Where a bound skeleton of house `f` can be promoted (DESIGN §2): on or next to (hex distance <= 1)
 * one of its own functional castles or mage towers. Elite augments still need the site itself.
 */
export function isPromotionSite(state: GameState, f: FactionId, h: Hex): boolean {
  if (isEmpowerSite(state, f, h)) return true;
  return neighbors(h).some((n) => isEmpowerSite(state, f, n));
}

/** Null when `u` stands on its own functional castle or mage tower (the empower site), else why not. */
function siteError(state: GameState, u: Unit, what: string): string | null {
  return isEmpowerSite(state, u.faction, u.pos) ? null : `Stand on your castle or a mage tower to be ${what}`;
}

/** Why `u` cannot be empowered at all where it stands (any elite), or null. */
export function empowerSiteError(state: GameState, u: Unit): string | null {
  if (!raisesElites(u.faction)) return 'Only the Ashen Covenant raises elites';
  if (u.monster || u.summonTurns !== undefined) return 'Creatures cannot be empowered';
  if (u.bound) return 'Skeletons must be promoted first';
  return siteError(state, u, 'empowered');
}

/** Null if `u` can buy the next rank of elite `e` now, else why not. */
export function canEmpower(state: GameState, u: Unit, e: EliteId): string | null {
  if (!ELITES[e]) return 'Unknown elite augment';
  const site = empowerSiteError(state, u);
  if (site) return site;
  const fs = state.factions[u.faction];
  const cost = nextEliteCost(u, e);
  const have = fs?.resources.mana ?? 0;
  if (have + 1e-9 < cost) return `Not enough mana (need ${Math.ceil(cost - have)} more)`;
  return null;
}

/** Pay the mana and add one rank of elite `e` to `u` (Unholy Vigor's hit points come at once). */
export function empower(state: GameState, u: Unit, e: EliteId): GameEvent[] {
  const def = ELITES[e];
  const fs = state.factions[u.faction];
  const cost = nextEliteCost(u, e);
  fs.resources.mana = round2(fs.resources.mana - cost);
  const rank = eliteRank(u, e) + 1;
  (u.elite ??= {})[e] = rank;
  if (def.stat === 'maxHp') u.hp += def.per;
  return [
    { type: 'unitEmpowered', unit: u.id, elite: e, rank },
    ...logFor(state, [u.faction], `${u.name} is empowered: ${rankedName(def.name, rank)}.`, 'magic', u.faction),
  ];
}

/** Null if `u` can be promoted into a revenant now, else why not (DESIGN §2). */
export function promoteError(state: GameState, u: Unit): string | null {
  if (!raisesDead(u.faction)) return 'Only a house that raises its dead promotes';
  if (u.monster || u.summonTurns !== undefined) return 'Creatures cannot be promoted';
  if (!u.bound) return `${u.name} is no skeleton`;
  if (!isPromotionSite(state, u.faction, u.pos)) return 'Stand on or next to your castle or a mage tower to be promoted';
  const fs = state.factions[u.faction];
  if (!fs || !canAfford(fs.resources, PROMOTE_COST)) return fs ? missing(fs.resources, PROMOTE_COST) : 'Unknown house';
  return null;
}

export function canPromote(state: GameState, u: Unit): boolean {
  return promoteError(state, u) === null;
}

/**
 * The body change of a promotion, unpaid and silent (promote; the save migration's excess skeletons):
 * bound `u` becomes a level-1 revenant on the commoner body plus every house mod, its wound kept.
 */
export function makeRevenant(state: GameState, u: Unit): void {
  const before = effectiveStats(state, u).maxHp;
  delete u.bound;
  u.base = houseBody(u.faction, false);
  const after = effectiveStats(state, u).maxHp;
  u.hp = Math.max(1, Math.min(after, u.hp + after - before));
  u.level = 1;
  u.xp = 0;
}

/**
 * Pay PROMOTE_COST and make bound `u` a revenant: no longer bound (its slot frees, it pays the house
 * upkeep, it gains XP), its body rebased to the commoner's plus every house mod (a skeleton never
 * levels, so its base was the pristine skeleton body), its wound kept (hp rises by the max HP gained).
 * Level 1, no XP; equipment, passives and elites stay.
 */
export function promote(state: GameState, u: Unit): GameEvent[] {
  const fs = state.factions[u.faction];
  pay(fs.resources, PROMOTE_COST);
  makeRevenant(state, u);
  return [
    { type: 'unitPromoted', unit: u.id },
    ...logFor(state, [u.faction], `${u.name} is raised a Revenant.`, 'magic', u.faction),
  ];
}
