/**
 * ChineseChess - Main Application Controller
 * Coordinates board rendering, rules validation, AI Web Worker,
 * Coach Mode (eval bar, blunder guard, SVG hint arrows, handicaps),
 * Chinese notation history review, and localStorage preferences.
 */

import {
  INITIAL_FEN,
  HANDICAP_PRESETS,
  parseFen,
  toFen,
  positionKey,
  cloneState,
  findKing,
  isInCheck,
  pieceSide,
  oppositeSide,
  generateLegalMoves,
  applyMove,
  getGameStatus,
  getPresetFen,
} from './rules.js';
import { moveToChinese, formatMoveListText } from './notation.js';
import { XiangqiBoard } from './board.js';
import { SoundManager } from './sound.js';
import { EngineClient, DIFFICULTIES } from './engine-client.js';

const PREFS_KEY = 'chinesechess_prefs_v1';

class ChineseChessApp {
  constructor() {
    this.sound = new SoundManager();
    this.engine = new EngineClient();

    this.prefs = this._loadPrefs();

    // Game state
    this.initialFen = INITIAL_FEN;
    this.state = parseFen(INITIAL_FEN);
    this.history = []; // Array<{ stateBefore, stateAfter, move, notation, fenBefore, fenAfter }>
    this.positionCounts = new Map();
    this.viewIndex = -1; // -1 means live (latest), 0..history.length means viewing snapshot
    this.selectedSq = -1;
    this.legalForSelected = [];
    this.hintArrows = [];
    this.playerSide = 'w'; // resolved 'w' or 'b' for current game
    this.aiThinking = false;
    this.gameOver = false;
    this.pendingBlunder = null; // { prevState, prevEval, playedMove, bestMove, drop }
    this.lastEvalRedCp = 0;
    this.lastEvalMate = null;
    this.gameToken = 0; // increments on new game/undo to cancel stale async engine replies

    this._bindDom();
    this._initSelectors();
    this.board = new XiangqiBoard(this.dom.boardContainer, (sq) => this._onSquareClick(sq));

    this._syncUiFromPrefs();
    this._boot();
  }

  _loadPrefs() {
    const defaults = {
      mode: 'coach', // 'coach' | 'standard' | 'local'
      difficulty: 'coach_beginner',
      sideChoice: 'w', // 'w' | 'b' | 'random'
      handicap: 'standard',
      blunderGuard: true,
      blunderThreshold: 250,
    };
    try {
      const raw = localStorage.getItem(PREFS_KEY);
      if (raw) return { ...defaults, ...JSON.parse(raw) };
    } catch (_) {}
    return defaults;
  }

