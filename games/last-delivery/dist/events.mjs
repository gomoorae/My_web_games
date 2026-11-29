import { ITEMS, EVENTS, EVENT_STAGES, kitBase } from './data.mjs';
import { inBag } from './grid.mjs';

const EVENT_SCHEDULE_SALT = 0x6c8e9cf5;
const EVENT_OUTCOME_SALT = 0x2f6e2b1d;
const EVENT_PICK_SALT = 0x51a7c3e9;

export const EVENT_MAX_HP_BOUNDS = (() => {
  const all = Object.values(EVENTS),
    gains = all
      .map((ev) => Math.max(0, ...ev.choices.map((c) => c.maxHpDelta || 0)))
      .sort((a, b) => b - a)
      .slice(0, EVENT_STAGES.length),
    losses = all
      .map((ev) => Math.min(0, ...ev.choices.map((c) => c.maxHpDelta || 0)))
      .sort((a, b) => a - b)
      .slice(0, EVENT_STAGES.length);
  return {
    min: losses.reduce((sum, n) => sum + n, 0),
    max: gains.reduce((sum, n) => sum + n, 0),
  };
})();

function eventRng(seed, stage, salt) {
  let h = ((Number(seed) >>> 0) ^ Math.imul((stage | 0) + 1, 0x9e3779b1) ^ (salt >>> 0)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return { rng: h || 1234567 };
}

function eventRandom(state) {
  let n = state.rng >>> 0;
  n ^= n << 13;
  n ^= n >>> 17;
  n ^= n << 5;
  state.rng = n >>> 0 || 0x9e3779b9;
  return state.rng / 4294967296;
}

function eventShuffle(list, rng) {
  const out = [...list];
  for (let n = out.length - 1; n > 0; n--) {
    const j = Math.floor(eventRandom(rng) * (n + 1));
    [out[n], out[j]] = [out[j], out[n]];
  }
  return out;
}

export function eventSchedule(seed) {
  const rng = eventRng(seed, 0, EVENT_SCHEDULE_SALT),
    picked = new Set(),
    all = Object.values(EVENTS),
    plan = {};
  for (const stage of EVENT_STAGES) {
    const candidates = all.filter(
      (ev) =>
        !picked.has(ev.id) &&
        (ev.minStage == null || stage >= ev.minStage) &&
        (ev.maxStage == null || stage <= ev.maxStage),
    );
    const chosen = candidates[Math.floor(eventRandom(rng) * candidates.length)];
    picked.add(chosen.id);
    plan[stage] = chosen.id;
  }
  return plan;
}

export function eventForStage(run, stage = run?.stage) {
  if (!run || !EVENT_STAGES.includes(stage)) return null;
  return eventSchedule(run.seed)[stage] || null;
}

export function eventUpgradeTarget(run, kind) {
  if (!run || !Array.isArray(run.items)) return null;
  return (
    run.items
      .filter((i) => ITEMS[i.type]?.kind === kind && (i.level || 0) < 3)
      .sort((a, b) => (a.level || 0) - (b.level || 0) || Number(inBag(b)) - Number(inBag(a)))[0] || null
  );
}

function eventFindOwned(run, type) {
  if (!run || !Array.isArray(run.items)) return null;
  return run.items.find((i) => i.type === type && !inBag(i)) || run.items.find((i) => i.type === type) || null;
}

export function eventChoiceOutcome(run, stage, eventId, choiceId) {
  const ev = EVENTS[eventId],
    choice = ev?.choices.find((c) => c.id === choiceId);
  if (!choice || (choice.chance == null && choice.ambushChance == null)) return null;
  const roll = eventRandom(eventRng(run.seed, stage, EVENT_OUTCOME_SALT));
  if (choice.chance != null) return roll < choice.chance ? 'win' : 'lose';
  return roll < choice.ambushChance ? 'lose' : 'win';
}

function eventPickPoolItems(run, stage, pool, count = 1) {
  const rng = eventRng(run.seed, stage, EVENT_PICK_SALT),
    owned = new Set((run.items || []).map((i) => i.type)),
    base = kitBase(run.kit),
    regular = Object.values(ITEMS).filter((d) => !d.enemyOnly && !d.eventOnly && !d.fused),
    pickOne = (list) => (list.length ? eventShuffle(list, rng)[0].id : null);
  if (pool === 'familyArt2') {
    const tiers = [
      regular.filter((d) => d.kind === 'art' && d.rarity === 2 && d.tag === base && !owned.has(d.id)),
      regular.filter((d) => d.kind === 'art' && d.rarity === 2 && d.tag === 'any' && !owned.has(d.id)),
      regular.filter((d) => d.kind === 'art' && d.rarity === 2 && d.tag === base),
      regular.filter((d) => d.kind === 'art' && d.rarity === 2 && d.tag === 'any'),
    ];
    for (const list of tiers) if (list.length) return [pickOne(list)];
    return [];
  }
  if (pool === 'support2') {
    const all = regular.filter((d) => d.kind === 'support' && d.rarity === 2),
      unowned = all.filter((d) => !owned.has(d.id));
    const picked = pickOne(unowned.length ? unowned : all);
    return picked ? [picked] : [];
  }
  if (pool === 'consumable12') {
    const all = regular.filter((d) => d.kind === 'consumable' && d.rarity >= 1 && d.rarity <= 2);
    return eventShuffle(all, rng)
      .slice(0, count)
      .map((d) => d.id);
  }
  if (pool === 'tier3') {
    const all3 = regular.filter((d) => d.rarity === 3),
      tiers = [
        all3.filter((d) => d.kind === 'art' && d.tag === base && !owned.has(d.id)),
        all3.filter((d) => d.tag === 'any' && !owned.has(d.id)),
        all3.filter((d) => !owned.has(d.id)),
        all3.filter((d) => d.kind === 'art' && d.tag === base),
        all3.filter((d) => d.tag === 'any'),
        all3,
      ];
    for (const list of tiers) if (list.length) return [pickOne(list)];
    return [];
  }
  return [];
}

export function eventChoiceStates(run) {
  const ev = run?.event ? EVENTS[run.event.id] : null;
  if (!ev) return [];
  const open = run.phase === 'event' && run.event.resolved === null && run.event.stage === run.stage;
  return ev.choices.map((choice) => {
    let reason = '',
      target = null;
    if (!open) reason = '이미 선택을 마쳤어.';
    else if (choice.costGold && (!Number.isFinite(run.gold) || run.gold < choice.costGold))
      reason = `은전이 부족해 (${choice.costGold}은전 필요).`;
    else if (choice.consumeItem && !eventFindOwned(run, choice.consumeItem))
      reason = `${ITEMS[choice.consumeItem]?.name || '필요한 물건'}이 없어.`;
    else if (choice.upgradeKind) {
      target = eventUpgradeTarget(run, choice.upgradeKind);
      if (!target)
        reason = choice.upgradeKind === 'weapon' ? '연마할 수 있는 무기가 없어.' : '연마할 수 있는 무공이 없어.';
    }
    return { ...choice, enabled: !reason, reason, target };
  });
}

export function eventResultText(ev, resolved) {
  const choice = ev?.choices.find((c) => c.id === resolved?.choice);
  if (!choice) return '';
  if (resolved.outcome === 'win' && choice.winResult) return choice.winResult;
  if (resolved.outcome === 'lose' && choice.loseResult) return choice.loseResult;
  return choice.result || '';
}

export function eventApplyChoice(run, choiceId, { addItem, upgradeItem }) {
  if (!run || run.phase !== 'event' || !run.event || run.event.resolved !== null || run.event.stage !== run.stage)
    return false;
  const ev = EVENTS[run.event.id];
  if (!ev) return false;
  const state = eventChoiceStates(run).find((c) => c.id === choiceId);
  if (!state || !state.enabled) return false;
  const beforeHp = run.hp,
    beforeMaxHp = run.maxHp,
    beforeGold = run.gold,
    outcome = eventChoiceOutcome(run, run.event.stage, run.event.id, choiceId),
    notes = [];
  if (state.upgradeKind && !upgradeItem(run, state.target.uid, true)) return false;
  if (state.costGold) run.gold -= state.costGold;
  if (state.consumeItem) {
    const owned = eventFindOwned(run, state.consumeItem),
      index = run.items.indexOf(owned);
    if (index >= 0) {
      run.items.splice(index, 1);
      notes.push(`${ITEMS[owned.type].name} 1개 소모`);
    }
  }
  if (state.hpCost) run.hp = Math.max(1, run.hp - state.hpCost);
  if (state.maxHpDelta) {
    run.maxHp = Math.max(1, run.maxHp + state.maxHpDelta);
    run.hp = Math.min(run.maxHp, run.hp);
  }
  if (state.hpGain) run.hp = Math.min(run.maxHp, run.hp + state.hpGain);
  if (state.healRatio) run.hp = Math.min(run.maxHp, run.hp + Math.ceil(run.maxHp * state.healRatio));
  if (state.goldGain) run.gold += state.goldGain;
  if (state.winGold && outcome === 'win') run.gold += state.winGold;
  if (state.failHpCost && outcome === 'lose') run.hp = Math.max(1, run.hp - state.failHpCost);
  if (state.ambushHpCost && outcome === 'lose') run.hp = Math.max(1, run.hp - state.ambushHpCost);
  if (state.upgradeKind)
    notes.push(`${ITEMS[state.target.type].name} +${state.target.level - 1} → +${state.target.level}`);
  const gained = [];
  if (state.grantItem) gained.push(state.grantItem);
  if (Array.isArray(state.grantItems)) gained.push(...state.grantItems);
  if (state.grantPool && (state.chance == null || outcome === 'win'))
    gained.push(...eventPickPoolItems(run, run.event.stage, state.grantPool, state.grantCount || 1));
  for (const type of gained) {
    addItem(run, type);
    notes.push(`${ITEMS[type].name} 획득 (창고)`);
  }
  const detail = [],
    goldDiff = run.gold - beforeGold,
    maxHpDiff = run.maxHp - beforeMaxHp,
    hpDiff = run.hp - beforeHp;
  if (goldDiff) detail.push(`은전 ${goldDiff > 0 ? '+' + goldDiff : '−' + Math.abs(goldDiff)}`);
  if (maxHpDiff) detail.push(`최대 기혈 ${maxHpDiff > 0 ? '+' + maxHpDiff : '−' + Math.abs(maxHpDiff)}`);
  if (hpDiff) detail.push(`기혈 ${hpDiff > 0 ? '+' + hpDiff : '−' + Math.abs(hpDiff)}`);
  detail.push(...notes);
  if (!detail.length) detail.push('변화 없음');
  run.event.resolved = { choice: choiceId, outcome };
  run.event.detail = detail;
  run.eventLog = [
    ...(Array.isArray(run.eventLog) ? run.eventLog : []),
    { stage: run.event.stage, id: run.event.id, choice: choiceId, outcome },
  ];
  return true;
}

export function eventLeave(run) {
  if (!run || run.phase !== 'event' || !run.event || run.event.resolved === null) return false;
  run.event = null;
  run.phase = 'prepare';
  return true;
}

export function eventValidateState(r) {
  const validEntry = (stage, id, choiceId, outcome) => {
    if (!EVENT_STAGES.includes(stage) || stage > r.stage) return false;
    if (typeof id !== 'string' || !EVENTS[id] || id !== eventForStage(r, stage)) return false;
    const choice = EVENTS[id].choices.find((c) => c.id === choiceId);
    if (!choice) return false;
    return outcome === eventChoiceOutcome(r, stage, id, choiceId);
  };
  const logged = new Map();
  if (r.eventLog !== undefined) {
    if (!Array.isArray(r.eventLog) || r.eventLog.length > EVENT_STAGES.length) return false;
    const seenIds = new Set();
    for (const e of r.eventLog) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
      if (logged.has(e.stage) || seenIds.has(e.id)) return false;
      if (!validEntry(e.stage, e.id, e.choice, e.outcome)) return false;
      logged.set(e.stage, e);
      seenIds.add(e.id);
    }
  }
  if (r.phase !== 'event') return r.event === undefined || r.event === null;
  const ev = r.event;
  if (
    !ev ||
    typeof ev !== 'object' ||
    Array.isArray(ev) ||
    ev.stage !== r.stage ||
    !EVENT_STAGES.includes(r.stage) ||
    typeof ev.id !== 'string' ||
    !EVENTS[ev.id] ||
    ev.id !== eventForStage(r, r.stage)
  )
    return false;
  if (ev.detail !== undefined) {
    if (
      !Array.isArray(ev.detail) ||
      ev.detail.length > 10 ||
      ev.detail.some((s) => typeof s !== 'string' || s.length > 200)
    )
      return false;
  }
  if (ev.resolved === null) return !logged.has(r.stage);
  if (!ev.resolved || typeof ev.resolved !== 'object' || Array.isArray(ev.resolved)) return false;
  if (!validEntry(ev.stage, ev.id, ev.resolved.choice, ev.resolved.outcome)) return false;
  if (logged.has(r.stage)) {
    const entry = logged.get(r.stage);
    if (entry.choice !== ev.resolved.choice || entry.outcome !== ev.resolved.outcome) return false;
  }
  return true;
}
