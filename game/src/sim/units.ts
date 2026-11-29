// Unit creation, stats, equipment. See DESIGN §4.
import type {
  Appearance, AttackDef, AttackKind, BodyVariant, Buff, Building, EliteId, EquipSlot, FactionId, GameEvent, GameState, Gender, Hex, ItemId, MonsterKind, PresetId, RaceId,
  ResourceCost, SkillOptionDef, StatBreakdown, StatContribution, Unit, UnitStats,
} from '../core/types';
import { FACTIONS, MONSTERS } from '../data/factions';
import { ITEMS, FISTS_ATTACK } from '../data/items';
import { BUILDINGS } from '../data/buildings';
import { PRESETS, COMMONER_STATS, LEADER_PERKS, LEADER_STATS } from '../data/presets';
import { TECHS } from '../data/research';
import { ACTIVES, LEVEL_OPTION_BY_ID, PASSIVES, zeroXp } from '../data/skills';
import { augmentRank, extraMov, fortifyArmor, ironskinBlock, isUpgradable, maxRank, rankedName, type AugmentId } from '../data/ranks';
import { ELITES } from '../data/elites';
import { SPELLS } from '../data/spells';
import { tileIndex } from '../core/hex';
import { Rng, rand } from '../core/rng';
import { NAME_MAX, appearanceError, cleanShape, hasAppearance, rollAppearance, rollGender } from '../data/appearance';
import { buildingAt, isOperational, newId } from './state';
import { raisesDead } from './summons';
import { itemUnlocked } from './research';

export interface CreateUnitOpts {
  faction: FactionId;
  pos: Hex;
  race?: RaceId;          // default: faction race
  isLeader?: boolean;
  preset?: PresetId;      // equips the preset's items (no cost paid here)
  monster?: MonsterKind;
  /** Humans: force the gender instead of rolling it. */
  gender?: Gender;
  name?: string;
  level?: number;
  /**
   * Bound (a raised skeleton, DESIGN §2). Default: true for a non-leader, non-monster unit of a house
   * that raises its dead; false makes a full-bodied unit there (a revenant, migrations, tests).
   */
  bound?: boolean;
}

export const ARMOR_MAX = 70;
/** Multiplier applied by each efficiency pick. */
export const EFFICIENCY_STEP = 1.25;

/**
 * Give `unit` what level option `def` teaches: stat points, an efficiency step, a new passive or
 * active, or one more rank of one it has (DESIGN §4.8). Building unlocks are learned once.
 */
export function learnOption(unit: Unit, def: SkillOptionDef): void {
  switch (def.kind) {
    case 'stat':
      for (const [k, v] of Object.entries(def.stat ?? {}) as [keyof UnitStats, number][]) {
        unit.base[k] += v;
        if (k === 'maxHp') unit.hp += v; // new vigour comes with the hit points
      }
      break;
    case 'efficiency':
      if (def.efficiency) {
        const cur = unit.efficiency[def.efficiency] ?? 1;
        unit.efficiency[def.efficiency] = Math.round(cur * EFFICIENCY_STEP * 10000) / 10000;
      }
      break;
    case 'passive':
    case 'active': {
      const id = (def.kind === 'passive' ? def.passive : def.active) as AugmentId | undefined;
      if (!id) break;
      const rank = augmentRank(unit, id);
      if (rank === 0) {
        if (def.kind === 'passive') unit.passives.push(def.passive!);
        else unit.actives.push(def.active!);
      } else if (isUpgradable(id) && rank < maxRank(id)) {
        (unit.ranks ??= {})[id] = rank + 1;
      }
      break;
    }
  }
}
/** Extra max HP per level above a unit's starting level (DESIGN §4.7). */
export const HP_PER_LEVEL = 4;
const STAT_KEYS: (keyof UnitStats)[] = ['maxHp', 'str', 'dex', 'int', 'armor', 'block', 'mov', 'vis'];
const ROMAN = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];

/**
 * Uniform [0,1) draws for one unit's looks, from the game seed and the unit id alone: the game's
 * own RNG is not advanced, so who a recruit is never changes what the dice do next.
 */
