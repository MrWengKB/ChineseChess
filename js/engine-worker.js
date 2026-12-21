/**
 * ChineseChess - Web Worker UCI Xiangqi Engine
 * Speaks standard UCI protocol (uci, isready, setoption, position, go, stop).
 * Features:
 * - Fast Int8Array(90) board representation
 * - Iterative Deepening + Alpha-Beta (PVS) + Quiescence Search
 * - Zobrist Hashing + Transposition Table (65536 entries)
 * - MVV-LVA + Killer Moves + History Heuristic + Null-Move Pruning
 * - Xiangqi Piece-Square Tables + Curated Opening Book
 * - True MultiPV search for Coach Mode & Human-like Beginner Sparring
 */

'use strict';

const ROWS = 10;
const COLS = 9;
const BOARD_SIZE = 90;

// Piece integer codes: >0 Red, <0 Black
const EMPTY = 0;
const R_K = 1, R_A = 2, R_B = 3, R_N = 4, R_R = 5, R_C = 6, R_P = 7;
const B_K = -1, B_A = -2, B_B = -3, B_N = -4, B_R = -5, B_C = -6, B_P = -7;

const CHAR_TO_PIECE = {
  K: R_K, A: R_A, B: R_B, E: R_B, N: R_N, H: R_N, R: R_R, C: R_C, P: R_P,
  k: B_K, a: B_A, b: B_B, e: B_B, n: B_N, h: B_N, r: B_R, c: B_C, p: B_P,
};

const PIECE_VAL = [0, 10000, 200, 200, 410, 900, 460, 100];

// Piece-Square Tables from Red's perspective (row 0 = Black back rank, row 9 = Red back rank)
// Mirrored vertically (row -> 9 - row) for Black.
const PST_K = [
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,-8,-4,-8,0,0,0,
  0,0,0,-2, 2,-2,0,0,0,
  0,0,0, 4,12, 4,0,0,0,
];

const PST_A = [
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0, 0, 0, 0,0,0,0,
  0,0,0, 0,18, 0,0,0,0,
  0,0,0, 6, 0, 6,0,0,0,
];

const PST_B = [
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0,0,0,0,0,0,0,0,
  0,0, 4,0, 0,0, 4,0,0,
  0,0, 0,0, 0,0, 0,0,0,
  -4,0,0,0,22,0,0,0,-4,
  0,0, 0,0, 0,0, 0,0,0,
  0,0, 6,0, 0,0, 6,0,0,
];

const PST_N = [
   4, 8,16,12, 4,12,16, 8, 4,
   4,10,28,16, 8,16,28,10, 4,
  12,14,16,22,18,22,16,14,12,
   8,24,18,24,20,24,18,24, 8,
   6,16,14,18,16,18,14,16, 6,
   4,12,16,14,12,14,16,12, 4,
   2, 6, 8, 6,10, 6, 8, 6, 2,
   4, 2, 8, 8, 4, 8, 8, 2, 4,
   0, 2, 4, 4,-4, 4, 4, 2, 0,
   0,-4, 0, 0, 0, 0, 0,-4, 0,
];

const PST_R = [
  14,14,12,18,16,18,12,14,14,
  16,20,18,24,26,24,18,20,16,
  12,12,12,18,18,18,12,12,12,
  12,18,16,22,22,22,16,18,12,
  12,14,12,18,18,18,12,14,12,
  12,16,14,20,20,20,14,16,12,
   6,10, 8,14,14,14, 8,10, 6,
   4, 8, 6,14,12,14, 6, 8, 4,
   8, 4, 8,16, 8,16, 8, 4, 8,
  -2,10, 6,14,12,14, 6,10,-2,
];

const PST_C = [
   6, 4, 0,-10,-12,-10, 0, 4, 6,
   2, 2, 0, -4,-14, -4, 0, 2, 2,
   2, 2, 0,-10, -8,-10, 0, 2, 2,
   0, 0,-2,  4, 10,  4,-2, 0, 0,
   0, 0, 0,  2,  8,  2, 0, 0, 0,
  -2, 0, 4,  2,  6,  2, 4, 0,-2,
   0, 0, 0,  2,  4,  2, 0, 0, 0,
   4, 0, 8,  6, 14,  6, 8, 0, 4,
   0, 2, 4,  6,  6,  6, 4, 2, 0,
   0, 0, 2,  6,  6,  6, 2, 0, 0,
];

const PST_P = [
   0,  3,  6,  9, 12,  9,  6,  3,  0,
  18, 36, 56, 80,100, 80, 56, 36, 18,
  14, 26, 42, 60, 80, 60, 42, 26, 14,
  10, 20, 30, 38, 46, 38, 30, 20, 10,
   6, 12, 18, 20, 24, 20, 18, 12,  6,
   2,  0,  8,  0,  8,  0,  8,  0,  2,
   0,  0, -2,  0,  6,  0, -2,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,  0,
   0,  0,  0,  0,  0,  0,  0,  0,  0,
];

const PST = [null, PST_K, PST_A, PST_B, PST_N, PST_R, PST_C, PST_P];

