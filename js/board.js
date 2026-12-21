/**
 * ChineseChess - Full-Vector SVG Xiangqi Board Renderer
 * Handles board grid, palace diagonals, star markers, river text, file labels,
 * pieces, selection glow, legal dots, last-move brackets, check alert, and Coach SVG hint arrows.
 */

import { ROWS, COLS, PIECE_LABELS, idx, rowOf, colOf, isRed } from './rules.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const CELL = 56;
const MX = 46;
const MY = 48;
const WIDTH = MX * 2 + (COLS - 1) * CELL;   // 540
const HEIGHT = MY * 2 + (ROWS - 1) * CELL;  // 600
const PIECE_R = 23.5;

const RED_FILES = ['九', '八', '七', '六', '五', '四', '三', '二', '一'];
const BLACK_FILES = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

function el(tag, attrs = {}, text = null) {
  const node = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    node.setAttribute(k, String(v));
  }
  if (text !== null) node.textContent = text;
  return node;
}

export class XiangqiBoard {
  constructor(container, onSquareClick) {
    this.container = container;
    this.onSquareClick = onSquareClick;
    this.flipped = false;

    this.svg = el('svg', {
      viewBox: `0 0 ${WIDTH} ${HEIGHT}`,
      class: 'xiangqi-svg',
      role: 'img',
      'aria-label': '中国象棋棋盘',
    });

    this._buildDefs();
    this.gridLayer = el('g', { class: 'layer-grid' });
    this.fileLabelLayer = el('g', { class: 'layer-file-labels' });
    this.lastMoveLayer = el('g', { class: 'layer-last-move' });
    this.pieceLayer = el('g', { class: 'layer-pieces' });
    this.hintLayer = el('g', { class: 'layer-hints' });
    this.legalLayer = el('g', { class: 'layer-legal' });
    this.hitLayer = el('g', { class: 'layer-hits' });

    this.svg.append(
      this.gridLayer,
      this.fileLabelLayer,
      this.lastMoveLayer,
      this.pieceLayer,
      this.hintLayer,
      this.legalLayer,
      this.hitLayer
    );

    this._drawStaticGrid();
    this._drawFileLabels();
    this._drawHitTargets();

    this.container.innerHTML = '';
    this.container.appendChild(this.svg);
  }

  _buildDefs() {
    const defs = el('defs');

    // Warm wood board gradient
    const boardGrad = el('linearGradient', { id: 'woodBoardGrad', x1: '0%', y1: '0%', x2: '100%', y2: '100%' });
    boardGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#F2D7A7' }),
      el('stop', { offset: '50%', 'stop-color': '#ECC98E' }),
      el('stop', { offset: '100%', 'stop-color': '#E4BC7A' })
    );