export function appearanceRng(seed: number, id: number): () => number {
  const rng = new Rng((Math.imul(seed | 0, 0x9e3779b1) ^ Math.imul(id | 0, 0x85ebca6b) ^ 0x5bd1e995) | 0);
  rng.next();
  return () => rng.next();
}

/**
 * Give a unit of a gendered race (humans) its gender and looks when it has none: a leader takes
 * its house's `leaderGender` and no looks (its own model); `gender` forces the roll's outcome.
 * Also the migration of saves from before units had a gender (state.ts), which passes the gender
 * the unit's name already implies.
 */
export function assignAppearance(seed: number, u: Unit, gender?: Gender): void {
  if (u.monster || !hasAppearance(u.race)) return;
  const next = appearanceRng(seed, u.id);
  const rolled = rollGender(next());
  if (u.isLeader) { u.gender ??= gender ?? FACTIONS[u.faction]?.leaderGender ?? rolled; return; }
  u.gender ??= gender ?? rolled;
  const look = rollAppearance(u.gender, next);
  u.look ??= look;
  // (faces came after the first looks: an older unit keeps its looks and gets the face it would have rolled)
  if (!Number.isInteger(u.look.face)) u.look.face = look.face;
}

/** What a 'customize' action may change: any of the unit's name, gender and looks. */
export interface Customization { name?: string; gender?: Gender; look?: Appearance }

/**
 * Null if `u` can be given this identity, else a reason. Only units that have looks (humans, not
 * the leader, DESIGN §4.9); the looks must suit the gender the unit ends up with; a name is 1 to
 * NAME_MAX characters and no other living unit of the house bears it.
 */
export function canCustomize(state: GameState, u: Unit, c: Customization): string | null {
  if (u.monster || !hasAppearance(u.race)) return 'Only humans can change their looks';
  if (u.isLeader) return `${u.name} keeps their own looks`;
  if (c.gender !== undefined && c.gender !== 'male' && c.gender !== 'female') return 'Unknown gender';
  const gender = c.gender ?? u.gender;
  if (!gender) return 'This unit has no looks to change';
  const look = c.look ?? u.look;
  if (!look) return 'This unit has no looks to change';
  const err = appearanceError(gender, look);
  if (err) return err;
  if (c.name !== undefined) {
    const name = typeof c.name === 'string' ? c.name.trim() : '';
    if (!name) return 'A unit needs a name';
    if (name.length > NAME_MAX) return `A name has at most ${NAME_MAX} characters`;
    for (const k in state.units) {
      const o = state.units[k];
      if (o.id !== u.id && o.faction === u.faction && o.name.toLowerCase() === name.toLowerCase()) return `${o.name} already bears that name`;
    }
  }
  return null;
}

/** Apply a customisation (validated by canCustomize). Changes no stat and draws no dice. */
export function customize(u: Unit, c: Customization): GameEvent[] {
  if (c.gender) u.gender = c.gender;
  if (c.look) u.look = {
    hair: c.look.hair, hairColor: c.look.hairColor, eyes: c.look.eyes, beard: c.look.beard, face: c.look.face,
    ...(c.look.skin === undefined ? {} : { skin: c.look.skin }),
    ...(cleanShape(c.look.shape) ? { shape: cleanShape(c.look.shape) } : {}),
  };
  if (c.name !== undefined) u.name = c.name.trim();
  return [];
}

/**
 * A name from the faction pool (the female one for a female unit, when the house has one) not
 * worn by any living unit of that faction ("Edric II" once the pool runs dry).
 */
function pickUnitName(state: GameState, faction: FactionId, female = false): string {
  const def = FACTIONS[faction];
  const pool = (female && def?.femaleUnitNames?.length ? def.femaleUnitNames : def?.unitNames) ?? [];
  if (pool.length === 0) return 'Wanderer';
  const used = new Set<string>();
  for (const k in state.units) {
    const u = state.units[k];
    if (u.faction === faction) used.add(u.name);
  }
  const free = pool.filter((n) => !used.has(n));
  if (free.length > 0) return free[Math.floor(rand(state) * free.length)];
  for (const suffix of ROMAN) {
    const candidates = pool.map((n) => `${n} ${suffix}`).filter((n) => !used.has(n));
    if (candidates.length > 0) return candidates[Math.floor(rand(state) * candidates.length)];
  }
  return `${pool[Math.floor(rand(state) * pool.length)]} ${state.nextId}`;
}

