/**
 * ChineseChess - Engine Client (UCI over Web Worker) & Coach Mode Intelligence
 * Implements dual-track AI:
 *   1. Sparring track: 5 difficulty tiers with MultiPV human-like sampling
 *   2. Coach track: High-accuracy evaluation, blunder detection & tactical hints
 */

import {
  applyMove,
  isInCheck,
  oppositeSide,
  pieceSide,
  rowOf,
  colOf,
  uciToMove,
} from './rules.js';

export const DIFFICULTIES = [
  {
    id: 'coach_beginner',
    name: '入门教练',
    elo: 1100,
    depth: 3,
    movetime: 450,
    multiPV: 5,
    limitStrength: true,
    desc: '不送白子，但会留出战术破绽供练习',
  },
  {
    id: 'amateur_low',
    name: '业余初级',
    elo: 1450,
    depth: 3,
    movetime: 550,
    multiPV: 3,
    limitStrength: true,
    desc: '局部棋感合理，容易忽略长线战术',
  },
  {
    id: 'amateur_mid',
    name: '业余中级',
    elo: 1850,
    depth: 4,
    movetime: 800,
    multiPV: 1,
    limitStrength: false,
    desc: '攻守兼备，适合日常进阶陪练',
  },
  {
    id: 'amateur_high',
    name: '业余高级',
    elo: 2200,
    depth: 5,
    movetime: 1400,
    multiPV: 1,
    limitStrength: false,
    desc: '算路扎实，惩罚失误果断',
  },
  {
    id: 'master',
    name: '大师',
    elo: 2600,
    depth: 7,
    movetime: 2200,
    multiPV: 1,
    limitStrength: false,
    desc: '深度搜索与精准残局计算',
  },
];

const PIECE_CN = {
  K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵',
  k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒',
};

const PIECE_WORTH = { K: 1000, R: 9, C: 4.5, N: 4, A: 2, B: 2, P: 1.5 };

export class EngineClient {
  constructor() {
    this.worker = null;
    this.engineName = 'XiangqiCoachJS';
    this.ready = false;
    this._queue = Promise.resolve();
    this._activeHandler = null;
    this._requestSeq = 0;
  }

  init() {
    if (this.worker) return Promise.resolve(this.engineName);
    return new Promise((resolve, reject) => {
      try {
        this.worker = new Worker('./js/engine-worker.js');
      } catch (err) {
        reject(err);
        return;
      }

      const onInitMsg = (e) => {
        const line = String(e.data || '').trim();
        if (line.startsWith('id name ')) {
          this.engineName = line.slice(8);
        } else if (line === 'uciok') {
          this.worker.postMessage('isready');
        } else if (line === 'readyok') {
          this.ready = true;
          this.worker.removeEventListener('message', onInitMsg);
          this.worker.addEventListener('message', (ev) => this._onMessage(ev));
          resolve(this.engineName);
        }
      };

      this.worker.addEventListener('message', onInitMsg);
      this.worker.addEventListener('error', (err) => reject(err));
      this.worker.postMessage('uci');
    });
  }

  _onMessage(e) {
    const line = String(e.data || '').trim();
    if (this._activeHandler) {
      this._activeHandler(line);
    }
  }

  newGame() {
    if (this.worker && this.ready) {
      this.worker.postMessage('ucinewgame');
    }
  }

  stopCurrent() {
    if (this.worker && this.ready) {
      this.worker.postMessage('stop');
    }
  }

  /**
   * Serialized UCI search request.
   */
  _runSearch({ fen, depth, movetime, multiPV = 1, limitStrength = false, elo = 1800 }) {
    const job = () =>
      new Promise((resolve) => {
        if (!this.worker || !this.ready) {
          resolve({ bestMove: null, lines: [] });
          return;
        }

        const pvMap = new Map();
        const parseInfo = (line) => {
          // info depth D multipv M score cp S nodes N time T pv m1 m2 ...
          const depthMatch = line.match(/\bdepth\s+(\d+)/);
          const mpvMatch = line.match(/\bmultipv\s+(\d+)/);
          const cpMatch = line.match(/\bscore\s+cp\s+(-?\d+)/);
          const mateMatch = line.match(/\bscore\s+mate\s+(-?\d+)/);
          const pvMatch = line.match(/\bpv\s+(.+)$/);
          if (!pvMatch) return;

          const mpv = mpvMatch ? parseInt(mpvMatch[1], 10) : 1;
          const d = depthMatch ? parseInt(depthMatch[1], 10) : 1;
          const pvMoves = pvMatch[1].trim().split(/\s+/);
          let scoreCp = 0;
          let mateIn = null;
          if (mateMatch) {
            mateIn = parseInt(mateMatch[1], 10);
            scoreCp = mateIn > 0 ? (29000 - mateIn * 10) : (-29000 - mateIn * 10);
          } else if (cpMatch) {
            scoreCp = parseInt(cpMatch[1], 10);
          }
          pvMap.set(mpv, {
            rank: mpv,
            depth: d,
            scoreCp,
            mateIn,
            uci: pvMoves[0],
            move: uciToMove(pvMoves[0]),
            pv: pvMoves,
          });
        };

        this._activeHandler = (line) => {
          if (line.startsWith('info ')) {
            parseInfo(line);
          } else if (line.startsWith('bestmove ')) {
            const parts = line.split(/\s+/);
            const bestUci = parts[1] && parts[1] !== '(none)' ? parts[1] : null;
            this._activeHandler = null;
            const lines = Array.from(pvMap.values()).sort((a, b) => a.rank - b.rank);
            resolve({
              bestUci,
              bestMove: bestUci ? uciToMove(bestUci) : null,
              lines,
            });
          }
        };

        this.worker.postMessage(`setoption name MultiPV value ${multiPV}`);
        this.worker.postMessage(`setoption name UCI_LimitStrength value ${limitStrength}`);
        this.worker.postMessage(`setoption name UCI_Elo value ${elo}`);
        this.worker.postMessage(`position fen ${fen}`);
        this.worker.postMessage(`go depth ${depth} movetime ${movetime} multipv ${multiPV}`);
      });

    this._queue = this._queue.then(job, job);
    return this._queue;
  }

