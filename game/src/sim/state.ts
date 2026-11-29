// Game state construction & basic queries. Pure; no three.js / DOM.
import type {
  Building, BuildingId, BuildingInstanceId, FactionId, FactionState, GameSettings, GameState, Hex, ItemId, LogEntry, MonsterKind, Resources, TechId, Tile, Unit,
  UnitId, XpCategory,
} from '../core/types';
import { hexDistance, inBounds, spiral, tileIndex } from '../core/hex';
import { mulberry32Next } from '../core/rng';
import { FACTIONS, MONSTERS, PLAYABLE_FACTIONS } from '../data/factions';
import { COMMONER_STATS, LEADER_STATS } from '../data/presets';
import { BUILDINGS } from '../data/buildings';
import { TERRAIN } from '../data/terrain';
import { LEVEL_OPTION_BY_ID, zeroXp } from '../data/skills';
import { generateMap } from './mapgen';
import { assignAppearance, createUnit, effectiveStats, HP_PER_LEVEL, houseBody, mainAttackKind, statsOf } from './units';
import { ITEMS } from '../data/items';
import { makeRevenant } from './elites';
import { manaCap } from './spells';
import { mendsWhileStill } from './orders';
import { summonLimit, summonSlotsUsed } from './summons';
import { hasAppearance } from '../data/appearance';
import { queueLevelOffer, settleLevelUps } from './progression';
import { spawnInitialMonsters } from './neutral';
import { computeAllVisibility } from './visibility';

export const LOG_CAP = 300;

/** Starting stock of House Valen (DESIGN §2); the other houses start from startingResources. */
export const STARTING_RESOURCES: Readonly<Resources> = {
  gold: 60, food: 30, wood: 40, stone: 25, iron: 12, crystal: 0, mana: 0, research: 0, honor: 0,
};

/**
 * A house's starting stock: Valen's, with its coin in place of gold (orcs start with 60 honor) and,
 * for a house that never eats, mana in place of food (the undead start with 30 mana).
 */
export function startingResources(f: FactionId): Resources {
  const def = FACTIONS[f];
  const r: Resources = { ...STARTING_RESOURCES };
  if (def?.coin === 'honor') { r.honor = r.gold; r.gold = 0; }
  if (def && !def.eats) { r.mana = r.food; r.food = 0; }
  return r;
}

const zeroResources = (): Resources => ({ gold: 0, food: 0, wood: 0, stone: 0, iron: 0, crystal: 0, mana: 0, research: 0, honor: 0 });

function newFactionState(id: FactionId, n: number, isHuman: boolean): FactionState {
  const isNeutral = id === 'neutral';
  return {
    id,
    isHuman,
    alive: true,
    resources: isNeutral ? zeroResources() : startingResources(id),
    income: zeroResources(),
    stockpile: {},
    // Each house knows its signature tech from turn 1 (DESIGN §2); not counted as researched.
    techs: isNeutral ? [] : [...(FACTIONS[id].startingTechs ?? [])],
    researching: null,
    researchProgress: 0,
    spellCooldowns: {},
    // The Wilds are not fog-limited: they "see" everything (never recomputed).
    explored: new Array(n).fill(isNeutral ? 1 : 0),
    visible: new Array(n).fill(isNeutral ? 1 : 0),
    farsight: [],
    leaderId: null,
    castleId: null,
    stats: { kills: 0, lost: 0, built: 0, researched: 0, spellsCast: 0 },
  };
}

/** Mix the user seed into a well-distributed non-zero RNG state for combat etc. */
function initialRngState(seed: number): number {
  let s = (seed ^ 0x5bd1e995) | 0;
  for (let i = 0; i < 4; i++) s = mulberry32Next(s).state ^ Math.imul(s, 0x27d4eb2d);
  return s | 0 || 0x1234567;
}