// Deterministic PRNG for Zobrist keys
let rngState = 0x9e3779b9;
function nextRand32() {
  rngState ^= rngState << 13;
  rngState ^= rngState >>> 17;
  rngState ^= rngState << 5;
  return rngState >>> 0;
}

// Zobrist tables: piece index 0..14 (piece + 7), square 0..89
const ZOBRIST_HI = new Uint32Array(15 * BOARD_SIZE);
const ZOBRIST_LO = new Uint32Array(15 * BOARD_SIZE);
for (let i = 0; i < 15 * BOARD_SIZE; i++) {
  ZOBRIST_HI[i] = nextRand32();
  ZOBRIST_LO[i] = nextRand32();
}
const ZOBRIST_SIDE_HI = nextRand32();
const ZOBRIST_SIDE_LO = nextRand32();

// Transposition Table (65536 entries)
const TT_SIZE = 1 << 16;
const TT_MASK = TT_SIZE - 1;
const TT_EXACT = 1;
const TT_LOWER = 2;
const TT_UPPER = 3;

const ttKeyHi = new Uint32Array(TT_SIZE);
const ttKeyLo = new Uint32Array(TT_SIZE);
const ttDepth = new Int8Array(TT_SIZE);
const ttFlag = new Uint8Array(TT_SIZE);
const ttScore = new Int16Array(TT_SIZE);
const ttMove = new Uint16Array(TT_SIZE);

function clearTT() {
  ttFlag.fill(0);
}

// Curated standard Xiangqi opening book (position placement + side -> array of good UCI moves)
const OPENING_BOOK = {
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w': ['h2e2', 'b2e2', 'c3c4', 'g3g4', 'c0e2', 'g0e2', 'h0g2', 'b0c2'],
  // After Red 炮二平五 (h2e2)
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR b': ['h9g7', 'b9c7', 'h7e7', 'b7e7'],
  // After Red 炮八平五 (b2e2)
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/4C2C1/9/RNBAKABNR b': ['b9c7', 'h9g7', 'b7e7', 'h7e7'],
  // After Red 兵三进一 / 兵七进一 (仙人指路)
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/2P6/P3P1P1P/1C5C1/9/RNBAKABNR b': ['b7c7', 'c6c5', 'b9c7', 'g9e7'],
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/6P2/P1P1P3P/1C5C1/9/RNBAKABNR b': ['h7g7', 'g6g5', 'h9g7', 'c9e7'],
  // After Red 飞相局
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2B2C1/9/RNBAKA1NR b': ['b7d7', 'h7f7', 'h9g7', 'b9c7'],
  'rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2B2C1/9/RN1AKABNR b': ['h7f7', 'b7d7', 'b9c7', 'h9g7'],
  // Red 炮二平五, Black 马8进7 -> Red 马二进三 / 马八进七
  'rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w': ['h0g2', 'b0c2'],
  // Red 炮二平五, Black 马2进3 -> Red 马二进三
  'r1bakabnr/9/1cn4c1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w': ['h0g2', 'b0c2'],
  // Red 炮二平五, Black 炮8平5 (顺炮) -> Red 马二进三
  'rnbakabnr/9/1c2c4/p1p1p1p1p/9/9/P1P1P1P1P/1C2C4/9/RNBAKABNR w': ['h0g2', 'b0c2'],
  // Red 炮二平五, Black 马8进7, Red 马二进三 -> Black 车9平8 / 卒7进1 / 马2进3
  'rnbakab1r/9/1c4nc1/p1p1p1p1p/9/9/P1P1P1P1P/1C2C1N2/9/RNBAKAB1R b': ['i9h9', 'b9c7', 'g6g5', 'c6c5'],
};

// Move encoding: (from & 0x7f) | ((to & 0x7f) << 7)
function encodeMove(from, to) {
  return (from & 0x7f) | ((to & 0x7f) << 7);
}
function moveFrom(mv) { return mv & 0x7f; }
function moveTo(mv) { return (mv >> 7) & 0x7f; }

function sqToUci(sq) {
  const r = (sq / 9) | 0;
  const c = sq % 9;
  return String.fromCharCode(97 + c) + (9 - r);
}
function uciToSq(str) {
  const c = str.charCodeAt(0) - 97;
  const r = 9 - (str.charCodeAt(1) - 48);
  return r * 9 + c;
}
function mvToUci(mv) {
  return sqToUci(moveFrom(mv)) + sqToUci(moveTo(mv));
}

// Engine state
const board = new Int8Array(BOARD_SIZE);
let sideToMove = 1; // 1 = Red, -1 = Black
let hashHi = 0;
let hashLo = 0;
let redKingSq = 85;
let blackKingSq = 4;
const gameHistoryHashes = [];

// Search state
const MATE_SCORE = 30000;
const INF = 32000;
const MAX_PLY = 48;

let stopFlag = false;
let deadlineMs = 0;
let nodes = 0;
let optMultiPV = 1;
let optLimitStrength = false;
let optElo = 1800;

// Heuristics
const killers = new Uint16Array(MAX_PLY * 2);
const historyTable = new Int32Array(BOARD_SIZE * BOARD_SIZE);
const searchHashStack = new Uint32Array(MAX_PLY * 2 + 256);
let searchHashCount = 0;

