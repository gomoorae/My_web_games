import { KITS, BASE_KITS, CONTRACTS, ENEMIES, LEDGER_REWARDS, FUSIONS, kitBase } from './data.mjs';
import { createRun } from './engine.mjs';
import { roadRiskyCount } from './roads.mjs';

export const PROFILE_VERSION = 1;
export const PROFILE_STORAGE_KEY = 'last-delivery.profile.v1';
export const PROFILE_SETTLED_LIMIT = 30;

function profilePlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function profileSafeInt(value, max = 1000000000) {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? Math.min(max, Math.floor(value)) : 0;
}

function profileValidUnlockIds() {
  return new Set(Object.values(KITS).map((d) => d.unlock).filter(Boolean));
}

function profileValidFusionIds() {
  return new Set(FUSIONS.map((f) => f.result));
}

export function createProfile() {
  return {
    version: PROFILE_VERSION,
    funds: 0,
    totalEarned: 0,
    runs: { started: 0, completed: 0, failed: 0 },
    kits: Object.fromEntries(BASE_KITS.map((k) => [k, { clears: 0, bestStage: 0, bestContracts: 0 }])),
    unlocked: [],
    settled: [],
    fusions: [],
  };
}

export function sanitizeProfile(raw) {
  const empty = createProfile();
  if (!profilePlainObject(raw) || raw.version !== PROFILE_VERSION) return empty;
  const funds = profileSafeInt(raw.funds);
  const totalEarned = Math.max(funds, profileSafeInt(raw.totalEarned));
  const rawRuns = profilePlainObject(raw.runs) ? raw.runs : {};
  const completed = profileSafeInt(rawRuns.completed);
  const failed = profileSafeInt(rawRuns.failed);
  const started = Math.max(profileSafeInt(rawRuns.started), completed + failed);
  const rawKits = profilePlainObject(raw.kits) ? raw.kits : {};
  const maxStage = ENEMIES.length;
  const maxContracts = Object.keys(CONTRACTS).length;
  const kits = {};
  for (const base of BASE_KITS) {
    const rec = Object.hasOwn(rawKits, base) && profilePlainObject(rawKits[base]) ? rawKits[base] : {};
    const clears = profileSafeInt(rec.clears);
    const bestStage = Math.max(clears > 0 ? maxStage : 0, profileSafeInt(rec.bestStage, maxStage));
    const bestContracts = clears > 0 ? profileSafeInt(rec.bestContracts, maxContracts) : 0;
    kits[base] = { clears, bestStage, bestContracts };
  }
  const validUnlocks = profileValidUnlockIds();
  const unlocked = [];
  if (Array.isArray(raw.unlocked)) {
    for (const id of raw.unlocked) {
      if (typeof id === 'string' && validUnlocks.has(id) && !unlocked.includes(id)) unlocked.push(id);
    }
  }
  const settled = [];
  if (Array.isArray(raw.settled)) {
    for (const id of raw.settled) {
      if (typeof id !== 'string' || !id || id.length > 120) continue;
      const existing = settled.indexOf(id);
      if (existing >= 0) settled.splice(existing, 1);
      settled.push(id);
    }
  }
  const validFusions = profileValidFusionIds();
  const fusions = [];
  if (Array.isArray(raw.fusions)) {
    for (const id of raw.fusions) {
      if (typeof id === 'string' && validFusions.has(id) && !fusions.includes(id)) fusions.push(id);
    }
  }
  return {
    version: PROFILE_VERSION,
    funds,
    totalEarned,
    runs: { started, completed, failed },
    kits,
    unlocked,
    settled: settled.slice(-PROFILE_SETTLED_LIMIT),
    fusions,
  };
}

export function profileUnlockCatalog() {
  return Object.entries(KITS)
    .filter(([, d]) => Boolean(d.unlock))
    .map(([kit, d]) => ({
      id: d.unlock,
      kit,
      base: d.base,
      name: d.name,
      desc: d.desc,
      weapon: d.weapon,
      art: d.art,
      support: d.support,
      cost: d.unlockCost ?? LEDGER_REWARDS.kitUnlockCost,
    }));
}

export function profileContractsUnlocked(profile) {
  return Boolean(profile && profilePlainObject(profile.runs) && profileSafeInt(profile.runs.completed) > 0);
}

export function profileIsUnlocked(profile, id) {
  const clean = sanitizeProfile(profile);
  if (id === 'contracts' || (typeof id === 'string' && Boolean(CONTRACTS[id]))) return profileContractsUnlocked(clean);
  if (typeof id === 'string' && KITS[id]) return !KITS[id].unlock || clean.unlocked.includes(KITS[id].unlock);
  return typeof id === 'string' && clean.unlocked.includes(id);
}