  _savePrefs() {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify(this.prefs));
    } catch (_) {}
  }

  _bindDom() {
    const $ = (id) => document.getElementById(id);
    this.dom = {
      modeTabs: document.querySelectorAll('.mode-tab'),
      btnSound: $('btnSound'),
      btnSettings: $('btnSettings'),
      evalBarV: $('evalBarVertical'),
      evalBarH: $('evalBarHorizontal'),
      evalFillV: $('evalFillV'),
      evalFillH: $('evalFillH'),
      evalTextV: $('evalTextV'),
      evalTextH: $('evalTextH'),
      evalTextTop: $('evalTextTop'),
      evalTextBottom: $('evalTextBottom'),
      turnDot: $('turnDot'),
      turnLabel: $('turnLabel'),
      checkBadge: $('checkBadge'),
      reviewBadge: $('reviewBadge'),
      engineStatus: $('engineStatus'),
      boardContainer: $('boardContainer'),
      hintBanner: $('hintBanner'),
      hintList: $('hintList'),
      btnCloseHint: $('btnCloseHint'),
      btnHint: $('btnHint'),
      btnUndo: $('btnUndo'),
      btnFlip: $('btnFlip'),
      btnRestart: $('btnRestart'),
      btnFenModal: $('btnFenModal'),
      modeBadge: $('modeBadge'),
      selectDifficulty: $('selectDifficulty'),
      difficultyDesc: $('difficultyDesc'),
      sideBtns: document.querySelectorAll('#sideSelector .seg-btn'),
      handicapRow: $('handicapRow'),
      selectHandicap: $('selectHandicap'),
      coachOptionsBox: $('coachOptionsBox'),
      chkBlunderGuard: $('chkBlunderGuard'),
      selectBlunderThreshold: $('selectBlunderThreshold'),
      btnApplyNewGame: $('btnApplyNewGame'),
      moveList: $('moveList'),
      btnBackToLive: $('btnBackToLive'),
      btnCopyNotation: $('btnCopyNotation'),
      btnStepStart: $('btnStepStart'),
      btnStepPrev: $('btnStepPrev'),
      btnStepNext: $('btnStepNext'),
      btnStepEnd: $('btnStepEnd'),
      // Modals
      blunderModal: $('blunderModal'),
      blunderMsg: $('blunderMsg'),
      blunderDetail: $('blunderDetail'),
      btnBlunderUndo: $('btnBlunderUndo'),
      btnBlunderProceed: $('btnBlunderProceed'),
      fenModal: $('fenModal'),
      fenTextarea: $('fenTextarea'),
      fenError: $('fenError'),
      btnCloseFenModal: $('btnCloseFenModal'),
      btnCopyFen: $('btnCopyFen'),
      btnLoadFen: $('btnLoadFen'),
      gameOverModal: $('gameOverModal'),
      gameOverIcon: $('gameOverIcon'),
      gameOverTitle: $('gameOverTitle'),
      gameOverDesc: $('gameOverDesc'),
      btnGameOverReview: $('btnGameOverReview'),
      btnGameOverNew: $('btnGameOverNew'),
      toast: $('toast'),
    };

    // Header mode tabs
    this.dom.modeTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        const mode = tab.dataset.mode;
        if (this.prefs.mode === mode) return;
        this.prefs.mode = mode;
        this._savePrefs();
        this._syncUiFromPrefs();
        this.startNewGame();
      });
    });

    // Sound toggle
    this.dom.btnSound.addEventListener('click', () => {
      const enabled = this.sound.toggle();
      this.dom.btnSound.textContent = enabled ? '🔊' : '🔇';
      this._toast(enabled ? '音效已开启' : '音效已静音');
    });

    // Scroll to settings on mobile
    this.dom.btnSettings.addEventListener('click', () => {
      document.querySelector('.side-panel').scrollIntoView({ behavior: 'smooth' });
    });

    // Difficulty
    this.dom.selectDifficulty.addEventListener('change', () => {
      this.prefs.difficulty = this.dom.selectDifficulty.value;
      this._savePrefs();
      this._updateDifficultyDesc();
    });

    // Side selector
    this.dom.sideBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        this.prefs.sideChoice = btn.dataset.side;
        this._savePrefs();
        this._syncUiFromPrefs();
      });
    });

    // Handicap
    this.dom.selectHandicap.addEventListener('change', () => {
      this.prefs.handicap = this.dom.selectHandicap.value;
      this._savePrefs();
    });

    // Blunder guard options
    this.dom.chkBlunderGuard.addEventListener('change', () => {
      this.prefs.blunderGuard = this.dom.chkBlunderGuard.checked;
      this._savePrefs();
    });
    this.dom.selectBlunderThreshold.addEventListener('change', () => {
      this.prefs.blunderThreshold = parseInt(this.dom.selectBlunderThreshold.value, 10) || 250;
      this._savePrefs();
    });

    // Primary buttons
    this.dom.btnApplyNewGame.addEventListener('click', () => this.startNewGame());
    this.dom.btnRestart.addEventListener('click', () => this.startNewGame());
    this.dom.btnFlip.addEventListener('click', () => this._flipBoard());
    this.dom.btnUndo.addEventListener('click', () => this._undoMove());
    this.dom.btnHint.addEventListener('click', () => this._requestHint());
    this.dom.btnCloseHint.addEventListener('click', () => this._clearHints());

    // History navigation
    this.dom.btnBackToLive.addEventListener('click', () => this._jumpToHistory(-1));
    this.dom.btnStepStart.addEventListener('click', () => this._jumpToHistory(0));
    this.dom.btnStepPrev.addEventListener('click', () => {
      const cur = this.viewIndex < 0 ? this.history.length : this.viewIndex;
      if (cur > 0) this._jumpToHistory(cur - 1);
    });
    this.dom.btnStepNext.addEventListener('click', () => {
      if (this.viewIndex < 0) return;
      if (this.viewIndex + 1 >= this.history.length) this._jumpToHistory(-1);
      else this._jumpToHistory(this.viewIndex + 1);
    });
    this.dom.btnStepEnd.addEventListener('click', () => this._jumpToHistory(-1));
    this.dom.btnCopyNotation.addEventListener('click', () => this._copyNotation());

    // Blunder modal
    this.dom.btnBlunderUndo.addEventListener('click', () => this._handleBlunderUndo());
    this.dom.btnBlunderProceed.addEventListener('click', () => this._handleBlunderProceed());

    // FEN modal
    this.dom.btnFenModal.addEventListener('click', () => this._openFenModal());
    this.dom.btnCloseFenModal.addEventListener('click', () => this.dom.fenModal.classList.add('hidden'));
    this.dom.fenModal.addEventListener('click', (e) => {
      if (e.target === this.dom.fenModal) this.dom.fenModal.classList.add('hidden');
    });
    this.dom.btnCopyFen.addEventListener('click', () => this._copyCurrentFen());
    this.dom.btnLoadFen.addEventListener('click', () => this._loadFenFromModal());

    // Game Over modal
    this.dom.btnGameOverReview.addEventListener('click', () => this.dom.gameOverModal.classList.add('hidden'));
    this.dom.btnGameOverNew.addEventListener('click', () => {
      this.dom.gameOverModal.classList.add('hidden');
      this.startNewGame();
    });
  }

  _initSelectors() {
    this.dom.selectDifficulty.innerHTML = DIFFICULTIES.map(
      (d) => `<option value="${d.id}">${d.name}</option>`
    ).join('');

    this.dom.selectHandicap.innerHTML = HANDICAP_PRESETS.map(
      (h) => `<option value="${h.id}">${h.name}</option>`
    ).join('');
  }

  _syncUiFromPrefs() {
    this.dom.btnSound.textContent = this.sound.enabled ? '🔊' : '🔇';

    this.dom.modeTabs.forEach((tab) => {
      const active = tab.dataset.mode === this.prefs.mode;
      tab.classList.toggle('active', active);
      tab.setAttribute('aria-selected', String(active));
    });

    const isCoach = this.prefs.mode === 'coach';
    const isLocal = this.prefs.mode === 'local';

    this.dom.modeBadge.className = `badge ${isCoach ? 'badge-coach' : isLocal ? 'badge-local' : 'badge-standard'}`;
    this.dom.modeBadge.textContent = isCoach ? '指导棋模式' : isLocal ? '双人同屏' : '自由对弈';

    this.dom.selectDifficulty.value = this.prefs.difficulty;
    this.dom.selectDifficulty.disabled = isLocal;
    this._updateDifficultyDesc();

    this.dom.sideBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.side === this.prefs.sideChoice);
      btn.disabled = isLocal;
    });

    this.dom.selectHandicap.value = this.prefs.handicap;
    this.dom.coachOptionsBox.classList.toggle('hidden', !isCoach);
    this.dom.chkBlunderGuard.checked = this.prefs.blunderGuard;
    this.dom.selectBlunderThreshold.value = String(this.prefs.blunderThreshold);

    // Show eval bar & hint button in coach/standard modes
    this.dom.evalBarV.classList.toggle('hidden', isLocal);
    this.dom.evalBarH.classList.toggle('hidden', isLocal);
    this.dom.btnHint.classList.toggle('hidden', isLocal);
  }

  _updateDifficultyDesc() {
    if (this.prefs.mode === 'local') {
      this.dom.difficultyDesc.textContent = '本地双人交替落子，严格校验中国象棋规则。';
      return;
    }
    const tier = DIFFICULTIES.find((d) => d.id === this.prefs.difficulty);
    this.dom.difficultyDesc.textContent = tier ? tier.desc : '';
  }

  async _boot() {
    this._setEngineStatus('正在初始化 AI 引擎...');
    try {
      const name = await this.engine.init();
      this._setEngineStatus(`引擎就绪 (${name.split(' ')[0]})`);
    } catch (err) {
      console.error('Engine init failed:', err);
      this._setEngineStatus('离线规则模式（引擎未加载）');
    }
    this.startNewGame();
  }

  startNewGame(customFen = null) {
    this.gameToken++;
    this.engine.stopCurrent();
    this.engine.newGame();
    this.aiThinking = false;
    this.gameOver = false;
    this.pendingBlunder = null;
    this.selectedSq = -1;
    this.legalForSelected = [];
    this.viewIndex = -1;
    this._clearHints();
    this.dom.blunderModal.classList.add('hidden');
    this.dom.gameOverModal.classList.add('hidden');

    // Resolve player side
    if (this.prefs.mode === 'local') {
      this.playerSide = 'w';
    } else if (this.prefs.sideChoice === 'random') {
      this.playerSide = Math.random() < 0.5 ? 'w' : 'b';
    } else {
      this.playerSide = this.prefs.sideChoice;
    }

    const aiSide = oppositeSide(this.playerSide);
    if (customFen) {
      this.initialFen = customFen;
    } else {
      this.initialFen = getPresetFen(this.prefs.handicap, aiSide);
    }

    this.state = parseFen(this.initialFen);
    this.history = [];
    this.positionCounts = new Map();
    this._recordPositionCount(this.state);

    // Orient board so player's side is at bottom
    const shouldFlip = this.prefs.mode !== 'local' && this.playerSide === 'b';
    this.board.setFlipped(shouldFlip);

    this.lastEvalRedCp = 0;
    this.lastEvalMate = null;
    this._updateEvalBar(0, null);
    this._renderAll();

    // Trigger initial evaluation or AI first move
    if (this.prefs.mode !== 'local' && this.engine.ready) {
      if (this.state.sideToMove !== this.playerSide) {
        this._triggerAiTurn();
      } else {
        this._refreshEvalInBackground();
      }
    }
  }

  _recordPositionCount(state) {
    const key = positionKey(state);
    this.positionCounts.set(key, (this.positionCounts.get(key) || 0) + 1);
  }

  _rebuildPositionCounts() {
    this.positionCounts = new Map();
    if (this.history.length === 0) {
      this._recordPositionCount(this.state);
      return;
    }
    this._recordPositionCount(this.history[0].stateBefore);
    for (const item of this.history) {
      this._recordPositionCount(item.stateAfter);
    }
  }

  _isViewingHistory() {
    return this.viewIndex >= 0 && this.viewIndex < this.history.length;
  }

  _getDisplayedState() {
    if (this.viewIndex === 0 && this.history.length > 0) {
      return this.history[0].stateBefore;
    }
    if (this._isViewingHistory()) {
      return this.history[this.viewIndex - 1].stateAfter;
    }
    return this.state;
  }

  _getDisplayedLastMove() {
    if (this.viewIndex === 0) return null;
    if (this._isViewingHistory()) return this.history[this.viewIndex - 1].move;
    return this.history.length > 0 ? this.history[this.history.length - 1].move : null;
  }

  _onSquareClick(sq) {
    if (this._isViewingHistory()) {
      this._toast('当前处于复盘浏览模式，请先点击“返回当前”继续对弈');
      return;
    }
    if (this.gameOver || this.aiThinking || this.pendingBlunder) return;
    if (this.prefs.mode !== 'local' && this.state.sideToMove !== this.playerSide) return;

    const piece = this.state.board[sq];

    // If clicking a legal destination for the currently selected piece
    const chosenMove = this.legalForSelected.find((m) => m.to === sq);
    if (chosenMove) {
      this._executePlayerMove(chosenMove);
      return;
    }

    // Select own piece
    if (piece && pieceSide(piece) === this.state.sideToMove) {
      this.selectedSq = sq;
      this.legalForSelected = generateLegalMoves(this.state, sq);
      this._renderBoardOnly();
    } else {
      this.selectedSq = -1;
      this.legalForSelected = [];
      this._renderBoardOnly();
    }
  }

  async _executePlayerMove(move) {
    const token = this.gameToken;
    const stateBefore = cloneState(this.state);
    const fenBefore = toFen(stateBefore);
    const notation = moveToChinese(stateBefore.board, move);
    const nextState = applyMove(stateBefore, move);
    const fenAfter = toFen(nextState);

    this.selectedSq = -1;
    this.legalForSelected = [];
    this._clearHints();

    // Commit move immediately so UI feels snappy
    this.state = nextState;
    this.history.push({ stateBefore, stateAfter: nextState, move, notation, fenBefore, fenAfter });
    this._recordPositionCount(nextState);

    const status = getGameStatus(this.state, this.positionCounts);
    if (status.inCheck) this.sound.playCheck();
    else if (move.captured) this.sound.playCapture();
    else this.sound.playMove();

    this._renderAll();

    if (status.over) {
      this._handleGameOver(status);
      return;
    }

    if (status.repetitionWarning) {
      this._toast('提示：同一局面已重复 2 次，再次重复将判和');
    }

    if (this.prefs.mode === 'local' || !this.engine.ready) return;

    // Coach Mode Blunder Detection before AI replies
    const checkBlunder = this.prefs.mode === 'coach' && this.prefs.blunderGuard;
    if (checkBlunder) {
      this.aiThinking = true;
      this._setEngineStatus('教练评估中...');
      try {
        const beforeAnalysis = await this.engine.analyzePosition(fenBefore, { depth: 4, movetime: 500, multiPV: 1 });
        if (token !== this.gameToken) return;
        const afterAnalysis = await this.engine.analyzePosition(fenAfter, { depth: 4, movetime: 550, multiPV: 1 });
        if (token !== this.gameToken) return;

        this._updateEvalBar(afterAnalysis.redScoreCp, afterAnalysis.redMateIn);

        // Score from player's perspective before and after
        const beforePlayerScore = this.playerSide === 'w' ? beforeAnalysis.redScoreCp : -beforeAnalysis.redScoreCp;
        const afterPlayerScore = this.playerSide === 'w' ? afterAnalysis.redScoreCp : -afterAnalysis.redScoreCp;
        const drop = beforePlayerScore - afterPlayerScore;

        const isSameAsBest = beforeAnalysis.bestMove &&
          beforeAnalysis.bestMove.from === move.from &&
          beforeAnalysis.bestMove.to === move.to;

        if (!isSameAsBest && drop >= this.prefs.blunderThreshold && beforePlayerScore > -20000) {
          this.aiThinking = false;
          this._setEngineStatus('等待确认错着提醒');
          this.pendingBlunder = {
            drop,
            beforePlayerScore,
            afterPlayerScore,
            bestMove: beforeAnalysis.bestMove,
            stateBefore,
          };
          this._showBlunderModal(this.pendingBlunder);
          return;
        }
      } catch (err) {
        console.error('Blunder check error:', err);
      }
      this.aiThinking = false;
    }

    if (token !== this.gameToken) return;
    await this._triggerAiTurn();
  }

  _showBlunderModal(info) {
    this.sound.playBlunder();
    const bestText = info.bestMove ? moveToChinese(info.stateBefore.board, info.bestMove) : '';
    const dropDisplay = info.drop >= 10000 ? '可能导致被杀' : `局势评估下降约 ${Math.round(info.drop)} 分`;
    this.dom.blunderDetail.innerHTML =
      `<div>• ${dropDisplay}</div>` +
      (bestText ? `<div>• 教练建议优先考虑：<strong>${bestText}</strong></div>` : '');
    this.dom.blunderModal.classList.remove('hidden');
  }

  _handleBlunderUndo() {
    const bestMove = this.pendingBlunder?.bestMove || null;
    const stateBefore = this.pendingBlunder?.stateBefore || null;
    this.pendingBlunder = null;
    this.dom.blunderModal.classList.add('hidden');

    // Roll back the player's last move
    if (this.history.length > 0) {
      const last = this.history.pop();
      this.state = last.stateBefore;
      this._rebuildPositionCounts();
    }
    this._setEngineStatus('已悔棋，请重新思考');
    this._renderAll();

    // Show the recommended arrow to help the player learn
    if (bestMove && stateBefore) {
      const notation = moveToChinese(stateBefore.board, bestMove);
      const reason = this.engine.explainMoveTactic(stateBefore, bestMove);
      this.hintArrows = [{ move: bestMove, notation, reason }];
      this._renderHintBanner();
      this._renderBoardOnly();
    }
  }

  _handleBlunderProceed() {
    this.pendingBlunder = null;
    this.dom.blunderModal.classList.add('hidden');
    this._triggerAiTurn();
  }

  async _triggerAiTurn() {
    if (this.gameOver || !this.engine.ready) return;
    const token = this.gameToken;
    this.aiThinking = true;
    this._setEngineStatus('AI 思考中...');
    this._renderStatusBar();

    try {
      const fen = toFen(this.state);
      const aiRes = await this.engine.getAiMove(fen, this.prefs.difficulty);
      if (token !== this.gameToken) return;

      if (!aiRes.move) {
        this.aiThinking = false;
        const status = getGameStatus(this.state, this.positionCounts);
        if (status.over) this._handleGameOver(status);
        return;
      }

      // Verify move against legal moves for absolute safety
      const legal = generateLegalMoves(this.state);
      const validMove = legal.find((m) => m.from === aiRes.move.from && m.to === aiRes.move.to) || legal[0];
      if (!validMove) {
        this.aiThinking = false;
        return;
      }

      const stateBefore = cloneState(this.state);
      const fenBefore = toFen(stateBefore);
      const notation = moveToChinese(stateBefore.board, validMove);
      const nextState = applyMove(stateBefore, validMove);
      const fenAfter = toFen(nextState);

      this.state = nextState;
      this.history.push({ stateBefore, stateAfter: nextState, move: validMove, notation, fenBefore, fenAfter });
      this._recordPositionCount(nextState);
      this.aiThinking = false;

      const status = getGameStatus(this.state, this.positionCounts);
      if (status.inCheck) this.sound.playCheck();
      else if (validMove.captured) this.sound.playCapture();
      else this.sound.playMove();

      this._setEngineStatus('引擎就绪');
      this._renderAll();

      if (status.over) {
        this._handleGameOver(status);
        return;
      }

      // Refresh coach eval bar asynchronously for player's new turn
      this._refreshEvalInBackground();
    } catch (err) {
      console.error('AI move error:', err);
      this.aiThinking = false;
      this._setEngineStatus('引擎异常');
    }
  }

  async _refreshEvalInBackground() {
    if (this.prefs.mode === 'local' || !this.engine.ready || this.gameOver) return;
    const token = this.gameToken;
    try {
      const fen = toFen(this.state);
      const analysis = await this.engine.analyzePosition(fen, { depth: 4, movetime: 480, multiPV: 1 });
      if (token !== this.gameToken) return;
      this._updateEvalBar(analysis.redScoreCp, analysis.redMateIn);
    } catch (_) {}
  }

  async _requestHint() {
    if (this._isViewingHistory()) {
      this._toast('请先返回当前局面再获取提示');
      return;
    }
    if (this.gameOver || this.aiThinking || !this.engine.ready) return;
    const token = this.gameToken;
    this.dom.btnHint.disabled = true;
    this._setEngineStatus('教练计算推荐着法...');

    try {
      const fen = toFen(this.state);
      const analysis = await this.engine.analyzePosition(fen, { depth: 4, movetime: 750, multiPV: 2 });
      if (token !== this.gameToken) return;

      this._updateEvalBar(analysis.redScoreCp, analysis.redMateIn);

      const hints = [];
      for (const line of analysis.lines.slice(0, 2)) {
        if (!line.move) continue;
        hints.push({
          move: line.move,
          notation: moveToChinese(this.state.board, line.move),
          reason: this.engine.explainMoveTactic(this.state, line.move),
        });
      }

      this.hintArrows = hints;
      this._renderHintBanner();
      this._renderBoardOnly();
      this._setEngineStatus('引擎就绪');
    } catch (err) {
      console.error('Hint error:', err);
      this._toast('获取提示失败，请重试');
    } finally {
      this.dom.btnHint.disabled = false;
    }
  }

  _clearHints() {
    this.hintArrows = [];
    this.dom.hintBanner.classList.add('hidden');
    this.dom.hintList.innerHTML = '';
    if (this.board) this._renderBoardOnly();
  }

  _renderHintBanner() {
    if (this.hintArrows.length === 0) {
      this.dom.hintBanner.classList.add('hidden');
      return;
    }
    this.dom.hintList.innerHTML = this.hintArrows
      .map(
        (h, i) => `
      <div class="hint-item">
        <span class="hint-rank r${i + 1}">${i + 1}</span>
        <span class="hint-move-name">${h.notation}</span>
        <span class="hint-reason">${h.reason}</span>
      </div>`
      )
      .join('');
    this.dom.hintBanner.classList.remove('hidden');
  }

  _undoMove() {
    if (this.history.length === 0) {
      this._toast('已在开局，无法继续悔棋');
      return;
    }
    this.gameToken++;
    this.engine.stopCurrent();
    this.aiThinking = false;
    this.gameOver = false;
    this.pendingBlunder = null;
    this.viewIndex = -1;
    this.selectedSq = -1;
    this.legalForSelected = [];
    this._clearHints();
    this.dom.blunderModal.classList.add('hidden');
    this.dom.gameOverModal.classList.add('hidden');

    if (this.prefs.mode === 'local') {
      const last = this.history.pop();
      this.state = last.stateBefore;
    } else {
      // Undo back to player's turn (usually 2 plies if AI already replied, or 1 ply if AI was thinking)
      const popOnce = () => {
        if (this.history.length > 0) {
          const item = this.history.pop();
          this.state = item.stateBefore;
        }
      };
      popOnce();
      if (this.state.sideToMove !== this.playerSide && this.history.length > 0) {
        popOnce();
      }
    }

    this._rebuildPositionCounts();
    this._setEngineStatus('已悔棋');
    this._renderAll();
    this._refreshEvalInBackground();
  }

  _flipBoard() {
    this.board.setFlipped(!this.board.flipped);
    this._renderBoardOnly();
    this._updateEvalBar(this.lastEvalRedCp, this.lastEvalMate);
  }

  _jumpToHistory(index) {
    if (this.history.length === 0) return;
    if (index < 0 || index >= this.history.length) {
      this.viewIndex = -1;
    } else {
      this.viewIndex = index;
    }
    this.selectedSq = -1;
    this.legalForSelected = [];
    this._renderAll();
  }

  _handleGameOver(status) {
    this.gameOver = true;
    this.aiThinking = false;
    this._renderAll();

    let title = '和棋';
    let desc = status.reason;
    let icon = '🤝';
    let playerWon = false;

    if (status.winner) {
      const winnerLabel = status.winner === 'w' ? '红方' : '黑方';
      title = `${winnerLabel}获胜`;
      desc = `${winnerLabel}通过「${status.reason}」赢得本局。`;
      if (this.prefs.mode === 'local') {
        icon = '🏆';
        playerWon = true;
      } else {
        playerWon = status.winner === this.playerSide;
        icon = playerWon ? '🏆' : '🍵';
        desc = playerWon
          ? `恭喜！你执${winnerLabel}以「${status.reason}」击败了 AI。`
          : `本局由 AI（${winnerLabel}）通过「${status.reason}」获胜，可以点击复盘查看关键转折。`;
      }
    }

    this.sound.playGameOver(playerWon);
    this.dom.gameOverIcon.textContent = icon;
    this.dom.gameOverTitle.textContent = title;
    this.dom.gameOverDesc.textContent = desc;
    this.dom.gameOverModal.classList.remove('hidden');
  }

  _updateEvalBar(redCp, redMateIn = null) {
    this.lastEvalRedCp = redCp;
    this.lastEvalMate = redMateIn;

    // Map centipawns to percentage (sigmoid-like curve: ±600cp ~ 88%/12%)
    let redPct = 50;
    let labelShort = '0';
    let labelLong = '均势 0';

    if (redMateIn !== null && redMateIn !== 0) {
      redPct = redMateIn > 0 ? 96 : 4;
      labelShort = `杀${Math.abs(redMateIn)}`;
      labelLong = redMateIn > 0 ? `红方杀棋 (${Math.abs(redMateIn)}步)` : `黑方杀棋 (${Math.abs(redMateIn)}步)`;
    } else {
      const clamped = Math.max(-1500, Math.min(1500, redCp));
      redPct = 50 + 46 * Math.tanh(clamped / 450);
      const sign = redCp > 0 ? '+' : '';
      labelShort = `${sign}${redCp}`;
      if (Math.abs(redCp) < 35) labelLong = `均势 ${labelShort}`;
      else if (redCp > 0) labelLong = `红优 ${labelShort}`;
      else labelLong = `黑优 ${labelShort}`;
    }

    this.dom.evalFillV.style.height = `${redPct.toFixed(1)}%`;
    this.dom.evalFillH.style.width = `${redPct.toFixed(1)}%`;
    this.dom.evalTextV.textContent = labelShort;
    this.dom.evalTextH.textContent = labelLong;
  }

  _setEngineStatus(text) {
    this.dom.engineStatus.textContent = text;
  }

  _renderAll() {
    this._renderStatusBar();
    this._renderBoardOnly();
    this._renderHistoryList();
  }

  _renderStatusBar() {
    const displayed = this._getDisplayedState();
    const isRedTurn = displayed.sideToMove === 'w';
    this.dom.turnDot.className = `turn-dot ${isRedTurn ? 'red' : 'black'}`;
    this.dom.turnLabel.textContent = this.gameOver && !this._isViewingHistory()
      ? '对局已结束'
      : (isRedTurn ? '红方走棋' : '黑方走棋');

    const inCheck = isInCheck(displayed.board, displayed.sideToMove);
    this.dom.checkBadge.classList.toggle('hidden', !inCheck);
    this.dom.reviewBadge.classList.toggle('hidden', !this._isViewingHistory());
    this.dom.btnBackToLive.classList.toggle('hidden', !this._isViewingHistory());
  }

  _renderBoardOnly() {
    const displayed = this._getDisplayedState();
    const lastMove = this._getDisplayedLastMove();
    const inCheck = isInCheck(displayed.board, displayed.sideToMove);
    const checkedKingIdx = inCheck ? findKing(displayed.board, displayed.sideToMove) : -1;

    this.board.render({
      board: displayed.board,
      selected: this._isViewingHistory() ? -1 : this.selectedSq,
      legalMoves: this._isViewingHistory() ? [] : this.legalForSelected,
      lastMove,
      checkedKingIdx,
      hintArrows: this._isViewingHistory() ? [] : this.hintArrows,
    });
  }

  _renderHistoryList() {
    const listEl = this.dom.moveList;
    if (this.history.length === 0) {
      listEl.innerHTML = '<div class="empty-history">尚无着法，点击棋子开始对弈</div>';
      this._updateHistoryNavButtons();
      return;
    }

    const activeIdx = this.viewIndex < 0 ? this.history.length : this.viewIndex;
    const rows = [];
    for (let i = 0; i < this.history.length; i += 2) {
      const round = Math.floor(i / 2) + 1;
      const redItem = this.history[i];
      const blackItem = this.history[i + 1];
      rows.push(`
        <div class="move-row">
          <span class="move-num">${round}.</span>
          <button type="button" class="move-cell ${activeIdx === i + 1 ? 'active' : ''}" data-step="${i + 1}">
            ${redItem.notation}
          </button>
          ${blackItem
            ? `<button type="button" class="move-cell ${activeIdx === i + 2 ? 'active' : ''}" data-step="${i + 2}">${blackItem.notation}</button>`
            : '<span></span>'}
        </div>
      `);
    }
    listEl.innerHTML = rows.join('');

    listEl.querySelectorAll('.move-cell').forEach((btn) => {
      btn.addEventListener('click', () => {
        const step = parseInt(btn.dataset.step, 10);
        this._jumpToHistory(step === this.history.length ? -1 : step);
      });
    });

    if (this.viewIndex < 0) {
      listEl.scrollTop = listEl.scrollHeight;
    }
    this._updateHistoryNavButtons();
  }

  _updateHistoryNavButtons() {
    const total = this.history.length;
    const cur = this.viewIndex < 0 ? total : this.viewIndex;
    this.dom.btnStepStart.disabled = total === 0 || cur === 0;
    this.dom.btnStepPrev.disabled = total === 0 || cur === 0;
    this.dom.btnStepNext.disabled = total === 0 || cur >= total;
    this.dom.btnStepEnd.disabled = total === 0 || cur >= total;
  }

  _openFenModal() {
    this.dom.fenTextarea.value = toFen(this._getDisplayedState());
    this.dom.fenError.classList.add('hidden');
    this.dom.fenModal.classList.remove('hidden');
  }

  async _copyCurrentFen() {
    const fen = this.dom.fenTextarea.value.trim() || toFen(this.state);
    try {
      await navigator.clipboard.writeText(fen);
      this._toast('已复制 FEN 到剪贴板');
    } catch (_) {
      this.dom.fenTextarea.select();
      document.execCommand('copy');
      this._toast('已复制 FEN');
    }
  }

  _loadFenFromModal() {
    const fen = this.dom.fenTextarea.value.trim();
    try {
      parseFen(fen);
      this.dom.fenError.classList.add('hidden');
      this.dom.fenModal.classList.add('hidden');
      this.startNewGame(fen);
      this._toast('已成功导入 FEN 局面');
    } catch (err) {
      this.dom.fenError.textContent = err.message || 'FEN 格式无效';
      this.dom.fenError.classList.remove('hidden');
    }
  }

  async _copyNotation() {
    if (this.history.length === 0) {
      this._toast('当前尚无着法记录');
      return;
    }
    const text = formatMoveListText(this.history);
    try {
      await navigator.clipboard.writeText(text);
      this._toast('已复制中文棋谱到剪贴板');
    } catch (_) {
      this._toast('复制失败，请手动复制');
    }
  }

  _toast(msg) {
    clearTimeout(this._toastTimer);
    this.dom.toast.textContent = msg;
    this.dom.toast.classList.remove('hidden');
    this._toastTimer = setTimeout(() => {
      this.dom.toast.classList.add('hidden');
    }, 2400);
  }
}

window.addEventListener('DOMContentLoaded', () => {
  window.__chineseChessApp = new ChineseChessApp();
});
