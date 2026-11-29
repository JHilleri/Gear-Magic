// Recruit modal: preset cards for the chosen recruit site. A house that raises its dead (the Ashen
// Covenant, DESIGN §2) raises bound skeletons instead: mana, the summon limit, no upkeep, no perks.
import type { PresetId, UnitStats } from '../../core/types';
import { aOrAn } from '../../core/text';
import { BUILDINGS } from '../../data/buildings';
import { upkeepText, FACTIONS } from '../../data/factions';
import { ITEMS } from '../../data/items';
import { PRESETS } from '../../data/presets';
import { LEVEL_OPTION_BY_ID, unlockedBy } from '../../data/skills';
import { recruitOptions } from '../../sim/actions';
import { presetCost } from '../../sim/economy';
import { buildingName } from '../../sim/houses';
import { techDamageMult } from '../../sim/research';
import { EFFICIENCY_STEP, houseBody, HP_PER_LEVEL } from '../../sim/units';
import { BOUND_SLOTS, raisesDead, summonLimit, summonSlotsUsed } from '../../sim/summons';
import { fireMagicMult } from '../../data/ranks';
import { Cost, TipCard } from '../common';
import { act, useUi } from '../ctx';
import { Icon, Portrait } from '../icons';
import { tip } from '../tooltip';
import { boundDescription, buildingById, cls, isMyTurn, presetPortraitKeys, safe, viewerOf } from '../util';
import { itemSummary } from './Forge';
import { Modal } from './Modal';