/**
 * The level-1 body of a house unit with its house's stat mods: a bound unit gets the house's raised
 * body (`unitBase`, the skeleton) and every mod but Intellect (it is mindless, DESIGN §2); anyone else
 * the commoner's body and every mod (a revenant). Leaders use LEADER_STATS instead (createUnit).
 */
export function houseBody(faction: FactionId, bound: boolean): UnitStats {
  const fdef = FACTIONS[faction];
  const base: UnitStats = { ...(bound ? fdef?.unitBase ?? COMMONER_STATS : COMMONER_STATS) };
  const mods = fdef?.statMods ?? {};
  for (const k of STAT_KEYS) if (!(bound && k === 'int')) base[k] += mods[k] ?? 0;
  return base;
}

/** Create a unit (base stats = commoner/leader/monster/skeleton + race mods), add it to state.units. */
export function createUnit(state: GameState, opts: CreateUnitOpts): Unit {
  const isLeader = !!opts.isLeader && !opts.monster;
  const mdef = opts.monster ? MONSTERS[opts.monster] : undefined;
  const race: RaceId = opts.race ?? (mdef ? 'monster' : FACTIONS[opts.faction].race);
  // A house that raises its dead raises bound skeletons (DESIGN §2), unless told otherwise.
  const bound = !mdef && !isLeader && (opts.bound ?? raisesDead(opts.faction));

  // The house's own unit body; leaders are leaders everywhere.
  let base: UnitStats;
  if (mdef) base = { ...mdef.stats };
  else if (isLeader) {
    base = { ...LEADER_STATS };
    const mods = FACTIONS[opts.faction]?.statMods ?? {};
    for (const k of STAT_KEYS) base[k] += mods[k] ?? 0;
  } else base = houseBody(opts.faction, bound);
  const startLevel = mdef ? mdef.level : 1;
  // Trained specialists (and every leader) start at level 2 with their trade's base perk (DESIGN §4.7).
  // Bound units never learn: no preset perks, always level 1.
  const perks = mdef || bound ? [] : isLeader ? LEADER_PERKS : (opts.preset ? PRESETS[opts.preset].perks ?? [] : []);
  const level = bound ? 1 : Math.max(0, Math.floor(opts.level ?? (mdef ? mdef.level : isLeader || perks.length ? 2 : 1)));
  base.maxHp += HP_PER_LEVEL * Math.max(0, level - Math.max(1, startLevel));

  const id = newId(state);
  const unit: Unit = {
    id,
    faction: opts.faction,
    name: opts.name ?? (mdef ? mdef.name : isLeader ? FACTIONS[opts.faction].leaderName : ''),
    race,
    isLeader,
    pos: { q: opts.pos.q, r: opts.pos.r },
    hp: base.maxHp,
    base,
    level,
    xp: 0,
    xpByCat: zeroXp(),
    levelXpByCat: zeroXp(),
    pendingLevelUps: 0,
    levelUpOptions: [],
    equipment: { main: null, off: null, body: null, trinket: null, mount: null },
    efficiency: {},
    // Creatures keep their own passives; a house's units are born with its innate ones (orcs: Regeneration).
    passives: mdef?.passives ? [...mdef.passives] : [...(FACTIONS[opts.faction]?.innatePassives ?? [])],
    actives: [],
    cooldowns: {},
    buffs: [],
    poisoned: false,
    mp: 0,
    acted: false,
    moved: false,
    restedLastTurn: false,
    kills: 0,
    learned: [],
  };
  if (opts.monster) {
    unit.monster = opts.monster;
    if (opts.monster === 'elemental') unit.summonTurns = 8;
    if (opts.faction === 'neutral') unit.home = { q: opts.pos.q, r: opts.pos.r };
  }
  if (bound) unit.bound = true;
  if (opts.preset && !mdef) {
    for (const it of PRESETS[opts.preset].items) unit.equipment[ITEMS[it].slot] = it;
  }
  for (const pid of perks) {
    const def = LEVEL_OPTION_BY_ID[pid];
    if (!def) continue;
    learnOption(unit, def);
    unit.learned!.push({ level: Math.max(2, level), option: pid });
  }
  // Who the recruit is comes first (gender, looks), then a name from the matching pool.
  assignAppearance(state.settings?.seed ?? 1, unit, opts.gender);
  if (opts.name === undefined && !mdef && !isLeader) unit.name = pickUnitName(state, opts.faction, unit.gender === 'female');
  const st = effectiveStats(state, unit);
  unit.hp = st.maxHp;
  unit.mp = st.mov;
  state.units[String(id)] = unit;
  if (isLeader && state.factions[opts.faction]) state.factions[opts.faction].leaderId = id;
  return unit;
}

