import { ITEMS, ENEMIES, FUSIONS } from './data.mjs';
import { inBag, cells, adjacent } from './grid.mjs';

const FUSION_BY_RESULT = new Map(FUSIONS.map((f) => [f.result, f]));
const FUSION_BY_PAIR = new Map(FUSIONS.map((f) => [`${f.weapon}+${f.support}`, f]));

function fusionUidOrder(uid) {
  const m = typeof uid === 'string' ? /^i([1-9][0-9]*)$/.exec(uid) : null;
  return m ? Number(m[1]) : Infinity;
}

export function fusionByResult(resultId) {
  return typeof resultId === 'string' ? FUSION_BY_RESULT.get(resultId) || null : null;
}

export function fusionFindRecipe(weaponType, supportType) {
  if (typeof weaponType !== 'string' || typeof supportType !== 'string') return null;
  return FUSION_BY_PAIR.get(`${weaponType}+${supportType}`) || null;
}

export function fusionRecipesForType(type) {
  if (typeof type !== 'string') return [];
  return FUSIONS.filter((f) => f.weapon === type || f.support === type);
}

export function fusionPruneReady(run) {
  if (!run || !Array.isArray(run.fusionReady)) return [];
  const byUid = new Map((run.items || []).map((i) => [i.uid, i]));
  const used = new Set();
  const kept = [];
  for (const pair of run.fusionReady) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [wUid, sUid] = pair;
    if (typeof wUid !== 'string' || typeof sUid !== 'string' || wUid === sUid) continue;
    if (used.has(wUid) || used.has(sUid)) continue;
    const w = byUid.get(wUid),
      s = byUid.get(sUid);
    if (!w || !s || !fusionFindRecipe(w.type, s.type)) continue;
    used.add(wUid);
    used.add(sUid);
    kept.push([wUid, sUid]);
  }
  run.fusionReady = kept;
  return kept;
}

export function fusionRecordBattleWin(run) {
  if (!run || !Array.isArray(run.items)) return [];
  if (!Array.isArray(run.fusionReady)) run.fusionReady = [];
  fusionPruneReady(run);
  const used = new Set(run.fusionReady.flat());
  const bagItems = run.items.filter((i) => inBag(i) && !used.has(i.uid));
  const weapons = bagItems.filter((i) => ITEMS[i.type]?.kind === 'weapon');
  const supports = bagItems.filter((i) => ITEMS[i.type]?.kind === 'support');
  const candidates = [];
  for (const w of weapons) {
    for (const s of supports) {
      const recipe = fusionFindRecipe(w.type, s.type);
      if (recipe && adjacent(w, s)) {
        candidates.push({
          w,
          s,
          recipe,
          wNum: fusionUidOrder(w.uid),
          sNum: fusionUidOrder(s.uid),
        });
      }
    }
  }
  candidates.sort((a, c) => {
    const minDiff = Math.min(a.wNum, a.sNum) - Math.min(c.wNum, c.sNum);
    if (minDiff) return minDiff;
    const maxDiff = Math.max(a.wNum, a.sNum) - Math.max(c.wNum, c.sNum);
    if (maxDiff) return maxDiff;
    if (a.wNum !== c.wNum) return a.wNum - c.wNum;
    return a.w.uid.localeCompare(c.w.uid) || a.s.uid.localeCompare(c.s.uid);
  });
  const added = [];
  for (const c of candidates) {
    if (used.has(c.w.uid) || used.has(c.s.uid)) continue;
    used.add(c.w.uid);
    used.add(c.s.uid);
    const pair = [c.w.uid, c.s.uid];
    run.fusionReady.push(pair);
    added.push(pair);
  }
  return added;
}

export function fusionReadyPairs(run) {
  if (!run || !Array.isArray(run.items) || !Array.isArray(run.fusionReady)) return [];
  const byUid = new Map(run.items.map((i) => [i.uid, i]));
  const used = new Set();
  const out = [];
  for (const pair of run.fusionReady) {
    if (!Array.isArray(pair) || pair.length !== 2) continue;
    const [wUid, sUid] = pair;
    if (typeof wUid !== 'string' || typeof sUid !== 'string' || wUid === sUid) continue;
    if (used.has(wUid) || used.has(sUid)) continue;
    const w = byUid.get(wUid),
      s = byUid.get(sUid);
    if (!w || !s) continue;
    const recipe = fusionFindRecipe(w.type, s.type);
    if (!recipe) continue;
    used.add(wUid);
    used.add(sUid);
    const inBagBoth = inBag(w) && inBag(s);
    out.push({
      weapon: w,
      support: s,
      recipe,
      inBagBoth,
      canFuse: run.phase === 'prepare' && inBagBoth,
    });
  }
  return out;
}

