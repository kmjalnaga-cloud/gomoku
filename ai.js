// 오목 컴퓨터 AI
// 보드: 길이 N*N 배열, 0 = 빈칸, 1 = 흑, 2 = 백
(function (global) {
  'use strict';

  const N = 15;
  const DIRS = [[0, 1], [1, 0], [1, 1], [1, -1]];

  // 한 방향 패턴 종류
  const T = { NONE: 0, ONE: 1, TWO: 2, OPEN2: 3, THREE: 4, OPEN3: 5, FOUR: 6, OPEN4: 7, FIVE: 8 };
  const WEIGHT = [0, 2, 20, 120, 200, 2000, 2500, 50000, 1000000];

  // 우선순위 순서대로 검사 (X = 내 돌, _ = 빈칸, O = 상대 돌 또는 벽)
  const PATTERNS = [
    [T.FIVE, ['XXXXX']],
    [T.OPEN4, ['_XXXX_']],
    [T.FOUR, ['XXXX_', '_XXXX', 'XXX_X', 'X_XXX', 'XX_XX']],
    [T.OPEN3, ['_XXX__', '__XXX_', '_XX_X_', '_X_XX_']],
    [T.THREE, ['XXX__', '__XXX', 'XX_X_', '_X_XX', 'X_XX_', '_XX_X', 'X__XX', 'XX__X', 'X_X_X', '_XXX_']],
    [T.OPEN2, ['__XX__', '_XX__', '__XX_', '_X_X_', '_X__X_']],
  ];

  function inside(r, c) { return r >= 0 && r < N && c >= 0 && c < N; }

  function lineString(b, r, c, dr, dc, color) {
    let s = '';
    for (let k = -4; k <= 4; k++) {
      if (k === 0) { s += 'X'; continue; }
      const rr = r + dr * k, cc = c + dc * k;
      if (!inside(rr, cc)) { s += 'O'; continue; }
      const v = b[rr * N + cc];
      s += v === 0 ? '_' : (v === color ? 'X' : 'O');
    }
    return s;
  }

  function lineType(s) {
    for (const [type, list] of PATTERNS) {
      for (const p of list) if (s.includes(p)) return type;
    }
    // 그 외: 상대 돌 없는 5칸 창 안에 내 돌이 2개 이상이면 TWO
    let best = 0;
    for (let i = 0; i <= 4; i++) {
      const w = s.substr(i, 5);
      if (w.includes('O')) continue;
      let cnt = 0;
      for (const ch of w) if (ch === 'X') cnt++;
      if (cnt > best) best = cnt;
    }
    if (best >= 2) return T.TWO;
    if (best === 1) return T.ONE;
    return T.NONE;
  }

  // color 가 (r,c)에 두었을 때의 가치
  function cellScore(b, idx, color) {
    const r = (idx / N) | 0, c = idx % N;
    let total = 0, fours = 0, threes = 0;
    for (const [dr, dc] of DIRS) {
      const t = lineType(lineString(b, r, c, dr, dc, color));
      total += WEIGHT[t];
      if (t === T.FOUR || t === T.OPEN4) fours++;
      else if (t === T.OPEN3) threes++;
    }
    if (fours >= 2 || (fours >= 1 && threes >= 1)) total += 30000; // 4-4, 4-3
    else if (threes >= 2) total += 8000;                            // 3-3
    return total;
  }

  function isFive(b, idx) {
    const color = b[idx];
    if (!color) return false;
    const r = (idx / N) | 0, c = idx % N;
    for (const [dr, dc] of DIRS) {
      let cnt = 1;
      for (let k = 1; k < 5; k++) { const rr = r + dr * k, cc = c + dc * k; if (inside(rr, cc) && b[rr * N + cc] === color) cnt++; else break; }
      for (let k = 1; k < 5; k++) { const rr = r - dr * k, cc = c - dc * k; if (inside(rr, cc) && b[rr * N + cc] === color) cnt++; else break; }
      if (cnt >= 5) return true;
    }
    return false;
  }

  // 돌 주변 2칸 이내의 빈칸
  function candidates(b) {
    const mark = new Uint8Array(N * N);
    const list = [];
    let any = false;
    for (let i = 0; i < N * N; i++) {
      if (!b[i]) continue;
      any = true;
      const r = (i / N) | 0, c = i % N;
      for (let dr = -2; dr <= 2; dr++) for (let dc = -2; dc <= 2; dc++) {
        const rr = r + dr, cc = c + dc;
        if (!inside(rr, cc)) continue;
        const j = rr * N + cc;
        if (!b[j] && !mark[j]) { mark[j] = 1; list.push(j); }
      }
    }
    if (!any) return [((N / 2) | 0) * N + ((N / 2) | 0)];
    return list;
  }

  // 수 정렬: 공격 + 수비 점수
  function scoredMoves(b, me, defenseRate) {
    const opp = 3 - me;
    const moves = [];
    for (const idx of candidates(b)) {
      const atk = cellScore(b, idx, me);
      const def = cellScore(b, idx, opp);
      moves.push({ idx, atk, def, score: atk + def * defenseRate });
    }
    moves.sort((a, b2) => b2.score - a.score);
    return moves;
  }

  // 탐색용 후보 (강제수 처리)
  function searchMoves(b, me, width) {
    const moves = scoredMoves(b, me, 0.9);
    if (!moves.length) return moves;
    // 내가 바로 이길 수 있으면 그 수만
    const win = moves.find(m => m.atk >= WEIGHT[T.FIVE]);
    if (win) return [win];
    // 상대가 바로 이길 자리가 있으면 막는 수만
    const block = moves.filter(m => m.def >= WEIGHT[T.FIVE]);
    if (block.length) return block.slice(0, 1);
    // 내 열린 4를 만들 수 있으면 그 수만
    const open4 = moves.find(m => m.atk >= WEIGHT[T.OPEN4]);
    if (open4) return [open4];
    // 상대가 열린 4 / 4-3 / 4-4 를 만들 수 있으면: 막는 수 또는 내 4(강제수)만
    if (moves.some(m => m.def >= 30000)) {
      const forced = moves.filter(m => m.def >= 8000 || m.atk >= WEIGHT[T.FOUR]);
      if (forced.length) return forced.slice(0, width);
    }
    return moves.slice(0, width);
  }

  // 슬라이딩 5칸 창 평가
  const WINDOWS = (function () {
    const w = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      for (const [dr, dc] of DIRS) {
        const er = r + dr * 4, ec = c + dc * 4;
        if (!inside(er, ec)) continue;
        const cells = [];
        for (let k = 0; k < 5; k++) cells.push((r + dr * k) * N + (c + dc * k));
        w.push(cells);
      }
    }
    return w;
  })();
  const WIN_W = [0, 1, 12, 150, 1800, 1000000];

  function evaluate(b, me) {
    let mine = 0, theirs = 0;
    for (const cells of WINDOWS) {
      let m = 0, o = 0;
      for (let k = 0; k < 5; k++) {
        const v = b[cells[k]];
        if (v === me) m++; else if (v) o++;
      }
      if (m && !o) mine += WIN_W[m];
      else if (o && !m) theirs += WIN_W[o];
    }
    return mine * 1.15 - theirs; // 둘 차례인 쪽이 약간 유리
  }

  const WIN_SCORE = 10000000;

  function negamax(b, depth, alpha, beta, me, lastIdx, width) {
    if (lastIdx >= 0 && isFive(b, lastIdx)) return -WIN_SCORE - depth; // 상대가 방금 이김
    if (depth === 0) return evaluate(b, me);
    const moves = searchMoves(b, me, width);
    if (!moves.length) return 0;
    let best = -Infinity;
    for (const m of moves) {
      b[m.idx] = me;
      const v = -negamax(b, depth - 1, -beta, -alpha, 3 - me, m.idx, width);
      b[m.idx] = 0;
      if (v > best) best = v;
      if (best > alpha) alpha = best;
      if (alpha >= beta) break;
    }
    return best;
  }

  function pickRandom(arr) { return arr[(Math.random() * arr.length) | 0]; }

  /**
   * 컴퓨터의 수를 반환
   * level: 1 하수, 2 중수, 3 고수, 4 최고수
   */
  function chooseMove(board, me, level) {
    const b = Int8Array.from(board);

    if (level === 1) {
      // 하수: 공격 위주, 수비는 대충, 무작위성 큼
      const moves = scoredMoves(b, me, 0.25)
        .map(m => ({ ...m, score: m.score * (0.5 + Math.random()) + Math.random() * 300 }));
      moves.sort((a, c) => c.score - a.score);
      const win = moves.find(m => m.atk >= WEIGHT[T.FIVE]);
      if (win && Math.random() < 0.8) return win.idx;
      return pickRandom(moves.slice(0, 3)).idx;
    }

    if (level === 2) {
      // 중수: 탐욕적 선택, 약간의 무작위성
      const moves = scoredMoves(b, me, 0.85);
      const top = moves[0];
      const close = moves.filter(m => m.score >= top.score * 0.9).slice(0, 3);
      return pickRandom(close).idx;
    }

    // 고수 / 최고수: 알파-베타 탐색
    const depth = level === 3 ? 2 : 6;
    const width = level === 3 ? 8 : 8;
    const rootMoves = searchMoves(b, me, level === 3 ? 10 : 14);
    if (rootMoves.length === 1) return rootMoves[0].idx;

    let bestIdx = rootMoves[0].idx, bestVal = -Infinity;
    let alpha = -Infinity;
    for (const m of rootMoves) {
      b[m.idx] = me;
      const v = -negamax(b, depth - 1, -Infinity, -alpha, 3 - me, m.idx, width);
      b[m.idx] = 0;
      if (v > bestVal) { bestVal = v; bestIdx = m.idx; }
      if (v > alpha) alpha = v;
    }
    return bestIdx;
  }

  global.GomokuAI = { chooseMove, isFive, N };
})(typeof window !== 'undefined' ? window : globalThis);
