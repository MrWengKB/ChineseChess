/**
 * ChineseChess - Complete Xiangqi Rules Engine
 * Board: 10 rows (0 = Black back rank, 9 = Red back rank) x 9 cols (0 = left, 8 = right)
 * Side: 'w' (Red, moves first) | 'b' (Black)
 * Piece codes: Red = K A B N R C P, Black = k a b n r c p
 */

export const ROWS = 10;
export const COLS = 9;

export const INITIAL_FEN = 'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1';

export const PIECE_LABELS = {
  K: '帥', A: '仕', B: '相', N: '傌', R: '俥', C: '炮', P: '兵',
  k: '將', a: '士', b: '象', n: '馬', r: '車', c: '砲', p: '卒',
};

export const HANDICAP_PRESETS = [
  { id: 'standard', name: '标准开局', desc: '红先黑后，双方16子完整开局' },
  { id: 'handicap_first', name: '让先', desc: '执黑先行（由黑方率先走第一步）' },
  { id: 'handicap_horse', name: '让单马', desc: '让去对方一匹边马，适合入门进阶' },
  { id: 'handicap_two_horses', name: '让双马', desc: '让去对方双马，新手友好局' },
  { id: 'handicap_rook', name: '让单车', desc: '让去对方一辆车，大幅让子指导局' },
  {
    id: 'endgame_horse',
    name: '残局·卧槽马杀',
    desc: '经典马炮联攻残局练习',
    fen: '3ak4/4a4/4b4/9/9/6N2/9/4C4/4A4/4K4 w - - 0 1',
  },
  {
    id: 'endgame_double_rook',
    name: '残局·双车错杀',
    desc: '经典双车交错将杀练习',
    fen: '3akab2/9/4b4/9/9/9/9/3R5/4R4/4K4 w - - 0 1',
  },
];

export function isRed(piece) {
  return piece !== null && piece >= 'A' && piece <= 'Z';
}

export function isBlack(piece) {
  return piece !== null && piece >= 'a' && piece <= 'z';
}

export function pieceSide(piece) {
  if (!piece) return null;
  return isRed(piece) ? 'w' : 'b';
}

export function oppositeSide(side) {
  return side === 'w' ? 'b' : 'w';
}

export function idx(row, col) {
  return row * COLS + col;
}

export function rowOf(index) {
  return (index / COLS) | 0;
}

export function colOf(index) {
  return index % COLS;
}

export function inBounds(row, col) {
  return row >= 0 && row < ROWS && col >= 0 && col < COLS;
}

export function inPalace(row, col, side) {
  if (col < 3 || col > 5) return false;
  return side === 'w' ? (row >= 7 && row <= 9) : (row >= 0 && row <= 2);
}

/**
 * Convert board index <-> UCI square string (a0..i9)
 * a0 = (row 9, col 0), i9 = (row 0, col 8)
 */
export function indexToUci(index) {
  const r = rowOf(index);
  const c = colOf(index);
  return String.fromCharCode(97 + c) + (9 - r);
}

export function uciToIndex(sq) {
  if (!sq || sq.length !== 2) return -1;
  const c = sq.charCodeAt(0) - 97;
  const r = 9 - (sq.charCodeAt(1) - 48);
  if (!inBounds(r, c)) return -1;
  return idx(r, c);
}

export function moveToUci(move) {
  return indexToUci(move.from) + indexToUci(move.to);
}

export function uciToMove(uci) {
  if (!uci || uci.length < 4) return null;
  const from = uciToIndex(uci.slice(0, 2));
  const to = uciToIndex(uci.slice(2, 4));
  if (from < 0 || to < 0) return null;
  return { from, to };
}

/**
 * Build a FEN for a handicap preset, removing pieces from `handicappedSide` ('b' or 'w').
 */
export function getPresetFen(presetId, handicappedSide = 'b') {
  const preset = HANDICAP_PRESETS.find((p) => p.id === presetId);
  if (preset && preset.fen) return preset.fen;

  const state = parseFen(INITIAL_FEN);
  if (presetId === 'handicap_first') {
    state.sideToMove = oppositeSide(handicappedSide);
    return toFen(state);
  }
  const backRow = handicappedSide === 'b' ? 0 : 9;
  if (presetId === 'handicap_horse') {
    state.board[idx(backRow, 1)] = null;
  } else if (presetId === 'handicap_two_horses') {
    state.board[idx(backRow, 1)] = null;
    state.board[idx(backRow, 7)] = null;
  } else if (presetId === 'handicap_rook') {
    state.board[idx(backRow, 0)] = null;
  }
  return toFen(state);
}

/**
 * Normalize FEN piece character (accepts H/h -> N/n, E/e -> B/b)
 */