function placeBuilding(state: GameState, type: BuildingId, owner: FactionId, pos: Hex): Building {
  const id = newId(state);
  const b: Building = {
    id, type, owner, pos: { q: pos.q, r: pos.r }, level: 1, buildLeft: 0, upgrading: false,
    recruitedThisTurn: false, craftedThisTurn: 0, foundedRound: 0,
  };
  state.buildings[String(id)] = b;
  state.tiles[tileIndex(pos, state.width)].building = id;
  if (type === 'castle') state.factions[owner].castleId = id;
  return b;
}

/** Best free hex for a starting building inside the castle territory (radius 2). */
function pickStartSite(state: GameState, start: Hex, type: BuildingId, taken: Hex[]): Hex | null {
  const def = BUILDINGS[type];
  let best: Hex | null = null;
  let bestScore = -Infinity;
  for (const h of spiral(start, 2)) {
    if (hexDistance(h, start) === 0 || !inBounds(h, state.width, state.height)) continue;
    if (taken.some((t) => t.q === h.q && t.r === h.r)) continue;
    const tile = state.tiles[tileIndex(h, state.width)];
    if (tile.building !== null || !def.terrains.includes(tile.terrain)) continue;
    if (def.deposit && tile.deposit !== def.deposit) continue;
    let score = 0;
    const d = hexDistance(h, start);
    if (type === 'farm') {
      if (tile.deposit === 'fertile') score += 10;
      if (tile.terrain === 'grass') score += 1;
      score += d === 1 ? 1.5 : 0;
    } else {
      // House: keep fertile soil, forests and ore for later buildings.
      if (tile.terrain === 'grass' || tile.terrain === 'plains') score += 4;
      if (tile.deposit === null) score += 3;
      score += d === 1 ? 2 : 0;
    }
    // Deterministic per-map tie-break so equal sites don't always resolve in the same direction.
    score -= (tile.variant % 7) * 0.01;
    if (score > bestScore) { bestScore = score; best = h; }
  }
  return best;
}

/** Free hexes closest to `center` for spawning starting units: firm ground first, any passable hex as a fallback. */
function freeSpawnHexes(state: GameState, center: Hex, count: number): Hex[] {
  const out: Hex[] = [];
  const firm = (t: Tile['terrain']) => t !== 'shallows' && t !== 'swamp';
  for (const strict of [true, false]) {
    for (const h of spiral(center, 3)) {
      if (out.length >= count) return out;
      if (hexDistance(h, center) === 0 || !inBounds(h, state.width, state.height)) continue;
      const tile = state.tiles[tileIndex(h, state.width)];
      if (!Number.isFinite(TERRAIN[tile.terrain].moveCost)) continue;
      if (strict && !firm(tile.terrain)) continue;
      if (unitAt(state, h) || out.some((o) => o.q === h.q && o.r === h.r)) continue;
      out.push(h);
    }
  }
  return out;
}

/**
 * Build a fresh game: map (sim/mapgen), factions (human = settings.playerFaction, then
 * `aiCount` AI factions from PLAYABLE_FACTIONS, plus 'neutral'), each with castle + farm (not
 * the undead, who never eat) + house + leader (level 2, sword + tunic) + 2 commoners (one with tools) and starting
 * resources (DESIGN §2); neutral monsters around ruins; visibility computed for all.
 * Deterministic for a given settings.seed.
 */
