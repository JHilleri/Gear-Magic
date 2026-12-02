// Help: controls and a rules primer.
import { ITEMS } from '../../data/items';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { BUILDINGS, BUILDING_LIST } from '../../data/buildings';
import { PRESETS } from '../../data/presets';
import { LEADER_XP_MULT } from '../../data/skills';
import { TERRAIN } from '../../data/terrain';
import { BARE_WORKER_MULT, BUILDING_COST_STEP, STARVATION_DAMAGE, WORK_XP, WORKER_MULT } from '../../sim/economy';
import { FLANK_MULT } from '../../sim/combat';
import { ARENA_HONOR, FIGHT_HONOR, KILL_REWARD } from '../../sim/houses';
import { ELITE_UPKEEP, eliteCost } from '../../data/elites';
import { FACTIONS, MONSTERS, upkeepText } from '../../data/factions';
import { SKELETON_STATS } from '../../data/presets';
import { TECHS } from '../../data/research';
import { SPELLS } from '../../data/spells';
import { PROMOTE_COST } from '../../sim/elites';
import { MEND_BOUND_HP } from '../../sim/spells';
import { SOULBINDER_SLOTS, SUMMON_BASE, UNBINDING_DAMAGE } from '../../sim/summons';
import { POISON_DAMAGE, REGEN_HEAL, REST_HEAL } from '../../sim/turn';
import { HEAL_ORDER_ALERT } from '../../sim/orders';
import { armoryNames, XP_SOURCES } from '../sheet';
import { Kbd } from '../common';
import { useUi } from '../ctx';
import { isTouchInput } from '../../game/touch';
import { Icon } from '../icons';
import { cls, fmt, XP_CATS, XP_NAMES } from '../util';
import { Modal } from './Modal';

const CONTROLS: [string[], string][] = [
  [['LMB'], 'Select a unit or hex · move · attack · past the reach: head there'],
  [['Shift+LMB'], 'Attack with the other kind (melee or ranged / magic)'],
  [['RMB', 'Esc'], 'Cancel the current action / deselect'],
  [['W', 'A', 'S', 'D'], 'Pan the camera (also arrow keys, screen edges, or middle/right-drag)'],
  [['Wheel', 'PgUp', 'PgDn'], 'Zoom (also + / −)'],
  [['Q', 'E'], 'Rotate the camera'],
  [['Space', 'Enter'], 'End turn · fast-forward the enemy turn'],
  [['Tab', 'X'], 'Next unit awaiting orders (working, resting and watching units are skipped; a resting or watching one comes back once it can attack an enemy this turn) · skip this unit for the turn'],
  [['T'], 'Attack: pick a target for the selected unit'],
  [['1', '…', '6'], 'The selected unit\'s active skills'],
  [['Y', 'V'], 'Rest until healed · keep watch (sentry): the unit stays put until healed or an enemy shows up'],
  [['B', 'U'], 'Build menu (your leader, or a unit with Builder\'s Tools) · upgrade the building under it'],
  [['L'], 'Choose a waiting level-up reward'],
  [['C', 'I'], 'Unit sheet: stats and their sources, equipment, augments, experience'],
  [['R', 'M', 'F'], 'Research · Spellbook · Forge & stockpile'],
  [['G', 'N'], 'Toggle hex grid · mute sound'],
  [['Ctrl+S'], 'Save game (manual slot; autosaves are kept apart)'],
  [['H', 'F1'], 'This help · debug overlay'],
  [['Esc'], 'Close a window · game menu'],
];

/** The same on a touch screen: gestures on the map, buttons for the rest. */
const TOUCH_CONTROLS: [string, string][] = [
  ['Tap', 'Select a unit or a hex'],
  ['Tap, tap again', 'With a unit selected: the first tap on a hex or an enemy shows the path or the combat forecast, the second tap on the same spot moves or attacks. Spells and skills work the same way'],
  ['Hold on the map', 'Cancel the current action / deselect (or the × on the unit panel)'],
  ['Drag', 'Pan the camera · tap or drag on the minimap to jump'],
  ['Pinch', 'Zoom in and out'],
  ['Twist two fingers', 'Rotate the camera'],
  ['Hold a button', 'Show what it does without pressing it · tap a number, an icon or a greyed-out button to see its details'],
  ['Portrait', 'Tap the portrait on the unit panel for the full unit sheet; the arrow beside it unfolds equipment, attacks and skills'],
  ['Command bar', 'Attack, skills, orders (rest, sentry, skip), build, equip and level up for the selected unit; swipe it sideways when it is longer than the screen'],
  ['Top bar', 'Research, spellbook, forge & stockpile, this manual and the game menu (save, settings)'],
  ['End Turn', 'Ends your turn · during an enemy turn it fast-forwards'],
];

