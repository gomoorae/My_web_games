import { ITEMS, ROADS, ROAD_STAGES, kitBase } from './data.mjs';

const ROAD_SCHEDULE_SALT = 0x3a91c5d7;
const ROAD_ELITE_REWARD_SALT = 0x7b4d2e91;
const ROAD_SIDE_IDS = Object.keys(ROADS).filter((id) => id !== 'main');
const ROAD_ELITE_KINDS = new Set(['weapon', 'art', 'support', 'inner']);

function roadRng(seed, stage, salt) {
  let h = ((Number(seed) >>> 0) ^ Math.imul((stage | 0) + 1, 0x9e3779b1) ^ (salt >>> 0)) >>> 0;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b) >>> 0;
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35) >>> 0;
  h = (h ^ (h >>> 16)) >>> 0;
  return { rng: h || 1234567 };
}

function roadRandom(state) {
  let n = state.rng >>> 0;
  n ^= n << 13;
  n ^= n >>> 17;
  n ^= n << 5;
  state.rng = n >>> 0 || 0x9e3779b9;
  return state.rng / 4294967296;
}

function roadShuffle(list, rng) {
  const out = [...list];
  for (let n = out.length - 1; n > 0; n--) {
    const j = Math.floor(roadRandom(rng) * (n + 1));
    [out[n], out[j]] = [out[j], out[n]];
  }
  return out;
}

export function roadSchedule(seed) {
  const rng = roadRng(seed, 0, ROAD_SCHEDULE_SALT),
    plan = {};
  let prev = null;
  for (const stage of ROAD_STAGES) {
    const candidates = ROAD_SIDE_IDS.filter((id) => id !== prev);
    const chosen = candidates[Math.floor(roadRandom(rng) * candidates.length)];
    plan[stage] = chosen;
    prev = chosen;
  }
  return plan;
}

export function roadSideForStage(seed, stage) {
  if (!ROAD_STAGES.includes(stage)) return null;
  return roadSchedule(seed)[stage] || null;
}

export function roadChoices(run, stage = run?.stage) {
  if (!run || !ROAD_STAGES.includes(stage)) return [];
  const side = roadSideForStage(run.seed, stage);
  return side ? ['main', side] : ['main'];
}

export function roadHasChoice(run, stage = run?.stage) {
  return Boolean(
    run?.roads &&
      typeof run.roads === 'object' &&
      !Array.isArray(run.roads) &&
      ROAD_STAGES.includes(stage) &&
      Object.hasOwn(run.roads, stage) &&
      typeof run.roads[stage] === 'string' &&
      ROADS[run.roads[stage]],
  );
}

export function roadForStage(run, stage = run?.stage) {
  if (!ROAD_STAGES.includes(stage)) return 'main';
  return roadHasChoice(run, stage) ? run.roads[stage] : 'main';
}

export function roadHpLoss(maxHp, roadId = 'ridge') {
  const road = ROADS[roadId];
  if (!road?.hpLossRatio || !Number.isFinite(maxHp) || maxHp <= 0) return 0;
  return Math.max(1, Math.round(maxHp * road.hpLossRatio));
}

export function roadHealAmount(maxHp, roadId = 'spring') {
  const road = ROADS[roadId];
  if (!road?.healRatio || !Number.isFinite(maxHp) || maxHp <= 0) return 0;
  return Math.ceil(maxHp * road.healRatio);
}

export function roadApplyChoice(run, roadId) {
  if (!run || run.phase !== 'fork' || !ROAD_STAGES.includes(run.stage)) return false;
  if (roadHasChoice(run, run.stage)) return false;
  const offered = roadChoices(run, run.stage);
  if (typeof roadId !== 'string' || !offered.includes(roadId)) return false;
  if (!run.roads || typeof run.roads !== 'object' || Array.isArray(run.roads)) run.roads = {};
  run.roads[run.stage] = roadId;
  const road = ROADS[roadId];
  if (road.hpLossRatio) {
    const loss = roadHpLoss(run.maxHp, roadId);
    run.hp = Math.max(road.minHpAfterLoss ?? 1, run.hp - loss);
  }
  if (road.healRatio) {
    const heal = roadHealAmount(run.maxHp, roadId);
    run.hp = Math.min(run.maxHp, run.hp + heal);
  }
  run.phase = 'prepare';
  return true;
}