const STAT_NAMES: Record<keyof UnitStats, string> = {
  maxHp: 'Max HP', str: 'Strength', dex: 'Dexterity', int: 'Intellect', armor: 'Armor', block: 'Block', mov: 'Movement', vis: 'Vision',
};
const BUFF_NAMES: Record<Buff['id'], string> = {
  bless: SPELLS.bless.name, haste: SPELLS.haste.name,
  powerstrike: ACTIVES.powerstrike.name, farsight: SPELLS.farsight.name,
};

/** Receives each modifier summed on top of unit.base (statBreakdown); effectiveStats passes none. */
type StatSink = (stat: keyof UnitStats, c: StatContribution) => void;

/** Clamp one stat into [lo, hi], reporting the cut as an 'other' contribution. */
function clampStat(s: UnitStats, k: keyof UnitStats, lo: number, hi: number, sink: StatSink | undefined): void {
  const v = Math.max(lo, Math.min(hi, s[k]));
  if (v === s[k]) return;
  sink?.(k, { source: v > s[k] ? `Minimum ${STAT_NAMES[k]} (${lo})` : `${STAT_NAMES[k]} cap (${hi})`, kind: 'other', value: v - s[k] });
  s[k] = v;
}

/**
 * The one place the modifiers on top of unit.base are summed, so effectiveStats and statBreakdown
 * can never disagree: equipment (not for monsters), Iron Skin, armor buffs, then the clamps.
 */
