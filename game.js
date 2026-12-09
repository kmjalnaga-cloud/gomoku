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

  // ---------- DOM ----------
  const $ = (id) => document.getElementById(id);
  const menuEl = $('menu'), gameEl = $('game'), boardEl = $('board');
  const levelSelectEl = $('levelSelect');
  const statusEl = $('status'), modeLabelEl = $('modeLabel');
  const undoBtn = $('undoBtn'), redoBtn = $('redoBtn');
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
  function updateStatus() {
    if (gameOver) {
      statusEl.textContent = '게임 종료';
    } else if (mode === 'ai' && aiThinking) {
      statusEl.innerHTML = '<span class="dot white"></span> 컴퓨터가 생각 중...';
    } else if (mode === 'ai') {
      statusEl.innerHTML = '<span class="dot black"></span> 당신의 차례';
    } else if (mode === 'practice') {
      statusEl.innerHTML = '<span class="dot black"></span> 흑돌 연습 (' + history.length + '수)';
    } else {
      const cls = turn === BLACK ? 'black' : 'white';
      statusEl.innerHTML = '<span class="dot ' + cls + '"></span> ' + COLOR_NAME[turn] + ' 차례';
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
      five.forEach(i => stoneEls[i] && stoneEls[i].classList.add('win'));
      updateStatus();
      setTimeout(() => showResult('승리', winnerName(color) + ' 이겼습니다!'), 700);
      return true;
    }
    if (history.length === N * N) {
      gameOver = true;
      updateStatus();
      setTimeout(() => showResult('무승부', '둘 곳이 없습니다.', true), 500);
      return true;
    }
    return false;
  }

  function onBoardClick(e) {
    if (gameOver || aiThinking || !mode) return;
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
    if (gameOver || aiThinking || !mode || e.pointerType === 'touch') { removeGhost(); return; }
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
    if (!mode || !history.length) return;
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

  function startGame(newMode, newLevel) {
    mode = newMode;
    if (newLevel) level = newLevel;
    currentGameId++;
    board = new Array(N * N).fill(EMPTY);
    history = [];
    redoStack = [];
    turn = BLACK;
    gameOver = false;
    aiThinking = false;
    overlayEl.classList.add('hidden');

    modeLabelEl.textContent =
      mode === 'pvp' ? '2인 대전' :
      mode === 'practice' ? '연습 모드' :
      '컴퓨터 대결 · ' + LEVEL_NAMES[level];
    document.querySelectorAll('.practice-only').forEach(el => el.classList.toggle('hidden', mode !== 'practice'));
    $('closeBtn').textContent = '판 보기 / 되돌리기';

    menuEl.classList.add('hidden');
    gameEl.classList.remove('hidden');
    renderAll();
    updateStatus();
  }

  function showMenu() {
    currentGameId++;
    mode = null;
    aiThinking = false;
    overlayEl.classList.add('hidden');
    gameEl.classList.add('hidden');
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
  $('menuBtn').addEventListener('click', showMenu);
  $('againBtn').addEventListener('click', () => startGame(mode));
  $('closeBtn').addEventListener('click', () => overlayEl.classList.add('hidden'));
  $('overlayMenuBtn').addEventListener('click', showMenu);

  document.addEventListener('keydown', (e) => {
    if (!mode) return;
    if (e.key === 'ArrowLeft') undo();
    if (e.key === 'ArrowRight') redo();
  });
})();