function normalizePieceChar(ch) {
  switch (ch) {
    case 'K': case 'A': case 'B': case 'N': case 'R': case 'C': case 'P':
    case 'k': case 'a': case 'b': case 'n': case 'r': case 'c': case 'p':
      return ch;
    case 'H': return 'N';
    case 'h': return 'n';
    case 'E': return 'B';
    case 'e': return 'b';
    default: return null;
  }
}

/**
 * Parse Xiangqi FEN string into a state object.
 * Throws Error on invalid FEN.
 */
export function parseFen(fen) {
  if (typeof fen !== 'string' || !fen.trim()) {
    throw new Error('FEN 字符串为空');
  }
  const parts = fen.trim().split(/\s+/);
  const rows = parts[0].split('/');
  if (rows.length !== ROWS) {
    throw new Error(`FEN 行数错误：需要 10 行，实际 ${rows.length} 行`);
  }

  const board = new Array(ROWS * COLS).fill(null);
  let redKings = 0;
  let blackKings = 0;

  for (let r = 0; r < ROWS; r++) {
    let c = 0;
    for (const ch of rows[r]) {
      if (ch >= '1' && ch <= '9') {
        c += ch.charCodeAt(0) - 48;
      } else {
        const piece = normalizePieceChar(ch);
        if (!piece) {
          throw new Error(`FEN 包含非法棋子字符：${ch}`);
        }
        if (c >= COLS) {
          throw new Error(`FEN 第 ${r + 1} 行列数超过 9 列`);
        }
        board[idx(r, c)] = piece;
        if (piece === 'K') redKings++;
        if (piece === 'k') blackKings++;
        c++;
      }
    }
    if (c !== COLS) {
      throw new Error(`FEN 第 ${r + 1} 行列数不足 9 列（实际 ${c}）`);
    }
  }

  if (redKings !== 1 || blackKings !== 1) {
    throw new Error('FEN 必须恰好包含一个红帅和一个黑将');
  }

  const sideRaw = (parts[1] || 'w').toLowerCase();
  const sideToMove = (sideRaw === 'b') ? 'b' : 'w';
  const halfmoveClock = Math.max(0, parseInt(parts[4] || '0', 10) || 0);
  const fullmoveNumber = Math.max(1, parseInt(parts[5] || '1', 10) || 1);

  return {
    board,
    sideToMove,
    halfmoveClock,
    fullmoveNumber,
  };
}

export function boardToFenPlacement(board) {
  const lines = [];
  for (let r = 0; r < ROWS; r++) {
    let empty = 0;
    let line = '';
    for (let c = 0; c < COLS; c++) {
      const p = board[idx(r, c)];
      if (!p) {
        empty++;
      } else {
        if (empty > 0) {
          line += empty;
          empty = 0;
        }
        line += p;
      }
    }
    if (empty > 0) line += empty;
    lines.push(line);
  }
  return lines.join('/');
}

export function toFen(state) {
  return `${boardToFenPlacement(state.board)} ${state.sideToMove} - - ${state.halfmoveClock || 0} ${state.fullmoveNumber || 1}`;
}

export function positionKey(state) {
  return `${boardToFenPlacement(state.board)} ${state.sideToMove}`;
}

export function cloneState(state) {
  return {
    board: state.board.slice(),
    sideToMove: state.sideToMove,
    halfmoveClock: state.halfmoveClock,
    fullmoveNumber: state.fullmoveNumber,
  };
}

export function findKing(board, side) {
  const target = side === 'w' ? 'K' : 'k';
  const rStart = side === 'w' ? 7 : 0;
  const rEnd = side === 'w' ? 9 : 2;
  for (let r = rStart; r <= rEnd; r++) {
    for (let c = 3; c <= 5; c++) {
      if (board[idx(r, c)] === target) return idx(r, c);
    }
  }
  // Fallback full scan for custom FENs
  for (let i = 0; i < board.length; i++) {
    if (board[i] === target) return i;
  }
  return -1;
}

/**
 * Check if `side`'s King is currently under attack (including flying general).
 */