function sumStats(unit: Unit, sink?: StatSink): UnitStats {
  const s: UnitStats = { ...unit.base };
  if (!Number.isFinite(s.block)) s.block = 0; // a unit from before the block stat (deserialize back-fills it too)
  if (!unit.monster) {
    for (const slot of Object.keys(unit.equipment) as EquipSlot[]) {
      const it = unit.equipment[slot];
      const def = it ? ITEMS[it] : undefined;
      const stats = def?.stats;
      if (!stats) continue;
      for (const k of STAT_KEYS) {
        const v = stats[k] ?? 0;
        s[k] += v;
        if (v && sink) sink(k, { source: def.name, kind: def.mount ? 'mount' : 'item', value: v, item: it! });
      }
    }
  }
  // Passives that add to a stat, by rank (DESIGN §4.8): Iron Skin block; Skirmisher and Pathfinder
  // movement from their second rank on.
  const ironskin = augmentRank(unit, 'ironskin');
  if (ironskin > 0) {
    const v = ironskinBlock(ironskin);
    s.block += v;
    sink?.('block', { source: rankedName(PASSIVES.ironskin.name, ironskin), kind: 'passive', value: v, passive: 'ironskin' });
  }
  // Fortify: armor while the unit holds its ground (it has not moved this turn).
  const fortify = augmentRank(unit, 'fortify');
  if (fortify > 0 && !unit.moved) {
    const v = fortifyArmor(fortify);
    s.armor += v;
    sink?.('armor', { source: `${rankedName(PASSIVES.fortify.name, fortify)} (holding ground)`, kind: 'passive', value: v, passive: 'fortify' });
  }
  for (const p of ['skirmisher', 'pathfinder'] as const) {
    const r = augmentRank(unit, p);
    const v = r > 0 ? extraMov(r) : 0;
    if (!v) continue;
    s.mov += v;
    sink?.('mov', { source: rankedName(PASSIVES[p].name, r), kind: 'passive', value: v, passive: p });
  }
  // Undead elite augments, bought with mana (DESIGN §2).
  for (const [id, rank] of Object.entries(unit.elite ?? {}) as [EliteId, number][]) {
    const def = ELITES[id];
    if (!def || !rank) continue;
    const v = def.per * rank;
    s[def.stat] += v;
    sink?.(def.stat, { source: rankedName(def.name, rank), kind: 'passive', value: v });
  }
  for (const b of unit.buffs) {
    if (b.turns <= 0) continue;
    if (b.armor) {
      s.armor += b.armor;
      sink?.('armor', { source: BUFF_NAMES[b.id] ?? b.id, kind: 'buff', value: b.armor, buff: b.id });
    }
  }
  clampStat(s, 'armor', 0, ARMOR_MAX, sink);
  clampStat(s, 'block', 0, Infinity, sink);
  clampStat(s, 'mov', 1, Infinity, sink);
  // A bound skeleton is mindless (DESIGN §2): no wand, robe or ring gives it a mind to work or cast with.
  if (unit.bound && s.int > 0) {
    sink?.('int', { source: 'Mindless (bound)', kind: 'other', value: -s.int });
    s.int = 0;
  }
  clampStat(s, 'maxHp', 1, Infinity, sink);
  clampStat(s, 'vis', 1, Infinity, sink);
  clampStat(s, 'str', 0, Infinity, sink);
  clampStat(s, 'dex', 0, Infinity, sink);
  clampStat(s, 'int', 0, Infinity, sink);
  return s;
}

/** Stats of a unit without a game state at hand (the same sum as effectiveStats). */
export function statsOf(unit: Unit): UnitStats {
  return sumStats(unit);
}

/** Base + equipment + passives (ironskin) + buffs. armor clamped to [0, ARMOR_MAX = 70] (DESIGN §4.1), block ≥ 0, mov ≥ 1. */
export function effectiveStats(state: GameState, unit: Unit): UnitStats {
  return sumStats(unit);
}

/**
 * Every stat of `unit` explained for the unit sheet (DESIGN §4.1): `base` plus the signed
 * `contributions` is exactly the effectiveStats total. unit.base already holds the house's race
 * mods, the level-up hit points and stat picks, so those are split back out of it ('faction', and
 * 'other' for levels: the picks need the level history, so older units keep them in base); the rest
 * comes from the same sum effectiveStats uses (items, mount, Iron Skin, buffs, caps).
 */
export function statBreakdown(state: GameState, unit: Unit): StatBreakdown {
  const out = {} as StatBreakdown;
  for (const k of STAT_KEYS) out[k] = { base: unit.base[k], contributions: [], total: 0 };
  const fromBase = (k: keyof UnitStats, c: StatContribution): void => {
    if (!c.value) return;
    out[k].base -= c.value;
    out[k].contributions.push(c);
  };
  if (!unit.monster) {
    // (a bound unit skips the house's Intellect: houseBody)
    const fdef = FACTIONS[unit.faction];
    for (const k of STAT_KEYS) {
      if (unit.bound && k === 'int') continue;
      fromBase(k, { source: fdef?.name ?? unit.faction, kind: 'faction', value: fdef?.statMods[k] ?? 0 });
    }
  }
  // createUnit adds HP_PER_LEVEL per level above the starting one, and each level-up as many again.
  const startLevel = Math.max(1, unit.monster ? MONSTERS[unit.monster]?.level ?? 1 : 1);
  const levels = Math.max(0, unit.level - startLevel);
  fromBase('maxHp', { source: `Level-ups (${levels} × +${HP_PER_LEVEL})`, kind: 'other', value: HP_PER_LEVEL * levels });
  for (const l of unit.learned ?? []) {
    const opt = LEVEL_OPTION_BY_ID[l.option];
    if (opt?.kind !== 'stat') continue;
    for (const k of STAT_KEYS) fromBase(k, { source: `Level ${l.level}: ${opt.name}`, kind: 'other', value: opt.stat?.[k] ?? 0, option: opt.id });
  }
  const total = sumStats(unit, (k, c) => out[k].contributions.push(c));
  for (const k of STAT_KEYS) out[k].total = total[k];
  return out;
}