export function RecruitModal() {
  const { store } = useUi();
  const s = store.state!;
  const f = viewerOf(s);
  const fs = s.factions[f];
  const fd = FACTIONS[f];
  const site = buildingById(s, store.ui.recruitSite);
  const def = site ? BUILDINGS[site.type] : null;
  const my = isMyTurn(s, store.ui);

  if (!site || !def?.recruits) {
    return (
      <Modal size="sm" title="Recruit" onClose={() => store.closeModal()}>
        <div class="empty-note">Select one of your castles, houses, training grounds or mage towers to recruit units.</div>
      </Modal>
    );
  }
  const opts = safe(() => recruitOptions(s, site.id), def.recruits.map((p) => ({ preset: p, error: null as string | null })));
  const recruit = async (p: PresetId) => {
    const r = await act(store, { type: 'recruit', site: site.id, preset: p });
    if (r.ok && store.ui.modal === 'recruit') store.closeModal();
  };
  const upkeep = upkeepText(fd.upkeep);
  const siteName = safe(() => buildingName(site.type, site.owner), def.name);
  // Raised skeletons: the house's own body without its Intellect, never a perk or a level (sim/units houseBody).
  const bound = safe(() => raisesDead(f), false);
  const body = safe(() => houseBody(f, bound), null);
  const used = bound ? safe(() => summonSlotsUsed(s, f), 0) : 0;
  const limit = bound ? safe(() => summonLimit(s, f), 0) : 0;
  const once = site.recruitedThisTurn
    ? <span class="t-bad">Already {bound ? 'raised' : 'recruited'} here this turn</span>
    : `One ${bound ? 'raising' : 'recruit'} per site per turn`;

  return (
    <Modal size="lg" title={bound ? `Raise the dead at ${siteName}` : `Recruit at ${siteName}`} icon={<Icon k={def.icon} size={40} />} onClose={() => store.closeModal()}
      sub={bound
        ? <span>{once} · Bound <b class={used >= limit ? 't-bad' : undefined}>{used}/{limit}</b> · no upkeep · they cannot move on the turn they rise · skeletons never learn: promote them on or next to your castle or a mage tower</span>
        : <span>{once} · Recruits cannot move on the turn they arrive · Upkeep {upkeep} a turn each</span>}>
      <div class="preset-grid">
        {opts.map(({ preset, error }) => {
          const p = PRESETS[preset];
          const cost = safe(() => presetCost(preset, site.owner ?? fd.id), {});
          const err = !my ? 'Not your turn' : error;
          const main = p.items.map((i) => ITEMS[i]).find((d) => d.attack);
          // The recruit's real numbers: the house body (sim/units houseBody: commoner + house traits, or
          // a skeleton's) + items, damage as the unit panel shows it. A trained preset arrives at
          // level 2 with its perks (+4 HP, and their stats and damage); a raised skeleton never does.
          const perks = bound ? [] : (p.perks ?? []).map((id) => LEVEL_OPTION_BY_ID[id]).filter(Boolean);
          // (A skeleton is mindless whatever it carries: its Intellect stays 0, sim/units sumStats.)
          const stat = (k: keyof UnitStats) => (bound && k === 'int' ? 0 : (body?.[k] ?? 0) + p.items.reduce((a, i) => a + (ITEMS[i].stats?.[k] ?? 0), 0)
            + perks.reduce((a, o) => a + (o.stat?.[k] ?? 0), 0) + (k === 'maxHp' && perks.length ? HP_PER_LEVEL : 0));
          const armor = stat('armor');
          const block = stat('block');
          const mov = stat('mov');
          const atk = main?.attack;
          const dmg = atk ? (() => {
            const st = atk.kind === 'melee' ? stat('str') : atk.kind === 'ranged' ? stat('dex') : stat('int');
            let mult = safe(() => techDamageMult(s, f), 1);
            mult *= atk.kind === 'melee' ? fd.meleeMult ?? 1 : atk.kind === 'ranged' ? fd.rangedMult ?? 1 : fd.magicMult ?? 1;
            if (atk.kind === 'magic') for (const i of p.items) mult *= ITEMS[i].magicDamageMult ?? 1;
            for (const o of perks) {
              if (o.efficiency === (atk.kind === 'melee' ? 'attack' : atk.kind)) mult *= EFFICIENCY_STEP;
              if (o.passive === 'firemagic' && atk.kind === 'magic') mult *= fireMagicMult(1);
            }
            return Math.max(1, Math.round((atk.base + Math.floor(Math.max(0, st) / 2)) * mult));
          })() : 0;
          return (
            <button type="button" key={preset} class={cls('preset-card', err && 'is-disabled')} aria-disabled={!!err}
              onClick={err ? undefined : () => void recruit(preset)} {...tip(err ? <span class="t-bad">{err}</span> : bound ? `Raise ${aOrAn(p.name)} skeleton` : `Recruit ${aOrAn(p.name)}`)}>
              <div class="pc-portrait">
                <Portrait k={presetPortraitKeys(fd.race, preset, bound)} name={p.name} color={fd.color} sym={p.items[0] ?? 'recruit'} />
              </div>
              <div class="pc-main">
                <div class="pc-name">{p.name}</div>
                <div class="pc-items">
                  {p.items.length === 0 && <span class="t-dim">No equipment</span>}
                  {p.items.map((i) => (
                    <span key={i} class="pc-item" {...tip(<TipCard icon={<Icon k={ITEMS[i].icon} size={36} />} title={ITEMS[i].name} sub={itemSummary(ITEMS[i])}>{ITEMS[i].description}</TipCard>)}>
                      <Icon k={ITEMS[i].icon} size={30} />
                    </span>
                  ))}
                </div>
                {bound && <div class="pc-perk pc-bound" {...tip(`Takes ${BOUND_SLOTS} summon slot${BOUND_SLOTS === 1 ? '' : 's'} and pays no upkeep, but never gains XP: its Intellect stays 0 and it learns nothing${(p.perks ?? []).length ? ' (no starting perk)' : ''}. Promote it into a Revenant to level it.`)}>
                  <Icon k="skills/bound.png" size={20} /><span>Skeleton · cannot learn</span>
                </div>}
                {perks.map((o) => (
                  <div key={o.id} class="pc-perk" {...tip(<TipCard icon={<Icon k={o.icon} size={36} />} title={o.name} sub="Starts at level 2 with this perk">
                    {o.description}
                    <div class="t-dim">Opens {unlockedBy(o.id).map((x) => x.name).join(', ')}</div>
                  </TipCard>)}>
                    <Icon k={o.icon} size={20} /><span>Level 2 · {o.name}</span>
                  </div>
                ))}
                <div class="pc-desc">{bound ? boundDescription(p.description, (p.perks ?? []).length > 0) : p.description.replace(/ Level 2: [^.]*\.$/, '')}</div>
                <div class="pc-stats">
                  <span {...tip('Damage per strike before the target\'s block and armor × strikes')}>{atk ? `${atk.name} ${dmg}×${atk.strikes}` : 'Fists 3×2'}</span>
                  <span {...tip('Block: damage taken off every strike that hits · Armor: share of the rest taken off')}>Block {block} · Armor {armor}%</span>
                  <span>HP {stat('maxHp')}</span>
                  {bound && <span {...tip('Intellect: a mindless skeleton adds nothing to research, gold or mana when it works a building')}>Int {stat('int')}</span>}
                  <span>Move {mov}</span>
                </div>
                <div class="pc-foot">
                  <Cost cost={cost} have={fs.resources} />
                  {err && <span class="pc-err">{err}</span>}
                </div>
              </div>
            </button>
          );
        })}
      </div>
    </Modal>
  );
}