export function createGame(settings: GameSettings): GameState {
  const player: FactionId = PLAYABLE_FACTIONS.includes(settings.playerFaction) ? settings.playerFaction : 'valen';
  const others = PLAYABLE_FACTIONS.filter((f) => f !== player);
  const aiCount = Math.max(1, Math.min(others.length, Math.floor(settings.aiCount || 1)));
  const turnOrder: FactionId[] = [player, ...others.slice(0, aiCount)];
  const cleanSettings: GameSettings = { ...settings, playerFaction: player, aiCount };

  const map = generateMap(cleanSettings, turnOrder.length);
  const n = map.width * map.height;

  const factions: Record<string, FactionState> = {};
  for (const f of turnOrder) factions[f] = newFactionState(f, n, f === player);
  factions.neutral = newFactionState('neutral', n, false);

  const state: GameState = {
    version: 1,
    rules: RULES_REVISION,
    settings: cleanSettings,
    width: map.width,
    height: map.height,
    tiles: map.tiles,
    units: {},
    buildings: {},
    factions,
    turnOrder,
    currentTurn: 0,
    round: 1,
    nextId: 1,
    rngState: initialRngState(settings.seed),
    log: [],
    winner: null,
    gameOver: false,
  };

  turnOrder.forEach((f, i) => {
    const start = map.starts[i];
    placeBuilding(state, 'castle', f, start);
    const taken: Hex[] = [];
    // The dead never eat: no starting farm for them (DESIGN §2).
    const farmHex = FACTIONS[f].eats ? pickStartSite(state, start, 'farm', taken) : null;
    if (farmHex) { placeBuilding(state, 'farm', f, farmHex); taken.push(farmHex); }
    const houseHex = pickStartSite(state, start, 'house', taken);
    if (houseHex) placeBuilding(state, 'house', f, houseHex);

    const leader = createUnit(state, { faction: f, pos: start, isLeader: true, level: 2, name: FACTIONS[f].leaderName });
    // Starting kit is issued, not crafted: equip directly (no stockpile round-trip).
    leader.equipment.main = 'sword';
    leader.equipment.body = 'tunic';
    leader.hp = effectiveStats(state, leader).maxHp;

    const extra = FACTIONS[f].startingUnits ?? [];
    const spots = freeSpawnHexes(state, start, 2 + extra.length);
    if (spots[0]) createUnit(state, { faction: f, pos: spots[0], preset: 'builder' });
    if (spots[1]) createUnit(state, { faction: f, pos: spots[1], preset: 'commoner' });
    extra.forEach((p, i) => { if (spots[2 + i]) createUnit(state, { faction: f, pos: spots[2 + i], preset: p }); });
  });

  spawnInitialMonsters(state, map.ruins);

  // Everyone starts fresh and ready to act; the controller runs turn.startTurn for the first faction.
  for (const u of Object.values(state.units)) {
    const st = effectiveStats(state, u);
    u.hp = Math.min(u.hp, st.maxHp);
    u.mp = st.mov;
    u.acted = false;
    u.moved = false;
    delete u.moveEnded;
  }

  computeAllVisibility(state);
  addLog(state, `The struggle for the region begins. ${FACTIONS[player].name} faces ${turnOrder.slice(1).map((f) => FACTIONS[f].name).join(' and ')}.`, 'info', null);
  return state;
}

export function getTile(state: GameState, h: Hex): Tile | undefined {
  if (!inBounds(h, state.width, state.height)) return undefined;
  return state.tiles[tileIndex(h, state.width)];
}

export function unitAt(state: GameState, h: Hex): Unit | undefined {
  for (const k in state.units) {
    const u = state.units[k];
    if (u.pos.q === h.q && u.pos.r === h.r && u.hp > 0) return u;
  }
  return undefined;
}

export function buildingAt(state: GameState, h: Hex): Building | undefined {
  const tile = getTile(state, h);
  if (!tile || tile.building === null) return undefined;
  return state.buildings[String(tile.building)];
}

export function getUnit(state: GameState, id: UnitId): Unit | undefined {
  return state.units[String(id)];
}

export function getBuilding(state: GameState, id: BuildingInstanceId): Building | undefined {
  return state.buildings[String(id)];
}

export function unitsOf(state: GameState, faction: FactionId): Unit[] {
  const out: Unit[] = [];
  for (const k in state.units) {
    const u = state.units[k];
    if (u.faction === faction && u.hp > 0) out.push(u);
  }
  return out;
}

export function buildingsOf(state: GameState, faction: FactionId): Building[] {
  const out: Building[] = [];
  for (const k in state.buildings) {
    const b = state.buildings[k];
    if (b.owner === faction) out.push(b);
  }
  return out;
}

/** True for a finished building (an upgrading building keeps working at its current level). */
export function isOperational(b: Building): boolean {
  return b.buildLeft <= 0 || b.upgrading;
}