/** The unit's attacks: melee first (weapon, bow/staff fallback, monster attack or fists), then ranged/magic if any. */
export function getAttackDefs(unit: Unit): AttackDef[] {
  if (unit.monster) {
    const a = MONSTERS[unit.monster].attack;
    return [{ ...a }];
  }
  const main = unit.equipment.main ? ITEMS[unit.equipment.main] : undefined;
  if (!main?.attack) return [{ ...FISTS_ATTACK }];
  if (main.attack.kind === 'melee') return [{ ...main.attack }];
  return [{ ...(main.meleeFallback ?? FISTS_ATTACK) }, { ...main.attack }];
}

/**
 * Kind of the unit's main weapon attack: the main-hand item's attack (bow → ranged, staff and
 * wand → magic), else melee (fists, hammer, sword…; a monster's own attack). Decides which kind
 * of combat XP drills and parries teach, and which level options suit the unit (DESIGN §4.7).
 */
export function mainAttackKind(unit: Unit): AttackKind {
  if (unit.monster) return MONSTERS[unit.monster]?.attack.kind ?? 'melee';
  const m = unit.equipment.main;
  return (m && ITEMS[m]?.attack?.kind) || 'melee';
}

export function isMounted(unit: Unit): boolean {
  const m = unit.equipment.mount;
  return !unit.monster && !!m && !!ITEMS[m]?.mount;
}

export function canBuildWith(unit: Unit): boolean {
  const m = unit.equipment.main;
  return !unit.monster && !!m && !!ITEMS[m]?.canBuild;
}

/** Visual body: leader → 'leader'; else from body item (`ItemDef.body`), default 'commoner'. */
export function bodyVariant(unit: Unit): BodyVariant {
  if (unit.isLeader) return 'leader';
  const b = unit.equipment.body;
  return (b && ITEMS[b]?.body) || 'commoner';
}

/** Efficiency multiplier (default 1). */
export function eff(unit: Unit, id: keyof Unit['efficiency']): number {
  return unit.efficiency[id] ?? 1;
}

/** Own, operational building with an armory under the unit, or a reason why not. */
function armoryUnder(state: GameState, unit: Unit): Building | string {
  const b = buildingAt(state, unit.pos);
  const where = 'Must stand on your own castle, house, forge, training ground or mage tower.';
  if (!b || b.owner !== unit.faction || !BUILDINGS[b.type].armory) return where;
  if (!isOperational(b)) return `The ${BUILDINGS[b.type].name} is still under construction.`;
  return b;
}

/** Null when allowed, else a human-readable reason. Requires: own armory building under the unit, item in stockpile (research gates forging, not wielding); bow/staff blocks shield. */
export function canEquip(state: GameState, unit: Unit, item: ItemId): string | null {
  const def = ITEMS[item];
  if (!def) return 'Unknown item.';
  if (unit.monster) return 'Monsters cannot use equipment.';
  if (unit.hp <= 0) return 'This unit has fallen.';
  const fs = state.factions[unit.faction];
  if (!fs) return 'Unknown faction.';
  if ((fs.stockpile[item] ?? 0) < 1) return `No ${def.name} in the stockpile. Craft one at a Forge.`;
  if (unit.equipment[def.slot] === item) return `${def.name} is already equipped.`;
  const main = unit.equipment.main ? ITEMS[unit.equipment.main] : undefined;
  if (def.slot === 'off' && main?.twoHanded) return `Cannot use a ${def.name} with a two-handed ${main.name}.`;
  const armory = armoryUnder(state, unit);
  if (typeof armory === 'string') return armory;
  return null;
}