export function isInCheck(board, side) {
  const kingIdx = findKing(board, side);
  if (kingIdx < 0) return true;
  const kr = rowOf(kingIdx);
  const kc = colOf(kingIdx);
  const enemy = oppositeSide(side);
  const enemyKing = enemy === 'w' ? 'K' : 'k';
  const enemyRook = enemy === 'w' ? 'R' : 'r';
  const enemyCannon = enemy === 'w' ? 'C' : 'c';
  const enemyKnight = enemy === 'w' ? 'N' : 'n';
  const enemyPawn = enemy === 'w' ? 'P' : 'p';

  // 1. Orthogonal rays: Rook, Cannon, Flying General
  const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
  for (const [dr, dc] of dirs) {
    let r = kr + dr;
    let c = kc + dc;
    let screen = false;
    while (inBounds(r, c)) {
      const p = board[idx(r, c)];
      if (p) {
        if (!screen) {
          if (p === enemyRook || (dc === 0 && p === enemyKing)) return true;
          screen = true;
        } else {
          if (p === enemyCannon) return true;
          break;
        }
      }
      r += dr;
      c += dc;
    }
  }

  // 2. Knight attacks: knight at (nr, nc) jumps to (kr, kc); leg is adjacent to knight!
  const knightChecks = [
    [-2, -1, -1, -1], [-2, 1, -1, 1],
    [2, -1, 1, -1],   [2, 1, 1, 1],
    [-1, -2, -1, -1], [1, -2, 1, -1],
    [-1, 2, -1, 1],   [1, 2, 1, 1],
  ];
  for (const [dr, dc, lr, lc] of knightChecks) {
    const nr = kr + dr;
    const nc = kc + dc;
    if (inBounds(nr, nc) && board[idx(nr, nc)] === enemyKnight) {
      // Leg position relative to king is (kr + lr, kc + lc) which is orthogonally adjacent to knight
      if (!board[idx(kr + lr, kc + lc)]) return true;
    }
  }

  // 3. Pawn attacks
  // Enemy pawn attacks forward toward `side`'s back rank:
  // If side === 'w' (Red king at bottom), Black pawn attacks downward (+1 row), so Black pawn is at kr - 1.
  // If side === 'b' (Black king at top), Red pawn attacks upward (-1 row), so Red pawn is at kr + 1.
  const pawnRow = side === 'w' ? kr - 1 : kr + 1;
  if (inBounds(pawnRow, kc) && board[idx(pawnRow, kc)] === enemyPawn) return true;
  // Horizontal pawn attacks (enemy pawn inside our side has already crossed the river!)
  if (kc > 0 && board[idx(kr, kc - 1)] === enemyPawn) {
    const crossed = enemy === 'w' ? kr <= 4 : kr >= 5;
    if (crossed) return true;
  }
  if (kc < COLS - 1 && board[idx(kr, kc + 1)] === enemyPawn) {
    const crossed = enemy === 'w' ? kr <= 4 : kr >= 5;
    if (crossed) return true;
  }

  return false;
}

/**
 * Generate pseudo-legal moves for a single square `from`.
 */
export function generatePseudoMovesFrom(board, from) {
  const piece = board[from];
  if (!piece) return [];
  const side = pieceSide(piece);
  const type = piece.toUpperCase();
  const r = rowOf(from);
  const c = colOf(from);
  const moves = [];

  const pushIfValid = (tr, tc) => {
    if (!inBounds(tr, tc)) return;
    const to = idx(tr, tc);
    const target = board[to];
    if (!target || pieceSide(target) !== side) {
      moves.push({ from, to, piece, captured: target || null });
    }
  };

  if (type === 'K') {
    const deltas = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of deltas) {
      const tr = r + dr;
      const tc = c + dc;
      if (inPalace(tr, tc, side)) pushIfValid(tr, tc);
    }
  } else if (type === 'A') {
    const deltas = [[-1, -1], [-1, 1], [1, -1], [1, 1]];
    for (const [dr, dc] of deltas) {
      const tr = r + dr;
      const tc = c + dc;
      if (inPalace(tr, tc, side)) pushIfValid(tr, tc);
    }
  } else if (type === 'B') {
    const deltas = [[-2, -2, -1, -1], [-2, 2, -1, 1], [2, -2, 1, -1], [2, 2, 1, 1]];
    for (const [dr, dc, er, ec] of deltas) {
      const tr = r + dr;
      const tc = c + dc;
      if (!inBounds(tr, tc)) continue;
      // Cannot cross river
      if (side === 'w' && tr < 5) continue;
      if (side === 'b' && tr > 4) continue;
      // Blocking elephant eye
      if (board[idx(r + er, c + ec)]) continue;
      pushIfValid(tr, tc);
    }
  } else if (type === 'N') {
    const deltas = [
      [-2, -1, -1, 0], [-2, 1, -1, 0],
      [2, -1, 1, 0],   [2, 1, 1, 0],
      [-1, -2, 0, -1], [1, -2, 0, -1],
      [-1, 2, 0, 1],   [1, 2, 0, 1],
    ];
    for (const [dr, dc, lr, lc] of deltas) {
      const tr = r + dr;
      const tc = c + dc;
      if (!inBounds(tr, tc)) continue;
      // Blocking horse leg
      if (board[idx(r + lr, c + lc)]) continue;
      pushIfValid(tr, tc);
    }
  } else if (type === 'R') {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      let tr = r + dr;
      let tc = c + dc;
      while (inBounds(tr, tc)) {
        const to = idx(tr, tc);
        const target = board[to];
        if (!target) {
          moves.push({ from, to, piece, captured: null });
        } else {
          if (pieceSide(target) !== side) {
            moves.push({ from, to, piece, captured: target });
          }
          break;
        }
        tr += dr;
        tc += dc;
      }
    }
  } else if (type === 'C') {
    const dirs = [[-1, 0], [1, 0], [0, -1], [0, 1]];
    for (const [dr, dc] of dirs) {
      let tr = r + dr;
      let tc = c + dc;
      let jumped = false;
      while (inBounds(tr, tc)) {
        const to = idx(tr, tc);
        const target = board[to];
        if (!jumped) {
          if (!target) {
            moves.push({ from, to, piece, captured: null });
          } else {
            jumped = true;
          }
        } else {
          if (target) {
            if (pieceSide(target) !== side) {
              moves.push({ from, to, piece, captured: target });
            }
            break;
          }
        }
        tr += dr;
        tc += dc;
      }
    }
  } else if (type === 'P') {
    const forward = side === 'w' ? -1 : 1;
    pushIfValid(r + forward, c);
    const crossed = side === 'w' ? r <= 4 : r >= 5;
    if (crossed) {
      pushIfValid(r, c - 1);
      pushIfValid(r, c + 1);
    }
  }

  return moves;
}