export function profileRunId(run) {
  if (!profilePlainObject(run)) return '';
  const seed = Number(run.seed) >>> 0;
  const kit = typeof run.kit === 'string' && KITS[run.kit] ? run.kit : 'sword';
  const contracts = Array.isArray(run.contracts)
    ? [...new Set(run.contracts.filter((id) => typeof id === 'string' && Boolean(CONTRACTS[id])))].sort().join('+')
    : '';
  return `${seed}:${kit}:${contracts || 'base'}`;
}

export function profileExpectedPayout(run, profile = null) {
  if (!profilePlainObject(run))
    return { outcome: null, payout: 0, firstClearBonus: 0, roadBonus: 0, riskyRoadCount: 0, wonBattles: 0, contractCount: 0 };
  const activeContracts = Array.isArray(run.contracts)
    ? [...new Set(run.contracts.filter((id) => typeof id === 'string' && Boolean(CONTRACTS[id])))]
    : [];
  const isComplete = run.phase === 'complete' && run.cleared === true && run.deliveryReceipt?.status !== 'legacy';
  const isDefeat = run.phase === 'defeat';
  if (!isComplete && !isDefeat)
    return {
      outcome: null,
      payout: 0,
      firstClearBonus: 0,
      roadBonus: 0,
      riskyRoadCount: 0,
      wonBattles: 0,
      contractCount: activeContracts.length,
    };
  const wonBattles = Array.isArray(run.battles)
    ? Math.min(ENEMIES.length, run.battles.filter((b) => b?.status === 'won').length)
    : isComplete
      ? ENEMIES.length
      : Math.max(0, Math.min(ENEMIES.length, run.stage | 0));
  let firstClearBonus = 0;
  if (isComplete && profile) {
    const clean = sanitizeProfile(profile);
    const base = kitBase(run.kit);
    const clears = clean.kits[base]?.clears || 0;
    const runId = profileRunId(run);
    const alreadySettled = Boolean(runId && clean.settled.includes(runId));
    if ((!alreadySettled && clears === 0) || (alreadySettled && clears === 1)) {
      firstClearBonus = LEDGER_REWARDS.kitFirstClearBonus;
    }
  }
  const riskyRoadCount = isComplete ? roadRiskyCount(run) : 0;
  const roadBonus = isComplete ? riskyRoadCount * LEDGER_REWARDS.roadBonus : 0;
  const payout = isComplete
    ? LEDGER_REWARDS.clearBalance + activeContracts.length * LEDGER_REWARDS.contractBonus + firstClearBonus + roadBonus
    : wonBattles * LEDGER_REWARDS.defeatPerBattle;
  return {
    outcome: isComplete ? 'complete' : 'defeat',
    payout,
    firstClearBonus,
    roadBonus,
    riskyRoadCount,
    wonBattles,
    contractCount: activeContracts.length,
  };
}

export function profileSettleRun(profile, run) {
  const clean = sanitizeProfile(profile);
  const info = profileExpectedPayout(run, clean);
  if (!info.outcome) {
    return {
      settled: false,
      alreadySettled: false,
      payout: 0,
      firstClearBonus: 0,
      roadBonus: 0,
      riskyRoadCount: 0,
      newlyUnlocked: [],
      outcome: null,
      runId: '',
      wonBattles: 0,
      contractCount: 0,
      profile: clean,
    };
  }
  const runId = profileRunId(run);
  if (!runId || clean.settled.includes(runId)) {
    return {
      settled: false,
      alreadySettled: Boolean(runId),
      payout: info.payout,
      firstClearBonus: info.firstClearBonus,
      roadBonus: info.roadBonus,
      riskyRoadCount: info.riskyRoadCount,
      newlyUnlocked: [],
      outcome: info.outcome,
      runId,
      wonBattles: info.wonBattles,
      contractCount: info.contractCount,
      profile: clean,
    };
  }
  const isComplete = info.outcome === 'complete';
  const wasContractsUnlocked = profileContractsUnlocked(clean);
  const base = kitBase(run.kit);
  const prevKit = clean.kits[base] || { clears: 0, bestStage: 0, bestContracts: 0 };
  const reachedStage = isComplete
    ? ENEMIES.length
    : Math.max(1, Math.min(ENEMIES.length, (Number.isInteger(run.stage) ? run.stage : info.wonBattles) + 1));
  const completed = clean.runs.completed + (isComplete ? 1 : 0);
  const failed = clean.runs.failed + (isComplete ? 0 : 1);
  const started = Math.max(clean.runs.started, completed + failed);
  const next = {
    version: PROFILE_VERSION,
    funds: clean.funds + info.payout,
    totalEarned: clean.totalEarned + info.payout,
    runs: { started, completed, failed },
    kits: {
      ...clean.kits,
      [base]: {
        clears: prevKit.clears + (isComplete ? 1 : 0),
        bestStage: Math.max(prevKit.bestStage, reachedStage),
        bestContracts: isComplete ? Math.max(prevKit.bestContracts, info.contractCount) : prevKit.bestContracts,
      },
    },
    unlocked: [...clean.unlocked],
    settled: [...clean.settled, runId].slice(-PROFILE_SETTLED_LIMIT),
    fusions: [...clean.fusions],
  };
  const newlyUnlocked = !wasContractsUnlocked && isComplete ? ['contracts'] : [];
  return {
    settled: true,
    alreadySettled: false,
    payout: info.payout,
    firstClearBonus: info.firstClearBonus,
    roadBonus: info.roadBonus,
    riskyRoadCount: info.riskyRoadCount,
    newlyUnlocked,
    outcome: info.outcome,
    runId,
    wonBattles: info.wonBattles,
    contractCount: info.contractCount,
    profile: next,
  };
}