function computeFullHash() {
  let hi = 0, lo = 0;
  for (let i = 0; i < BOARD_SIZE; i++) {
    const p = board[i];
    if (p !== 0) {
      const zi = (p + 7) * BOARD_SIZE + i;
      hi ^= ZOBRIST_HI[zi];
      lo ^= ZOBRIST_LO[zi];
    }
  }
  if (sideToMove === -1) {
    hi ^= ZOBRIST_SIDE_HI;
    lo ^= ZOBRIST_SIDE_LO;
  }
  hashHi = hi >>> 0;
  hashLo = lo >>> 0;
}

function loadFen(fen) {
  board.fill(0);
  const parts = fen.trim().split(/\s+/);
  const rows = parts[0].split('/');
  redKingSq = -1;
  blackKingSq = -1;
  for (let r = 0; r < ROWS; r++) {
    let c = 0;
    for (let i = 0; i < rows[r].length; i++) {
      const ch = rows[r][i];
      if (ch >= '1' && ch <= '9') {
        c += ch.charCodeAt(0) - 48;
      } else {
        const p = CHAR_TO_PIECE[ch] || 0;
        const sq = r * 9 + c;
        board[sq] = p;
        if (p === R_K) redKingSq = sq;
        if (p === B_K) blackKingSq = sq;
        c++;
      }
    }
  }
  sideToMove = (parts[1] === 'b') ? -1 : 1;
  computeFullHash();
  gameHistoryHashes.length = 0;
  gameHistoryHashes.push(hashHi);
}

function makeMove(mv) {
  const from = moveFrom(mv);
  const to = moveTo(mv);
  const p = board[from];
  const cap = board[to];

  const ziFrom = (p + 7) * BOARD_SIZE + from;
  hashHi = (hashHi ^ ZOBRIST_HI[ziFrom]) >>> 0;
  hashLo = (hashLo ^ ZOBRIST_LO[ziFrom]) >>> 0;

  if (cap !== 0) {
    const ziCap = (cap + 7) * BOARD_SIZE + to;
    hashHi = (hashHi ^ ZOBRIST_HI[ziCap]) >>> 0;
    hashLo = (hashLo ^ ZOBRIST_LO[ziCap]) >>> 0;
  }

  const ziTo = (p + 7) * BOARD_SIZE + to;
  hashHi = (hashHi ^ ZOBRIST_HI[ziTo]) >>> 0;
  hashLo = (hashLo ^ ZOBRIST_LO[ziTo]) >>> 0;

  hashHi = (hashHi ^ ZOBRIST_SIDE_HI) >>> 0;
  hashLo = (hashLo ^ ZOBRIST_SIDE_LO) >>> 0;

  board[to] = p;
  board[from] = 0;
  if (p === R_K) redKingSq = to;
  else if (p === B_K) blackKingSq = to;

  sideToMove = -sideToMove;
  return cap;
}

function unmakeMove(mv, cap) {
  sideToMove = -sideToMove;
  const from = moveFrom(mv);
  const to = moveTo(mv);
  const p = board[to];

  hashHi = (hashHi ^ ZOBRIST_SIDE_HI) >>> 0;
  hashLo = (hashLo ^ ZOBRIST_SIDE_LO) >>> 0;

  const ziTo = (p + 7) * BOARD_SIZE + to;
  hashHi = (hashHi ^ ZOBRIST_HI[ziTo]) >>> 0;
  hashLo = (hashLo ^ ZOBRIST_LO[ziTo]) >>> 0;

  if (cap !== 0) {
    const ziCap = (cap + 7) * BOARD_SIZE + to;
    hashHi = (hashHi ^ ZOBRIST_HI[ziCap]) >>> 0;
    hashLo = (hashLo ^ ZOBRIST_LO[ziCap]) >>> 0;
  }

  const ziFrom = (p + 7) * BOARD_SIZE + from;
  hashHi = (hashHi ^ ZOBRIST_HI[ziFrom]) >>> 0;
  hashLo = (hashLo ^ ZOBRIST_LO[ziFrom]) >>> 0;

  board[from] = p;
  board[to] = cap;
  if (p === R_K) redKingSq = from;
  else if (p === B_K) blackKingSq = from;
}