/**
 * Generate all strictly legal moves for `state.sideToMove` (or for a specific square `onlyFrom`).
 */
export function generateLegalMoves(state, onlyFrom = -1) {
  const { board, sideToMove } = state;
  const legal = [];

  const checkFrom = (from) => {
    const p = board[from];
    if (!p || pieceSide(p) !== sideToMove) return;
    const pseudo = generatePseudoMovesFrom(board, from);
    for (const mv of pseudo) {
      const saved = board[mv.to];
      board[mv.to] = board[mv.from];
      board[mv.from] = null;
      const illegal = isInCheck(board, sideToMove);
      board[mv.from] = board[mv.to];
      board[mv.to] = saved;
      if (!illegal) legal.push(mv);
    }
  };

  if (onlyFrom >= 0) {
    checkFrom(onlyFrom);
  } else {
    for (let i = 0; i < board.length; i++) {
      checkFrom(i);
    }
  }

  return legal;
}

/**
 * Apply a validated move and return a new immutable state.
 */
export function applyMove(state, move) {
  const next = cloneState(state);
  const piece = next.board[move.from];
  const captured = next.board[move.to];
  next.board[move.to] = piece;
  next.board[move.from] = null;
  next.halfmoveClock = captured ? 0 : next.halfmoveClock + 1;
  if (state.sideToMove === 'b') {
    next.fullmoveNumber += 1;
  }
  next.sideToMove = oppositeSide(state.sideToMove);
  return next;
}

/**
 * Check if both sides lack any attacking piece (R, N, C, P)
 */
export function isInsufficientMaterial(board) {
  for (let i = 0; i < board.length; i++) {
    const p = board[i];
    if (!p) continue;
    const t = p.toUpperCase();
    if (t === 'R' || t === 'N' || t === 'C' || t === 'P') return false;
  }
  return true;
}

/**
 * Determine current game status:
 * { over: boolean, winner: 'w'|'b'|null, reason: string, inCheck: boolean, repetitionWarning: boolean }
 */
export function getGameStatus(state, positionCounts = null) {
  const inCheck = isInCheck(state.board, state.sideToMove);
  const legalMoves = generateLegalMoves(state);

  if (legalMoves.length === 0) {
    const winner = oppositeSide(state.sideToMove);
    return {
      over: true,
      winner,
      reason: inCheck ? '绝杀' : '困毙',
      inCheck,
      repetitionWarning: false,
    };
  }

  if (state.halfmoveClock >= 120) {
    return {
      over: true,
      winner: null,
      reason: '自然限着（60回合无吃子判和）',
      inCheck,
      repetitionWarning: false,
    };
  }

  if (isInsufficientMaterial(state.board)) {
    return {
      over: true,
      winner: null,
      reason: '双方无进攻子力，判和',
      inCheck,
      repetitionWarning: false,
    };
  }

  let repetitionWarning = false;
  if (positionCounts) {
    const key = positionKey(state);
    const count = positionCounts.get(key) || 0;
    if (count >= 3) {
      return {
        over: true,
        winner: null,
        reason: '三次重复局面，判和',
        inCheck,
        repetitionWarning: true,
      };
    }
    if (count === 2) repetitionWarning = true;
  }

  return {
    over: false,
    winner: null,
    reason: '',
    inCheck,
    repetitionWarning,
  };
}