export function faction(state: GameState, id: FactionId): FactionState {
  const fs = state.factions[id];
  if (!fs) throw new Error(`Unknown faction '${id}'`);
  return fs;
}

/** Faction whose turn it is. */
export function currentFaction(state: GameState): FactionId {
  return state.turnOrder[state.currentTurn] ?? state.turnOrder[0];
}

export function humanFaction(state: GameState): FactionId {
  for (const f of state.turnOrder) if (state.factions[f]?.isHuman) return f;
  return state.settings.playerFaction;
}

export function newId(state: GameState): number {
  return state.nextId++;
}

/** Append to state.log (capped at 300 entries) and return the entry. */
export function addLog(state: GameState, text: string, kind: LogEntry['kind'], faction?: FactionId | null): LogEntry {
  const entry: LogEntry = { round: state.round, faction: faction ?? null, text, kind };
  state.log.push(entry);
  if (state.log.length > LOG_CAP) state.log.splice(0, state.log.length - LOG_CAP);
  return entry;
}

/** True when the two factions are hostile (everyone is hostile to everyone, incl. neutral). */
export function isEnemy(a: FactionId, b: FactionId): boolean {
  return a !== b;
}

export function cloneState(state: GameState): GameState {
  if (typeof structuredClone === 'function') return structuredClone(state);
  return JSON.parse(JSON.stringify(state)) as GameState;
}

export function serialize(state: GameState): string {
  return JSON.stringify(state);
}

/**
 * Bring a unit's XP tallies to the current categories (DESIGN §4.7). Saves made before the split
 * of 'fight' and 'civil' still load: 'civil' becomes 'civic', 'fight' becomes 'ranged' for a unit
 * whose main weapon is ranged and 'melee' otherwise; missing categories are 0, unknown ones dropped.
 */
export function migrateUnitXp(u: Unit): void {
  const fightTo: XpCategory = u.equipment && mainAttackKind(u) === 'ranged' ? 'ranged' : 'melee';
  const fix = (tally: unknown): Record<XpCategory, number> => {
    const out = zeroXp();
    if (!tally || typeof tally !== 'object') return out;
    for (const [k, v] of Object.entries(tally as Record<string, unknown>)) {
      const cat = k === 'civil' ? 'civic' : k === 'fight' ? fightTo : k;
      if (cat in out && typeof v === 'number' && Number.isFinite(v)) out[cat as XpCategory] += v;
    }
    return out;
  };
  u.xpByCat = fix(u.xpByCat);
  u.levelXpByCat = fix(u.levelXpByCat);
  if (Array.isArray(u.levelUpXp)) u.levelUpXp = u.levelUpXp.map(fix);
}

/** Hit points and armor before the block stat came in (to bring old saves up to the current numbers). */
const OLD_BASE = {
  commoner: { maxHp: 22, armor: 0 }, leader: { maxHp: 34, armor: 10 },
  wolf: { maxHp: 20, armor: 0 }, spider: { maxHp: 28, armor: 10 }, golem: { maxHp: 48, armor: 30 }, elemental: { maxHp: 40, armor: 20 },
} as const satisfies Record<'commoner' | 'leader' | MonsterKind, { maxHp: number; armor: number }>;

/**
 * A unit from a save made before the block stat (DESIGN §4.1): give it the current base hit points,
 * armor and block of its kind (keeping its wounds: hp moves with max hp), the Thornwild's +5 HP
 * (was +4), and the reworked level picks (+Max HP is now +8, was +6; +Armor is now +1 block and
 * +5% armor, was +6%). Units already on the current numbers are left alone.
 */
