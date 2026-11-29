// Summoned units and the house summon limit (DESIGN §2; the elemental's slots §7). The single source
// of truth for "is this unit summoned", how many slots it takes and how many a house may hold. Generic:
// any house can raise bound units (the Ashen skeletons) or call timed summons (the Stone Elemental).
// Pure reads of the state; no mutation.
import type { FactionId, GameState, Unit } from '../core/types';
import { FACTIONS, MONSTERS } from '../data/factions';
import { TECHS } from '../data/research';
import { augmentRank } from '../data/ranks';

/** Summon slots every house holds (DESIGN §2). */
export const SUMMON_BASE = 3;
/** Slots each rank of the Soulbinder passive adds to its house's limit, while its holder lives. */
export const SOULBINDER_SLOTS = 2;
/** Highest rank of Soulbinder (data/ranks maxRank). */
export const SOULBINDER_MAX_RANK = 3;
/** HP an over-limit bound unit loses at its house's turn start (sim/turn unbindExcess). */
export const UNBINDING_DAMAGE = 5;
/** Slots a bound unit takes. */
export const BOUND_SLOTS = 1;

/** Does house `f` raise its dead: are its recruits bound skeletons (DESIGN §2)? */
export function raisesDead(f: FactionId): boolean {
  return !!FACTIONS[f]?.raisesDead;
}

/** A summoned unit: bound (a skeleton) or a timed summon (it expires). */
export function isSummoned(u: Unit): boolean {
  return !!u.bound || u.summonTurns !== undefined;
}

/** Slots `u` takes in its house's summon limit: bound 1, a timed summon its kind's (elemental 3), else 0. */
export function summonSlotsOf(u: Unit): number {
  if (u.bound) return BOUND_SLOTS;
  if (u.summonTurns !== undefined && u.faction !== 'neutral') return (u.monster ? MONSTERS[u.monster]?.slots : undefined) ?? 1;
  return 0;
}

/** Slots in use by the living units of house `f`. */
export function summonSlotsUsed(state: GameState, f: FactionId): number {
  let n = 0;
  for (const k in state.units) {
    const u = state.units[k];
    if (u.faction === f && u.hp > 0) n += summonSlotsOf(u);
  }
  return n;
}

/** Where a house's summon limit comes from (the UI tooltip): base, house, perks (Soulbinder) and techs. */
export interface SummonLimitBreakdown { base: number; house: number; perks: number; techs: number; total: number }

/** The limit of house `f`, split by source. */
export function summonLimitBreakdown(state: GameState, f: FactionId): SummonLimitBreakdown {
  const house = FACTIONS[f]?.summonSlots ?? 0;
  let ranks = 0;
  for (const k in state.units) {
    const u = state.units[k];
    if (u.faction === f && u.hp > 0) ranks += Math.min(SOULBINDER_MAX_RANK, augmentRank(u, 'soulbinder'));
  }
  const perks = SOULBINDER_SLOTS * ranks;
  let techs = 0;
  for (const t of state.factions[f]?.techs ?? []) techs += TECHS[t]?.bonus?.summonSlots ?? 0;
  return { base: SUMMON_BASE, house, perks, techs, total: SUMMON_BASE + house + perks + techs };
}

/** How many summon slots house `f` may fill: base + house + Soulbinder ranks + techs (Grave Legion). */
export function summonLimit(state: GameState, f: FactionId): number {
  return summonLimitBreakdown(state, f).total;
}

/** Null if house `f` has room for a summon taking `slots`, else the player-facing reason. */
export function summonRoomError(state: GameState, f: FactionId, slots: number): string | null {
  const used = summonSlotsUsed(state, f);
  const limit = summonLimit(state, f);
  if (used + slots <= limit) return null;
  return used >= limit
    ? `The summon limit is full (${used}/${limit} bound)`
    : `Not enough summon slots (${used}/${limit} bound, this needs ${slots})`;
}