// Figures below come from the data tables (or name the sim constant they mirror) so the manual
// cannot drift from the rules.
const presetName = (p: string) => PRESETS[p as keyof typeof PRESETS]?.name ?? p;
const recruitLine = BUILDING_LIST.filter((b) => b.recruits?.length)
  .map((b) => `${b.id === 'castle' ? 'the castle (your leader must stand on it)' : `${b.name === 'House' ? 'a House' : `the ${b.name}`}`}: ${b.recruits!.map(presetName).join(', ')}`)
  .join('; ');
const moveLine = Object.values(TERRAIN)
  .map((t) => `${t.name} ${Number.isFinite(t.moveCost) ? `move ${t.moveCost}, defense ${t.defense}%` : 'impassable'}`)
  .join(' · ');
const healOf = (id: keyof typeof BUILDINGS) => BUILDINGS[id]?.heal ?? 0;
const ashen = FACTIONS.ashen;
const elementalSlots = MONSTERS.elemental.slots ?? 1;
const pctOf = (m: number | undefined) => Math.round(((m ?? 1) - 1) * 100);

const TOPICS: { id: string; title: string; icon: string; body: ComponentChildren[] }[] = [
  {
    id: 'goal', title: 'Goal', icon: 'buildings/castle.png', body: [
      'Every faction is led by a single Leader. If your leader falls, your house is lost. Slay every rival leader to win.',
      'Neutral beasts guard the ancient ruins; the first unit to explore a ruin claims its treasure. Unguarded ruins spawn new beasts every 8 rounds.',
    ],
  },
  {
    id: 'houses', title: 'The three houses', icon: 'emblems/valen.png', body: [
      <><b>House Valen</b> (humans) runs on gold and food: houses and the castle pay gold, farms feed the army (1 food a turn per unit). +1 Dexterity, +10% ranged damage.</>,
      <><b>The Thornwild Clans</b> (orcs) know no gold: <b>honor</b> pays for everything gold buys elsewhere. Every fight an orc takes part in brings honor (+{FIGHT_HONOR}), each kill +{KILL_REWARD.thorn?.honor} per level of the victim (half for a monster), the castle yields some, and a unit working an <b>Arena</b> (their Training Ground) earns {ARENA_HONOR * BARE_WORKER_MULT} a turn; an empty Arena yields nothing. Their houses yield nothing. Each unit eats 1 food and costs {FACTIONS.thorn.upkeep.honor} honor a turn. Every orc regenerates; +5 HP, +2 Strength, −1 Intellect, +10% melee.</>,
      <><b>The Ashen Covenant</b> (undead) never eats: no food, no farms, and everything runs on <b>mana</b> (the castle yields mana in place of food). They do not recruit, they <b>raise</b>: a <b>skeleton</b> costs {upkeepText(ashen.recruitCost)} (plus its items), pays no upkeep, but is frail ({SKELETON_STATS.maxHp} HP, {SKELETON_STATS.str} Strength, {SKELETON_STATS.dex} Dexterity), mindless (Intellect 0) and bound: it never gains experience and takes a summon slot. On or next to the castle or a mage tower, {upkeepText(PROMOTE_COST)} <b>promotes</b> a skeleton into a <b>Revenant</b>: the full body and Intellect, experience and levels, its gear kept, its slot freed, and {ashen.upkeep.mana} mana upkeep a turn. Kills pay {KILL_REWARD.ashen?.mana} mana per level of the victim (Soul Harvest, which stands where Crop Rotation does for the living, adds {pctOf(TECHS.soulharvest?.bonus?.killMult)}%). Revenants and the leader standing on the castle or a mage tower buy elite augments with mana ({eliteCost(1)}, {eliteCost(2)}, {eliteCost(3)}… a rank): Unholy Vigor (+10 HP), Grave Might (+4 Strength), Deadeye (+4 Dexterity), Dark Wisdom (+4 Intellect), each rank adding {ELITE_UPKEEP} mana upkeep. So the same mana raises, promotes, empowers and casts: choose. Immune to poison. +2 Intellect (not for skeletons), +5% armor, +10% magic.</>,
      'Attributes matter outside battle too: a worker yields 3% more raw materials (wood, stone, iron, crystal) and honor per point of Strength, and 3% more research, gold and mana per point of Intellect. A mindless worker (Intellect below 1, a skeleton) adds nothing to research, gold or mana: put skeletons in lumber camps, quarries and mines, not libraries or mage towers. Dexterity aims (+1% ranged hit chance per point) and dodges (enemy weapons hit 1% less per point).',
    ],
  },
  {
    id: 'units', title: 'Units & equipment', icon: 'items/sword.png', body: [
      'Everyone starts as a Commoner. Equipment defines what a unit can do: Builder\'s Tools build and upgrade buildings, weapons fight, bows and staves strike from 2 hexes, armor reduces damage, a mount adds movement and a charge on open ground.',
      `Craft items at a Forge into your stockpile, then equip them while standing on an armory: ${armoryNames()}. Equipping is free and does not end the turn.`,
      'The unit sheet (C or I, or click the portrait) shows everything about a unit: each attribute and where every point comes from, its attacks, equipment, augments and level history, and its experience.',
      'Every human recruit is its own person: a man or a woman, with a name, a hair cut and colour, eye colour and (for men) maybe a beard. That is fixed for life — a change of armour changes the outfit, never the person — so you can tell your veterans apart on the map and in their portrait. You can change all of it, and the name, from the unit sheet: Appearance.',
    ],
  },
  {
    id: 'recruit', title: 'Recruiting', icon: 'buildings/house.png', body: [
      'Select one of your recruiting sites and press Recruit (the Ashen Covenant: Raise) in the tile panel, or on the command bar of a unit standing on it.',
      `Who trains where — ${recruitLine}.`,
      'Each site recruits once per turn. A recruit costs a commoner (gold and food) plus the items of its preset, and a preset needs its items researched (and the school of its starting perk: a White Mage needs Rites of Light). Equipment comes in tiers: wooden clubs and shields from the first turn, iron with Ironworking, steel with Steelworking, the Enchanted Sword with Enchanting. Some technologies are studied in a building: Ironworking needs a Forge, Steelworking a level 2 Forge, the schools of magic a Mage Tower.',
      'The recruit appears on or next to the site and cannot move or capture until your next turn.',
      `Summon limit: every house may hold ${SUMMON_BASE} summon slots (the Ashen Covenant ${SUMMON_BASE + (ashen.summonSlots ?? 0)}), +${SOULBINDER_SLOTS} for each rank of Soulbinder its living units hold, and more from research (Grave Legion +${TECHS.gravelegion?.bonus?.summonSlots ?? 0}). A raised skeleton takes 1 slot, a ${MONSTERS.elemental.name} ${elementalSlots}. Nothing new is raised or summoned while it is full; promotion frees a slot. Over the limit (a Soulbinder fell), the newest skeletons lose ${UNBINDING_DAMAGE} HP each turn until they crumble or room is made. The Bound counter on the top bar shows it.`,
    ],
  },
  {
    id: 'move', title: 'Movement & healing', icon: 'items/horse.png', body: [
      `Terrain: ${moveLine}.`,
      'Mountains and deep water are impassable to everyone, and nothing can be built on them. Mounted units pay +1 in forest and swamp; the Pathfinder passive makes forest and hills cost 1. Entering a hex next to an enemy ends movement (zone of control) unless the unit is a Skirmisher.',
      `Healing at the start of your turn: +${REST_HEAL} HP for a unit that neither moved nor fought last turn; standing on your castle +${healOf('castle')}, a shrine +${healOf('shrine')}, a house +${healOf('house')}; Regeneration +${REGEN_HEAL}.`,
      `Summoned units (skeletons, elementals) do not heal by resting or on buildings: only spells, skills, Regeneration and Bone Mending (+${TECHS.bonemending?.bonus?.summonHeal ?? 0} HP a turn) mend them.`,
      `Poison deals ${POISON_DAMAGE} damage a turn (never fatal) until cured on a castle or shrine, or by Healing Light / Mend.`,
      `Standing orders keep a unit still without asking every turn: Rest until healed (Y) lasts until it is whole again or a hostile comes within ${HEAL_ORDER_ALERT} hexes; Sentry (V) lasts until a hostile comes into its sight. Being attacked ends either. Tab skips units under orders.`,
    ],
  },
  {
    id: 'combat', title: 'Combat', icon: 'skills/stat_str.png', body: [
      'Melee attacks an adjacent enemy; ranged and magic reach 2 hexes. The defender strikes back with an attack of the same kind if it has one in range. Strikes alternate; first strike lets a spear defender go first.',
      'A unit strikes back only once per turn, plus once more for each rank of Combat Reflexes: the first attacker takes the riposte, the next ones strike freely. The forecast says when a defender has already answered.',
      'Chance to hit = 100% minus the defender\'s terrain defense (forest 50%, hills 50%, swamp 20%), plus building and shield bonuses. Magic always hits 70% of the time.',
      'Protection has two parts. Block takes a flat amount off every strike that hits (plate 3, a shield 2), then Armor takes a share of what is left (plate 25%): many light blows break on heavy armor, heavy blows still bite. Magic ignores block. Spells and Firebolt pierce both and always deal their listed damage.',
      `Flanking: a melee strike at an enemy with one of your units on the hex directly opposite deals ${Math.round((FLANK_MULT - 1) * 100)}% more and ignores its block. Two cheap fighters on either side of a knight can bring it down; careless attackers can be flanked the same way.`,
      'Hover an enemy with a unit selected (on a touch screen: tap it once) to see the exact forecast before you commit. Entering a hex next to an enemy ends movement (zone of control).',
    ],
  },
  {
    id: 'growth', title: 'Experience', icon: 'skills/stat_hp.png', body: [
      'Units earn XP in seven kinds. Each level grants +4 max HP and a choice of three rewards (four once Mentorship is researched): an attribute, an efficiency multiplier, a passive or an active skill. There is no level cap: each level costs 10 XP more than the last.',
      'Perks form a tree. Base perks are always on the table and each opens a branch: Weapon Mastery the melee skills (Power Strike, Whirlwind, Berserker…), Keen Eye the archer\'s (Volley, Marksman), Fire Magic the Firebolt, White Magic Mend and the Healing Aura, Regeneration the Second Wind, Leadership Rally and Inspiring, Industrious the civil trades. An advanced perk is only offered to a unit that holds one of its base perks; the level-up card says what a base perk opens.',
      'Races lean without forbidding: every human is born Industrious, every orc with Regeneration. Trained specialists start at level 2 with their trade\'s base perk: swordsmen, spearmen and knights Weapon Mastery, archers Keen Eye, apprentices and battle mages Fire Magic, white mages White Magic; every leader starts with Leadership.',
      'Augments grow: a passive or active skill a unit already has can be offered again, and taking it is an upgrade, one rank stronger (Firebolt II hits for 24 instead of 18, Iron Skin II gives 2 block, Combat Reflexes II strikes back three times a turn). Only Masonry and Devotion, which unlock a building, are learned once.',
      ...XP_CATS.map((c) => <><i class={`xp-dot xp-${c}`} /><b>{XP_NAMES[c]}</b> — {XP_SOURCES[c]}</>),
      'The rewards offered favour the kinds of XP earned during that level: an archer is offered bow skills and rarely melee ones, a builder grows into a better builder, a duelist into a deadlier one. The unit sheet (C) lists which rewards each kind favours.',
      'A choice can wait: "Decide later" keeps it behind the Level up reminder by End Turn and the star on the unit\'s portrait, and the turn can still end.',
      `Leaders earn ${Math.round((LEADER_XP_MULT - 1) * 100)}% more XP.`,
      'Summoned units never learn: a bound skeleton and a summoned creature earn no XP, at work or in battle. A skeleton promoted into a Revenant starts learning at level 1.',
    ],
  },
  {
    id: 'economy', title: 'Economy', icon: 'buildings/farm.png', body: [
      'Each hex holds one building. A unit with Builder\'s Tools starts construction on its hex (inside or next to your territory), then adds build points at the end of every turn it stays there.',
      `Any of your units standing on a finished building that produces something works it: ×${fmt(BARE_WORKER_MULT)} output bare-handed, ×${fmt(ITEMS.stonetools.workMult ?? WORKER_MULT)} with Stone Tools (wood and stone, no iron), ×${fmt(WORKER_MULT)} with Iron Tools, ×1.25 per rank of Industrious (every human has rank 1), times its work efficiencies. A worker earns ${WORK_XP} XP each turn it does not act (civic, the castle included; research & magic at a library, watchtower, shrine or mage tower; leadership for the leader on its castle). A unit recruited this turn has not worked yet. A mindless worker (a bound skeleton, Intellect 0) adds nothing to gold, research or mana, which Intellect drives, and earns no XP.`,
      `Buildings that produce get dearer the more you have: each farm you own makes the next farm ${Math.round(BUILDING_COST_STEP * 100)}% more expensive (and so on for every kind). Working the ones you have is often the better deal.`,
      `Units eat 1 food per turn (leaders and summoned units are free; orcs also pay honor; the undead's Revenants pay mana instead, skeletons nothing). If food runs out, everyone starves for ${STARVATION_DAMAGE} HP a turn. Your leader on the castle boosts all production by 10%.`,
      'Ending a turn on an enemy building captures it; walls cannot be captured, and castles are razed instead.',
      'Moving your seat: building a new castle (any builder, or the leader) demolishes the old one — and its upgrades — the moment the new site is placed. Until the new castle is finished (6 build points) you cannot recruit at a castle, get its +10% or its defense, and its territory is gone.',
    ],
  },
  {
    id: 'magic', title: 'Research & magic', icon: 'buildings/magetower.png', body: [
      'Research points from your castle and libraries advance one project at a time. Progress belongs to its project: one you set aside keeps its points until you return to it, and the new one starts from its own. While a project is still to be chosen, the End Turn button asks for one.',
      'Mage Towers produce mana and channel global spells — heal, bless, fireball, summon and more — anywhere within their range. A spell reaches its base range from any of your towers, plus 1 per 3 Intellect of the unit standing on it.',
      'Mana comes from towers, shrines, wands, robes and skills, and is capped at 100 + 50 per Mage Tower. A worker\'s Intellect raises the mana a building yields. Each spell has a faction-wide cooldown.',
      `Summon Elemental takes ${elementalSlots} summon slots and needs that much room. The Ashen Covenant\'s necromancy: Necromancy teaches Soulbinder (+${SOULBINDER_SLOTS} summon slots a rank), Bone Mending heals their summoned units ${TECHS.bonemending?.bonus?.summonHeal ?? 0} HP a turn, ${SPELLS.mendbound?.name ?? 'Mend the Bound'} (${SPELLS.mendbound?.mana ?? 0} mana) heals every summoned unit of yours near the target ${MEND_BOUND_HP} HP, and Grave Legion, which needs Necromancy and Masonry (a combined tech of two fields), adds ${TECHS.gravelegion?.bonus?.summonSlots ?? 0} slots.`,
    ],
  },
];