export function migrateUnitBalance(u: Unit): void {
  if (!u.base || Number.isFinite(u.base.block)) return;
  const kind = u.monster ?? (u.isLeader ? 'leader' : 'commoner');
  const old = OLD_BASE[kind];
  const now = u.monster ? MONSTERS[u.monster]?.stats : u.isLeader ? LEADER_STATS : COMMONER_STATS;
  if (!old || !now) { u.base.block = 0; return; }
  let hp = now.maxHp - old.maxHp;
  if (!u.monster && u.faction === 'thorn') hp += 1;
  u.base.armor += now.armor - old.armor;
  u.base.block = now.block;
  for (const l of u.learned ?? []) {
    if (l.option === 'stat_hp') hp += 2;
    if (l.option === 'stat_armor') { u.base.armor -= 1; u.base.block += 1; }
  }
  u.base.maxHp += hp;
  u.hp = Math.max(1, u.hp + hp);
}

/**
 * Augment ranks live in `unit.ranks` (DESIGN §4.8); a save from the short-lived build that stored a
 * second rank of a passive as a repeated entry gets each repeat folded into its rank, and stray rank
 * entries (an augment the unit does not have, a rank below 2) are dropped.
 */
export function migrateAugmentRanks(u: Unit): void {
  const ranks: Record<string, number> = { ...(u.ranks ?? {}) };
  for (const list of [u.passives, u.actives] as string[][]) {
    if (!Array.isArray(list)) continue;
    const seen = new Map<string, number>();
    for (const id of list) seen.set(id, (seen.get(id) ?? 0) + 1);
    for (const [id, n] of seen) if (n > 1) ranks[id] = Math.max(ranks[id] ?? 1, n);
    list.length = 0;
    list.push(...seen.keys());
  }
  const owned = new Set<string>([...(u.passives ?? []), ...(u.actives ?? [])]);
  for (const k of Object.keys(ranks)) if (!owned.has(k) || !(ranks[k] >= 2)) delete ranks[k];
  if (Object.keys(ranks).length) u.ranks = ranks as Unit['ranks'];
  else delete u.ranks;
}

/**
 * Rules revision of a new game. 2: the perk tree (a save below it gets migratePerkTree once). 3: the
 * longer tech tree (migrateTechTree). 4: the raised dead (migrateRaisedDead: skeletons and revenants).
 */
export const RULES_REVISION = 4;

/** The Ashen Covenant's unit body before the raised dead (rules 4): every non-leader had it. */
const OLD_UNDEAD_STATS = { maxHp: 15, str: 2, dex: 2, int: 2, armor: 0, block: 0, mov: 5, vis: 4 } as const;
const STAT_KEYS = ['maxHp', 'str', 'dex', 'int', 'armor', 'block', 'mov', 'vis'] as const;

/**
 * Is old raised-dead unit `u` on the old undead body (OLD_UNDEAD_STATS), or already on the commoner's?
 * Saves from before the house economies gave Ashen recruits the commoner body and nothing later cut
 * it down, so the body is read from the base instead of assumed. Strength and Dexterity change only by
 * the +3 level picks, so each sits on its body's value modulo 3 (old 2, commoner 4); the max HP, less
 * the house mod, the level-up gains and the learned +Max HP picks, is the body's own. The majority of
 * the three signals decides; a tie keeps the old body (what every save since the house economies has).
 * `commonerBodied`: known from elsewhere (a save from before the block stat, older than both bodies' split).
 */
export function onOldUndeadBody(u: Unit, commonerBodied = false): boolean {
  if (commonerBodied) return false;
  const on = (v: number, body: number) => (((v - body) % 3) + 3) % 3 === 0;
  let oldVotes = 0;
  let newVotes = 0;
  for (const k of ['str', 'dex'] as const) {
    if (on(u.base[k], OLD_UNDEAD_STATS[k])) oldVotes++;
    if (on(u.base[k], COMMONER_STATS[k])) newVotes++;
  }
  const hpPicks = (u.learned ?? []).filter((l) => l.option === 'stat_hp').length;
  const hpPick = LEVEL_OPTION_BY_ID.stat_hp?.stat?.maxHp ?? 0;
  const body = u.base.maxHp - (FACTIONS[u.faction]?.statMods.maxHp ?? 0) - HP_PER_LEVEL * Math.max(0, u.level - 1) - hpPick * hpPicks;
  if (body === OLD_UNDEAD_STATS.maxHp) oldVotes++;
  if (body === COMMONER_STATS.maxHp) newVotes++;
  return oldVotes >= newVotes;
}