  /**
   * High-accuracy Coach analysis (returns score normalized to Red's perspective AND sideToMove's perspective).
   */
  async analyzePosition(fen, { depth = 4, movetime = 650, multiPV = 2 } = {}) {
    const res = await this._runSearch({
      fen,
      depth,
      movetime,
      multiPV,
      limitStrength: false,
      elo: 2600,
    });
    const side = fen.trim().split(/\s+/)[1] === 'b' ? 'b' : 'w';
    const top = res.lines[0];
    const sideScoreCp = top ? top.scoreCp : 0;
    const redScoreCp = side === 'w' ? sideScoreCp : -sideScoreCp;
    const redMateIn = top && top.mateIn !== null ? (side === 'w' ? top.mateIn : -top.mateIn) : null;

    return {
      side,
      sideScoreCp,
      redScoreCp,
      redMateIn,
      bestMove: res.bestMove,
      lines: res.lines,
    };
  }

  /**
   * Sparring AI move selection with MultiPV human-like sampling for lower tiers.
   */
  async getAiMove(fen, difficultyId) {
    const tier = DIFFICULTIES.find((d) => d.id === difficultyId) || DIFFICULTIES[2];
    const res = await this._runSearch({
      fen,
      depth: tier.depth,
      movetime: tier.movetime,
      multiPV: tier.multiPV,
      limitStrength: tier.limitStrength,
      elo: tier.elo,
    });

    if (!res.lines.length) {
      return { move: res.bestMove, uci: res.bestUci, scoreCp: 0 };
    }

    const best = res.lines[0];

    // Beginner coach: pick a suboptimal move (rank 2..4) within 45~165cp drop so it doesn't blunder pieces outright
    if (tier.id === 'coach_beginner' && res.lines.length > 1) {
      const candidates = res.lines.slice(1).filter((l) => {
        const diff = best.scoreCp - l.scoreCp;
        return diff >= 35 && diff <= 170 && l.scoreCp > -25000;
      });
      if (candidates.length > 0) {
        const chosen = candidates[Math.floor(Math.random() * candidates.length)];
        return { move: chosen.move, uci: chosen.uci, scoreCp: chosen.scoreCp };
      }
      // Fallback: mildest suboptimal move within 190cp
      const mild = res.lines.slice(1).filter((l) => (best.scoreCp - l.scoreCp) <= 190 && l.scoreCp > -25000);
      if (mild.length > 0 && Math.random() < 0.7) {
        const chosen = mild[Math.floor(Math.random() * mild.length)];
        return { move: chosen.move, uci: chosen.uci, scoreCp: chosen.scoreCp };
      }
    }

    // Amateur low: occasionally pick 2nd best within 80cp
    if (tier.id === 'amateur_low' && res.lines.length > 1 && Math.random() < 0.45) {
      const second = res.lines[1];
      if ((best.scoreCp - second.scoreCp) <= 85 && second.scoreCp > -25000) {
        return { move: second.move, uci: second.uci, scoreCp: second.scoreCp };
      }
    }

    return { move: best.move, uci: best.uci, scoreCp: best.scoreCp };
  }

  /**
   * Generate a concise Chinese tactical tag for a recommended move.
   */
  explainMoveTactic(stateBefore, move) {
    if (!move) return '稳健行棋';
    const piece = stateBefore.board[move.from];
    const target = stateBefore.board[move.to];
    if (!piece) return '调整阵型';

    const side = pieceSide(piece);
    const nextState = applyMove(stateBefore, move);
    const givesCheck = isInCheck(nextState.board, oppositeSide(side));

    if (givesCheck && target) {
      return `将军得子（吃${PIECE_CN[target]}）`;
    }
    if (givesCheck) {
      return '先手将军施压';
    }
    if (target) {
      const pVal = PIECE_WORTH[piece.toUpperCase()] || 1;
      const tVal = PIECE_WORTH[target.toUpperCase()] || 1;
      if (tVal > pVal + 0.5) return `得子好棋（吃${PIECE_CN[target]}）`;
      if (Math.abs(tVal - pVal) <= 0.5) return `兑子简化（换${PIECE_CN[target]}）`;
      return `先手吃${PIECE_CN[target]}`;
    }

    const type = piece.toUpperCase();
    const fr = rowOf(move.from);
    const tr = rowOf(move.to);
    const tc = colOf(move.to);

    if (type === 'P') {
      const crossedBefore = side === 'w' ? fr <= 4 : fr >= 5;
      const crossedAfter = side === 'w' ? tr <= 4 : tr >= 5;
      if (!crossedBefore && crossedAfter) return '兵卒过河进逼';
      return '挺兵推进阵线';
    }
    if (type === 'C' && tc === 4) return '架设中炮抢攻';
    if (type === 'R') return '出车抢占要道';
    if (type === 'N') return '跃马争先布阵';
    if (type === 'A' || type === 'B' || type === 'K') return '巩固防守阵型';

    return '调整阵型蓄势';
  }
}