export function HelpModal() {
  const { store } = useUi();
  const [topic, setTopic] = useState('goal');
  const t = TOPICS.find((x) => x.id === topic) ?? TOPICS[0];
  return (
    <Modal size="lg" title="Field Manual" icon={<Icon k="resources/research.png" size={40} />} onClose={() => store.closeModal()}>
      <div class="help-layout">
        <div class="help-topics">
          {TOPICS.map((x) => (
            <button type="button" key={x.id} class={cls('help-topic', x.id === topic && 'on')} onClick={() => setTopic(x.id)}>
              <Icon k={x.icon} size={28} /><span>{x.title}</span>
            </button>
          ))}
        </div>
        <div class="help-body">
          <h3>{t.title}</h3>
          {t.body.map((p, i) => <p key={i}>{p}</p>)}
        </div>
        <div class="help-controls">
          <h3>Controls</h3>
          <table class={cls(isTouchInput() && 'touch-controls')}>
            <tbody>
              {isTouchInput()
                ? TOUCH_CONTROLS.map(([how, what]) => (
                  <tr key={how}><td class="keys"><b>{how}</b></td><td>{what}</td></tr>
                ))
                : CONTROLS.map(([keys, what]) => (
                  <tr key={what}>
                    <td class="keys">{keys.map((k) => <Kbd key={k} k={k} />)}</td>
                    <td>{what}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      </div>
    </Modal>
  );
}