export function fusionReadyForItem(run, uid) {
  if (!uid) return null;
  return fusionReadyPairs(run).find((p) => p.weapon.uid === uid || p.support.uid === uid) || null;
}

export function fusionApply(run, aUid, bUid) {
  if (!run || run.phase !== 'prepare' || !Array.isArray(run.items) || !Array.isArray(run.fusionReady)) {
    return { ok: false, reason: '준비 화면에서만 합일할 수 있어.' };
  }
  const pairIndex = run.fusionReady.findIndex(
    (p) =>
      Array.isArray(p) &&
      p.length === 2 &&
      ((p[0] === aUid && p[1] === bUid) || (p[0] === bUid && p[1] === aUid)),
  );
  if (pairIndex < 0) return { ok: false, reason: '합일 준비가 되지 않은 조합이야.' };
  const [wUid, sUid] = run.fusionReady[pairIndex];
  const wIndex = run.items.findIndex((i) => i.uid === wUid);
  const sIndex = run.items.findIndex((i) => i.uid === sUid);
  if (wIndex < 0 || sIndex < 0) return { ok: false, reason: '재료 기물을 찾지 못했어.' };
  const w = run.items[wIndex],
    s = run.items[sIndex];
  const recipe = fusionFindRecipe(w.type, s.type);
  if (!recipe || !ITEMS[recipe.result]) return { ok: false, reason: '유효한 합일식이 아니야.' };
  if (!inBag(w) || !inBag(s)) return { ok: false, reason: '두 재료가 모두 보따리 위에 있어야 합일할 수 있어.' };
  const fused = {
    uid: `i${run.nextId}`,
    type: recipe.result,
    x: w.x,
    y: w.y,
    rot: w.rot,
    level: Math.max(w.level || 0, s.level || 0),
  };
  const pts = cells(fused);
  if (!pts.length || pts.some(([cx, cy]) => cx < 0 || cy < 0 || cx >= run.cols || cy >= run.rows)) {
    return { ok: false, reason: '합일 결과를 배치할 수 없어.' };
  }
  const occupied = new Set(
    run.items
      .filter((i) => i.uid !== w.uid && i.uid !== s.uid)
      .flatMap(cells)
      .map((c) => c.join(',')),
  );
  if (pts.some((c) => occupied.has(c.join(',')))) {
    return { ok: false, reason: '다른 기물과 겹쳐 합일할 수 없어.' };
  }
  run.nextId++;
  run.items[wIndex] = fused;
  run.items.splice(sIndex, 1);
  run.fusionReady.splice(pairIndex, 1);
  fusionPruneReady(run);
  if (!Array.isArray(run.fusionLog)) run.fusionLog = [];
  const logEntry = { stage: run.stage, result: recipe.result, a: recipe.weapon, b: recipe.support };
  run.fusionLog.push(logEntry);
  return { ok: true, item: fused, recipe, logEntry };
}

export function fusionValidateState(r) {
  const loggedCounts = new Map();
  if (r.fusionLog !== undefined) {
    if (!Array.isArray(r.fusionLog) || r.fusionLog.length > 64) return false;
    for (const e of r.fusionLog) {
      if (!e || typeof e !== 'object' || Array.isArray(e)) return false;
      if (!Number.isInteger(e.stage) || e.stage < 0 || e.stage > r.stage || e.stage >= ENEMIES.length) return false;
      const recipe = fusionByResult(e.result);
      if (!recipe || e.a !== recipe.weapon || e.b !== recipe.support) return false;
      loggedCounts.set(e.result, (loggedCounts.get(e.result) || 0) + 1);
    }
  }
  const ownedFusedCounts = new Map();
  for (const i of r.items) {
    if (ITEMS[i?.type]?.fused) {
      ownedFusedCounts.set(i.type, (ownedFusedCounts.get(i.type) || 0) + 1);
    }
  }
  for (const [type, count] of ownedFusedCounts) {
    if (count > (loggedCounts.get(type) || 0)) return false;
  }
  if (r.fusionReady !== undefined) {
    if (!Array.isArray(r.fusionReady) || r.fusionReady.length > 64) return false;
    const byUid = new Map(r.items.map((i) => [i.uid, i]));
    const used = new Set();
    for (const pair of r.fusionReady) {
      if (!Array.isArray(pair) || pair.length !== 2) return false;
      const [wUid, sUid] = pair;
      if (typeof wUid !== 'string' || typeof sUid !== 'string' || wUid === sUid) return false;
      if (used.has(wUid) || used.has(sUid)) return false;
      const w = byUid.get(wUid),
        s = byUid.get(sUid);
      if (!w || !s || !fusionFindRecipe(w.type, s.type)) return false;
      used.add(wUid);
      used.add(sUid);
    }
  }
  return true;
}
