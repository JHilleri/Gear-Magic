// Promote (DESIGN §2): a bound skeleton standing on or next to its castle or a mage tower is raised a Revenant
// for mana and gold (PROMOTE_COST). Shows the body before and after, the price, the new upkeep and what changes; the sim
// (sim/elites promoteError / promote) decides and does the rest.
import type { Unit, UnitStats } from '../../core/types';
import { FACTIONS, upkeepText } from '../../data/factions';
import { PROMOTE_COST, promoteError, raisesElites } from '../../sim/elites';
import { formatCost } from '../../sim/economy';
import { unitUpkeep } from '../../sim/houses';
import { BOUND_SLOTS, summonLimit, summonSlotsUsed } from '../../sim/summons';
import { bodyVariant, effectiveStats, houseBody } from '../../sim/units';
import { Btn, Cost } from '../common';
import { act, useUi } from '../ctx';
import { Icon, Portrait, ResIcon, Sym } from '../icons';
import { tip } from '../tooltip';
import { cls, fmt, isMyTurn, portraitKey, safe, selectedUnitId, signed, STAT_NAMES, unitById, unitRole, viewerOf } from '../util';
import { Modal } from './Modal';

const STAT_ORDER: (keyof UnitStats)[] = ['maxHp', 'str', 'dex', 'int', 'block', 'armor', 'mov', 'vis'];

/** `u` as promote() leaves it: unbound, on the commoner body with every house mod (Intellect included). */
function asRevenant(u: Unit): Unit {
  const r: Unit = { ...u, base: houseBody(u.faction, false), level: 1, xp: 0 };
  delete r.bound;
  return r;
}

export function PromoteModal() {
  const { store } = useUi();
  const s = store.state!;
  const f = viewerOf(s);
  const close = () => store.closeModal();
  // (controller.openModal selects the unit, as for Empower and Equip)
  const u = unitById(s, selectedUnitId(s, store.ui));
  if (!u || u.faction !== f || !raisesElites(f)) {
    return (
      <Modal size="sm" title="Promote" onClose={close}>
        <div class="empty-note">Select one of your skeletons standing on or next to your castle or a mage tower.</div>
      </Modal>
    );
  }
  if (!u.bound) {
    return (
      <Modal size="sm" title="Promote" onClose={close}>
        <div class="empty-note">{u.name} is no skeleton: only bound skeletons are promoted into Revenants.</div>
      </Modal>
    );
  }
  const fd = FACTIONS[f];
  const fs = s.factions[f];
  const my = isMyTurn(s, store.ui);
  const err = !my ? 'Not your turn' : safe(() => promoteError(s, u), 'Cannot promote');
  const rev = safe(() => asRevenant(u), null);
  const now = safe(() => effectiveStats(s, u), u.base);
  const after = rev ? safe(() => effectiveStats(s, rev), now) : now;
  // promote() keeps the wound: hp rises by the max HP gained.
  const hpAfter = Math.max(1, Math.min(after.maxHp, u.hp + after.maxHp - now.maxHp));
  const upkeep = rev ? safe(() => unitUpkeep(rev), fd.upkeep) : fd.upkeep;
  const used = safe(() => summonSlotsUsed(s, f), 0);
  const limit = safe(() => summonLimit(s, f), 0);
  const body = safe(() => bodyVariant(u), 'commoner');
  const mana = Math.floor(fs.resources.mana ?? 0);
  const promote = async () => {
    const r = await act(store, { type: 'promote', unit: u.id });
    if (r.ok && store.ui.modal === 'promote') close();
  };
  const footer = (
    <div class="promote-foot">
      <Btn onClick={close}>Cancel</Btn>
      <Btn primary icon="upgrade" disabled={!!err} reason={err} title={`Raise ${u.name} a Revenant for ${formatCost(PROMOTE_COST)}`}
        onClick={() => void promote()}>
        Promote · <Cost cost={PROMOTE_COST} have={fs.resources} compact />
      </Btn>
    </div>
  );

  return (
    <Modal size="md" title={`Promote ${u.name}`} icon={<Icon k="skills/promote.png" size={40} />} onClose={close} footer={footer}
      sub={<span>Mana <b class={mana < (PROMOTE_COST.mana ?? 0) ? 't-bad' : undefined}>{fmt(mana)}</b> · costs <Cost cost={PROMOTE_COST} have={fs.resources} compact /> · free: no movement or action spent</span>}>
      <div class="eu-head">
        <Portrait k={portraitKey(u, body)} unit={u} body={body} name={u.name} color={fd.color} class="eu-portrait" />
        <div>
          <div class="eu-name">{u.name}</div>
          <div class="t-dim">Skeleton {unitRole(u).toLowerCase()} <Sym name="upgrade" /> Revenant</div>
          <div class="promote-hp" {...tip('Promotion keeps the wound: hit points rise by the max HP gained')}>
            HP {fmt(u.hp)} / {fmt(now.maxHp)} → <b>{fmt(hpAfter)} / {fmt(after.maxHp)}</b>
          </div>
        </div>
      </div>
      <table class="promote-table">
        <thead><tr><th /><th>Skeleton</th><th>Revenant</th><th /></tr></thead>
        <tbody>
          {STAT_ORDER.map((k) => {
            const d = after[k] - now[k];
            const unit = k === 'armor' ? '%' : '';
            return (
              <tr key={k} class={cls(d > 0 && 'up', d < 0 && 'down')}>
                <td>{STAT_NAMES[k]}</td>
                <td>{fmt(now[k])}{unit}</td>
                <td><b>{fmt(after[k])}{unit}</b></td>
                <td class={d > 0 ? 't-good' : d < 0 ? 't-bad' : 't-dim'}>{d ? `${signed(d)}${unit}` : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ul class="promote-notes">
        <li><Sym name="star" /> Gains XP and levels from level 1: level-up rewards, perks and the house's Intellect.</li>
        <li><Sym name="equip" /> Keeps its gear, passives and skills.</li>
        <li><Sym name="skull" /> Frees {BOUND_SLOTS} bound slot{BOUND_SLOTS === 1 ? '' : 's'}: {fmt(used)}/{fmt(limit)} → {fmt(Math.max(0, used - BOUND_SLOTS))}/{fmt(limit)}.</li>
        <li><ResIcon r="mana" size={16} /> Upkeep: none → <b>{upkeepText(upkeep)}</b> a turn; it rests and heals like the living, and can be empowered.</li>
      </ul>
    </Modal>
  );
}