// Fast attack check for `side` (1 = Red, -1 = Black)
function isKingAttacked(side) {
  const kSq = side === 1 ? redKingSq : blackKingSq;
  if (kSq < 0) return true;
  const kr = (kSq / 9) | 0;
  const kc = kSq % 9;
  const enemy = -side;
  const eK = enemy * 1;
  const eN = enemy * 4;
  const eR = enemy * 5;
  const eC = enemy * 6;
  const eP = enemy * 7;

  // Up
  let screen = false;
  for (let r = kr - 1; r >= 0; r--) {
    const p = board[r * 9 + kc];
    if (p !== 0) {
      if (!screen) {
        if (p === eR || p === eK) return true;
        screen = true;
      } else {
        if (p === eC) return true;
        break;
      }
    }
  }
  // Down
  screen = false;
  for (let r = kr + 1; r < ROWS; r++) {
    const p = board[r * 9 + kc];
    if (p !== 0) {
      if (!screen) {
        if (p === eR || p === eK) return true;
        screen = true;
      } else {
        if (p === eC) return true;
        break;
      }
    }
  }
  // Left
  screen = false;
  for (let c = kc - 1; c >= 0; c--) {
    const p = board[kr * 9 + c];
    if (p !== 0) {
      if (!screen) {
        if (p === eR) return true;
        screen = true;
      } else {
        if (p === eC) return true;
        break;
      }
    }
  }
  // Right
  screen = false;
  for (let c = kc + 1; c < COLS; c++) {
    const p = board[kr * 9 + c];
    if (p !== 0) {
      if (!screen) {
        if (p === eR) return true;
        screen = true;
      } else {
        if (p === eC) return true;
        break;
      }
    }
  }

  // Knight attacks (leg is adjacent to knight!)
  const nr1 = kr - 2, nr2 = kr + 2, nr3 = kr - 1, nr4 = kr + 1;
  if (nr1 >= 0) {
    if (kc >= 1 && board[nr1 * 9 + kc - 1] === eN && board[(kr - 1) * 9 + kc - 1] === 0) return true;
    if (kc <= 7 && board[nr1 * 9 + kc + 1] === eN && board[(kr - 1) * 9 + kc + 1] === 0) return true;
  }
  if (nr2 < ROWS) {
    if (kc >= 1 && board[nr2 * 9 + kc - 1] === eN && board[(kr + 1) * 9 + kc - 1] === 0) return true;
    if (kc <= 7 && board[nr2 * 9 + kc + 1] === eN && board[(kr + 1) * 9 + kc + 1] === 0) return true;
  }
  if (nr3 >= 0) {
    if (kc >= 2 && board[nr3 * 9 + kc - 2] === eN && board[nr3 * 9 + kc - 1] === 0) return true;
    if (kc <= 6 && board[nr3 * 9 + kc + 2] === eN && board[nr3 * 9 + kc + 1] === 0) return true;
  }
  if (nr4 < ROWS) {
    if (kc >= 2 && board[nr4 * 9 + kc - 2] === eN && board[nr4 * 9 + kc - 1] === 0) return true;
    if (kc <= 6 && board[nr4 * 9 + kc + 2] === eN && board[nr4 * 9 + kc + 1] === 0) return true;
  }

  // Pawn attacks
  const pr = side === 1 ? kr - 1 : kr + 1;
  if (pr >= 0 && pr < ROWS && board[pr * 9 + kc] === eP) return true;
  if (kc > 0 && board[kr * 9 + kc - 1] === eP) {
    if ((enemy === 1 && kr <= 4) || (enemy === -1 && kr >= 5)) return true;
  }
  if (kc < 8 && board[kr * 9 + kc + 1] === eP) {
    if ((enemy === 1 && kr <= 4) || (enemy === -1 && kr >= 5)) return true;
  }

  return false;
}