/**
 * The raised dead (rules 4, DESIGN §2): a unit of a house that raises its dead, from before skeletons
 * and revenants, becomes one of them. One that has learned anything (a level past 1, XP, an elite
 * rank, a learned option) is a revenant: a body on the old undead stats moves to the commoner's,
 * keeping its level-up gains, and its hp rises with its max HP; one already on the commoner body (a
 * save older than the house economies, onOldUndeadBody) keeps it as it is. Any other is a bound
 * skeleton: the skeleton body (no Intellect mod), its wound kept (hp moves with max HP), no XP, and no
 * standing order to rest unless it mends standing still (deserialize). Runs after migrateUnitBalance.
 */
export function migrateRaisedDead(u: Unit, commonerBodied = false): void {
  if (u.isLeader || u.monster || u.bound || !FACTIONS[u.faction]?.raisesDead) return;
  const elite = Object.values(u.elite ?? {}).some((v) => (v ?? 0) > 0);
  const learned = (u.learned?.length ?? 0) > 0;
  if (u.level >= 2 || (u.xp ?? 0) > 0 || elite || learned) {
    if (!onOldUndeadBody(u, commonerBodied)) return; // already the revenant body
    for (const k of STAT_KEYS) u.base[k] += COMMONER_STATS[k] - OLD_UNDEAD_STATS[k];
    u.hp = Math.max(1, u.hp + COMMONER_STATS.maxHp - OLD_UNDEAD_STATS.maxHp);
    return;
  }
  const before = statsOf(u).maxHp;
  u.bound = true;
  u.base = houseBody(u.faction, true);
  const after = statsOf(u).maxHp;
  u.hp = Math.max(1, Math.min(after, u.hp + after - before));
  u.level = 1;
  u.xp = 0;
  u.xpByCat = zeroXp();
  u.levelXpByCat = zeroXp();
  u.pendingLevelUps = 0;
  u.levelUpOptions = [];
  delete u.levelUpXp;
  delete u.xpFrac;
}

/** How much a unit's equipment is worth (its items' summed costs), to rank units by their gear. */
function gearValue(u: Unit): number {
  let v = 0;
  for (const it of Object.values(u.equipment ?? {}) as (ItemId | null)[]) {
    if (!it) continue;
    for (const n of Object.values(ITEMS[it]?.cost ?? {}) as (number | undefined)[]) v += n ?? 0;
  }
  return v;
}

/**
 * The raised dead, house-wide (rules 4): an old army can hold more fresh recruits than the new summon
 * limit, and the excess would fray and crumble from the first turn. While house `f` is over its limit,
 * its best-equipped bound unit (the oldest on a tie) is made a revenant instead, unpaid, so a loaded
 * save never starts over the limit.
 */
export function promoteMigratedExcess(state: GameState, f: FactionId): void {
  const bound = Object.values(state.units)
    .filter((u) => u.faction === f && u.bound && u.hp > 0)
    .sort((a, b) => gearValue(b) - gearValue(a) || a.id - b.id);
  for (const u of bound) {
    if (summonSlotsUsed(state, f) <= summonLimit(state, f)) break;
    makeRevenant(state, u);
  }
}

/** Coin a point of dark energy over the mana cap is worth when the rules 4 migration merges it into mana. */
export const DARK_OVERFLOW_COIN = 1;

/**
 * The longer tech tree (DESIGN §6): swords, axes and bows used to need no research, and the spells
 * and plate had no school or steel before them. A save keeps everything it could already make.
 */
export function migrateTechTree(techs: TechId[]): void {
  const add = (t: TechId) => { if (!techs.includes(t)) techs.push(t); };
  add('archery');
  add('ironworking');
  if (techs.includes('spell_fireball')) add('pyromancy');
  if (techs.includes('spell_heal')) add('rites');
  if (techs.includes('platesmithing') || techs.includes('tactics')) { add('mailsmithing'); add('steelworking'); }
}

