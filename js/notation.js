/**
 * ChineseChess - Standard Chinese Vertical-File Notation (中文纵线记谱)
 */

import { COLS, ROWS, idx, rowOf, colOf, pieceSide } from './rules.js';

const RED_NUMS = ['', '一', '二', '三', '四', '五', '六', '七', '八', '九'];
const BLACK_NUMS = ['', '1', '2', '3', '4', '5', '6', '7', '8', '9'];

const PIECE_NAMES = {
  K: '帅', A: '仕', B: '相', N: '马', R: '车', C: '炮', P: '兵',
  k: '将', a: '士', b: '象', n: '马', r: '车', c: '炮', p: '卒',
};

/**
 * Convert a legal move on `boardBefore` into standard Chinese Xiangqi notation (e.g. "炮二平五", "马8进7", "前车进二").
 */
export function moveToChinese(boardBefore, move) {
  const piece = boardBefore[move.from];
  if (!piece) return '';

  const side = pieceSide(piece);
  const isRedSide = side === 'w';
  const nums = isRedSide ? RED_NUMS : BLACK_NUMS;
  const type = piece.toUpperCase();
  const name = PIECE_NAMES[piece];

  const fr = rowOf(move.from);
  const fc = colOf(move.from);
  const tr = rowOf(move.to);
  const tc = colOf(move.to);

  // File number (1..9 from each player's right to left)
  const fileNum = (col) => (isRedSide ? (9 - col) : (col + 1));

  // Check for same-type friendly pieces on the same column (for R, N, C, P)
  let prefix = '';
  const needDisambig = (type === 'R' || type === 'N' || type === 'C' || type === 'P');
  if (needDisambig) {
    const sameColRows = [];
    for (let r = 0; r < ROWS; r++) {
      if (boardBefore[idx(r, fc)] === piece) {
        sameColRows.push(r);
      }
    }
    if (sameColRows.length > 1) {
      // Order from front (closest to opponent) to back
      // Red front = smallest row; Black front = largest row
      sameColRows.sort((a, b) => (isRedSide ? a - b : b - a));
      const pos = sameColRows.indexOf(fr);
      if (sameColRows.length === 2) {
        prefix = (pos === 0 ? '前' : '后') + name;
      } else if (sameColRows.length === 3) {
        prefix = (['前', '中', '后'][pos]) + name;
      } else {
        prefix = nums[pos + 1] + name;
      }
    }
  }

  if (!prefix) {
    prefix = name + nums[fileNum(fc)];
  }

  let action = '';
  let target = '';
  if (fr === tr) {
    action = '平';
    target = nums[fileNum(tc)];
  } else {
    const movingForward = isRedSide ? (tr < fr) : (tr > fr);
    action = movingForward ? '进' : '退';
    if (type === 'N' || type === 'B' || type === 'A') {
      // Diagonal movers use destination file
      target = nums[fileNum(tc)];
    } else {
      // Orthogonal movers use step count
      target = nums[Math.abs(tr - fr)];
    }
  }

  return prefix + action + target;
}

/**
 * Format full move history into readable Chinese text record.
 */
export function formatMoveListText(history) {
  const lines = [];
  for (let i = 0; i < history.length; i += 2) {
    const round = Math.floor(i / 2) + 1;
    const redMove = history[i]?.notation || '';
    const blackMove = history[i + 1]?.notation || '';
    lines.push(`${round}. ${redMove}${blackMove ? '  ' + blackMove : ''}`);
  }
  return lines.join('\n');
}