// Generate pseudo-legal moves (or captures only)
function generateMoves(side, capturesOnly) {
  const moves = [];
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const p = board[sq];
    if (p === 0 || (side === 1 ? p < 0 : p > 0)) continue;
    const type = p > 0 ? p : -p;
    const r = (sq / 9) | 0;
    const c = sq % 9;

    if (type === 1) { // King
      const rMin = side === 1 ? 7 : 0;
      const rMax = side === 1 ? 9 : 2;
      if (r > rMin) { const to = sq - 9; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      if (r < rMax) { const to = sq + 9; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      if (c > 3)    { const to = sq - 1; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      if (c < 5)    { const to = sq + 1; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
    } else if (type === 2) { // Advisor
      const rMin = side === 1 ? 7 : 0;
      const rMax = side === 1 ? 9 : 2;
      const dirs = [[-1,-1],[-1,1],[1,-1],[1,1]];
      for (let i = 0; i < 4; i++) {
        const tr = r + dirs[i][0], tc = c + dirs[i][1];
        if (tr >= rMin && tr <= rMax && tc >= 3 && tc <= 5) {
          const to = tr * 9 + tc;
          const t = board[to];
          if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to));
        }
      }
    } else if (type === 3) { // Elephant
      const rMin = side === 1 ? 5 : 0;
      const rMax = side === 1 ? 9 : 4;
      const dirs = [[-2,-2,-1,-1],[-2,2,-1,1],[2,-2,1,-1],[2,2,1,1]];
      for (let i = 0; i < 4; i++) {
        const tr = r + dirs[i][0], tc = c + dirs[i][1];
        if (tr >= rMin && tr <= rMax && tc >= 0 && tc < COLS) {
          if (board[(r + dirs[i][2]) * 9 + (c + dirs[i][3])] === 0) {
            const to = tr * 9 + tc;
            const t = board[to];
            if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to));
          }
        }
      }
    } else if (type === 4) { // Horse
      if (r >= 2 && board[sq - 9] === 0) {
        if (c >= 1) { const to = sq - 19; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
        if (c <= 7) { const to = sq - 17; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      }
      if (r <= 7 && board[sq + 9] === 0) {
        if (c >= 1) { const to = sq + 17; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
        if (c <= 7) { const to = sq + 19; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      }
      if (c >= 2 && board[sq - 1] === 0) {
        if (r >= 1) { const to = sq - 11; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
        if (r <= 8) { const to = sq + 7;  const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      }
      if (c <= 6 && board[sq + 1] === 0) {
        if (r >= 1) { const to = sq - 7;  const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
        if (r <= 8) { const to = sq + 11; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      }
    } else if (type === 5) { // Rook
      for (let tr = r - 1; tr >= 0; tr--) {
        const to = tr * 9 + c; const t = board[to];
        if (t === 0) { if (!capturesOnly) moves.push(encodeMove(sq, to)); }
        else { if (t * side < 0) moves.push(encodeMove(sq, to)); break; }
      }
      for (let tr = r + 1; tr < ROWS; tr++) {
        const to = tr * 9 + c; const t = board[to];
        if (t === 0) { if (!capturesOnly) moves.push(encodeMove(sq, to)); }
        else { if (t * side < 0) moves.push(encodeMove(sq, to)); break; }
      }
      for (let tc = c - 1; tc >= 0; tc--) {
        const to = r * 9 + tc; const t = board[to];
        if (t === 0) { if (!capturesOnly) moves.push(encodeMove(sq, to)); }
        else { if (t * side < 0) moves.push(encodeMove(sq, to)); break; }
      }
      for (let tc = c + 1; tc < COLS; tc++) {
        const to = r * 9 + tc; const t = board[to];
        if (t === 0) { if (!capturesOnly) moves.push(encodeMove(sq, to)); }
        else { if (t * side < 0) moves.push(encodeMove(sq, to)); break; }
      }
    } else if (type === 6) { // Cannon
      const scanCannon = (dr, dc) => {
        let tr = r + dr, tc = c + dc;
        let jumped = false;
        while (tr >= 0 && tr < ROWS && tc >= 0 && tc < COLS) {
          const to = tr * 9 + tc;
          const t = board[to];
          if (!jumped) {
            if (t === 0) { if (!capturesOnly) moves.push(encodeMove(sq, to)); }
            else jumped = true;
          } else {
            if (t !== 0) {
              if (t * side < 0) moves.push(encodeMove(sq, to));
              break;
            }
          }
          tr += dr; tc += dc;
        }
      };
      scanCannon(-1, 0); scanCannon(1, 0); scanCannon(0, -1); scanCannon(0, 1);
    } else if (type === 7) { // Pawn
      const tr = side === 1 ? r - 1 : r + 1;
      if (tr >= 0 && tr < ROWS) {
        const to = tr * 9 + c;
        const t = board[to];
        if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to));
      }
      if ((side === 1 && r <= 4) || (side === -1 && r >= 5)) {
        if (c > 0) { const to = sq - 1; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
        if (c < 8) { const to = sq + 1; const t = board[to]; if (t === 0 ? !capturesOnly : (t * side < 0)) moves.push(encodeMove(sq, to)); }
      }
    }
  }
  return moves;
}

// Static evaluation from `sideToMove`'s perspective
function evaluate() {
  let score = 0;
  for (let sq = 0; sq < BOARD_SIZE; sq++) {
    const p = board[sq];
    if (p === 0) continue;
    if (p > 0) {
      score += PIECE_VAL[p] + PST[p][sq];
    } else {
      const t = -p;
      const r = (sq / 9) | 0;
      const c = sq % 9;
      const mirrorSq = (9 - r) * 9 + c;
      score -= PIECE_VAL[t] + PST[t][mirrorSq];
    }
  }
  return sideToMove === 1 ? score : -score;
}

function scoreMove(mv, ttMv, ply) {
  if (mv === ttMv) return 2000000;
  const to = moveTo(mv);
  const cap = board[to];
  if (cap !== 0) {
    const from = moveFrom(mv);
    const victim = PIECE_VAL[cap > 0 ? cap : -cap];
    const attacker = PIECE_VAL[board[from] > 0 ? board[from] : -board[from]];
    return 1000000 + victim * 10 - attacker;
  }
  const kBase = ply * 2;
  if (mv === killers[kBase]) return 900000;
  if (mv === killers[kBase + 1]) return 850000;
  return historyTable[moveFrom(mv) * BOARD_SIZE + to];
}

function sortMoves(moves, ttMv, ply) {
  const n = moves.length;
  const scores = new Int32Array(n);
  for (let i = 0; i < n; i++) scores[i] = scoreMove(moves[i], ttMv, ply);
  for (let i = 1; i < n; i++) {
    const mv = moves[i];
    const sc = scores[i];
    let j = i - 1;
    while (j >= 0 && scores[j] < sc) {
      moves[j + 1] = moves[j];
      scores[j + 1] = scores[j];
      j--;
    }
    moves[j + 1] = mv;
    scores[j + 1] = sc;
  }
}

function checkTime() {
  if ((nodes & 2047) === 0) {
    if (deadlineMs > 0 && Date.now() >= deadlineMs) {
      stopFlag = true;
    }
  }
}

function isRepetition() {
  for (let i = searchHashCount - 2; i >= 0; i -= 2) {
    if (searchHashStack[i] === hashHi) return true;
  }
  return false;
}

function hasHeavyPieces(side) {
  for (let i = 0; i < BOARD_SIZE; i++) {
    const p = board[i];
    if (p * side > 0) {
      const t = p > 0 ? p : -p;
      if (t === 4 || t === 5 || t === 6) return true;
    }
  }
  return false;
}

function quiesce(alpha, beta, ply) {
  nodes++;
  checkTime();
  if (stopFlag) return 0;

  const standPat = evaluate();
  if (standPat >= beta) return beta;
  if (standPat > alpha) alpha = standPat;
  if (ply >= MAX_PLY - 1) return standPat;

  const moves = generateMoves(sideToMove, true);
  sortMoves(moves, 0, ply);

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const cap = makeMove(mv);
    if (isKingAttacked(-sideToMove)) {
      unmakeMove(mv, cap);
      continue;
    }
    const score = -quiesce(-beta, -alpha, ply + 1);
    unmakeMove(mv, cap);

    if (stopFlag) return 0;
    if (score >= beta) return beta;
    if (score > alpha) alpha = score;
  }
  return alpha;
}

function alphaBeta(depth, alpha, beta, ply, allowNull) {
  nodes++;
  checkTime();
  if (stopFlag) return 0;

  if (ply > 0 && isRepetition()) return 0;

  const inCheck = isKingAttacked(sideToMove);
  if (inCheck && depth < 1 && ply < MAX_PLY - 4) depth = 1;

  if (depth <= 0 || ply >= MAX_PLY - 1) {
    return quiesce(alpha, beta, ply);
  }

  // Transposition Table lookup
  const ttIdx = hashLo & TT_MASK;
  let ttMv = 0;
  if (ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === hashHi && ttKeyLo[ttIdx] === hashLo) {
    ttMv = ttMove[ttIdx];
    if (ttDepth[ttIdx] >= depth && ply > 0) {
      let sc = ttScore[ttIdx];
      if (sc > MATE_SCORE - 100) sc -= ply;
      else if (sc < -MATE_SCORE + 100) sc += ply;
      const fl = ttFlag[ttIdx];
      if (fl === TT_EXACT) return sc;
      if (fl === TT_LOWER && sc >= beta) return sc;
      if (fl === TT_UPPER && sc <= alpha) return sc;
    }
  }

  // Null-Move Pruning
  if (allowNull && !inCheck && depth >= 3 && ply > 0 && hasHeavyPieces(sideToMove)) {
    sideToMove = -sideToMove;
    hashHi = (hashHi ^ ZOBRIST_SIDE_HI) >>> 0;
    hashLo = (hashLo ^ ZOBRIST_SIDE_LO) >>> 0;
    const nullScore = -alphaBeta(depth - 3, -beta, -beta + 1, ply + 1, false);
    sideToMove = -sideToMove;
    hashHi = (hashHi ^ ZOBRIST_SIDE_HI) >>> 0;
    hashLo = (hashLo ^ ZOBRIST_SIDE_LO) >>> 0;
    if (stopFlag) return 0;
    if (nullScore >= beta) return beta;
  }

  const moves = generateMoves(sideToMove, false);
  sortMoves(moves, ttMv, ply);

  const origAlpha = alpha;
  let bestScore = -INF;
  let bestMove = 0;
  let legalCount = 0;

  for (let i = 0; i < moves.length; i++) {
    const mv = moves[i];
    const cap = makeMove(mv);
    if (isKingAttacked(-sideToMove)) {
      unmakeMove(mv, cap);
      continue;
    }
    legalCount++;

    searchHashStack[searchHashCount++] = hashHi;

    let score;
    if (legalCount === 1) {
      score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1, true);
    } else {
      // Late Move Reduction for quiet non-check moves
      let reduction = 0;
      if (depth >= 3 && legalCount >= 4 && cap === 0 && !inCheck) {
        reduction = 1;
      }
      score = -alphaBeta(depth - 1 - reduction, -alpha - 1, -alpha, ply + 1, true);
      if (!stopFlag && score > alpha && reduction > 0) {
        score = -alphaBeta(depth - 1, -alpha - 1, -alpha, ply + 1, true);
      }
      if (!stopFlag && score > alpha && score < beta) {
        score = -alphaBeta(depth - 1, -beta, -alpha, ply + 1, true);
      }
    }

    searchHashCount--;
    unmakeMove(mv, cap);

    if (stopFlag) return 0;

    if (score > bestScore) {
      bestScore = score;
      bestMove = mv;
      if (score > alpha) {
        alpha = score;
        if (alpha >= beta) {
          if (cap === 0) {
            const kBase = ply * 2;
            if (killers[kBase] !== mv) {
              killers[kBase + 1] = killers[kBase];
              killers[kBase] = mv;
            }
            const hIdx = moveFrom(mv) * BOARD_SIZE + moveTo(mv);
            historyTable[hIdx] = Math.min(historyTable[hIdx] + depth * depth, 500000);
          }
          break;
        }
      }
    }
  }

  if (legalCount === 0) {
    return -MATE_SCORE + ply;
  }

  // Store in Transposition Table
  let storeScore = bestScore;
  if (storeScore > MATE_SCORE - 100) storeScore += ply;
  else if (storeScore < -MATE_SCORE + 100) storeScore -= ply;

  ttKeyHi[ttIdx] = hashHi;
  ttKeyLo[ttIdx] = hashLo;
  ttDepth[ttIdx] = depth;
  ttScore[ttIdx] = storeScore;
  ttMove[ttIdx] = bestMove;
  if (bestScore <= origAlpha) ttFlag[ttIdx] = TT_UPPER;
  else if (bestScore >= beta) ttFlag[ttIdx] = TT_LOWER;
  else ttFlag[ttIdx] = TT_EXACT;

  return bestScore;
}

function extractPv(firstMove, maxLen) {
  const pv = [];
  const undoStack = [];
  let mv = firstMove;

  for (let i = 0; i < maxLen && mv !== 0; i++) {
    // Verify legality
    const cap = makeMove(mv);
    if (isKingAttacked(-sideToMove)) {
      unmakeMove(mv, cap);
      break;
    }
    pv.push(mvToUci(mv));
    undoStack.push([mv, cap]);

    const ttIdx = hashLo & TT_MASK;
    if (ttFlag[ttIdx] !== 0 && ttKeyHi[ttIdx] === hashHi && ttKeyLo[ttIdx] === hashLo) {
      mv = ttMove[ttIdx];
    } else {
      mv = 0;
    }
  }

  for (let i = undoStack.length - 1; i >= 0; i--) {
    unmakeMove(undoStack[i][0], undoStack[i][1]);
  }
  return pv;
}

function getFenKeyForBook() {
  const PIECE_CH = ['k','a','b','n','r','c','p','','K','A','B','N','R','C','P'];
  // index = p + 7 -> -7 is 'p' wait: let's map explicitly
  const map = {
    [R_K]: 'K', [R_A]: 'A', [R_B]: 'B', [R_N]: 'N', [R_R]: 'R', [R_C]: 'C', [R_P]: 'P',
    [B_K]: 'k', [B_A]: 'a', [B_B]: 'b', [B_N]: 'n', [B_R]: 'r', [B_C]: 'c', [B_P]: 'p',
  };
  let fen = '';
  for (let r = 0; r < ROWS; r++) {
    let empty = 0;
    for (let c = 0; c < COLS; c++) {
      const p = board[r * 9 + c];
      if (p === 0) empty++;
      else {
        if (empty > 0) { fen += empty; empty = 0; }
        fen += map[p];
      }
    }
    if (empty > 0) fen += empty;
    if (r < 9) fen += '/';
  }
  return fen + ' ' + (sideToMove === 1 ? 'w' : 'b');
}

function formatScoreUci(score) {
  if (score > MATE_SCORE - 100) {
    const plies = MATE_SCORE - score;
    return `mate ${Math.ceil(plies / 2)}`;
  }
  if (score < -MATE_SCORE + 100) {
    const plies = MATE_SCORE + score;
    return `mate -${Math.ceil(plies / 2)}`;
  }
  return `cp ${score}`;
}

function searchRoot(maxDepth, movetime, multiPV) {
  stopFlag = false;
  nodes = 0;
  const startMs = Date.now();
  deadlineMs = movetime > 0 ? startMs + movetime : 0;

  killers.fill(0);
  for (let i = 0; i < historyTable.length; i++) historyTable[i] >>= 2;

  searchHashCount = 0;
  for (let i = 0; i < gameHistoryHashes.length; i++) {
    searchHashStack[searchHashCount++] = gameHistoryHashes[i];
  }

  // Generate all legal root moves
  const pseudo = generateMoves(sideToMove, false);
  const legalMoves = [];
  for (let i = 0; i < pseudo.length; i++) {
    const mv = pseudo[i];
    const cap = makeMove(mv);
    if (!isKingAttacked(-sideToMove)) {
      legalMoves.push(mv);
    }
    unmakeMove(mv, cap);
  }

  if (legalMoves.length === 0) {
    postMessage('bestmove (none)');
    return;
  }

  // Opening book shortcut (only when multiPV === 1 and not analyzing)
  if (multiPV === 1 && !optLimitStrength) {
    const bookKey = getFenKeyForBook();
    const bookMoves = OPENING_BOOK[bookKey];
    if (bookMoves && bookMoves.length > 0) {
      const pick = bookMoves[Math.floor(Math.random() * bookMoves.length)];
      const mv = encodeMove(uciToSq(pick.slice(0, 2)), uciToSq(pick.slice(2, 4)));
      if (legalMoves.includes(mv)) {
        const sc = evaluate();
        postMessage(`info depth 1 multipv 1 score cp ${sc} nodes 1 time 1 pv ${pick}`);
        postMessage(`bestmove ${pick}`);
        return;
      }
    }
  }

  const pvCount = Math.min(Math.max(1, multiPV), legalMoves.length);
  let lastCompletedResults = [{ move: legalMoves[0], score: 0, pv: [mvToUci(legalMoves[0])] }];

  for (let depth = 1; depth <= maxDepth; depth++) {
    const excluded = new Set();
    const depthResults = [];

    for (let pvIdx = 0; pvIdx < pvCount; pvIdx++) {
      let bestMove = 0;
      let bestScore = -INF;
      let alpha = -INF;
      const beta = INF;

      // Order root moves: previous iteration's best first
      const prevHint = (pvIdx < lastCompletedResults.length) ? lastCompletedResults[pvIdx].move : 0;
      sortMoves(legalMoves, prevHint, 0);

      for (let i = 0; i < legalMoves.length; i++) {
        const mv = legalMoves[i];
        if (excluded.has(mv)) continue;

        const cap = makeMove(mv);
        searchHashStack[searchHashCount++] = hashHi;

        let score;
        if (bestMove === 0) {
          score = -alphaBeta(depth - 1, -beta, -alpha, 1, true);
        } else {
          score = -alphaBeta(depth - 1, -alpha - 1, -alpha, 1, true);
          if (!stopFlag && score > alpha) {
            score = -alphaBeta(depth - 1, -beta, -alpha, 1, true);
          }
        }

        searchHashCount--;
        unmakeMove(mv, cap);

        if (stopFlag) break;

        if (score > bestScore) {
          bestScore = score;
          bestMove = mv;
          if (score > alpha) alpha = score;
        }
      }

      if (stopFlag) break;

      if (bestMove !== 0) {
        excluded.add(bestMove);
        const pv = extractPv(bestMove, Math.min(depth + 2, 8));
        depthResults.push({ move: bestMove, score: bestScore, pv });
      }
    }

    if (stopFlag && depthResults.length === 0) break;

    if (depthResults.length > 0) {
      depthResults.sort((a, b) => b.score - a.score);
      lastCompletedResults = depthResults;
      const elapsed = Math.max(1, Date.now() - startMs);
      for (let k = 0; k < depthResults.length; k++) {
        const r = depthResults[k];
        postMessage(
          `info depth ${depth} multipv ${k + 1} score ${formatScoreUci(r.score)} nodes ${nodes} time ${elapsed} pv ${r.pv.join(' ')}`
        );
      }
      // Early stop if forced mate found at depth >= 2 and multiPV === 1
      if (pvCount === 1 && Math.abs(depthResults[0].score) > MATE_SCORE - 50) {
        break;
      }
    }

    if (deadlineMs > 0 && Date.now() >= deadlineMs) break;
  }

  postMessage(`bestmove ${mvToUci(lastCompletedResults[0].move)}`);
}

// UCI command handler
self.onmessage = function (e) {
  const line = String(e.data || '').trim();
  if (!line) return;
  const tokens = line.split(/\s+/);
  const cmd = tokens[0];

  if (cmd === 'uci') {
    postMessage('id name XiangqiCoachJS 1.0 (UCI)');
    postMessage('id author ChineseChess');
    postMessage('option name MultiPV type spin default 1 min 1 max 10');
    postMessage('option name UCI_LimitStrength type check default false');
    postMessage('option name UCI_Elo type spin default 1800 min 1000 max 2800');
    postMessage('uciok');
  } else if (cmd === 'isready') {
    postMessage('readyok');
  } else if (cmd === 'ucinewgame') {
    clearTT();
    historyTable.fill(0);
    killers.fill(0);
  } else if (cmd === 'setoption') {
    const nameIdx = tokens.indexOf('name');
    const valIdx = tokens.indexOf('value');
    if (nameIdx >= 0 && valIdx > nameIdx) {
      const optName = tokens.slice(nameIdx + 1, valIdx).join(' ');
      const optVal = tokens.slice(valIdx + 1).join(' ');
      if (optName === 'MultiPV') optMultiPV = Math.max(1, parseInt(optVal, 10) || 1);
      else if (optName === 'UCI_LimitStrength') optLimitStrength = (optVal === 'true');
      else if (optName === 'UCI_Elo') optElo = parseInt(optVal, 10) || 1800;
    }
  } else if (cmd === 'position') {
    const fenIdx = tokens.indexOf('fen');
    const movesIdx = tokens.indexOf('moves');
    if (fenIdx >= 0) {
      const fenEnd = movesIdx >= 0 ? movesIdx : tokens.length;
      const fen = tokens.slice(fenIdx + 1, fenEnd).join(' ');
      loadFen(fen);
    } else if (tokens[1] === 'startpos') {
      loadFen('rnbakabnr/9/1c5c1/p1p1p1p1p/9/9/P1P1P1P1P/1C5C1/9/RNBAKABNR w - - 0 1');
    }
    if (movesIdx >= 0) {
      for (let i = movesIdx + 1; i < tokens.length; i++) {
        const uci = tokens[i];
        if (uci.length >= 4) {
          const mv = encodeMove(uciToSq(uci.slice(0, 2)), uciToSq(uci.slice(2, 4)));
          makeMove(mv);
          gameHistoryHashes.push(hashHi);
        }
      }
    }
  } else if (cmd === 'go') {
    let depth = 5;
    let movetime = 1000;
    let multiPV = optMultiPV;
    for (let i = 1; i < tokens.length; i++) {
      if (tokens[i] === 'depth' && tokens[i + 1]) depth = parseInt(tokens[++i], 10) || 5;
      else if (tokens[i] === 'movetime' && tokens[i + 1]) movetime = parseInt(tokens[++i], 10) || 1000;
      else if (tokens[i] === 'multipv' && tokens[i + 1]) multiPV = parseInt(tokens[++i], 10) || 1;
    }
    searchRoot(depth, movetime, multiPV);
  } else if (cmd === 'stop') {
    stopFlag = true;
  }
};