/**
 * The perk tree (DESIGN §4.7): Fortify became a passive (a save's Fortify skill, its rank kept, and
 * its offers move over; the old timed buff is dropped) and every human is born Industrious, which a
 * unit recruited before the tree lacks.
 */
export function migratePerkTree(u: Unit): void {
  const actives = u.actives as string[];
  const i = Array.isArray(actives) ? actives.indexOf('fortify') : -1;
  if (i >= 0) {
    actives.splice(i, 1);
    if (!u.passives.includes('fortify')) u.passives.push('fortify');
  }
  if (u.cooldowns) delete (u.cooldowns as Record<string, number>).fortify;
  if (Array.isArray(u.buffs)) u.buffs = u.buffs.filter((b) => (b.id as string) !== 'fortify');
  const rename = (id: string): string => (id === 'active_fortify' ? 'passive_fortify' : id);
  for (const l of u.learned ?? []) l.option = rename(l.option);
  if (Array.isArray(u.levelUpOptions)) u.levelUpOptions = u.levelUpOptions.map((set) => [...new Set(set.map(rename))]);
  if (!u.monster && Array.isArray(u.passives)) {
    for (const p of FACTIONS[u.faction]?.innatePassives ?? []) if (p === 'industrious' && !u.passives.includes(p)) u.passives.push(p);
  }
}

