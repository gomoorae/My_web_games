(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.Match3 = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';
  const SIZE = 8, TYPES = 6, BASE_SECONDS = 60;
  const row = i => Math.floor(i / SIZE), col = i => i % SIZE;
  const adjacent = (a, b) => Number.isInteger(a) && Number.isInteger(b) && a >= 0 && b >= 0 && a < 64 && b < 64 && Math.abs(row(a) - row(b)) + Math.abs(col(a) - col(b)) === 1;
  const isLine = t => t && (t.special === 'row' || t.special === 'column');
  const clone = board => board.map(t => t ? { ...t } : null);

  function matches(board) {
    const runs = [];
    for (const direction of ['row', 'column']) {
      for (let lane = 0; lane < SIZE; lane++) {
        let run = [], type = -1;
        for (let p = 0; p <= SIZE; p++) {
          const i = direction === 'row' ? lane * SIZE + p : p * SIZE + lane;
          const tile = p < SIZE ? board[i] : null;
          const next = tile && tile.special !== 'color' ? tile.type : -1;
          if (next !== type || next < 0) {
            if (run.length >= 3) runs.push({ cells: run, direction });
            run = [];
          }
          if (next >= 0) run.push(i);
          type = next;
        }
      }
    }
    const groups = [];
    for (const run of runs) {
      const linked = groups.filter(g => run.cells.some(i => g.cells.has(i)));
      const group = { cells: new Set(run.cells), runs: [run] };
      for (const g of linked) {
        for (const i of g.cells) group.cells.add(i);
        group.runs.push(...g.runs);
        groups.splice(groups.indexOf(g), 1);
      }
      groups.push(group);
    }
    return groups;
  }

  function specialKind(group) {
    if (group.runs.some(r => r.cells.length >= 5)) return 'color';
    if (group.runs.some(r => r.direction === 'row') && group.runs.some(r => r.direction === 'column')) return 'bomb';
    const four = group.runs.find(r => r.cells.length === 4);
    return four ? four.direction : null;
  }

  function canSwap(board, a, b) {
    if (!adjacent(a, b) || !board[a] || !board[b]) return false;
    if (board[a].special === 'color' || board[b].special === 'color' || (board[a].special && board[b].special)) return true;
    const candidate = board.slice();
    [candidate[a], candidate[b]] = [candidate[b], candidate[a]];
    return matches(candidate).some(g => g.cells.has(a) || g.cells.has(b));
  }

  function moves(board) {
    const result = [];
    for (let a = 0; a < 64; a++) {
      for (const b of [col(a) < 7 ? a + 1 : -1, row(a) < 7 ? a + 8 : -1]) {
        if (b >= 0 && canSwap(board, a, b)) result.push([a, b]);
      }
    }
    return result;
  }

  const LIVE = {
    SWAP_MS: 110, CLEAR_MS: 140, SHUFFLE_MS: 300, GRAVITY: 70, MAX_SPEED: 24, MAX_SUBSTEP_MS: 16,
    BANK_CAP: 60, OVERFLOW_POINTS: 50,
    TIME_PER_EXTRA: 1, TIME_PER_CHAIN: 0.5, CHAIN_FREE: 2, TIME_PER_POWER: 1, TIME_COMBO: 2, TIME_DOUBLE_COLOR: 5,
    GAIN_FLOOR: 0.1, GAIN_DECAY: 0,
    MOMENTUM_MOVE: 0.07, MOMENTUM_CHAIN: 0.03, MOMENTUM_GRACE_MS: 2500, MOMENTUM_DRAIN: 0.08,
    FEVER_MS: 5000, FEVER_SCORE: 2, FEVER_BLAST: true, FEVER_CHAIN_TIME: 0
  };

  function resolveImpact(board, groups, preferred, directs, feverBlast = false) {
    const hit = new Set(), created = [], protectedCells = new Set(), activated = [], feverBlasts = [];
    const targets = new Map();
    const alive = t => Boolean(t) && t.state !== 'clear';
    const add = i => { if (i >= 0 && i < 64 && alive(board[i]) && !protectedCells.has(i)) hit.add(i); };
    const line = (r, c, direction) => {
      for (let p = 0; p < 8; p++) add(direction === 'row' ? r * 8 + p : p * 8 + c);
    };
    const area = (i, radius) => {
      for (let r = Math.max(0, row(i) - radius); r <= Math.min(7, row(i) + radius); r++)
        for (let c = Math.max(0, col(i) - radius); c <= Math.min(7, col(i) + radius); c++) add(r * 8 + c);
    };
    for (const group of groups) {
      const kind = specialKind(group);
      const candidates = [...group.cells].filter(i => alive(board[i]) && !board[i].special);
      const crossing = candidates.find(i => group.runs.filter(r => r.cells.includes(i)).length > 1);
      const anchor = preferred.find(i => candidates.includes(i)) ?? crossing ?? candidates[Math.floor(candidates.length / 2)];
      if (kind && anchor !== undefined) {
        protectedCells.add(anchor);
        created.push({ index: anchor, kind, tile: { ...board[anchor], special: kind, type: kind === 'color' ? -1 : board[anchor].type } });
      }
    }
    groups.forEach(g => g.cells.forEach(add));
    if (feverBlast && groups.length) {
      const seenLanes = new Set();
      for (const group of groups) {
        for (const run of group.runs) {
          if (!run.cells.length) continue;
          const mid = run.cells[Math.floor(run.cells.length / 2)];
          const laneKey = `${run.direction}:${run.direction === 'row' ? row(mid) : col(mid)}`;
          if (seenLanes.has(laneKey)) continue;
          seenLanes.add(laneKey);
          feverBlasts.push({ index: mid, direction: run.direction });
          line(row(mid), col(mid), run.direction);
        }
      }
    }
    for (const [a, b] of directs) {
      const ta = board[a], tb = board[b];
      if (!alive(ta) || !alive(tb)) continue;
      add(a); add(b);
      if (ta.special === 'color' || tb.special === 'color') {
        if (ta.special === 'color' && tb.special === 'color') {
          for (let i = 0; i < 64; i++) add(i);
          targets.set(a, -2); targets.set(b, -2);
        } else {
          targets.set(ta.special === 'color' ? a : b, ta.special === 'color' ? tb.type : ta.type);
        }
      } else if (isLine(ta) && isLine(tb)) {
        line(row(b), col(b), 'row'); line(row(b), col(b), 'column');
      } else if (ta.special === 'bomb' && tb.special === 'bomb') {
        area(b, 2);
      } else if ((isLine(ta) && tb.special === 'bomb') || (isLine(tb) && ta.special === 'bomb')) {
        for (let d = -1; d <= 1; d++) {
          if (row(b) + d >= 0 && row(b) + d < 8) line(row(b) + d, col(b), 'row');
          if (col(b) + d >= 0 && col(b) + d < 8) line(row(b), col(b) + d, 'column');
        }
      }
    }
    const visited = new Set();
    // Set iteration includes newly added hits, so powers chain once per tile.
    for (const i of hit) {
      const tile = board[i];
      if (!alive(tile) || !tile.special || visited.has(i)) continue;
      visited.add(i);
      activated.push({ index: i, special: tile.special });
      if (isLine(tile)) line(row(i), col(i), tile.special);
      else if (tile.special === 'bomb') area(i, 1);
      else if (tile.special === 'color') {
        const counts = Array(TYPES).fill(0);
        board.forEach(t => { if (alive(t) && t.type >= 0) counts[t.type]++; });
        const target = targets.has(i) ? targets.get(i) : counts.indexOf(Math.max(...counts));
        board.forEach((t, index) => { if (alive(t) && (target === -2 || t.type === target)) add(index); });
      }
    }
    const bonusSeconds = groups.reduce((sum, g) => sum + Math.max(0, g.cells.size - 3), 0);
    return { hit, created, protectedCells, activated, feverBlasts, bonusSeconds };
  }

  class Engine {
    constructor(random = Math.random) { this.random = random; this.nextId = 1; }
    pick(n) { return Math.min(n - 1, Math.max(0, Math.floor(this.random() * n))); }
    tile(type = this.pick(TYPES), special = null) { return { id: this.nextId++, type, special }; }
    createBoard() {
      let board;
      for (let attempt = 0; attempt < 80; attempt++) {
        board = [];
        for (let i = 0; i < 64; i++) {
          const excluded = new Set();
          if (col(i) >= 2 && board[i - 1].type === board[i - 2].type) excluded.add(board[i - 1].type);
          if (row(i) >= 2 && board[i - 8].type === board[i - 16].type) excluded.add(board[i - 8].type);
          const options = Array.from({ length: TYPES }, (_, t) => t).filter(t => !excluded.has(t));
          board.push(this.tile(options[this.pick(options.length)]));
        }
        if (moves(board).length) return board;
      }
      // A bounded fallback also works with a constant or adversarial random source.
      board = Array.from({ length: 64 }, (_, i) => this.tile((row(i) + 2 * col(i)) % TYPES));
      [0, 1, 0, 0].forEach((t, i) => { board[i].type = t; });
      return board;
    }
    shuffle(board) {
      for (let attempt = 0; attempt < 300; attempt++) {
        const candidate = clone(board);
        for (let i = 63; i > 0; i--) {
          const j = this.pick(i + 1);
          [candidate[i], candidate[j]] = [candidate[j], candidate[i]];
        }
        if (!matches(candidate).length && moves(candidate).length) return candidate;
      }
      const fresh = this.createBoard();
      board.forEach((tile, i) => {
        if (tile.special) fresh[i] = { ...fresh[i], special: tile.special, type: tile.special === 'color' ? -1 : fresh[i].type };
      });
      return fresh;
    }
    collapse(board) {
      const next = new Array(64).fill(null), falls = [];
      for (let c = 0; c < 8; c++) {
        let write = 7;
        for (let r = 7; r >= 0; r--) {
          if (!board[r * 8 + c]) continue;
          const tile = board[r * 8 + c];
          next[write * 8 + c] = tile;
          if (write !== r) falls.push({ id: tile.id, fromRow: r, toRow: write, col: c });
          write--;
        }
        let spawn = -1;
        for (let r = write; r >= 0; r--) {
          const tile = this.tile();
          next[r * 8 + c] = tile;
          falls.push({ id: tile.id, fromRow: spawn--, toRow: r, col: c });
        }
      }
      return { board: next, falls };
    }
    resolveStep(board, groups, preferred, direct, chain) {
      const { hit, created, activated, bonusSeconds } = resolveImpact(board, groups, preferred, direct ? [direct] : []);
      const gaps = clone(board);
      hit.forEach(i => { gaps[i] = null; });
      const createdOut = created.map(({ index, tile }) => ({ index, tile }));
      createdOut.forEach(({ index, tile }) => { gaps[index] = tile; });
      const collapsed = this.collapse(gaps);
      return {
        before: board, after: collapsed.board, falls: collapsed.falls,
        removed: [...hit], created: createdOut, activated, chain,
        points: hit.size * 10 * chain + createdOut.length * 50,
        bonusSeconds
      };
    }
    play(board, a, b) {
      const swapped = clone(board);
      if (!adjacent(a, b)) return { valid: false, swapped, frames: [] };
      [swapped[a], swapped[b]] = [swapped[b], swapped[a]];
      if (!canSwap(board, a, b)) return { valid: false, swapped, frames: [] };
      let current = swapped, groups = matches(current), direct = null;
      if (current[a].special === 'color' || current[b].special === 'color' || (current[a].special && current[b].special)) direct = [a, b];
      const frames = [];
      for (let chain = 1; chain <= 40 && (groups.length || direct); chain++) {
        const frame = this.resolveStep(current, groups, chain === 1 ? [b, a] : [], direct, chain);
        frames.push(frame);
        current = frame.after;
        groups = matches(current);
        direct = null;
      }
      let shuffled = false;
      if (matches(current).length || !moves(current).length) { current = this.shuffle(current); shuffled = true; }
      return {
        valid: true, swapped, board: current, frames, shuffled,
        points: frames.reduce((s, f) => s + f.points, 0),
        bonusSeconds: frames.reduce((s, f) => s + f.bonusSeconds, 0),
        maxChain: frames.length,
        created: frames.reduce((s, f) => s + f.created.length, 0),
        activated: frames.reduce((s, f) => s + f.activated.length, 0)
      };
    }
  }

  class Round {
    constructor({ random = Math.random, now = () => performance.now() } = {}) {
      this.engine = new Engine(random); this.now = now; this.generation = 0; this.reset();
    }
    reset() {
      this.generation++; this.board = this.engine.createBoard(); this.status = 'idle';
      this.score = 0; this.bonus = 0; this.maxChain = 0; this.moveCount = 0;
      this.created = 0; this.activated = 0; this.pending = null; this.deadline = 0; this.pausedRemaining = 0;
    }
    start() { if (this.status === 'idle') { this.status = 'running'; this.deadline = this.now() + BASE_SECONDS * 1000; } }
    remaining() {
      if (this.status === 'idle') return BASE_SECONDS * 1000;
      if (this.status === 'paused') return this.pausedRemaining;
      return Math.max(0, this.deadline - this.now());
    }
    begin(a, b) {
      if (this.status !== 'running' || this.pending || this.remaining() <= 0 || !adjacent(a, b)) return null;
      const plan = this.engine.play(this.board, a, b);
      const ticket = { generation: this.generation, plan, before: this.board, a, b, bonusGranted: 0 };
      this.pending = ticket;
      if (plan.valid) {
        this.board = plan.board; this.score += plan.points;
        ticket.bonusGranted = plan.bonusSeconds;
        this.bonus += ticket.bonusGranted; this.deadline += ticket.bonusGranted * 1000;
        this.maxChain = Math.max(this.maxChain, plan.maxChain); this.moveCount++;
        this.created += plan.created; this.activated += plan.activated;
      }
      return ticket;
    }
    current(ticket) { return this.pending === ticket && ticket.generation === this.generation; }
    finish(ticket) { if (!this.current(ticket)) return false; this.pending = null; this.expire(); return true; }
    expire() {
      if (this.status === 'running' && !this.pending && this.remaining() <= 0) this.status = 'over';
      return this.status === 'over';
    }
    pause() {
      if (this.status !== 'running' || this.remaining() <= 0) return false;
      this.pausedRemaining = this.remaining(); this.status = 'paused'; return true;
    }
    resume() {
      if (this.status !== 'paused') return;
      this.deadline = this.now() + this.pausedRemaining; this.status = 'running';
    }
  }
  class LiveRound {
    constructor({ random = Math.random } = {}) {
      this.engine = new Engine(random);
      this.reset();
    }
    reset() {
      this.status = 'idle';
      this.round = 1;
      this.roundMs = BASE_SECONDS * 1000;
      this.remainingMs = this.roundMs;
      this.bank = 0;
      this.score = 0;
      this.bonus = 0;
      this.playedMs = 0;
      this.elapsedMs = 0;
      this.momentum = 0;
      this.feverMs = 0;
      this.maxChain = 0;
      this.moveCount = 0;
      this.created = 0;
      this.activated = 0;
      this._sinceClearMs = 0;
      this._drainStartMs = 0;
      this._drainBase = 0;
      this._lastMomentum = 0;
      this._swaps = [];
      this._backs = [];
      this._clears = new Map();
      this._shuffle = null;
      this._colChain = new Array(SIZE).fill(0);
      this._queuedEvents = [];
      this._accum = 0;
      this.load(this.engine.createBoard());
      this._dirtyIdle = false;
      this._needMoveCheck = false;
    }
    load(board) {
      if (!Array.isArray(board) || board.length !== 64) throw new Error('Board must have 64 cells');
      this._swaps = [];
      this._backs = [];
      this._clears = new Map();
      this._shuffle = null;
      this._colChain = new Array(SIZE).fill(0);
      this._queuedEvents = [];
      this._accum = 0;
      this.cells = new Array(64).fill(null);
      this.tiles = [];
      for (let i = 0; i < 64; i++) {
        const src = board[i];
        if (!src) continue;
        const id = src.id ?? this.engine.nextId++;
        if (typeof id === 'number' && id >= this.engine.nextId) this.engine.nextId = id + 1;
        const r = row(i), c = col(i);
        const tile = {
          id, type: src.type, special: src.special ?? null,
          row: r, col: c, x: c, y: r, vy: 0,
          state: 'idle', chain: 0, t: 0
        };
        this.cells[i] = tile;
        this.tiles.push(tile);
      }
      this._dirtyIdle = true;
      this._needMoveCheck = true;
    }
    start() {
      if (this.status === 'idle') {
        this.status = 'running';
        this.roundMs = BASE_SECONDS * 1000;
        this.remainingMs = this.roundMs;
      }
    }
    gainEfficiency() {
      return Math.max(LIVE.GAIN_FLOOR, Math.pow(1 - LIVE.GAIN_DECAY, this.round - 1));
    }
    _advanceMomentum(dt) {
      if (this.momentum <= 0) {
        this.momentum = 0;
        this._sinceClearMs = 0;
        this._lastMomentum = 0;
        return;
      }
      if (this.momentum !== this._lastMomentum) {
        this._drainBase = this.momentum;
        this._drainStartMs = Math.max(this._sinceClearMs, LIVE.MOMENTUM_GRACE_MS);
        this._lastMomentum = this.momentum;
      }
      const prev = this._sinceClearMs;
      this._sinceClearMs += dt;
      if (this._sinceClearMs > LIVE.MOMENTUM_GRACE_MS) {
        if (prev <= LIVE.MOMENTUM_GRACE_MS) {
          this._drainBase = this.momentum;
          this._drainStartMs = LIVE.MOMENTUM_GRACE_MS;
        }
        const drainedSec = (this._sinceClearMs - this._drainStartMs) / 1000;
        this.momentum = Math.max(0, this._drainBase - LIVE.MOMENTUM_DRAIN * drainedSec);
        if (this.momentum <= 0) {
          this.momentum = 0;
          this._sinceClearMs = 0;
        }
        this._lastMomentum = this.momentum;
      }
    }
    settled() {
      return this.cells.every(t => t !== null && t.state === 'idle');
    }
    idleBoard() {
      return this.cells.map(t => (t && t.state === 'idle') ? t : null);
    }
    swap(a, b) {
      if (this.status !== 'running' || this.remainingMs <= 0 || !adjacent(a, b)) return false;
      const ta = this.cells[a], tb = this.cells[b];
      if (!ta || !tb || ta.state !== 'idle' || tb.state !== 'idle') return false;
      this.cells[a] = tb;
      this.cells[b] = ta;
      ta.row = row(b); ta.col = col(b);
      ta.x = col(a); ta.y = row(a);
      ta.vy = 0; ta.state = 'swap'; ta.t = 0; ta.chain = 0;
      tb.row = row(a); tb.col = col(a);
      tb.x = col(b); tb.y = row(b);
      tb.vy = 0; tb.state = 'swap'; tb.t = 0; tb.chain = 0;
      this._swaps.push({ a, b, ta, tb, elapsedMs: 0 });
      this._queuedEvents.push({ type: 'swap', a, b });
      return true;
    }
    step(dtMs) {
      const events = this._queuedEvents.splice(0);
      if (this.status !== 'running' && this.status !== 'ending') return events;
      if (!(dtMs > 0) || !Number.isFinite(dtMs)) return events;
      const tick = Math.min(1, LIVE.MAX_SUBSTEP_MS);
      this._accum += dtMs;
      while (this._accum >= tick - 1e-9) {
        if (this.status !== 'running' && this.status !== 'ending') {
          this._accum = 0;
          break;
        }
        if (
          this.status === 'running' &&
          !this._dirtyIdle &&
          !this._needMoveCheck &&
          !this._shuffle &&
          this._swaps.length === 0 &&
          this._backs.length === 0 &&
          this._clears.size === 0 &&
          this.settled()
        ) {
          const wholeTicks = Math.floor((this._accum + 1e-9) / tick);
          const maxSkip = this.feverMs > 0
            ? Math.max(0, Math.floor((this.feverMs - tick) / tick))
            : Math.max(0, Math.floor((this.remainingMs - tick) / tick));
          const skip = Math.min(wholeTicks, maxSkip);
          if (skip > 0) {
            const skipMs = skip * tick;
            this.elapsedMs += skipMs;
            if (this.feverMs > 0) {
              this.feverMs -= skipMs;
            } else {
              this._advanceMomentum(skipMs);
              this.remainingMs -= skipMs;
              this.playedMs += skipMs;
            }
            this._accum = Math.max(0, this._accum - skipMs);
            continue;
          }
        }
        this._accum = Math.max(0, this._accum - tick);
        this._substep(tick, events);
      }
      return events;
    }
    _substep(dt, events) {
      // 1. Timer countdown, fever, and momentum drain
      if (this.status === 'running') {
        this.elapsedMs += dt;
        let clockDt = dt;
        if (this.feverMs > 0) {
          const feverStep = Math.min(dt, this.feverMs);
          this.feverMs = Math.max(0, this.feverMs - feverStep);
          clockDt -= feverStep;
          if (this.feverMs <= 0) {
            this.feverMs = 0;
            events.push({ type: 'fever', on: false });
          }
        }
        if (clockDt > 0) {
          this._advanceMomentum(clockDt);
          let left = clockDt;
          while (left > 0 && this.status === 'running') {
            const used = Math.min(left, this.remainingMs);
            this.remainingMs = Math.max(0, this.remainingMs - used);
            this.playedMs += used;
            left -= used;
            if (this.remainingMs <= 0) {
              this.remainingMs = 0;
              if (this.bank > 0) {
                const seconds = this.bank;
                this.round++;
                this.roundMs = seconds * 1000;
                this.remainingMs = this.roundMs;
                this.bank = 0;
                events.push({ type: 'round', round: this.round, seconds });
              } else {
                this.status = 'ending';
              }
            }
          }
        }
      }

      // 2. Advance shuffle
      if (this._shuffle) {
        this._shuffle.elapsedMs += dt;
        if (this._shuffle.elapsedMs >= LIVE.SHUFFLE_MS) {
          for (const entry of this._shuffle.items) {
            const tile = entry.tile;
            tile.x = tile.col;
            tile.y = tile.row;
            tile.vy = 0;
            tile.state = 'idle';
            tile.t = 0;
            tile.chain = 0;
          }
          this._shuffle = null;
          this._dirtyIdle = true;
          this._needMoveCheck = true;
        } else {
          const progress = this._shuffle.elapsedMs / LIVE.SHUFFLE_MS;
          for (const entry of this._shuffle.items) {
            const tile = entry.tile;
            tile.t = progress;
            tile.x = entry.fromX + (tile.col - entry.fromX) * progress;
            tile.y = entry.fromY + (tile.row - entry.fromY) * progress;
          }
        }
      }

      // 3. Advance returning invalid swaps ('back')
      const newlyIdle = [];
      if (this._backs.length) {
        const keepBacks = [];
        for (const back of this._backs) {
          back.elapsedMs += dt;
          const aAlive = back.ta.state === 'back' && this.cells[back.a] === back.ta;
          const bAlive = back.tb.state === 'back' && this.cells[back.b] === back.tb;
          if (!aAlive && !bAlive) continue;
          if (back.elapsedMs >= LIVE.SWAP_MS) {
            if (aAlive) {
              back.ta.x = back.ta.col; back.ta.y = back.ta.row; back.ta.vy = 0; back.ta.state = 'idle'; back.ta.t = 0;
              newlyIdle.push(back.ta);
              this._dirtyIdle = true;
            }
            if (bAlive) {
              back.tb.x = back.tb.col; back.tb.y = back.tb.row; back.tb.vy = 0; back.tb.state = 'idle'; back.tb.t = 0;
              newlyIdle.push(back.tb);
              this._dirtyIdle = true;
            }
          } else {
            const progress = back.elapsedMs / LIVE.SWAP_MS;
            if (aAlive) {
              back.ta.t = progress;
              back.ta.x = col(back.b) + (col(back.a) - col(back.b)) * progress;
              back.ta.y = row(back.b) + (row(back.a) - row(back.b)) * progress;
            }
            if (bAlive) {
              back.tb.t = progress;
              back.tb.x = col(back.a) + (col(back.b) - col(back.a)) * progress;
              back.tb.y = row(back.a) + (row(back.b) - row(back.a)) * progress;
            }
            keepBacks.push(back);
          }
        }
        this._backs = keepBacks;
      }

      // 4. Advance falling physics (bottom-to-top per column)
      const dtSec = dt / 1000;
      for (let c = 0; c < SIZE; c++) {
        for (let r = SIZE - 1; r >= 0; r--) {
          const tile = this.cells[r * SIZE + c];
          if (!tile || tile.state !== 'fall') continue;
          const below = r < SIZE - 1 ? this.cells[(r + 1) * SIZE + c] : null;
          const nextVy = Math.min(LIVE.MAX_SPEED, tile.vy + LIVE.GRAVITY * dtSec);
          let nextY = tile.y + nextVy * dtSec;
          let clamped = false;
          if (below && nextY > below.y - 1) {
            nextY = below.y - 1;
            clamped = true;
          }
          if (nextY >= tile.row) {
            tile.y = tile.row;
            tile.x = tile.col;
            tile.vy = 0;
            tile.state = 'idle';
            tile.t = 0;
            events.push({ type: 'land', id: tile.id, index: r * SIZE + c, speed: nextVy });
            newlyIdle.push(tile);
            this._dirtyIdle = true;
          } else {
            tile.y = nextY;
            tile.vy = clamped ? Math.min(nextVy, below.vy) : nextVy;
          }
        }
      }

      // 5. Advance active swaps and judge completed swaps
      const preferred = [];
      const directSwaps = [];
      if (this._swaps.length) {
        const keepSwaps = [];
        const checkNormal = [];
        for (const sw of this._swaps) {
          sw.elapsedMs += dt;
          const aAlive = sw.ta.state === 'swap' && this.cells[sw.b] === sw.ta;
          const bAlive = sw.tb.state === 'swap' && this.cells[sw.a] === sw.tb;
          if (!aAlive && !bAlive) continue;
          if (sw.elapsedMs >= LIVE.SWAP_MS) {
            if (aAlive && bAlive) {
              sw.ta.x = sw.ta.col; sw.ta.y = sw.ta.row; sw.ta.vy = 0; sw.ta.state = 'idle'; sw.ta.t = 0;
              sw.tb.x = sw.tb.col; sw.tb.y = sw.tb.row; sw.tb.vy = 0; sw.tb.state = 'idle'; sw.tb.t = 0;
              if (sw.ta.special === 'color' || sw.tb.special === 'color' || (sw.ta.special && sw.tb.special)) {
                this.moveCount++;
                directSwaps.push([sw.a, sw.b]);
                preferred.push(sw.b, sw.a);
                this._dirtyIdle = true;
              } else {
                checkNormal.push(sw);
              }
            } else {
              const survivor = aAlive ? sw.ta : sw.tb;
              survivor.x = survivor.col; survivor.y = survivor.row; survivor.vy = 0; survivor.state = 'idle'; survivor.t = 0;
              newlyIdle.push(survivor);
              this._dirtyIdle = true;
            }
          } else {
            const progress = sw.elapsedMs / LIVE.SWAP_MS;
            if (aAlive) {
              sw.ta.t = progress;
              sw.ta.x = col(sw.a) + (col(sw.b) - col(sw.a)) * progress;
              sw.ta.y = row(sw.a) + (row(sw.b) - row(sw.a)) * progress;
            }
            if (bAlive) {
              sw.tb.t = progress;
              sw.tb.x = col(sw.b) + (col(sw.a) - col(sw.b)) * progress;
              sw.tb.y = row(sw.b) + (row(sw.a) - row(sw.b)) * progress;
            }
            keepSwaps.push(sw);
          }
        }
        this._swaps = keepSwaps;

        if (checkNormal.length) {
          const candidateGroups = matches(this.idleBoard());
          for (const sw of checkNormal) {
            const valid = candidateGroups.some(g => g.cells.has(sw.a) || g.cells.has(sw.b));
            if (valid) {
              this.moveCount++;
              preferred.push(sw.b, sw.a);
              this._dirtyIdle = true;
            } else {
              this.cells[sw.a] = sw.ta;
              this.cells[sw.b] = sw.tb;
              sw.ta.row = row(sw.a); sw.ta.col = col(sw.a);
              sw.ta.x = col(sw.b); sw.ta.y = row(sw.b);
              sw.ta.vy = 0; sw.ta.state = 'back'; sw.ta.t = 0;
              sw.tb.row = row(sw.b); sw.tb.col = col(sw.b);
              sw.tb.x = col(sw.a); sw.tb.y = row(sw.a);
              sw.tb.vy = 0; sw.tb.state = 'back'; sw.tb.t = 0;
              this._backs.push({ a: sw.a, b: sw.b, ta: sw.ta, tb: sw.tb, elapsedMs: 0 });
              events.push({ type: 'invalid', a: sw.a, b: sw.b });
            }
          }
        }
      }

      // 6. Match & direct combo resolution, then clear unmatched newly-idle chain tags
      if (this._dirtyIdle || directSwaps.length) {
        const groups = matches(this.idleBoard());
        this._dirtyIdle = false;
        if (groups.length || directSwaps.length) {
          this._resolveBundles(groups, preferred, directSwaps, events);
        }
        for (const tile of newlyIdle) {
          if (tile.state === 'idle') tile.chain = 0;
        }
      }

      // 7. Advance clearing tiles; vanish finished ones and propagate chain tags upwards
      if (this._clears.size) {
        const vanished = [];
        for (const [tile, info] of this._clears) {
          if (info.fresh) {
            info.fresh = false;
            continue;
          }
          info.elapsedMs += dt;
          if (info.elapsedMs >= LIVE.CLEAR_MS) {
            vanished.push({ tile, row: tile.row, col: tile.col, chain: info.chain });
          } else {
            tile.t = info.elapsedMs / LIVE.CLEAR_MS;
          }
        }
        if (vanished.length) {
          const gone = new Set();
          for (const v of vanished) {
            this._clears.delete(v.tile);
            if (this.cells[v.row * SIZE + v.col] === v.tile) {
              this.cells[v.row * SIZE + v.col] = null;
            }
            gone.add(v.tile);
          }
          this.tiles = this.tiles.filter(t => !gone.has(t));
          for (const v of vanished) {
            const c = v.col;
            for (let r = 0; r < v.row; r++) {
              const above = this.cells[r * SIZE + c];
              if (above && v.chain > above.chain) above.chain = v.chain;
            }
            if (v.chain > this._colChain[c]) this._colChain[c] = v.chain;
          }
          this._needMoveCheck = true;
        }
      }

      // 8. Logical drops and top spawns per column
      for (let c = 0; c < SIZE; c++) {
        for (let r = SIZE - 2; r >= 0; r--) {
          const tile = this.cells[r * SIZE + c];
          if (!tile || (tile.state !== 'idle' && tile.state !== 'fall')) continue;
          if (this.cells[(r + 1) * SIZE + c] !== null) continue;
          let dest = r + 1;
          while (dest + 1 < SIZE && this.cells[(dest + 1) * SIZE + c] === null) dest++;
          this.cells[r * SIZE + c] = null;
          this.cells[dest * SIZE + c] = tile;
          tile.row = dest;
          tile.state = 'fall';
          tile.t = 0;
          this._needMoveCheck = true;
        }
        let emptyTop = 0;
        while (emptyTop < SIZE && this.cells[emptyTop * SIZE + c] === null) emptyTop++;
        if (emptyTop > 0) {
          let topY = Infinity;
          for (let r = emptyTop; r < SIZE; r++) {
            const t = this.cells[r * SIZE + c];
            if (t && t.y < topY) topY = t.y;
          }
          for (let r = emptyTop - 1; r >= 0; r--) {
            const spawnY = Math.min(-1, topY - 1);
            const raw = this.engine.tile();
            const tile = {
              id: raw.id, type: raw.type, special: raw.special,
              row: r, col: c, x: c, y: spawnY, vy: 0,
              state: 'fall', chain: this._colChain[c], t: 0
            };
            this.cells[r * SIZE + c] = tile;
            this.tiles.push(tile);
            topY = spawnY;
          }
          this._needMoveCheck = true;
        }
      }

      // 9. Reset per-column chain when entire column is idle
      for (let c = 0; c < SIZE; c++) {
        let allIdle = true;
        for (let r = 0; r < SIZE; r++) {
          const t = this.cells[r * SIZE + c];
          if (!t || t.state !== 'idle') { allIdle = false; break; }
        }
        if (allIdle) {
          this._colChain[c] = 0;
          for (let r = 0; r < SIZE; r++) this.cells[r * SIZE + c].chain = 0;
        }
      }

      // 10. End-of-round and dead-board shuffle transitions
      if (this.status === 'ending') {
        if (this.settled() && !this._dirtyIdle) {
          this.status = 'over';
          events.push({ type: 'over' });
        }
      } else if (this.status === 'running' && this._needMoveCheck && !this._dirtyIdle && this.settled()) {
        this._needMoveCheck = false;
        if (!moves(this.cells).length) {
          this._startShuffle(events);
        }
      }
    }
    _resolveBundles(groups, preferred, directs, events) {
      const seeds = [];
      for (const g of groups) seeds.push({ groups: [g], directs: [] });
      for (const d of directs) seeds.push({ groups: [], directs: [d] });
      if (!seeds.length) return;

      const buildBundles = (seedList, feverBlast) => {
        const evaluate = b => {
          const res = resolveImpact(this.cells, b.groups, preferred, b.directs, feverBlast);
          const foot = new Set(res.hit);
          res.protectedCells.forEach(i => foot.add(i));
          return { res, foot };
        };
        const list = seedList.map(b => ({ ...b, ...evaluate(b) }));

        let merged = true;
        while (merged && list.length > 1) {
          merged = false;
          outer: for (let i = 0; i < list.length; i++) {
            for (let j = i + 1; j < list.length; j++) {
              let overlaps = false;
              for (const cell of list[j].foot) {
                if (list[i].foot.has(cell)) { overlaps = true; break; }
              }
              if (overlaps) {
                const combined = {
                  groups: [...list[i].groups, ...list[j].groups],
                  directs: [...list[i].directs, ...list[j].directs]
                };
                list[i] = { ...combined, ...evaluate(combined) };
                list.splice(j, 1);
                merged = true;
                break outer;
              }
            }
          }
        }
        return list;
      };

      let bundleFeverBlast = this.status === 'running' && this.feverMs > 0 && Boolean(LIVE.FEVER_BLAST);
      let items = buildBundles(seeds, bundleFeverBlast);

      while (items.length) {
        const item = items.shift();
        const { groups: bGroups, directs: bDirects, res } = item;
        let maxTag = 0;
        for (const g of bGroups) {
          for (const idx of g.cells) {
            const tile = this.cells[idx];
            if (tile && tile.chain > maxTag) maxTag = tile.chain;
          }
        }
        const chain = bGroups.length ? 1 + maxTag : 1;
        const direct = bDirects.length > 0;
        const running = this.status === 'running';
        const fever = running && this.feverMs > 0;
        const basePoints = res.hit.size * 10 * chain + res.created.length * 50;
        const points = fever ? Math.round(basePoints * LIVE.FEVER_SCORE) : basePoints;

        let sizeTime = 0, chainTime = 0, powerTime = 0, comboTime = 0;
        if (running) {
          sizeTime = bGroups.reduce((sum, g) => sum + Math.max(0, g.cells.size - 3), 0) * LIVE.TIME_PER_EXTRA;
          chainTime = Math.max(0, chain - LIVE.CHAIN_FREE) * LIVE.TIME_PER_CHAIN * (fever ? LIVE.FEVER_CHAIN_TIME : 1);
          powerTime = res.activated.length * LIVE.TIME_PER_POWER;
          for (const [a, b] of bDirects) {
            const ta = this.cells[a], tb = this.cells[b];
            if (!ta || !tb || ta.state === 'clear' || tb.state === 'clear') continue;
            if (ta.special && tb.special) {
              comboTime += (ta.special === 'color' && tb.special === 'color')
                ? LIVE.TIME_DOUBLE_COLOR
                : LIVE.TIME_COMBO;
            }
          }
        }
        const timeParts = { size: sizeTime, chain: chainTime, power: powerTime, combo: comboTime };
        const rawTime = sizeTime + chainTime + powerTime + comboTime;
        const efficiency = this.gainEfficiency();
        const bonusSeconds = running ? rawTime * efficiency : 0;

        const removed = [];
        for (const idx of res.hit) {
          const tile = this.cells[idx];
          if (!tile) continue;
          removed.push({ id: tile.id, index: idx, type: tile.type, special: tile.special });
          tile.state = 'clear';
          tile.t = 0;
          tile.vy = 0;
          tile.chain = 0;
          this._clears.set(tile, { elapsedMs: 0, chain, fresh: true });
        }

        const created = [];
        for (const { index, kind } of res.created) {
          const tile = this.cells[index];
          if (!tile) continue;
          tile.special = kind;
          if (kind === 'color') tile.type = -1;
          tile.state = 'idle';
          tile.t = 0;
          tile.vy = 0;
          tile.x = tile.col;
          tile.y = tile.row;
          tile.chain = 0;
          created.push({ id: tile.id, index, special: kind });
        }

        this.score += points;
        if (bonusSeconds > 0) {
          this.bonus += bonusSeconds;
          const cap = Math.max(0, LIVE.BANK_CAP);
          const room = Math.max(0, cap - this.bank);
          const added = Math.min(bonusSeconds, room);
          const overflow = bonusSeconds - added;
          if (added >= room && this.bank <= cap) this.bank = cap;
          else this.bank += added;
          if (overflow > 0) {
            this.score += Math.round(overflow * LIVE.OVERFLOW_POINTS * (fever ? LIVE.FEVER_SCORE : 1));
          }
        }
        if (chain > this.maxChain) this.maxChain = chain;
        this.created += created.length;
        this.activated += res.activated.length;
        this._needMoveCheck = true;

        events.push({
          type: 'clear',
          chain,
          points,
          bonusSeconds,
          timeParts,
          fever,
          removed,
          created,
          activated: res.activated,
          feverBlasts: res.feverBlasts,
          direct
        });

        if (running && this.feverMs <= 0) {
          const gain = (chain === 1 ? LIVE.MOMENTUM_MOVE : LIVE.MOMENTUM_CHAIN) * efficiency;
          this.momentum += gain;
          this._sinceClearMs = 0;
          if (this.momentum >= 1 - 1e-9) {
            if (LIVE.FEVER_MS > 0) {
              this.momentum = 0;
              this.feverMs = LIVE.FEVER_MS;
              this._drainBase = 0;
              this._drainStartMs = LIVE.MOMENTUM_GRACE_MS;
              this._lastMomentum = 0;
              events.push({ type: 'fever', on: true });
            } else {
              this.momentum = 1;
              this._drainBase = 1;
              this._drainStartMs = LIVE.MOMENTUM_GRACE_MS;
              this._lastMomentum = 1;
            }
          } else {
            this._drainBase = this.momentum;
            this._drainStartMs = LIVE.MOMENTUM_GRACE_MS;
            this._lastMomentum = this.momentum;
          }
        }

        const nextFeverBlast = this.status === 'running' && this.feverMs > 0 && Boolean(LIVE.FEVER_BLAST);
        if (nextFeverBlast && !bundleFeverBlast && items.length) {
          bundleFeverBlast = true;
          items = buildBundles(items.map(rem => ({ groups: rem.groups, directs: rem.directs })), true);
        }
      }
    }
    _startShuffle(events) {
      const shuffled = this.engine.shuffle(this.cells);
      const byId = new Map(this.tiles.map(t => [t.id, t]));
      const sameIds = shuffled.every(t => byId.has(t.id));
      const nextCells = new Array(64);
      const items = [];
      for (let i = 0; i < 64; i++) {
        const tile = sameIds ? byId.get(shuffled[i].id) : this.cells[i];
        const fromX = tile.x, fromY = tile.y;
        if (!sameIds) {
          tile.type = shuffled[i].type;
          tile.special = shuffled[i].special;
        }
        tile.row = row(i);
        tile.col = col(i);
        tile.vy = 0;
        tile.state = 'shuffle';
        tile.t = 0;
        tile.chain = 0;
        nextCells[i] = tile;
        items.push({ tile, fromX, fromY });
      }
      this.cells = nextCells;
      this._shuffle = { items, elapsedMs: 0 };
      events.push({ type: 'shuffle' });
    }
  }
  return { VERSION: '2.3.0', SIZE, TYPES, BASE_SECONDS, LIVE, Engine, Round, LiveRound, matches, moves, canSwap, adjacent, specialKind };
});