    // 2D Handcrafted Piece — Outer turned wood rim gradient (top-left light to bottom-right shadow)
    const pieceRimGrad = el('linearGradient', { id: 'pieceRimGrad', x1: '18%', y1: '12%', x2: '85%', y2: '88%' });
    pieceRimGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#FDF3DF' }),
      el('stop', { offset: '45%', 'stop-color': '#DFBE8A' }),
      el('stop', { offset: '100%', 'stop-color': '#9E703E' })
    );

    // 2D Handcrafted Piece — Ivory / boxwood satin face radial gradient
    const pieceGrad = el('radialGradient', { id: 'pieceDiscGrad', cx: '36%', cy: '28%', r: '72%' });
    pieceGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#FFFDF9' }),
      el('stop', { offset: '55%', 'stop-color': '#F8ECD5' }),
      el('stop', { offset: '88%', 'stop-color': '#EAD4AB' }),
      el('stop', { offset: '100%', 'stop-color': '#D8B986' })
    );

    // Subtle specular top highlight on piece face
    const pieceGlossGrad = el('linearGradient', { id: 'pieceGlossGrad', x1: '0%', y1: '0%', x2: '0%', y2: '100%' });
    pieceGlossGrad.append(
      el('stop', { offset: '0%', 'stop-color': '#FFFFFF', 'stop-opacity': '0.55' }),
      el('stop', { offset: '55%', 'stop-color': '#FFFFFF', 'stop-opacity': '0.0' })
    );

    // Piece drop shadow
    const shadow = el('filter', { id: 'pieceShadow', x: '-25%', y: '-20%', width: '150%', height: '155%' });
    shadow.append(
      el('feDropShadow', { dx: '0', dy: '3', stdDeviation: '2.2', 'flood-color': '#3E220C', 'flood-opacity': '0.38' })
    );

    // Check glow filter
    const checkGlow = el('filter', { id: 'checkGlow', x: '-35%', y: '-35%', width: '170%', height: '170%' });
    checkGlow.append(
      el('feDropShadow', { dx: '0', dy: '0', stdDeviation: '5', 'flood-color': '#DC2626', 'flood-opacity': '0.9' })
    );

    // Hint arrow markers
    const mkArrow = (id, color) => {
      const m = el('marker', {
        id,
        viewBox: '0 0 12 12',
        refX: '8.5',
        refY: '6',
        markerWidth: '5.5',
        markerHeight: '5.5',
        orient: 'auto-start-reverse',
      });
      m.appendChild(el('path', { d: 'M 1 1.5 L 10.5 6 L 1 10.5 L 3.2 6 Z', fill: color }));
      return m;
    };

    defs.append(
      boardGrad,
      pieceRimGrad,
      pieceGrad,
      pieceGlossGrad,
      shadow,
      checkGlow,
      mkArrow('hintArrowPrimary', '#15803D'),
      mkArrow('hintArrowSecondary', '#1D4ED8')
    );
    this.svg.appendChild(defs);
  }

  _coords(row, col) {
    const dr = this.flipped ? (ROWS - 1 - row) : row;
    const dc = this.flipped ? (COLS - 1 - col) : col;
    return {
      x: MX + dc * CELL,
      y: MY + dr * CELL,
    };
  }

  _drawStaticGrid() {
    const g = this.gridLayer;
    g.innerHTML = '';

    // Board wood panel
    g.appendChild(el('rect', {
      x: 4, y: 4, width: WIDTH - 8, height: HEIGHT - 8, rx: 10,
      fill: 'url(#woodBoardGrad)',
      stroke: '#8B5A2B',
      'stroke-width': 2.4,
    }));

    // Outer decorative frame around grid
    const gx0 = MX - 6;
    const gy0 = MY - 6;
    const gw = (COLS - 1) * CELL + 12;
    const gh = (ROWS - 1) * CELL + 12;
    g.appendChild(el('rect', {
      x: gx0, y: gy0, width: gw, height: gh,
      fill: 'none', stroke: '#6B4226', 'stroke-width': 2.4,
    }));

    // Horizontal lines (10)
    for (let r = 0; r < ROWS; r++) {
      const y = MY + r * CELL;
      g.appendChild(el('line', {
        x1: MX, y1: y, x2: MX + (COLS - 1) * CELL, y2: y,
        stroke: '#6B4226', 'stroke-width': (r === 0 || r === 9) ? 1.8 : 1.3,
      }));
    }

    // Vertical lines (9): outer edges full length, inner lines split at river
    for (let c = 0; c < COLS; c++) {
      const x = MX + c * CELL;
      if (c === 0 || c === COLS - 1) {
        g.appendChild(el('line', {
          x1: x, y1: MY, x2: x, y2: MY + (ROWS - 1) * CELL,
          stroke: '#6B4226', 'stroke-width': 1.8,
        }));
      } else {
        g.appendChild(el('line', {
          x1: x, y1: MY, x2: x, y2: MY + 4 * CELL,
          stroke: '#6B4226', 'stroke-width': 1.3,
        }));
        g.appendChild(el('line', {
          x1: x, y1: MY + 5 * CELL, x2: x, y2: MY + 9 * CELL,
          stroke: '#6B4226', 'stroke-width': 1.3,
        }));
      }
    }

    // Palace diagonals
    const drawPalace = (topRow) => {
      const x1 = MX + 3 * CELL, x2 = MX + 5 * CELL;
      const y1 = MY + topRow * CELL, y2 = MY + (topRow + 2) * CELL;
      g.appendChild(el('line', { x1, y1, x2, y2, stroke: '#6B4226', 'stroke-width': 1.25 }));
      g.appendChild(el('line', { x1: x2, y1, x2: x1, y2, stroke: '#6B4226', 'stroke-width': 1.25 }));
    };
    drawPalace(0);
    drawPalace(7);

    // Traditional star markers at cannon & pawn positions
    const starPositions = [
      [2, 1], [2, 7], [7, 1], [7, 7],
      [3, 0], [3, 2], [3, 4], [3, 6], [3, 8],
      [6, 0], [6, 2], [6, 4], [6, 6], [6, 8],
    ];
    for (const [r, c] of starPositions) {
      const x = MX + c * CELL;
      const y = MY + r * CELL;
      const gap = 4.5;
      const len = 9;
      const drawCorner = (sx, sy) => {
        const d = `M ${x + sx * (gap + len)} ${y + sy * gap} L ${x + sx * gap} ${y + sy * gap} L ${x + sx * gap} ${y + sy * (gap + len)}`;
        g.appendChild(el('path', { d, fill: 'none', stroke: '#6B4226', 'stroke-width': 1.3 }));
      };
      if (c > 0) { drawCorner(-1, -1); drawCorner(-1, 1); }
      if (c < COLS - 1) { drawCorner(1, -1); drawCorner(1, 1); }
    }

    // River calligraphy: 楚 河  漢 界
    const riverY = MY + 4.5 * CELL + 9;
    g.appendChild(el('text', {
      x: MX + 2 * CELL, y: riverY,
      'text-anchor': 'middle',
      class: 'river-text',
    }, '楚  河'));
    g.appendChild(el('text', {
      x: MX + 6 * CELL, y: riverY,
      'text-anchor': 'middle',
      class: 'river-text',
    }, '漢  界'));
  }

  _drawFileLabels() {
    const g = this.fileLabelLayer;
    g.innerHTML = '';
    const topLabels = this.flipped ? RED_FILES.slice().reverse() : BLACK_FILES;
    const bottomLabels = this.flipped ? BLACK_FILES.slice().reverse() : RED_FILES;

    for (let c = 0; c < COLS; c++) {
      const x = MX + c * CELL;
      g.appendChild(el('text', {
        x, y: 24,
        'text-anchor': 'middle',
        class: 'file-label',
      }, topLabels[c]));
      g.appendChild(el('text', {
        x, y: HEIGHT - 14,
        'text-anchor': 'middle',
        class: 'file-label',
      }, bottomLabels[c]));
    }
  }

  _drawHitTargets() {
    const g = this.hitLayer;
    g.innerHTML = '';
    for (let r = 0; r < ROWS; r++) {
      for (let c = 0; c < COLS; c++) {
        const index = idx(r, c);
        const { x, y } = this._coords(r, c);
        const hit = el('circle', {
          cx: x, cy: y, r: CELL * 0.48,
          fill: 'transparent',
          class: 'hit-target',
          'data-idx': index,
        });
        hit.addEventListener('click', () => {
          if (this.onSquareClick) this.onSquareClick(index);
        });
        g.appendChild(hit);
      }
    }
  }

  setFlipped(flipped) {
    this.flipped = Boolean(flipped);
    this._drawFileLabels();
    this._drawHitTargets();
  }

  /**
   * Render full board state.
   */
  render({
    board,
    selected = -1,
    legalMoves = [],
    lastMove = null,
    checkedKingIdx = -1,
    hintArrows = [],
  }) {
    // 1. Last move dashed brackets
    this.lastMoveLayer.innerHTML = '';
    if (lastMove) {
      for (const sq of [lastMove.from, lastMove.to]) {
        const { x, y } = this._coords(rowOf(sq), colOf(sq));
        const r = PIECE_R + 3;
        this.lastMoveLayer.appendChild(el('rect', {
          x: x - r, y: y - r, width: r * 2, height: r * 2, rx: 6,
          fill: 'none',
          stroke: '#B45309',
          'stroke-width': 2.2,
          'stroke-dasharray': '6 4',
          opacity: '0.85',
        }));
      }
    }

    // 2. Pieces
    this.pieceLayer.innerHTML = '';
    for (let i = 0; i < board.length; i++) {
      const piece = board[i];
      if (!piece) continue;
      const { x, y } = this._coords(rowOf(i), colOf(i));
      const red = isRed(piece);
      const isSelected = i === selected;
      const isCheckedKing = i === checkedKingIdx;

      const liftY = isSelected ? -2.2 : 0;
      const pg = el('g', {
        class: `chess-piece${isSelected ? ' is-selected' : ''}${isCheckedKing ? ' is-checked' : ''}`,
        transform: `translate(${x}, ${y + liftY})`,
      });

      if (isCheckedKing) {
        pg.appendChild(el('circle', {
          cx: 0, cy: 0, r: PIECE_R + 5.5,
          fill: 'rgba(220, 38, 38, 0.24)',
          stroke: '#DC2626',
          'stroke-width': 2.6,
          class: 'check-pulse-ring',
          filter: 'url(#checkGlow)',
        }));
      }

      if (isSelected) {
        pg.appendChild(el('circle', {
          cx: 0, cy: 1, r: PIECE_R + 4.8,
          fill: 'rgba(217, 119, 6, 0.20)',
          stroke: '#D97706',
          'stroke-width': 2.5,
          class: 'selected-ring',
        }));
      }

      // 1. Physical wood base thickness rim
      pg.appendChild(el('circle', {
        cx: 0, cy: 2.0, r: PIECE_R,
        fill: red ? '#7A3E1E' : '#5E3D22',
        filter: 'url(#pieceShadow)',
      }));

      // 2. Outer chamfered turned-wood bezel
      pg.appendChild(el('circle', {
        cx: 0, cy: 0, r: PIECE_R,
        fill: 'url(#pieceRimGrad)',
        stroke: '#7D5128',
        'stroke-width': 0.9,
      }));

      // 3. Satin ivory / boxwood inner face
      pg.appendChild(el('circle', {
        cx: 0, cy: 0, r: PIECE_R - 2.1,
        fill: 'url(#pieceDiscGrad)',
      }));

      // 4. Subtle top specular sheen
      pg.appendChild(el('ellipse', {
        cx: -2.5, cy: -8.5, rx: 13.5, ry: 7.5,
        fill: 'url(#pieceGlossGrad)',
      }));

      // 5. Traditional carved double border rings (outer main + inner hairline)
      const inkColor = red ? '#B31B1B' : '#18222F';
      pg.appendChild(el('circle', {
        cx: 0, cy: 0, r: PIECE_R - 4.0,
        fill: 'none',
        stroke: inkColor,
        'stroke-width': 1.65,
        opacity: '0.88',
      }));
      pg.appendChild(el('circle', {
        cx: 0, cy: 0, r: PIECE_R - 6.3,
        fill: 'none',
        stroke: inkColor,
        'stroke-width': 0.65,
        opacity: '0.52',
      }));

      // 6. Engraved Kaiti calligraphy character (highlight bevel + main lacquer/ink fill)
      const label = PIECE_LABELS[piece] || piece;
      pg.appendChild(el('text', {
        x: 0.4, y: 10.2,
        'text-anchor': 'middle',
        class: 'piece-char piece-char-engrave',
      }, label));
      pg.appendChild(el('text', {
        x: 0, y: 9.4,
        'text-anchor': 'middle',
        class: `piece-char ${red ? 'piece-red' : 'piece-black'}`,
      }, label));

      this.pieceLayer.appendChild(pg);
    }

    // 3. Coach Hint Arrows
    this.hintLayer.innerHTML = '';
    hintArrows.forEach((hint, idxArrow) => {
      if (!hint || !hint.move) return;
      const fromC = this._coords(rowOf(hint.move.from), colOf(hint.move.from));
      const toC = this._coords(rowOf(hint.move.to), colOf(hint.move.to));
      const dx = toC.x - fromC.x;
      const dy = toC.y - fromC.y;
      const dist = Math.hypot(dx, dy);
      if (dist < 1) return;

      const ux = dx / dist;
      const uy = dy / dist;
      const x1 = fromC.x + ux * 10;
      const y1 = fromC.y + uy * 10;
      const x2 = toC.x - ux * 16;
      const y2 = toC.y - uy * 16;

      const isPrimary = idxArrow === 0;
      const color = isPrimary ? '#15803D' : '#1D4ED8';
      const marker = isPrimary ? 'url(#hintArrowPrimary)' : 'url(#hintArrowSecondary)';

      this.hintLayer.appendChild(el('line', {
        x1, y1, x2, y2,
        stroke: color,
        'stroke-width': isPrimary ? 7.5 : 5.5,
        'stroke-linecap': 'round',
        opacity: isPrimary ? '0.78' : '0.58',
        'marker-end': marker,
        class: 'hint-arrow-line',
      }));

      // Small numbered badge near origin
      const bx = fromC.x + ux * 20;
      const by = fromC.y + uy * 20;
      this.hintLayer.appendChild(el('circle', {
        cx: bx, cy: by, r: 9,
        fill: color,
        opacity: '0.92',
      }));
      this.hintLayer.appendChild(el('text', {
        x: bx, y: by + 4,
        'text-anchor': 'middle',
        fill: '#FFFFFF',
        'font-size': '11',
        'font-weight': '700',
      }, String(idxArrow + 1)));
    });

    // 4. Legal move dots / capture rings
    this.legalLayer.innerHTML = '';
    for (const mv of legalMoves) {
      const { x, y } = this._coords(rowOf(mv.to), colOf(mv.to));
      if (mv.captured) {
        this.legalLayer.appendChild(el('circle', {
          cx: x, cy: y, r: PIECE_R + 2.5,
          fill: 'none',
          stroke: '#DC2626',
          'stroke-width': 3,
          'stroke-dasharray': '5 3',
          opacity: '0.88',
        }));
      } else {
        this.legalLayer.appendChild(el('circle', {
          cx: x, cy: y, r: 7,
          fill: 'rgba(21, 128, 61, 0.72)',
          stroke: '#FFFDF8',
          'stroke-width': 1.6,
        }));
      }
    }
  }
}
