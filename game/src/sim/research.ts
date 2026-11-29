// Research & unlock queries. See DESIGN §6.
import type { ActiveId, BuildingId, FactionId, GameEvent, GameState, ItemId, PresetId, TechId, Unit } from '../core/types';
import { TECHS, TECH_LIST, techFor } from '../data/research';
import { ITEMS } from '../data/items';
import { BUILDINGS } from '../data/buildings';
import { FACTIONS } from '../data/factions';
import { PRESETS } from '../data/presets';
import { LEVEL_OPTION_BY_ID } from '../data/skills';
import { buildingName as houseBuildingName } from './houses';
import { addLog } from './state';

export function hasTech(state: GameState, faction: FactionId, tech: TechId): boolean {
  const fs = state.factions[faction];
  return !!fs && fs.techs.includes(tech);
}

/** The buildings `tech` needs that `faction` does not own finished at the level asked (empty: none missing). */
export function missingTechNeeds(state: GameState, faction: FactionId, tech: TechId): { building: BuildingId; level?: number }[] {
  const needs = TECHS[tech]?.needs;
  if (!needs?.length) return [];
  const own = Object.values(state.buildings).filter((b) => b.owner === faction && b.buildLeft === 0);
  return needs.filter((n) => !own.some((b) => b.type === n.building && b.level >= (n.level ?? 1)));
}

/** "a level 2 Forge" */
export function techNeedText(n: { building: BuildingId; level?: number }, faction?: FactionId | null): string {
  const name = faction ? houseBuildingName(n.building, faction) : BUILDINGS[n.building].name;
  return (n.level ?? 1) > 1 ? `a level ${n.level} ${name}` : `${/^[aeiou]/i.test(name) ? 'an' : 'a'} ${name}`;
}

/** Techs not yet researched whose prerequisites (techs and buildings) are met. */
export function availableTechs(state: GameState, faction: FactionId): TechId[] {
  const fs = state.factions[faction];
  if (!fs) return [];
  return TECH_LIST
    .filter((t) => techFor(faction, t.id) && !fs.techs.includes(t.id) && t.requires.every((req) => fs.techs.includes(req)) && missingTechNeeds(state, faction, t.id).length === 0)
    .map((t) => t.id);
}

/** True while `faction` has no project although something can still be researched (the turn should not end on that). */
export function needsResearchChoice(state: GameState, faction: FactionId): boolean {
  const fs = state.factions[faction];
  return !!fs && fs.alive && !fs.researching && availableTechs(state, faction).length > 0;
}

export function canResearch(state: GameState, faction: FactionId, tech: TechId): string | null {
  const fs = state.factions[faction];
  if (!fs || faction === 'neutral') return 'This faction cannot research.';
  if (!fs.alive) return 'This faction has been eliminated.';
  const def = TECHS[tech];
  if (!def) return 'Unknown technology.';
  if (!techFor(faction, tech)) return `${def.name} is not for your house.`;
  if (fs.techs.includes(tech)) return `${def.name} is already researched.`;
  const missing = def.requires.filter((req) => !fs.techs.includes(req));
  if (missing.length > 0) return `Requires ${missing.map((m) => TECHS[m].name).join(' and ')}.`;
  const needs = missingTechNeeds(state, faction, tech);
  if (needs.length > 0) return `Needs ${needs.map((n) => techNeedText(n, faction)).join(' and ')}.`;
  return null;
}

/** Points already put into `tech`: the running total of the current project, or what was shelved. */
export function techProgress(state: GameState, faction: FactionId, tech: TechId): number {
  const fs = state.factions[faction];
  if (!fs) return 0;
  return fs.researching === tech ? fs.researchProgress : fs.researchShelved?.[tech] ?? 0;
}

/**
 * Switch the current project. Progress belongs to its project: the one set aside keeps its
 * points (shelved until it is resumed) and the new one starts from its own. Only surplus earned
 * with no project at all (the overflow of a finished one) goes into the next choice.
 */
export function setResearch(state: GameState, faction: FactionId, tech: TechId): GameEvent[] {
  if (canResearch(state, faction, tech) !== null) return [];
  const fs = state.factions[faction];
  if (fs.researching === tech) return [];
  const shelved = (fs.researchShelved ??= {});
  let carried = fs.researchProgress; // surplus, when nothing was being researched
  if (fs.researching) {
    if (fs.researchProgress > 0) shelved[fs.researching] = fs.researchProgress;
    carried = 0;
  }
  fs.researchProgress = Math.round((carried + (shelved[tech] ?? 0)) * 1000) / 1000;
  delete shelved[tech];
  fs.researching = tech;
  // AI research choices are private; only the human's choice goes to the shared log.
  if (!fs.isHuman) return [];
  const entry = addLog(state, `Began researching ${TECHS[tech].name}.`, 'research', faction);
  return [{ type: 'log', entry }];
}

/**
 * Add points; complete (possibly chaining leftover into nothing — project becomes null) and
 * emit researchCompleted. Points earned with no project (and the overflow of a finished one) are
 * banked in researchProgress and go into the next project chosen.
 */