export function roadPickEliteGuarantee(run, exclude = []) {
  const normalMaxTier = Math.min(3, 1 + Math.floor((run.stage + 1) / 3)),
    targetTier = Math.min(3, normalMaxTier + 1),
    family = kitBase(run.kit),
    owned = new Set((run.items || []).map((i) => i.type)),
    excluded = new Set(exclude),
    rng = roadRng(run.seed, run.stage, ROAD_ELITE_REWARD_SALT),
    eligible = Object.values(ITEMS).filter(
      (d) =>
        !d.enemyOnly &&
        !d.eventOnly &&
        !d.fused &&
        ROAD_ELITE_KINDS.has(d.kind) &&
        (d.rarity || 1) === targetTier &&
        (d.tag === family || d.tag === 'any'),
    );
  const pools = [
    eligible.filter((d) => !owned.has(d.id) && !excluded.has(d.id)),
    eligible.filter((d) => owned.has(d.id) && !excluded.has(d.id)),
  ];
  for (const list of pools) {
    if (list.length) return roadShuffle(list, rng)[0].id;
  }
  return null;
}

export function roadRiskyCount(run) {
  if (!run?.roads || typeof run.roads !== 'object' || Array.isArray(run.roads)) return 0;
  let count = 0;
  for (const stage of ROAD_STAGES) {
    if (Object.hasOwn(run.roads, stage) && ROADS[run.roads[stage]]?.risky) count++;
  }
  return count;
}

export function roadMaxHpCeiling(run) {
  if (!run?.roads || typeof run.roads !== 'object' || Array.isArray(run.roads)) return 0;
  let bonus = 0;
  for (const stage of ROAD_STAGES) {
    if (!Object.hasOwn(run.roads, stage)) continue;
    const road = ROADS[run.roads[stage]];
    if (!road?.winMaxHpBonus) continue;
    const won =
      stage < run.stage ||
      (stage === run.stage &&
        (run.phase === 'reward' ||
          run.phase === 'complete' ||
          (Array.isArray(run.battles) && run.battles.some((b) => b?.stage === stage && b?.status === 'won'))));
    if (won) bonus += road.winMaxHpBonus;
  }
  return bonus;
}

export function roadEffectText(roadId, run = null) {
  const road = ROADS[roadId];
  if (!road) return '';
  const parts = [];
  if (road.enemyHpMultiplier && road.enemyHpMultiplier !== 1)
    parts.push(`적 기혈 +${Math.round((road.enemyHpMultiplier - 1) * 100)}%`);
  if (road.enemyWeaponLevelBonus)
    parts.push(`적 무기 전부 +${road.enemyWeaponLevelBonus}단계(최대 ${road.maxEnemyWeaponLevel ?? 3}단계)`);
  if (road.enemyStartDelay) parts.push(`전투 시작 시 적의 공격·무공 ${road.enemyStartDelay}초 지연(약품은 제외)`);
  if (road.hpLossRatio) {
    const pct = Math.round(road.hpLossRatio * 100);
    const loss = run ? roadHpLoss(run.maxHp, roadId) : 0;
    parts.push(
      `즉시 최대 기혈의 ${pct}%${loss ? `(−${loss})` : ''} 감소(최소 ${road.minHpAfterLoss ?? 1})`,
    );
  }
  if (road.healRatio) {
    const pct = Math.round(road.healRatio * 100);
    const heal = run ? roadHealAmount(run.maxHp, roadId) : 0;
    parts.push(`즉시 최대 기혈의 ${pct}%${heal ? `(+${heal})` : ''} 회복`);
  }
  if (road.winMaxHpBonus || road.winHpBonus)
    parts.push(`승리 시 최대 기혈 +${road.winMaxHpBonus || 0}, 기혈 +${road.winHpBonus || 0}`);
  if (road.goldMultiplier !== undefined) {
    if (road.goldMultiplier === 0) parts.push('승리 은전 0');
    else parts.push(`승리 은전 +${Math.round((road.goldMultiplier - 1) * 100)}%`);
  }
  if (road.guaranteedHigherTier) parts.push('한 등급 위 기물 1개 보장');
  if (road.rewardCount != null)
    parts.push(`전리품 후보 ${road.rewardCount}개${road.excludeMedicineReward ? '(금창약 제외)' : ''}`);
  return parts.length ? parts.join(' · ') : '변화 없음';
}

export function roadValidateState(r) {
  if (r.roads !== undefined) {
    if (!r.roads || typeof r.roads !== 'object' || Array.isArray(r.roads)) return false;
    const plan = roadSchedule(r.seed);
    for (const [key, id] of Object.entries(r.roads)) {
      if (!/^[1-8]$/.test(key)) return false;
      const stage = Number(key);
      if (stage > r.stage) return false;
      if (typeof id !== 'string' || !ROADS[id]) return false;
      if (id !== 'main' && id !== plan[stage]) return false;
    }
  }
  if (r.phase === 'fork') {
    if (!ROAD_STAGES.includes(r.stage)) return false;
    if (roadHasChoice(r, r.stage)) return false;
  }
  return true;
}