/** Parse a saved game. Throws on malformed input; back-fills fields that older saves may lack. */
export function deserialize(json: string): GameState {
  const raw = JSON.parse(json) as Partial<GameState>;
  if (!raw || typeof raw !== 'object') throw new Error('Save data is not an object.');
  if (raw.version !== 1) throw new Error(`Unsupported save version: ${String(raw.version)}`);
  if (!Number.isInteger(raw.width) || !Number.isInteger(raw.height) || !Array.isArray(raw.tiles)) throw new Error('Save data has no map.');
  if (raw.tiles.length !== raw.width! * raw.height!) throw new Error('Save data map size mismatch.');
  if (!raw.units || !raw.buildings || !raw.factions || !Array.isArray(raw.turnOrder) || !raw.settings) throw new Error('Save data is incomplete.');
  const state = raw as GameState;
  const n = state.width * state.height;
  const mergedDark = new Map<FactionId, number>();
  for (const fs of Object.values(state.factions)) {
    if (!Array.isArray(fs.explored) || fs.explored.length !== n) fs.explored = new Array(n).fill(fs.id === 'neutral' ? 1 : 0);
    if (!Array.isArray(fs.visible) || fs.visible.length !== n) fs.visible = new Array(n).fill(fs.id === 'neutral' ? 1 : 0);
    fs.farsight ??= [];
    fs.spellCooldowns ??= {};
    fs.stockpile ??= {};
    fs.stats ??= { kills: 0, lost: 0, built: 0, researched: 0, spellsCast: 0 };
    // Honor came with the house economies (DESIGN §2): an older save's orcs keep their gold as honor,
    // and the stock starts at 0.
    if (fs.resources && !Number.isFinite(fs.resources.honor)) {
      fs.resources.honor = 0;
      if (FACTIONS[fs.id]?.coin === 'honor') { fs.resources.honor = fs.resources.gold ?? 0; fs.resources.gold = 0; }
    }
    // Dark energy merged into mana (rules 4): whatever a house had stored is now mana, up to the mana
    // cap (the rest is paid in coin below, once the buildings that set the cap are read).
    if (fs.resources) {
      const r = fs.resources as Resources & { dark?: number };
      if (Number.isFinite(r.dark) && r.dark! > 0) {
        r.mana = (Number.isFinite(r.mana) ? r.mana : 0) + r.dark!;
        mergedDark.set(fs.id, r.dark!);
      }
      delete r.dark;
    }
    if (fs.income) delete (fs.income as Resources & { dark?: number }).dark;
    // A tech that left the house's tree (the undead's Crop Rotation) becomes the one that took its place.
    if (Array.isArray(fs.techs) && fs.id === 'ashen' && fs.techs.includes('croprotation')) {
      fs.techs = fs.techs.filter((t) => t !== 'croprotation');
      if (!fs.techs.includes('soulharvest')) fs.techs.push('soulharvest');
      if (fs.researching === 'croprotation') fs.researching = 'soulharvest';
    }
    if (fs.income) fs.income.honor ??= 0;
  }
  // Units from a save made before the balance pass (no block stat): they also levelled on the old,
  // higher XP thresholds, so the levels their XP already pays for are granted once the state is whole.
  const prePerkTree = (state.rules ?? 1) < 2;
  const preRaisedDead = (state.rules ?? 1) < 4;
  if ((state.rules ?? 1) < 3) for (const fs of Object.values(state.factions)) if (fs.id !== 'neutral' && Array.isArray(fs.techs)) migrateTechTree(fs.techs);
  state.rules = RULES_REVISION;
  const preBalance: Unit[] = [];
  for (const u of Object.values(state.units)) {
    const noBlock = !!u.base && !Number.isFinite(u.base.block) && !u.monster;
    if (noBlock) preBalance.push(u);
    u.buffs ??= [];
    u.cooldowns ??= {};
    u.efficiency ??= {};
    u.levelUpOptions ??= [];
    migrateUnitXp(u);
    // Level history and standing orders came later: older saves have neither (no history, no order).
    if (!Array.isArray(u.learned)) u.learned = [];
    migrateUnitBalance(u);
    if (prePerkTree) migratePerkTree(u);
    migrateAugmentRanks(u);
    // (a unit with no block stat predates the old undead body: it is commoner-bodied)
    if (preRaisedDead) migrateRaisedDead(u, noBlock);
    // Gender and looks came later: an older human keeps the gender its name was drawn for.
    if (!u.monster && hasAppearance(u.race) && (!u.gender || (!u.isLeader && (!u.look || !Number.isInteger(u.look.face))))) {
      const female = FACTIONS[u.faction]?.femaleUnitNames?.includes(u.name.replace(/ [IVX]+$/, '')) ?? false;
      assignAppearance(state.settings?.seed ?? 1, u, u.isLeader ? undefined : female ? 'female' : 'male');
    }
    if (u.order !== undefined && (u.monster || (u.order !== 'heal' && u.order !== 'sentry'))) delete u.order;
  }
  if (preRaisedDead) {
    for (const fs of Object.values(state.factions)) if (FACTIONS[fs.id]?.raisesDead) promoteMigratedExcess(state, fs.id);
  }
  // Merged dark energy over the mana cap would be cut at the house's next production: it is paid in
  // the house's coin instead (DARK_OVERFLOW_COIN per point), so the merge loses nothing.
  for (const [f, dark] of mergedDark) {
    const r = state.factions[f]?.resources;
    if (!r) continue;
    const over = Math.min(dark, r.mana - manaCap(state, f));
    if (over <= 0) continue;
    r.mana -= over;
    const coin = FACTIONS[f]?.coin === 'honor' ? 'honor' : 'gold';
    r[coin] = (r[coin] ?? 0) + over * DARK_OVERFLOW_COIN;
  }
  // A rest order on a unit that no longer mends standing still (a migrated skeleton) would never end.
  for (const u of Object.values(state.units)) if (u.order === 'heal' && !mendsWhileStill(state, u)) delete u.order;
  state.log ??= [];
  state.winner ??= null;
  state.gameOver ??= false;
  if (!Number.isFinite(state.rngState)) state.rngState = initialRngState(state.settings.seed ?? 1);
  for (const u of preBalance.sort((a, b) => a.id - b.id)) {
    if (u.bound) continue; // bound units never learn
    // Offers already owed come first (startTurn would draw them the same way), then the new levels'.
    while (u.levelUpOptions.length < u.pendingLevelUps) queueLevelOffer(state, u);
    settleLevelUps(state, u, null);
  }
  return state;
}