export function progressResearch(state: GameState, faction: FactionId, points: number): GameEvent[] {
  const fs = state.factions[faction];
  if (!fs || !fs.alive) return [];
  if (Number.isFinite(points) && points > 0) fs.researchProgress += points;
  // Avoid floating drift from fractional multipliers (e.g. 3 × 1.25 × 1.1).
  fs.researchProgress = Math.round(fs.researchProgress * 1000) / 1000;
  const tech = fs.researching;
  if (!tech) return [];
  if (fs.techs.includes(tech)) { fs.researching = null; return []; }
  const def = TECHS[tech];
  if (fs.researchProgress < def.cost) return [];
  fs.researchProgress = Math.round((fs.researchProgress - def.cost) * 1000) / 1000;
  fs.techs.push(tech);
  if (fs.researchShelved) delete fs.researchShelved[tech];
  fs.researching = null;
  fs.stats.researched++;
  const events: GameEvent[] = [{ type: 'researchCompleted', faction, tech }];
  // Like the choice of project, a rival's discoveries stay private (no anonymous chronicle
  // line that reads as the player's own progress and leaks the AI's tech path).
  if (fs.isHuman) events.push({ type: 'log', entry: addLog(state, `${def.name} discovered.`, 'research', faction) });
  return events;
}

export function itemUnlocked(state: GameState, faction: FactionId, item: ItemId): boolean {
  const def = ITEMS[item];
  if (!def) return false;
  return def.unlock === null || hasTech(state, faction, def.unlock);
}

/** Tech-unlocked, or (for skill buildings) `unit` knows the skill. Without a unit: any living unit of the faction knows it. */
export function buildingUnlocked(state: GameState, faction: FactionId, building: BuildingId, unit?: Unit): boolean {
  const def = BUILDINGS[building];
  if (!def) return false;
  if (def.unlock !== null && !hasTech(state, faction, def.unlock)) return false;
  if (def.unlockSkill) {
    const skill: ActiveId = def.unlockSkill;
    if (unit) return unit.actives.includes(skill);
    return Object.values(state.units).some((u) => u.faction === faction && u.hp > 0 && u.actives.includes(skill));
  }
  return true;
}

export function presetUnlocked(state: GameState, faction: FactionId, preset: PresetId): boolean {
  const def = PRESETS[preset];
  if (!def) return false;
  return presetTechs(preset, !!FACTIONS[faction]?.raisesDead).every((t) => hasTech(state, faction, t));
}

/**
 * Every tech a preset needs: its items' and its starting perks' (once each, items first).
 * `itemsOnly`: the items' alone, for a house that raises its dead (DESIGN §2): its recruits are bound
 * skeletons that get the preset's items and never its perks, so the perks' techs do not gate them.
 */
export function presetTechs(preset: PresetId, itemsOnly = false): TechId[] {
  const def = PRESETS[preset];
  const out: TechId[] = [];
  const add = (t: TechId | null | undefined) => { if (t && !out.includes(t)) out.push(t); };
  for (const it of def.items) add(ITEMS[it].unlock);
  if (!itemsOnly) for (const p of def.perks ?? []) add(LEVEL_OPTION_BY_ID[p]?.tech);
  return out;
}

/** Product of tech bonus multipliers for a resource (croprotation, guilds, scholarship). */
export function resourceMult(state: GameState, faction: FactionId, resource: string): number {
  const fs = state.factions[faction];
  if (!fs) return 1;
  let m = 1;
  for (const t of fs.techs) {
    const b = TECHS[t]?.bonus;
    if (b && b.resource === resource && b.mult) m *= b.mult;
  }
  if (resource === 'research') m *= FACTIONS[faction]?.researchMult ?? 1;
  return m;
}

/** Multiplier on every kill reward house `faction` earns (Soul Harvest: ×1.5), the product of its techs' killMult. */
export function killRewardMult(state: GameState, faction: FactionId): number {
  let m = 1;
  for (const t of state.factions[faction]?.techs ?? []) m *= TECHS[t]?.bonus?.killMult ?? 1;
  return m;
}

/** HP the summoned units of house `faction` mend at their turn start (Bone Mending: 5), summed over its techs. */
export function summonHealOf(state: GameState, faction: FactionId): number {
  let n = 0;
  for (const t of state.factions[faction]?.techs ?? []) n += TECHS[t]?.bonus?.summonHeal ?? 0;
  return n;
}

/** Options a level-up offers a unit of `faction`: 3, plus the house's research (Mentorship: 4). The wilds get 3. */
export function levelOptionCount(state: GameState, faction: FactionId): number {
  let n = 3;
  for (const t of state.factions[faction]?.techs ?? []) n += TECHS[t]?.bonus?.levelOptions ?? 0;
  return n;
}

/** Tactics: 1.1, else 1. */
export function techDamageMult(state: GameState, faction: FactionId): number {
  const fs = state.factions[faction];
  if (!fs) return 1;
  let m = 1;
  for (const t of fs.techs) {
    const b = TECHS[t]?.bonus;
    if (b && b.damageMult) m *= b.damageMult;
  }
  return m;
}

/** Research points still needed for the current project (0 when none). */
export function researchRemaining(state: GameState, faction: FactionId): number {
  const fs = state.factions[faction];
  if (!fs || !fs.researching) return 0;
  return Math.max(0, TECHS[fs.researching].cost - fs.researchProgress);
}

export type { ActiveId };
