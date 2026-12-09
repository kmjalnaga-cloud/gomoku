(function () {
  'use strict';

  const N = 15;
  const EMPTY = 0, BLACK = 1, WHITE = 2;
  const STAR_POINTS = [[3, 3], [3, 11], [11, 3], [11, 11], [7, 7]];
  const LEVEL_NAMES = { 1: '하수', 2: '중수', 3: '고수', 4: '최고수' };
  const COLOR_NAME = { [BLACK]: '흑돌', [WHITE]: '백돌' };
  const NEW_STONE_MS = 3600; // 방금 둔 돌이 커져서 반짝이는 시간

  // ---------- 상태 ----------
  let board = new Array(N * N).fill(EMPTY);
  let history = [];   // [{ idx, color }]
  let redoStack = []; // 연습 모드 앞으로가기용
  let mode = null;    // 'pvp' | 'practice' | 'ai'
  let level = 2;
  let turn = BLACK;
  let gameOver = false;
  let aiThinking = false;
  let stoneEls = {};  // idx -> element
  let ghostEl = null;
  let gameResult = null; // null = 진행 중, BLACK/WHITE = 승자, 0 = 무승부
  let savedId = null;    // 이 판이 저장된 기보 id (다시 저장하면 덮어씀)
  let replay = null;     // 복기 중: { record, pos, showNum }
  const STORAGE_KEY = 'gomoku.records.v1';

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menuEl = $('menu'), gameEl = $('game'), boardEl = $('board');
  const levelSelectEl = $('levelSelect');
  const statusEl = $('status'), modeLabelEl = $('modeLabel');
  const undoBtn = $('undoBtn'), redoBtn = $('redoBtn');
  const recordsEl = $('records'), recordListEl = $('recordList');
  const overlayEl = $('overlay'), resultTitleEl = $('resultTitle'), resultTextEl = $('resultText');

  // ---------- 보드 그리기 ----------
  function pos(i) { return ((i + 0.5) / N) * 100; }

  function drawGrid() {
    const ns = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(ns, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + N + ' ' + N);
    for (let i = 0; i < N; i++) {
      const p = i + 0.5;
      const h = document.createElementNS(ns, 'line');
      h.setAttribute('x1', 0.5); h.setAttribute('x2', N - 0.5);
      h.setAttribute('y1', p); h.setAttribute('y2', p);
      const v = document.createElementNS(ns, 'line');
      v.setAttribute('y1', 0.5); v.setAttribute('y2', N - 0.5);
      v.setAttribute('x1', p); v.setAttribute('x2', p);
      const w = (i === 0 || i === N - 1) ? 0.06 : 0.035;
      [h, v].forEach(l => { l.setAttribute('stroke', '#4a3418'); l.setAttribute('stroke-width', w); svg.appendChild(l); });
    }
    for (const [r, c] of STAR_POINTS) {
      const dot = document.createElementNS(ns, 'circle');
      dot.setAttribute('cx', c + 0.5); dot.setAttribute('cy', r + 0.5);
      dot.setAttribute('r', 0.12); dot.setAttribute('fill', '#4a3418');
      svg.appendChild(dot);
    }
    boardEl.innerHTML = '';
    boardEl.appendChild(svg);
  }

  function makeStone(idx, color, extraClass) {
    const el = document.createElement('div');
    el.className = 'stone ' + (color === BLACK ? 'black' : 'white') + (extraClass ? ' ' + extraClass : '');
    el.style.left = pos(idx % N) + '%';
    el.style.top = pos((idx / N) | 0) + '%';
    return el;
  }

  function renderAll() {
    drawGrid();
    stoneEls = {};
    ghostEl = null;
    for (let i = 0; i < N * N; i++) {
      if (board[i]) {
        const el = makeStone(i, board[i]);
        boardEl.appendChild(el);
        stoneEls[i] = el;
      }
    }
    markLast(false);
  }

  // 마지막 수 표시. animate = true 이면 반짝이는 효과
  function markLast(animate) {
    Object.values(stoneEls).forEach(el => el.classList.remove('last'));
    const last = history[history.length - 1];
    if (!last) return;
    const el = stoneEls[last.idx];
    if (!el) return;
    el.classList.add('last');
    if (animate) {
      el.classList.add('new');
      setTimeout(() => el.classList.remove('new'), NEW_STONE_MS);
    }
  }

  // ---------- 상태 표시 ----------
  // 상태 표시: 차례에 따라 색이 바뀌는 배지
  function setStatus(color, text) {
    statusEl.className = 'status' + (color === BLACK ? ' turn-black' : color === WHITE ? ' turn-white' : '');
    statusEl.innerHTML = (color ? '<span class="dot ' + (color === BLACK ? 'black' : 'white') + '"></span> ' : '') + text;
  }

  function updateStatus() {
    const n = history.length;
    if (gameOver) {
      setStatus(null, '게임 종료 (' + n + '수)');
    } else if (mode === 'ai' && aiThinking) {
      setStatus(WHITE, '컴퓨터(백돌) 차례 · 생각 중...');
    } else if (mode === 'ai') {
      setStatus(BLACK, '내 차례 (흑돌) · ' + (n + 1) + '수째');
    } else if (mode === 'practice') {
      setStatus(BLACK, '흑돌 차례 (연습) · ' + (n + 1) + '수째');
    } else {
      setStatus(turn, COLOR_NAME[turn] + ' 차례 · ' + (n + 1) + '수째');
    }
    undoBtn.disabled = history.length === 0;
    redoBtn.disabled = redoStack.length === 0;
    boardEl.classList.toggle('locked', aiThinking);
  }

  // ---------- 승리 판정 ----------
  function findFive(idx) {
    const color = board[idx];
    const r = (idx / N) | 0, c = idx % N;
    for (const [dr, dc] of [[0, 1], [1, 0], [1, 1], [1, -1]]) {
      const line = [idx];
      for (let k = 1; ; k++) {
        const rr = r + dr * k, cc = c + dc * k;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N || board[rr * N + cc] !== color) break;
        line.push(rr * N + cc);
      }
      for (let k = 1; ; k++) {
        const rr = r - dr * k, cc = c - dc * k;
        if (rr < 0 || rr >= N || cc < 0 || cc >= N || board[rr * N + cc] !== color) break;
        line.push(rr * N + cc);
      }
      if (line.length >= 5) return line;
    }
    return null;
  }

  function winnerName(color) {
    if (mode === 'ai') return color === BLACK ? '플레이어(흑돌)가' : '컴퓨터(백돌)가';
    return color === BLACK ? '흑돌이' : '백돌이';
  }

  function showResult(title, text, isDraw) {
    resultTitleEl.textContent = title;
    resultTitleEl.classList.toggle('draw', !!isDraw);
    resultTextEl.textContent = text;
    overlayEl.classList.remove('hidden');
  }

  // ---------- 착수 ----------
  function place(idx, color) {
    board[idx] = color;
    history.push({ idx, color });
    const el = makeStone(idx, color);
    boardEl.appendChild(el);
    stoneEls[idx] = el;
    markLast(true);

    const five = findFive(idx);
    if (five) {
      gameOver = true;
      gameResult = color;
      five.forEach(i => stoneEls[i] && stoneEls[i].classList.add('win'));
      updateStatus();
      setTimeout(() => showResult('승리', winnerName(color) + ' 이겼습니다!'), 700);
      return true;
    }
    if (history.length === N * N) {
      gameOver = true;
      gameResult = 0;
      updateStatus();
      setTimeout(() => showResult('무승부', '둘 곳이 없습니다.', true), 500);
      return true;
    }
    return false;
  }

  function onBoardClick(e) {
    if (gameOver || aiThinking || !mode || mode === 'replay') return;
    const idx = eventToIdx(e);
    if (idx < 0 || board[idx] !== EMPTY) return;
    removeGhost();

    if (mode === 'practice') {
      redoStack = [];
      place(idx, BLACK);
      updateStatus();
      return;
    }

    const ended = place(idx, turn);
    if (ended) return;
    turn = turn === BLACK ? WHITE : BLACK;
    updateStatus();

    if (mode === 'ai' && turn === WHITE) aiMove();
  }

  function aiMove() {
    aiThinking = true;
    updateStatus();
    const thinkDelay = 350 + Math.random() * 300;
    const gameId = currentGameId;
    setTimeout(() => {
      if (gameId !== currentGameId) return;
      const idx = GomokuAI.chooseMove(board, WHITE, level);
      if (gameId !== currentGameId) return;
      aiThinking = false;
      const ended = place(idx, WHITE);
      if (!ended) turn = BLACK;
      updateStatus();
    }, thinkDelay);
  }

  function eventToIdx(e) {
    const rect = boardEl.getBoundingClientRect();
    const cell = rect.width / N;
    const c = Math.floor((e.clientX - rect.left) / cell);
    const r = Math.floor((e.clientY - rect.top) / cell);
    if (r < 0 || r >= N || c < 0 || c >= N) return -1;
    return r * N + c;
  }

  // ---------- 마우스 미리보기 ----------
  function removeGhost() { if (ghostEl) { ghostEl.remove(); ghostEl = null; } }

  function onBoardMove(e) {
    if (gameOver || aiThinking || !mode || mode === 'replay' || e.pointerType === 'touch') { removeGhost(); return; }
    const idx = eventToIdx(e);
    if (idx < 0 || board[idx] !== EMPTY) { removeGhost(); return; }
    const color = mode === 'practice' ? BLACK : turn;
    if (ghostEl && ghostEl.dataset.idx === String(idx) && ghostEl.dataset.color === String(color)) return;
    removeGhost();
    ghostEl = makeStone(idx, color, 'ghost');
    ghostEl.dataset.idx = idx;
    ghostEl.dataset.color = color;
    boardEl.appendChild(ghostEl);
  }

  // ---------- 연습 모드: 뒤로가기 / 앞으로가기 ----------
  function removeLast() {
    const last = history.pop();
    board[last.idx] = EMPTY;
    if (stoneEls[last.idx]) { stoneEls[last.idx].remove(); delete stoneEls[last.idx]; }
    return last;
  }

  // 뒤로가기: 연습은 1수, 2인은 1수, 컴퓨터 대결은 (컴퓨터 수 + 내 수) 를 되돌림
  function undo() {
    if (!mode || mode === 'replay' || !history.length) return;
    removeGhost();
    if (mode === 'practice') {
      redoStack.push(removeLast());
    } else if (mode === 'pvp') {
      turn = removeLast().color;
    } else {
      if (aiThinking) { currentGameId++; aiThinking = false; } // 생각 중이면 취소
      if (history[history.length - 1].color === WHITE) removeLast();
      if (history.length) removeLast();
      turn = BLACK;
    }
    if (gameOver) {
      gameOver = false;
      gameResult = null;
      overlayEl.classList.add('hidden');
      Object.values(stoneEls).forEach(el => el.classList.remove('win'));
    }
    markLast(false);
    updateStatus();
  }

  function redo() {
    if (mode !== 'practice' || !redoStack.length || gameOver) return;
    const next = redoStack.pop();
    place(next.idx, next.color);
    updateStatus();
  }

  // ---------- 게임 시작 / 메뉴 ----------
  let currentGameId = 0;

  // initMoves: 불러온 기보에서 이어 둘 때의 수 목록 [[idx, color], ...]
  function startGame(newMode, newLevel, initMoves) {
    mode = newMode;
    if (newLevel) level = newLevel;
    currentGameId++;
    board = new Array(N * N).fill(EMPTY);
    history = [];
    redoStack = [];
    turn = BLACK;
    gameOver = false;
    gameResult = null;
    savedId = null;
    replay = null;
    aiThinking = false;
    overlayEl.classList.add('hidden');
    boardEl.classList.remove('replay');
    setControls(mode);

    modeLabelEl.textContent =
      mode === 'pvp' ? '2인 대전' :
      mode === 'practice' ? '연습 모드' :
      '컴퓨터 대결 · ' + LEVEL_NAMES[level];
    $('closeBtn').textContent = '판 보기 / 되돌리기';

    menuEl.classList.add('hidden');
    recordsEl.classList.add('hidden');
    gameEl.classList.remove('hidden');
    if (initMoves && initMoves.length) {
      initMoves.forEach(([idx, color]) => { board[idx] = color; history.push({ idx, color }); });
      turn = initMoves[initMoves.length - 1][1] === BLACK ? WHITE : BLACK;
    }
    renderAll();
    updateStatus();
    if (mode === 'ai' && turn === WHITE) aiMove();
  }

  function setControls(m) {
    document.querySelectorAll('.practice-only').forEach(el => el.classList.toggle('hidden', m !== 'practice'));
    document.querySelectorAll('.play-only').forEach(el => el.classList.toggle('hidden', m === 'replay'));
    document.querySelectorAll('.replay-only').forEach(el => el.classList.toggle('hidden', m !== 'replay'));
  }

  // ---------- 기보 저장 ----------
  function loadRecords() {
    try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
    catch (e) { return []; }
  }
  function storeRecords(list) {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(list)); return true; }
    catch (e) { return false; }
  }

  function modeTitle(m, lv) {
    return m === 'pvp' ? '2인 대전' : m === 'practice' ? '연습' : '컴퓨터 대결(' + LEVEL_NAMES[lv] + ')';
  }
  function resultText(r, m) {
    if (r === null || r === undefined) return '진행 중';
    if (r === 0) return '무승부';
    if (m === 'ai') return r === BLACK ? '플레이어 승' : '컴퓨터 승';
    return r === BLACK ? '흑 승' : '백 승';
  }
  function formatDate(ts) {
    const d = new Date(ts), z = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '.' + z(d.getMonth() + 1) + '.' + z(d.getDate()) + ' ' + z(d.getHours()) + ':' + z(d.getMinutes());
  }

  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 1800);
  }

  function saveRecord() {
    if (!mode || mode === 'replay') return;
    if (!history.length) { toast('둔 수가 없어서 저장할 수 없어요.'); return; }
    const list = loadRecords();
    const rec = {
      id: savedId || Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      date: Date.now(),
      mode, level: mode === 'ai' ? level : null,
      result: gameResult,
      moves: history.map(h => [h.idx, h.color]),
    };
    const i = list.findIndex(r => r.id === rec.id);
    if (i >= 0) list[i] = rec; else list.unshift(rec);
    if (!storeRecords(list)) { toast('저장에 실패했어요.'); return; }
    const updated = savedId !== null;
    savedId = rec.id;
    toast(updated ? '기보를 갱신했습니다 (' + rec.moves.length + '수)' : '기보를 저장했습니다 (' + rec.moves.length + '수)');
  }

  // ---------- 기보 목록 ----------
  function showRecords() {
    currentGameId++;
    mode = null;
    replay = null;
    menuEl.classList.add('hidden');
    gameEl.classList.add('hidden');
    overlayEl.classList.add('hidden');
    recordsEl.classList.remove('hidden');
    renderRecordList();
  }

  function renderRecordList() {
    const list = loadRecords();
    recordListEl.innerHTML = '';
    $('recordEmpty').classList.toggle('hidden', list.length > 0);
    list.forEach(rec => {
      const li = document.createElement('li');
      li.className = 'record-item';
      const info = document.createElement('div');
      info.className = 'record-info';
      const t = document.createElement('div');
      t.className = 'record-title';
      t.textContent = modeTitle(rec.mode, rec.level) + ' · ' + resultText(rec.result, rec.mode);
      const meta = document.createElement('div');
      meta.className = 'record-meta';
      meta.textContent = formatDate(rec.date) + ' · ' + rec.moves.length + '수';
      info.append(t, meta);
      const view = document.createElement('button');
      view.className = 'btn';
      view.textContent = '복기';
      view.addEventListener('click', () => startReplay(rec));
      const cont = document.createElement('button');
      cont.className = 'btn';
      cont.textContent = '이어 두기';
      cont.addEventListener('click', () => openPicker(rec.moves));
      const del = document.createElement('button');
      del.className = 'btn del-btn';
      del.textContent = '삭제';
      del.addEventListener('click', () => {
        if (!confirm('이 기보를 삭제할까요?')) return;
        storeRecords(loadRecords().filter(r => r.id !== rec.id));
        renderRecordList();
      });
      li.append(info, view, cont, del);
      recordListEl.appendChild(li);
    });
  }

  // ---------- 복기 ----------
  function startReplay(rec) {
    mode = 'replay';
    replay = { record: rec, pos: rec.moves.length, showNum: true };
    gameOver = true;
    aiThinking = false;
    setControls('replay');
    boardEl.classList.add('replay');
    modeLabelEl.textContent = '복기 · ' + modeTitle(rec.mode, rec.level);
    recordsEl.classList.add('hidden');
    menuEl.classList.add('hidden');
    gameEl.classList.remove('hidden');
    renderReplay(false);
  }

  function renderReplay(animate) {
    const { record, pos: p, showNum } = replay;
    board = new Array(N * N).fill(EMPTY);
    history = [];
    for (let i = 0; i < p; i++) {
      const [idx, color] = record.moves[i];
      board[idx] = color;
      history.push({ idx, color });
    }
    drawGrid();
    stoneEls = {};
    ghostEl = null;
    history.forEach((h, i) => {
      const el = makeStone(h.idx, h.color, showNum ? 'has-num' : '');
      if (showNum) {
        const n = document.createElement('span');
        n.className = 'num';
        n.textContent = i + 1;
        el.appendChild(n);
      }
      boardEl.appendChild(el);
      stoneEls[h.idx] = el;
    });
    markLast(animate);
    // 마지막 수까지 왔으면 승리한 다섯 돌 표시
    if (p === record.moves.length && p > 0) {
      const five = findFive(record.moves[p - 1][0]);
      if (five) five.forEach(i => stoneEls[i].classList.add('win'));
    }
    const total = record.moves.length;
    if (p === total && (record.result !== null && record.result !== undefined)) {
      setStatus(null, p + ' / ' + total + '수 · ' + resultText(record.result, record.mode));
    } else {
      const next = p === 0 || record.moves[p - 1][1] === WHITE ? BLACK : WHITE;
      setStatus(next, p + ' / ' + total + '수 · 다음: ' + COLOR_NAME[next]);
    }
    $('firstBtn').disabled = $('prevBtn').disabled = p === 0;
    $('nextBtn').disabled = $('lastBtn').disabled = p === total;
    $('numToggleBtn').textContent = showNum ? '번호 숨기기' : '번호 보기';
  }

  // ---------- 불러와서 이어 두기 ----------
  let pickerMoves = null;

  function openPicker(moves) {
    // 이미 끝난 판(오목 완성)이면 이어 둘 수 없음
    const b = new Array(N * N).fill(EMPTY);
    moves.forEach(([idx, color]) => { b[idx] = color; });
    if (moves.length && GomokuAI.isFive(b, moves[moves.length - 1][0])) {
      toast('이미 승부가 난 판이에요. 복기에서 이전 수로 이동한 뒤 이어 두세요.');
      return;
    }
    if (moves.length >= N * N) { toast('빈 칸이 없어요.'); return; }
    pickerMoves = moves.slice();
    const next = !moves.length || moves[moves.length - 1][1] === WHITE ? '흑돌' : '백돌';
    $('pickerInfo').textContent = moves.length + '수까지 놓인 판에서 시작합니다 (다음 차례: ' + next + ')';
    $('pickerLevels').classList.add('hidden');
    document.querySelectorAll('.pick-btn').forEach(b => b.classList.remove('selected'));
    $('picker').classList.remove('hidden');
  }

  function closePicker() { $('picker').classList.add('hidden'); }

  function pickMode(m, lv) {
    const moves = pickerMoves;
    closePicker();
    startGame(m, lv, moves);
    const who = m === 'ai' ? (turn === WHITE ? '컴퓨터 차례부터' : '당신 차례부터')
      : m === 'practice' ? '흑돌 연습으로' : (turn === BLACK ? '흑돌 차례부터' : '백돌 차례부터');
    toast(moves.length + '수에서 이어 둡니다 · ' + who);
  }

  function replayGo(p) {
    if (!replay) return;
    const np = Math.max(0, Math.min(replay.record.moves.length, p));
    if (np === replay.pos) return;
    const forwardOne = np === replay.pos + 1;
    replay.pos = np;
    renderReplay(forwardOne);
  }

  function showMenu() {
    currentGameId++;
    mode = null;
    replay = null;
    aiThinking = false;
    overlayEl.classList.add('hidden');
    gameEl.classList.add('hidden');
    recordsEl.classList.add('hidden');
    menuEl.classList.remove('hidden');
    levelSelectEl.classList.add('hidden');
    document.querySelectorAll('.mode-btn').forEach(b => b.classList.remove('selected'));
  }

  // ---------- 이벤트 ----------
  document.querySelectorAll('.mode-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.mode;
      if (m === 'ai') {
        document.querySelectorAll('.mode-btn').forEach(b => b.classList.toggle('selected', b === btn));
        levelSelectEl.classList.remove('hidden');
        levelSelectEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
      } else {
        startGame(m);
      }
    });
  });
  document.querySelectorAll('.level-btn').forEach(btn => {
    btn.addEventListener('click', () => startGame('ai', Number(btn.dataset.level)));
  });

  boardEl.addEventListener('click', onBoardClick);
  boardEl.addEventListener('pointermove', onBoardMove);
  boardEl.addEventListener('pointerleave', removeGhost);
  undoBtn.addEventListener('click', undo);
  redoBtn.addEventListener('click', redo);
  $('restartBtn').addEventListener('click', () => startGame(mode));
  $('menuBtn').addEventListener('click', () => (mode === 'replay' ? showRecords() : showMenu()));
  $('saveBtn').addEventListener('click', saveRecord);
  $('overlaySaveBtn').addEventListener('click', saveRecord);
  $('recordsBtn').addEventListener('click', showRecords);
  $('recordsBackBtn').addEventListener('click', showMenu);
  $('firstBtn').addEventListener('click', () => replayGo(0));
  $('prevBtn').addEventListener('click', () => replayGo(replay.pos - 1));
  $('nextBtn').addEventListener('click', () => replayGo(replay.pos + 1));
  $('lastBtn').addEventListener('click', () => replayGo(Infinity));
  $('continueBtn').addEventListener('click', () => openPicker(replay.record.moves.slice(0, replay.pos)));
  document.querySelectorAll('.pick-btn').forEach(btn => {
    btn.addEventListener('click', () => {
      if (btn.dataset.mode === 'ai') {
        document.querySelectorAll('.pick-btn').forEach(b => b.classList.toggle('selected', b === btn));
        $('pickerLevels').classList.remove('hidden');
      } else {
        pickMode(btn.dataset.mode);
      }
    });
  });
  document.querySelectorAll('.pick-level').forEach(btn => {
    btn.addEventListener('click', () => pickMode('ai', Number(btn.dataset.level)));
  });
  $('pickerCancel').addEventListener('click', closePicker);
  $('numToggleBtn').addEventListener('click', () => { replay.showNum = !replay.showNum; renderReplay(false); });
  $('againBtn').addEventListener('click', () => startGame(mode));
  $('closeBtn').addEventListener('click', () => overlayEl.classList.add('hidden'));
  $('overlayMenuBtn').addEventListener('click', showMenu);

  document.addEventListener('keydown', (e) => {
    if (!mode) return;
    if (mode === 'replay') {
      if (e.key === 'ArrowLeft') replayGo(replay.pos - 1);
      if (e.key === 'ArrowRight') replayGo(replay.pos + 1);
      if (e.key === 'Home') replayGo(0);
      if (e.key === 'End') replayGo(Infinity);
      return;
    }
    if (e.key === 'ArrowLeft') undo();
    if (e.key === 'ArrowRight') redo();
  });
})();
