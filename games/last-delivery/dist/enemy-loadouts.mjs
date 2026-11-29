import { ITEMS, ENEMIES, TAG_LABEL, CONTRACTS, ROADS } from './data.mjs';
import { canPlace, adjacent, dimensions, cells, orientations } from './grid.mjs';
import { roadForStage } from './roads.mjs';

// The bag is the encounter. No attack pattern, hidden damage or armor is added.
const enemyBagCache = new Map();
const enemyBagHp = [82, 100, 120, 140, 160, 190, 215, 230, 250, 280];
export function enemyContractHp(stage, contracts = [], road = 'main') {
  const base = enemyBagHp[Math.max(0, Math.min(9, stage | 0))];
  const contractMult =
    Array.isArray(contracts) && contracts.includes('rough') ? CONTRACTS.rough.enemyHpMultiplier : 1;
  const roadMult = (typeof road === 'string' && ROADS[road]?.enemyHpMultiplier) || 1;
  return contractMult === 1 && roadMult === 1 ? base : Math.round(base * contractMult * roadMult);
}
function enemyApplyModifiers(bag, stage, contracts, roadId) {
  bag.maxHp = enemyContractHp(stage, contracts, roadId);
  const road = ROADS[roadId];
  if (road?.enemyWeaponLevelBonus) {
    const cap = road.maxEnemyWeaponLevel ?? 3;
    for (const item of bag.items) {
      if (ITEMS[item.type]?.kind === 'weapon') {
        item.level = Math.min(cap, (item.level || 0) + road.enemyWeaponLevelBonus);
      }
    }
  }
  return bag;
}
export const ENEMY_SIGNATURES = [
  null,
  'commandtoken',
  'poison',
  'commandtoken',
  'armor',
  'executionwrit',
  'poison',
  'qidrainseal',
  'commandtoken',
  'sealedmanual',
];
const enemyBagTags = [
  ['sword', 'fist'],
  ['spear'],
  ['dart'],
  ['saber', 'sword'],
  ['fist', 'spear'],
  ['saber', 'sword'],
  ['spear', 'dart'],
  ['fist', 'dart'],
  ['saber', 'spear'],
  ['fist', 'saber', 'sword'],
];
const enemyBagWeapons = {
  sword: ['sword', 'moonblade'],
  saber: ['saber', 'bloodsaber'],
  spear: ['spear', 'dragonlance'],
  dart: ['darts', 'needles'],
  fist: ['gauntlet', 'jadeglove'],
};
const enemyBagArts = {
  sword: ['swordbook', 'swordguard', 'swordpierce'],
  saber: ['saberbook', 'saberbleed', 'saberexecute'],
  spear: ['spearbook', 'spearpierce', 'spearstorm'],
  dart: ['dartbook', 'dartstun', 'dartpoison'],
  fist: ['fistbook', 'fistheal', 'fistshock'],
};
function enemyBagRandom(state) {
  let n = state.value >>> 0;
  n ^= n << 13;
  n ^= n >>> 17;
  n ^= n << 5;
  state.value = n >>> 0 || 0x9e3779b9;
  return state.value / 4294967296;
}
function enemyBagShuffle(items, state) {
  const out = [...items];
  for (let n = out.length - 1; n > 0; n--) {
    const j = Math.floor(enemyBagRandom(state) * (n + 1));
    [out[n], out[j]] = [out[j], out[n]];
  }
  return out;
}
function enemyBagPlace(bag, type, state, level = 0, targets = [], uid = null) {
  const item = { uid: uid || `e${bag.stage + 1}-${bag.items.length + 1}`, type, x: null, y: null, rot: 0, level };
  bag.items.push(item);
  const candidates = [];
  for (const rot of orientations(item))
    for (let y = 0; y < bag.rows; y++)
      for (let x = 0; x < bag.cols; x++) {
        if (!canPlace(bag, item.uid, x, y, rot)) continue;
        const placed = { ...item, x, y, rot };
        if (targets.length && !targets.some((t) => adjacent(placed, t))) continue;
        const d = dimensions(placed),
          centre = Math.abs(x + d.w / 2 - bag.cols / 2) + Math.abs(y + d.h / 2 - bag.rows / 2);
        candidates.push({ x, y, rot, score: centre + enemyBagRandom(state) * 1.5 });
      }
  if (!candidates.length) {
    bag.items.pop();
    return null;
  }
  candidates.sort((a, b) => a.score - b.score);
  Object.assign(item, candidates[0]);
  delete item.score;
  return item;
}
export function enemyLoadout(run) {
  const stage = Math.max(0, Math.min(9, run.stage | 0)),
    seed = Number(run.seed) >>> 0,
    key = `${seed}:${stage}`;
  if (enemyBagCache.has(key)) {
    const cached = JSON.parse(JSON.stringify(enemyBagCache.get(key)));
    return enemyApplyModifiers(cached, stage, run.contracts, roadForStage(run, stage));
  }
  const state = { value: (seed ^ Math.imul(stage + 1, 0x9e3779b1) ^ 0x4b1d5267) >>> 0 || 17 },
    pick = (items) => items[Math.floor(enemyBagRandom(state) * items.length)];
  const tag = pick(enemyBagTags[stage]),
    weaponType = enemyBagWeapons[tag][stage >= 7 && enemyBagRandom(state) > 0.4 ? 1 : 0];
  const bag = {
    stage,
    seed,
    cols: stage >= 7 ? 7 : 6,
    rows: stage >= 4 ? 7 : 6,
    items: [],
    name: ENEMIES[stage].name,
    tag,
    maxHp: enemyBagHp[stage],
    style: '',
    signature: null,
  };
  let uidSeq = 1;
  const place = (type, level = 0, targets = []) => {
    const placed = enemyBagPlace(bag, type, state, level, targets, `e${stage + 1}-${uidSeq}`);
    if (placed) uidSeq++;
    return placed;
  };
  const level = stage >= 8 ? 1 : 0,
    weapon = place(weaponType, level),
    weapons = [weapon],
    arts = [],
    inners = [];
  // These are alternative budgets, not free extra equipment. A second weapon
  // or inner manual replaces an art AND a support from the normal encounter.
  // A separate seed roll leaves early encounters and ordinary loadouts intact.
  const equipmentRoll = {
      value: (Math.imul(seed ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(stage + 1, 0xc2b2ae35) ^ 0x27d4eb2d) >>> 0 || 29,
    },
    variant = stage >= 5 ? Math.floor(enemyBagRandom(equipmentRoll) * 6) : 5;
  let equipmentTrade = false;
  if (variant === 0) {
    const secondary = place(tag === 'dart' ? 'sword' : 'darts');
    if (secondary) {
      weapons.push(secondary);
      equipmentTrade = true;
    }
  }
  const artCount = (stage === 0 ? 0 : stage < 5 ? 1 : stage < 8 ? 2 : 3) - (equipmentTrade || variant === 1 ? 1 : 0);
  const pool =
    stage < 4
      ? [enemyBagArts[tag][0], 'cloudstep']
      : enemyBagShuffle(
          [...enemyBagArts[tag], ...(stage >= 7 ? ['ironpalm', 'phoenix'] : ['cloudstep', 'ironpalm'])].filter(
            (type) => ITEMS[type].rarity < 3 || stage >= 7,
          ),
          state,
        );
  for (const type of enemyBagShuffle(pool, state)) {
    if (arts.length >= artCount) break;
    const targets = weapons.filter((w) => ['any', 'all', ITEMS[w.type].tag].includes(ITEMS[type].tag)),
      a = place(type, stage === 9 ? 1 : 0, targets);
    if (a) arts.push(a);
  }
  // Inner manuals and supports follow exactly the player's activation rules.
  if (stage >= 4) {
    const choices =
      stage < 6
        ? ['innerbalanced']
        : tag === 'dart'
          ? ['innerbalanced', 'innerwind']
          : tag === 'fist'
            ? ['inneriron', 'innerbalanced']
            : ['innerbalanced', 'innerwind', 'innerblood'];
    const inner = place(pick(choices));
    if (inner) inners.push(inner);
  }
  if (variant === 1) {
    const secondary = place(inners[0]?.type === 'innerbalanced' ? 'innerwind' : 'innerbalanced');
    if (secondary) {
      inners.push(secondary);
      equipmentTrade = true;
    }
  }
  const signature = ENEMY_SIGNATURES[stage] || null;
  const supportCount = (stage < 2 ? 0 : stage < 5 ? 1 : stage < 8 ? 2 : 3) - (equipmentTrade ? 1 : 0);
  // Signature or guaranteed supports replace one regular support slot when
  // supportCount >= 1, except stage 1 (supportCount 0) and stage 9 (boss).
  const normalSupportCount = signature && stage !== 9 && supportCount >= 1 ? supportCount - 1 : supportCount;
  const supportPool = enemyBagShuffle(
    stage < 4
      ? ['silkwrap', 'tassel', 'armor', 'bambooamulet']
      : [
          'stone',
          'silkwrap',
          'tigerseal',
          'armor',
          'prayerbeads',
          'jinglingbell',
          'inkstone',
          'jadependant',
          ...(stage >= 7 ? ['poison', 'redthread', 'ironspikes'] : []),
        ],
    state,
  );
  const normalSupports = [];
  for (const type of supportPool) {
    if (normalSupports.length >= normalSupportCount) break;
    if (type === signature) continue;
    const d = ITEMS[type],
      targets = d.global ? [] : d.target === 'art' ? arts : weapons;
    if (!d.global && !targets.length) continue;
    const placed = place(type, 0, targets);
    if (placed) normalSupports.push(placed);
  }
  const consumable =
    stage >= 5
      ? place(pick(stage >= 8 ? ['ginseng', 'barrierpill', 'antidote'] : ['medicine', 'qiwater', 'antidote']))
      : null;
  if (signature) {
    const d = ITEMS[signature],
      sigTargets = d.global ? [] : d.target === 'art' ? arts : weapons;
    const dropItem = (target) => {
      const idx = bag.items.indexOf(target);
      if (idx >= 0) bag.items.splice(idx, 1);
    };
    let placedSig = place(signature, 0, sigTargets);
    while (!placedSig && normalSupports.length) {
      dropItem(normalSupports.pop());
      placedSig = place(signature, 0, sigTargets);
    }
    if (!placedSig && consumable) {
      dropItem(consumable);
      placedSig = place(signature, 0, sigTargets);
    }
    while (!placedSig && inners.length) {
      dropItem(inners.pop());
      placedSig = place(signature, 0, sigTargets);
    }
    while (!placedSig && arts.length) {
      dropItem(arts.pop());
      placedSig = place(signature, 0, sigTargets);
    }
    bag.signature = placedSig ? signature : null;
  }
  bag.equipmentTrade = weapons.length >= 2 ? 'weapon' : inners.length >= 2 ? 'inner' : null;
  bag.style = `${weapons.map((w) => ITEMS[w.type].name).join(' + ')} · ${inners.length ? inners.map((i) => ITEMS[i.type].name).join(' + ') : TAG_LABEL[tag]} · ${arts.length ? arts.map((a) => ITEMS[a.type].name).join(' / ') : '기본 무기 운용'}`;
  bag.occupied = bag.items.flatMap(cells).length;
  if (enemyBagCache.size > 160) enemyBagCache.clear();
  enemyBagCache.set(key, bag);
  const out = JSON.parse(JSON.stringify(bag));
  return enemyApplyModifiers(out, stage, run.contracts, roadForStage(run, stage));
}