export function profilePurchaseUnlock(profile, unlockId) {
  const clean = sanitizeProfile(profile);
  const entry = profileUnlockCatalog().find((e) => e.id === unlockId || e.kit === unlockId);
  if (!entry) return { ok: false, reason: '알 수 없는 해금 항목이야.', profile: clean };
  if (clean.unlocked.includes(entry.id)) return { ok: false, reason: '이미 해금된 구성이야.', profile: clean };
  if (clean.funds < entry.cost) return { ok: false, reason: '표국 자금이 부족해.', profile: clean };
  const next = {
    ...clean,
    funds: clean.funds - entry.cost,
    runs: { ...clean.runs },
    kits: Object.fromEntries(BASE_KITS.map((k) => [k, { ...clean.kits[k] }])),
    unlocked: [...clean.unlocked, entry.id],
    settled: [...clean.settled],
    fusions: [...clean.fusions],
  };
  return { ok: true, entry, profile: next };
}

export function profileRecordFusion(profile, resultId) {
  const clean = sanitizeProfile(profile);
  const recipe = FUSIONS.find((f) => f.result === resultId) || null;
  if (!recipe || clean.fusions.includes(resultId)) {
    return { discovered: false, bonus: 0, recipe, profile: clean };
  }
  const bonus = LEDGER_REWARDS.fusionDiscoveryBonus;
  const next = {
    ...clean,
    funds: clean.funds + bonus,
    totalEarned: clean.totalEarned + bonus,
    runs: { ...clean.runs },
    kits: Object.fromEntries(BASE_KITS.map((k) => [k, { ...clean.kits[k] }])),
    unlocked: [...clean.unlocked],
    settled: [...clean.settled],
    fusions: [...clean.fusions, resultId],
  };
  return { discovered: true, bonus, recipe, profile: next };
}

export function profileCanStartRun(profile, kit, contracts = []) {
  const clean = sanitizeProfile(profile);
  if (typeof kit !== 'string' || !KITS[kit]) return { ok: false, reason: '알 수 없는 시작 구성이야.' };
  if (KITS[kit].unlock && !clean.unlocked.includes(KITS[kit].unlock))
    return { ok: false, reason: '표국 장부에서 먼저 해금해야 해.' };
  if (!Array.isArray(contracts)) return { ok: false, reason: '잘못된 계약 형식이야.' };
  const seen = new Set();
  for (const id of contracts) {
    if (typeof id !== 'string' || !CONTRACTS[id]) return { ok: false, reason: '알 수 없는 위기 계약이야.' };
    if (seen.has(id)) return { ok: false, reason: '중복된 위기 계약이야.' };
    seen.add(id);
  }
  if (contracts.length > 0 && !profileContractsUnlocked(clean))
    return { ok: false, reason: '위기 계약은 첫 완주 뒤에 열려.' };
  return { ok: true };
}

export function profileStartRun(profile, kit, contracts = [], seed = Date.now()) {
  const clean = sanitizeProfile(profile);
  const check = profileCanStartRun(clean, kit, contracts);
  if (!check.ok) return { ok: false, reason: check.reason, run: null, profile: clean };
  const run = createRun(kit, seed, contracts);
  const next = {
    ...clean,
    runs: { ...clean.runs, started: clean.runs.started + 1 },
    kits: Object.fromEntries(BASE_KITS.map((k) => [k, { ...clean.kits[k] }])),
    unlocked: [...clean.unlocked],
    settled: [...clean.settled],
    fusions: [...clean.fusions],
  };
  return { ok: true, run, profile: next };
}