function addToStockpile(state: GameState, faction: FactionId, item: ItemId, n: number): void {
  const sp = state.factions[faction].stockpile;
  const v = (sp[item] ?? 0) + n;
  if (v > 0) sp[item] = v;
  else delete sp[item];
}

/**
 * Keep hp and remaining mp consistent after an equipment change. Max HP losses clamp hp;
 * gains do not heal. A movement gain only applies to a unit that has not moved yet this
 * turn, so swapping mounts back and forth can never mint extra movement.
 */
function settleAfterEquipChange(state: GameState, unit: Unit, before: UnitStats): void {
  const after = effectiveStats(state, unit);
  unit.hp = Math.max(1, Math.min(unit.hp, after.maxHp));
  const dMov = after.mov - before.mov;
  if (dMov < 0) unit.mp = Math.max(0, unit.mp + dMov);
  else if (dMov > 0 && !unit.moved && !unit.acted) unit.mp += dMov;
}

/** Moves the previous item in that slot (and a shield displaced by a 2H weapon) back to the stockpile. */
export function equip(state: GameState, unit: Unit, item: ItemId): GameEvent[] {
  if (canEquip(state, unit, item) !== null) return [];
  const def = ITEMS[item];
  const before = effectiveStats(state, unit);
  const events: GameEvent[] = [];
  addToStockpile(state, unit.faction, item, -1);
  const prev = unit.equipment[def.slot];
  if (prev) addToStockpile(state, unit.faction, prev, 1);
  if (def.twoHanded && unit.equipment.off) {
    addToStockpile(state, unit.faction, unit.equipment.off, 1);
    unit.equipment.off = null;
    events.push({ type: 'unitEquipped', unit: unit.id, item: null, slot: 'off' });
  }
  unit.equipment[def.slot] = item;
  events.push({ type: 'unitEquipped', unit: unit.id, item, slot: def.slot });
  settleAfterEquipChange(state, unit, before);
  return events;
}

export function canUnequip(state: GameState, unit: Unit, slot: EquipSlot): string | null {
  if (unit.monster) return 'Monsters have no equipment.';
  if (!(slot in unit.equipment)) return 'Unknown equipment slot.';
  if (!unit.equipment[slot]) return 'Nothing is equipped in that slot.';
  if (!state.factions[unit.faction]) return 'Unknown faction.';
  const armory = armoryUnder(state, unit);
  if (typeof armory === 'string') return armory;
  return null;
}

export function unequip(state: GameState, unit: Unit, slot: EquipSlot): GameEvent[] {
  if (canUnequip(state, unit, slot) !== null) return [];
  const before = effectiveStats(state, unit);
  const item = unit.equipment[slot]!;
  addToStockpile(state, unit.faction, item, 1);
  unit.equipment[slot] = null;
  settleAfterEquipChange(state, unit, before);
  return [{ type: 'unitEquipped', unit: unit.id, item: null, slot }];
}

const RESOURCE_VALUE: Record<string, number> = { gold: 1, food: 0.7, wood: 0.8, stone: 0.8, iron: 1.5, crystal: 2, mana: 1, research: 1 };

export function costValue(cost: ResourceCost): number {
  let v = 0;
  for (const [k, n] of Object.entries(cost)) v += (n ?? 0) * (RESOURCE_VALUE[k] ?? 1);
  return v;
}

/** Rough strategic value of a unit (AI targeting / UI): level, equipment cost, leader bonus. */
export function unitValue(unit: Unit): number {
  let v = 12 + unit.level * 8;
  if (unit.monster) v += MONSTERS[unit.monster].level * 6;
  for (const slot of Object.keys(unit.equipment) as EquipSlot[]) {
    const it = unit.equipment[slot];
    if (it) v += costValue(ITEMS[it].cost) * 0.6;
  }
  v += (unit.passives.length + unit.actives.length) * 3;
  if (unit.isLeader) v += 80;
  return Math.round(v * 10) / 10;
}
