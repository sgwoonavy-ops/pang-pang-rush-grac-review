'use strict';

(() => {
  const GAME_DURATION = 45000;
  const TRANSITION_DELAY = 190;
  const ROWS = 5;
  const COLS = 5;

  const COLORS = [
    { id: 'blue', name: '파랑', src: './assets/sprites/balloon-blue.webp' },
    { id: 'pink', name: '분홍', src: './assets/sprites/balloon-pink.webp' },
    { id: 'green', name: '초록', src: './assets/sprites/balloon-green.webp' },
    { id: 'purple', name: '보라', src: './assets/sprites/balloon-purple.webp' }
  ];

  const SCREENS = ['start', 'countdown', 'play', 'gameover', 'result'];
  const $ = (id) => document.getElementById(id);

  const state = {
    running: false,
    paused: false,
    transitioning: false,
    score: 0,
    combo: 0,
    maxCombo: 0,
    wave: 0,
    completedWaves: 0,
    perfects: 0,
    largestGroup: 0,
    wrongTaps: 0,
    trapHits: 0,
    gameStartedAt: 0,
    gameEndsAt: 0,
    pauseStartedAt: 0,
    waveStartedAt: 0,
    waveEndsAt: 0,
    waveDuration: 3000,
    currentTarget: COLORS[0],
    nextTarget: COLORS[2],
    cells: [],
    frameId: 0,
    gameOverTimerId: 0,
    resultUnlockTimerId: 0,
    bestScore: Number(localStorage.getItem('ppr-best-score') || 0),
    bestCombo: Number(localStorage.getItem('ppr-best-combo') || 0),
    lastSubmittedScore: null,
    scoreSubmitInFlight: false
  };

  const els = {
    app: $('app'),
    startScreen: $('startScreen'),
    countdownScreen: $('countdownScreen'),
    playScreen: $('playScreen'),
    gameoverScreen: $('gameoverScreen'),
    resultScreen: $('resultScreen'),
    startBtn: $('startBtn'),
    retryBtn: $('retryBtn'),
    homeBtn: $('homeBtn'),
    pauseBtn: $('pauseBtn'),
    resumeBtn: $('resumeBtn'),
    quitBtn: $('quitBtn'),
    settingsBtn: $('settingsBtn'),
    pauseOverlay: $('pauseOverlay'),
    infoModal: $('infoModal'),
    infoTitle: $('infoTitle'),
    infoText: $('infoText'),
    infoCloseBtn: $('infoCloseBtn'),
    countdownValue: $('countdownValue'),
    board: $('board'),
    boardMessage: $('boardMessage'),
    chainToast: $('chainToast'),
    gameTime: $('gameTime'),
    score: $('score'),
    combo: $('combo'),
    waveLabel: $('waveLabel'),
    waveTime: $('waveTime'),
    waveFill: $('waveFill'),
    currentTargetCard: $('currentTargetCard'),
    currentTargetImage: $('currentTargetImage'),
    nextTargetCard: $('nextTargetCard'),
    nextTargetImage: $('nextTargetImage'),
    bestScoreStart: $('bestScoreStart'),
    bestComboStart: $('bestComboStart'),
    finalScore: $('finalScore'),
    resultWaves: $('resultWaves'),
    resultPerfects: $('resultPerfects'),
    resultLargest: $('resultLargest'),
    resultMistakes: $('resultMistakes'),
    resultMessage: $('resultMessage'),
    bestBadge: $('bestBadge'),
    leaderboardBtnStart: $('leaderboardBtnStart'),
    leaderboardBtnResult: $('leaderboardBtnResult')
  };

  function applyTheme() {
    const theme = window.PPR_THEMES[window.PPR_ACTIVE_THEME];
    const root = document.documentElement;
    root.style.setProperty('--start-bg', `url("${theme.backgrounds.start}")`);
    root.style.setProperty('--countdown-bg', `url("${theme.backgrounds.countdown}")`);
    root.style.setProperty('--play-bg', `url("${theme.backgrounds.play}")`);
    root.style.setProperty('--result-bg', `url("${theme.backgrounds.result}")`);
  }

  function showScreen(name) {
    SCREENS.forEach((screen) => {
      const el = $(`${screen}Screen`);
      el.classList.toggle('is-active', screen === name);
    });
  }

  function randInt(min, max) {
    return Math.floor(min + Math.random() * (max - min + 1));
  }

  function choose(list) {
    return list[Math.floor(Math.random() * list.length)];
  }

  function elapsed(now) {
    return Math.max(0, now - state.gameStartedAt);
  }

  function activePalette(now) {
    return COLORS.slice(0, elapsed(now) < 15000 ? 3 : 4);
  }

  function getWaveDuration(now) {
    const e = elapsed(now);
    if (e < 10000) return 3000;
    if (e < 25000) return 2600;
    if (e < 38000) return 2300;
    return 2000;
  }

  function getTrapCount(now) {
    const e = elapsed(now);
    if (e < 7000) return 0;
    if (e < 26000) return Math.random() < 0.72 ? 1 : 0;
    return Math.random() < 0.68 ? 2 : 1;
  }

  function idx(row, col) {
    return row * COLS + col;
  }

  function rc(index) {
    return { row: Math.floor(index / COLS), col: index % COLS };
  }

  function buildBoard(now) {
    const palette = activePalette(now);
    const board = Array.from({ length: ROWS * COLS }, () => ({
      type: 'balloon',
      colorId: choose(palette).id,
      removed: false
    }));

    const targets = new Set();
    while (targets.size < randInt(5, 8)) targets.add(randInt(0, board.length - 1));
    targets.forEach((index) => { board[index].colorId = state.currentTarget.id; });

    const row = randInt(0, ROWS - 2);
    const col = randInt(0, COLS - 2);
    const guaranteed = [idx(row, col), idx(row, col + 1), idx(row + 1, col)];
    guaranteed.forEach((index) => {
      board[index] = { type: 'balloon', colorId: state.currentTarget.id, removed: false };
    });

    const protectedCells = new Set(guaranteed);
    const candidates = board.map((_, index) => index).filter((index) => !protectedCells.has(index));
    const traps = getTrapCount(now);
    for (let i = 0; i < traps && candidates.length; i += 1) {
      const position = randInt(0, candidates.length - 1);
      const index = candidates.splice(position, 1)[0];
      board[index] = { type: 'trap', colorId: null, removed: false };
    }

    let targetCount = board.filter((cell) => cell.type === 'balloon' && cell.colorId === state.currentTarget.id).length;
    for (let i = 0; targetCount < 5 && i < board.length; i += 1) {
      if (board[i].type === 'balloon') {
        board[i].colorId = state.currentTarget.id;
        targetCount += 1;
      }
    }

    return board;
  }

  function getColor(id) {
    return COLORS.find((color) => color.id === id);
  }

  function renderBoard() {
    els.board.innerHTML = '';
    state.cells.forEach((cell, index) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = `cell${cell.removed ? ' is-empty' : ''}`;
      button.dataset.index = String(index);
      button.setAttribute('role', 'gridcell');

      if (!cell.removed) {
        const image = document.createElement('img');
        if (cell.type === 'trap') {
          image.src = './assets/sprites/sun-trap.webp';
          image.alt = '태양 함정';
        } else {
          const color = getColor(cell.colorId);
          image.src = color.src;
          image.alt = `${color.name} 물풍선`;
        }
        button.appendChild(image);
      }

      els.board.appendChild(button);
    });
  }

  function remainingTargets() {
    return state.cells.filter((cell) => !cell.removed && cell.type === 'balloon' && cell.colorId === state.currentTarget.id).length;
  }

  function connectedGroup(startIndex, colorId) {
    const result = [];
    const visited = new Set();
    const queue = [startIndex];

    while (queue.length) {
      const index = queue.shift();
      if (visited.has(index)) continue;
      visited.add(index);

      const cell = state.cells[index];
      if (!cell || cell.removed || cell.type !== 'balloon' || cell.colorId !== colorId) continue;

      result.push(index);
      const { row, col } = rc(index);
      if (row > 0) queue.push(idx(row - 1, col));
      if (row < ROWS - 1) queue.push(idx(row + 1, col));
      if (col > 0) queue.push(idx(row, col - 1));
      if (col < COLS - 1) queue.push(idx(row, col + 1));
    }

    return result;
  }

  function animateCells(indices, className) {
    indices.forEach((index) => {
      const element = els.board.children[index];
      if (!element) return;
      element.classList.remove(className);
      void element.offsetWidth;
      element.classList.add(className);
    });
  }

  function showBoardMessage(text) {
    els.boardMessage.textContent = text;
    els.boardMessage.classList.remove('show');
    void els.boardMessage.offsetWidth;
    els.boardMessage.classList.add('show');
  }

  function showChainToast(text, variant = 'normal') {
    els.chainToast.textContent = text;
    els.chainToast.classList.remove('show', 'is-wrong');
    if (variant === 'wrong') els.chainToast.classList.add('is-wrong');
    void els.chainToast.offsetWidth;
    els.chainToast.classList.add('show');
  }

  function groupScore(size) {
    return size * 100 + size * size * 24;
  }

  function updateStaticHud() {
    els.score.textContent = state.score.toLocaleString('ko-KR');
    els.combo.textContent = String(state.combo);
  }

  const TARGET_ACCENTS = {
    blue: ['#27aef2', '#effaff'],
    pink: ['#ff3e82', '#fff1f6'],
    green: ['#63cf3c', '#f2ffe9'],
    purple: ['#8756e8', '#f5efff']
  };

  function applyTargetAccent(element, colorId) {
    const [accent, soft] = TARGET_ACCENTS[colorId] || TARGET_ACCENTS.blue;
    element.style.setProperty('--target-accent', accent);
    element.style.setProperty('--target-soft', soft);
  }

  function updateTargets() {
    els.currentTargetImage.src = state.currentTarget.src;
    els.currentTargetImage.alt = `${state.currentTarget.name} 목표 풍선`;
    els.nextTargetImage.src = state.nextTarget.src;
    els.nextTargetImage.alt = `${state.nextTarget.name} 다음 목표 풍선`;
    els.waveLabel.textContent = `WAVE ${state.wave}`;

    applyTargetAccent(els.currentTargetCard, state.currentTarget.id);
    applyTargetAccent(els.nextTargetCard, state.nextTarget.id);
    els.currentTargetCard.classList.remove('target-pulse');
    void els.currentTargetCard.offsetWidth;
    els.currentTargetCard.classList.add('target-pulse');
  }

  function completeWave(now) {
    if (state.transitioning) return;
    state.transitioning = true;
    state.completedWaves += 1;
    state.perfects += 1;

    const remaining = Math.max(0, state.waveEndsAt - now);
    const ratio = remaining / state.waveDuration;
    const bonus = 500 + Math.floor(ratio * 300);
    state.score += bonus;
    updateStaticHud();
    showBoardMessage(`PERFECT! +${bonus.toLocaleString('ko-KR')}`);

    window.setTimeout(() => {
      if (state.running) startNextWave(performance.now());
    }, TRANSITION_DELAY);
  }

  function timeoutWave(now) {
    if (state.transitioning) return;
    state.transitioning = true;
    state.completedWaves += 1;
    showBoardMessage(`시간 초과 · ${remainingTargets()}개 남음`);
    window.setTimeout(() => {
      if (state.running) startNextWave(now + TRANSITION_DELAY);
    }, TRANSITION_DELAY);
  }

  function targetTap(index, now) {
    const group = connectedGroup(index, state.currentTarget.id);
    if (!group.length) return;

    // 연속 터치 시 같은 풍선 그룹이 중복 채점되는 것을 막기 위해
    // 점수 계산 전에 해당 그룹을 즉시 논리적으로 제거 상태로 잠급니다.
    group.forEach((groupIndex) => { state.cells[groupIndex].removed = true; });
    const waveWillComplete = remainingTargets() === 0;

    state.largestGroup = Math.max(state.largestGroup, group.length);
    state.combo += group.length;
    state.maxCombo = Math.max(state.maxCombo, state.combo);
    const gained = groupScore(group.length);
    state.score += gained;
    animateCells(group, 'pop');
    showChainToast(`${group.length} 연결 제거! +${gained.toLocaleString('ko-KR')}`);

    window.setTimeout(() => {
      renderBoard();
      updateStaticHud();
      if (waveWillComplete) completeWave(now);
    }, 145);
  }

  function lockCellInput(index, duration) {
    const cell = state.cells[index];
    if (!cell || cell.inputLocked) return false;
    cell.inputLocked = true;
    window.setTimeout(() => {
      if (state.cells[index] === cell) cell.inputLocked = false;
    }, duration);
    return true;
  }

  function wrongTap(index) {
    const cell = state.cells[index];
    if (!cell || cell.removed) return;

    // 오답 풍선도 터치 즉시 논리적으로 제거합니다.
    // 같은 풍선을 연타해 콤보 -3 / -50점이 중복 적용되는 것을 구조적으로 차단합니다.
    cell.removed = true;
    state.wrongTaps += 1;
    state.combo = Math.max(0, state.combo - 3);
    state.score = Math.max(0, state.score - 50);
    // 정답 풍선의 일반 POP과 확실히 구별되도록 오답 전용 이펙트를 사용합니다.
    // 빨간 X + 셀 흔들림/플래시 + MISS 토스트를 짧게 표시하되 게임 흐름은 멈추지 않습니다.
    animateCells([index], 'wrong-pop');
    updateStaticHud();
    showChainToast('MISS!  -50 · COMBO -3', 'wrong');

    window.setTimeout(() => {
      if (state.cells[index] === cell) renderBoard();
    }, 190);
  }

  function trapTap(index) {
    const cell = state.cells[index];
    if (!cell || cell.trapTriggered) return;

    // 태양 함정은 1회성입니다. 최초 터치 때만 콤보 0 + 시간 -2초를 적용하고 제거합니다.
    cell.trapTriggered = true;
    state.trapHits += 1;
    state.combo = 0;
    state.gameEndsAt = Math.max(performance.now(), state.gameEndsAt - 2000);
    animateCells([index], 'trap-hit');
    updateStaticHud();
    showBoardMessage('함정! 콤보 0 · -2초');

    window.setTimeout(() => {
      if (state.cells[index] === cell) {
        cell.removed = true;
        renderBoard();
      }
    }, 180);
  }

  function handleBoardPointer(event) {
    if (!state.running || state.paused || state.transitioning) return;
    event.preventDefault();
    const button = event.target.closest('.cell');
    if (!button || !els.board.contains(button)) return;
    const index = Number(button.dataset.index);
    const cell = state.cells[index];
    if (!cell || cell.removed) return;
    if (cell.type === 'trap') return trapTap(index);
    if (cell.colorId !== state.currentTarget.id) return wrongTap(index);
    targetTap(index, performance.now());
  }

  function startNextWave(now) {
    state.transitioning = false;
    state.wave += 1;
    state.currentTarget = state.nextTarget;
    const palette = activePalette(now);
    const candidates = palette.filter((color) => color.id !== state.currentTarget.id);
    state.nextTarget = choose(candidates.length ? candidates : palette);
    state.waveDuration = getWaveDuration(now);
    state.waveStartedAt = now;
    state.waveEndsAt = now + state.waveDuration;
    state.cells = buildBoard(now);
    renderBoard();
    updateTargets();
  }

  function updateLiveHud(now) {
    const gameRemaining = Math.max(0, state.gameEndsAt - now);
    const waveRemaining = Math.max(0, state.waveEndsAt - now);
    els.gameTime.textContent = (gameRemaining / 1000).toFixed(1);
    els.waveTime.textContent = (waveRemaining / 1000).toFixed(1);
    const ratio = state.waveDuration > 0 ? Math.max(0, Math.min(1, waveRemaining / state.waveDuration)) : 0;
    els.waveFill.style.transform = `scaleX(${ratio})`;
    els.waveFill.style.background = ratio < 0.25 ? '#ff7441' : 'linear-gradient(90deg,#ffe65a,#ffad12)';
  }

  function gameLoop(now) {
    if (state.running && !state.paused) {
      updateLiveHud(now);
      if (now >= state.gameEndsAt) endGame();
      else if (!state.transitioning && now >= state.waveEndsAt) timeoutWave(now);
    }
    state.frameId = requestAnimationFrame(gameLoop);
  }

  function resetRun(now) {
    Object.assign(state, {
      running: true,
      paused: false,
      transitioning: false,
      score: 0,
      combo: 0,
      maxCombo: 0,
      lastSubmittedScore: null,
      scoreSubmitInFlight: false,
      wave: 0,
      completedWaves: 0,
      perfects: 0,
      largestGroup: 0,
      wrongTaps: 0,
      trapHits: 0,
      gameStartedAt: now,
      gameEndsAt: now + GAME_DURATION
    });
    const initial = COLORS.slice(0, 3);
    state.currentTarget = choose(initial);
    state.nextTarget = choose(initial.filter((color) => color.id !== state.currentTarget.id));
    updateStaticHud();
  }

  function runCountdown() {
    hideResultBanner();
    showScreen('countdown');
    const values = ['3', '2', '1', 'START!'];
    let index = 0;
    els.countdownValue.textContent = values[0];

    const timer = window.setInterval(() => {
      index += 1;
      if (index >= values.length) {
        window.clearInterval(timer);
        const now = performance.now();
        resetRun(now);
        showScreen('play');
        startNextWave(now);
        return;
      }
      els.countdownValue.textContent = values[index];
      els.countdownValue.style.animation = 'none';
      void els.countdownValue.offsetWidth;
      els.countdownValue.style.animation = '';
    }, 650);
  }

  function getTossAds() {
    return window.PPR_TOSS_ADS || null;
  }

  function hideResultBanner() {
    try {
      getTossAds()?.hideBanner?.();
    } catch (error) {
      console.warn('[TossAds] hide banner error:', error);
    }
  }

  function showResultBanner() {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => {
        const ads = getTossAds();
        if (!ads) {
          console.warn('[TossAds] bridge not ready');
          return;
        }
        void ads.showResultBanner().then((result) => {
          if (!result?.ok) console.warn('[TossAds] banner unavailable:', result);
        }).catch((error) => {
          console.warn('[TossAds] banner error:', error);
        });
      });
    });
  }

  function getGameCenter() {
    return window.PPR_GAME_CENTER || null;
  }

  function describeGameCenterFailure(result) {
    if (!result) return '게임센터 연결 상태를 확인할 수 없습니다.';
    if (result.reason === 'unsupported') {
      return result.message || '현재 토스 앱 버전에서는 게임센터를 지원하지 않습니다.';
    }

    const message = result.error?.message || '';
    if (/LeaderBoard not found/i.test(message)) {
      return '미니앱 정보 승인 및 게임 리더보드 설정이 완료된 뒤 이용할 수 있습니다.';
    }
    if (/profile/i.test(message)) {
      return '게임 프로필 준비 후 다시 시도해 주세요.';
    }

    return '게임센터를 여는 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.';
  }

  async function submitFinalScoreToLeaderboard(score) {
    const gameCenter = getGameCenter();
    if (!gameCenter || state.scoreSubmitInFlight) return;

    const normalizedScore = Math.max(0, Math.floor(Number(score) || 0));
    if (state.lastSubmittedScore === normalizedScore) return;

    state.scoreSubmitInFlight = true;
    try {
      const result = await gameCenter.submitScore(normalizedScore);
      if (result?.ok) {
        state.lastSubmittedScore = normalizedScore;
        console.info('[GameCenter] score submitted:', normalizedScore);
      } else {
        console.warn('[GameCenter] score submit skipped/failed:', result);
      }
    } catch (error) {
      console.warn('[GameCenter] score submit error:', error);
    } finally {
      state.scoreSubmitInFlight = false;
    }
  }

  async function openLeaderboard() {
    const gameCenter = getGameCenter();
    if (!gameCenter) {
      showInfo('전체 랭킹', '게임센터 모듈을 준비 중입니다. 잠시 후 다시 시도해 주세요.');
      return;
    }

    try {
      const result = await gameCenter.openLeaderboard();
      if (!result?.ok) {
        showInfo('전체 랭킹', describeGameCenterFailure(result));
        console.warn('[GameCenter] open leaderboard failed:', result);
      }
    } catch (error) {
      console.warn('[GameCenter] open leaderboard error:', error);
      showInfo('전체 랭킹', '게임센터를 여는 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    }
  }

  function setResultActionsEnabled(enabled) {
    [els.retryBtn, els.leaderboardBtnResult, els.homeBtn].forEach((button) => {
      button.disabled = !enabled;
      button.setAttribute('aria-disabled', String(!enabled));
    });
  }

  function showFinalResult() {
    showScreen('result');
    showResultBanner();

    // 별도의 게임 종료 화면이 마지막 플레이 터치를 이미 흡수하므로,
    // 결과 화면으로 전환되는 순간부터 버튼을 즉시 사용할 수 있게 합니다.
    window.clearTimeout(state.resultUnlockTimerId);
    setResultActionsEnabled(true);
  }

  function endGame() {
    if (!state.running) return;
    state.running = false;
    state.transitioning = false;

    const isBest = state.score > state.bestScore;
    if (isBest) {
      state.bestScore = state.score;
      localStorage.setItem('ppr-best-score', String(state.bestScore));
    }
    if (state.maxCombo > state.bestCombo) {
      state.bestCombo = state.maxCombo;
      localStorage.setItem('ppr-best-combo', String(state.bestCombo));
    }

    els.finalScore.textContent = state.score.toLocaleString('ko-KR');
    els.resultWaves.textContent = String(state.completedWaves);
    els.resultPerfects.textContent = String(state.perfects);
    els.resultLargest.textContent = String(state.largestGroup);
    els.resultMistakes.textContent = `${state.wrongTaps} / ${state.trapHits}`;
    els.bestBadge.classList.toggle('is-hidden', !isBest);
    els.resultMessage.textContent = isBest
      ? '최고 기록 경신! 다시 한 번 기록을 높여보세요.'
      : `최고 기록까지 ${Math.max(0, state.bestScore - state.score).toLocaleString('ko-KR')}점 남았습니다.`;

    updateBestRecords();

    // 결과 화면으로 즉시 넘어가지 않고 별도 게임 종료 화면을 먼저 보여줍니다.
    // 마지막 연타가 결과 버튼을 의도치 않게 누르는 문제를 차단합니다.
    hideResultBanner();
    setResultActionsEnabled(false);
    showScreen('gameover');
    window.clearTimeout(state.gameOverTimerId);
    state.gameOverTimerId = window.setTimeout(showFinalResult, 1150);

    // 실제 게임 종료 시점에 최종 점수를 토스 게임센터로 제출합니다.
    // 미지원/미승인 환경에서 실패해도 게임 종료/결과 화면은 정상 유지됩니다.
    void submitFinalScoreToLeaderboard(state.score);
  }

  function updateBestRecords() {
    els.bestScoreStart.textContent = state.bestScore.toLocaleString('ko-KR');
    els.bestComboStart.textContent = String(state.bestCombo);
  }

  function pauseGame() {
    if (!state.running || state.paused) return;
    state.paused = true;
    state.pauseStartedAt = performance.now();
    els.pauseOverlay.classList.remove('is-hidden');
  }

  function resumeGame() {
    if (!state.paused) return;
    const now = performance.now();
    const pausedFor = now - state.pauseStartedAt;
    state.gameEndsAt += pausedFor;
    state.waveEndsAt += pausedFor;
    state.paused = false;
    els.pauseOverlay.classList.add('is-hidden');
  }

  function goHome() {
    window.clearTimeout(state.gameOverTimerId);
    window.clearTimeout(state.resultUnlockTimerId);
    setResultActionsEnabled(true);
    hideResultBanner();
    state.running = false;
    state.paused = false;
    els.pauseOverlay.classList.add('is-hidden');
    updateBestRecords();
    showScreen('start');
  }

  function autoPauseForBackground() {
    // 홈 제스처, 앱 전환, 잠금 등으로 WebView가 가려졌을 때
    // 45초 타이머가 계속 흘러 랭킹 공정성이 깨지는 것을 방지합니다.
    if (state.running && !state.paused) pauseGame();
  }

  function showInfo(title, text) {
    els.infoTitle.textContent = title;
    els.infoText.textContent = text;
    els.infoModal.classList.remove('is-hidden');
  }

  function bindPress(element, handler) {
    let locked = false;
    const activate = (event) => {
      event.preventDefault();
      if (locked) return;
      locked = true;
      handler(event);
      window.setTimeout(() => { locked = false; }, 250);
    };
    element.addEventListener('pointerup', activate, { passive: false });
    element.addEventListener('click', activate);
  }

  applyTheme();
  updateBestRecords();
  els.board.addEventListener('pointerdown', handleBoardPointer, { passive: false });
  bindPress(els.startBtn, runCountdown);
  bindPress(els.retryBtn, runCountdown);
  bindPress(els.homeBtn, goHome);
  bindPress(els.pauseBtn, pauseGame);
  bindPress(els.resumeBtn, resumeGame);
  bindPress(els.quitBtn, goHome);
  bindPress(els.settingsBtn, () => showInfo('설정', '음원과 진동 설정은 오디오 적용 단계에서 연결합니다.'));
  bindPress(els.leaderboardBtnStart, () => { void openLeaderboard(); });
  bindPress(els.leaderboardBtnResult, () => { void openLeaderboard(); });
  bindPress(els.infoCloseBtn, () => els.infoModal.classList.add('is-hidden'));

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) autoPauseForBackground();
  });
  window.addEventListener('pagehide', autoPauseForBackground);

  state.frameId = requestAnimationFrame(gameLoop);
})();
