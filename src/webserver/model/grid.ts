import { PANEL_CONFIG_MAX_SLOT_COUNT } from "./panel_config";

export type SlotSizeMap = Record<string, number>;

export const CARD_SIZE_SINGLE = 1;
export const CARD_SIZE_TALL = 2;
export const CARD_SIZE_WIDE = 3;
export const CARD_SIZE_LARGE = 4;
export const CARD_SIZE_EXTRA_TALL = 5;
export const CARD_SIZE_EXTRA_WIDE = 6;
export const CARD_SIZE_EXTRA_LARGE = 7;
export const CARD_SIZE_MAX_WIDE = 8;
export const CARD_SIZE_MAX_TALL = 9;
export const CARD_SIZE_PORTRAIT_LARGE = 10;
export const CARD_SIZE_LANDSCAPE_LARGE = 11;
export const CARD_SIZE_ULTRA_WIDE = 12;
export const CARD_SIZE_MINI = 13;

// Panels with a free grid split every cell in two along each axis. Positions,
// columns and spans in this module then count half cells, and a card of any size
// may start at any of them. Saved orders still count whole cells: a card that
// starts inside a cell is saved in one of its quarters, and a size without a
// letter as rows and columns of half cells. Ordinary layouts are stored as before.
let subdivision: 1 | 2 = 1;
export function setGridSubdivision(value: number | null | undefined): void {
  subdivision = value === 2 ? 2 : 1;
}
export function gridSubdivision(): 1 | 2 {
  return subdivision;
}

/** A divided page binds at most 32 cards at once, and Back is one of them. */
export function subpageCardLimit(): number {
  return PANEL_CONFIG_MAX_SLOT_COUNT - (gridSubdivision() > 1 ? 1 : 0);
}
// Half-cell positions depend on the column count, so remember which one a grid
// was built for: rotation and backup import both switch columns under a grid.
const columnsOfGrid = new WeakMap<readonly number[], number>();
export function setGridColumns(grid: readonly number[], gridCols: number): void {
  columnsOfGrid.set(grid, gridCols);
}
export function gridColumns(grid: readonly number[], fallback: number): number {
  return subdivision === 1 ? fallback : columnsOfGrid.get(grid) ?? fallback;
}
/** Number of positions to allocate; undivided grids also retain inactive slots. */
export function gridPositionCount(cardCapacity: number, visiblePositions: number): number {
  return subdivision === 1 ? cardCapacity : visiblePositions;
}
/** Position of one quarter (0-3, row by row) of a saved cell. */
export function cellQuarterPosition(cell: number, quarter: number, gridCols: number): number {
  const cellCols = gridCols / 2;
  return (Math.floor(cell / cellCols) * 2 + (quarter >> 1)) * gridCols + (cell % cellCols) * 2 + (quarter & 1);
}
/** Positions where a card may go: from its own cell onwards, whole cells first. */
export function placementOrder(start: number, size: number | null | undefined, maxSlots: number, gridCols: number): number[] {
  if (subdivision === 1) return Array.from({ length: maxSlots }, (_, offset) => (start + offset) % maxSlots);
  const cells = maxSlots / 4;
  const first = Math.floor(start / gridCols / 2) * (gridCols / 2) + Math.floor(start % gridCols / 2);
  const order: number[] = [];
  for (const quarters of isCompactSize(size) ? [4] : [1, 4]) {
    for (let offset = 0; offset < cells; offset += 1) {
      for (let quarter = 0; quarter < quarters; quarter += 1) {
        order.push(cellQuarterPosition((first + offset) % cells, quarter, gridCols));
      }
    }
  }
  return order;
}

export interface CardSizeDefinition {
  size: number;
  token: string;
  rowSpan: number;
  colSpan: number;
  className: string;
}

const CARD_SIZE_SINGLE_DEFINITION: CardSizeDefinition = {
  size: CARD_SIZE_SINGLE,
  token: "",
  rowSpan: 1,
  colSpan: 1,
  className: "",
};

export const CARD_SIZE_DEFINITIONS: readonly CardSizeDefinition[] = [
  CARD_SIZE_SINGLE_DEFINITION,
  { size: CARD_SIZE_TALL, token: "d", rowSpan: 2, colSpan: 1, className: "sp-btn-double" },
  { size: CARD_SIZE_WIDE, token: "w", rowSpan: 1, colSpan: 2, className: "sp-btn-wide" },
  { size: CARD_SIZE_LARGE, token: "b", rowSpan: 2, colSpan: 2, className: "sp-btn-big" },
  { size: CARD_SIZE_EXTRA_TALL, token: "t", rowSpan: 3, colSpan: 1, className: "sp-btn-extra-tall" },
  { size: CARD_SIZE_EXTRA_WIDE, token: "x", rowSpan: 1, colSpan: 3, className: "sp-btn-extra-wide" },
  { size: CARD_SIZE_EXTRA_LARGE, token: "q", rowSpan: 3, colSpan: 3, className: "sp-btn-extra-large" },
  { size: CARD_SIZE_MAX_WIDE, token: "h", rowSpan: 2, colSpan: 3, className: "sp-btn-max-wide" },
  { size: CARD_SIZE_MAX_TALL, token: "v", rowSpan: 3, colSpan: 2, className: "sp-btn-max-tall" },
  { size: CARD_SIZE_PORTRAIT_LARGE, token: "p", rowSpan: 4, colSpan: 3, className: "sp-btn-portrait-large" },
  { size: CARD_SIZE_LANDSCAPE_LARGE, token: "l", rowSpan: 3, colSpan: 4, className: "sp-btn-landscape-large" },
  { size: CARD_SIZE_ULTRA_WIDE, token: "u", rowSpan: 1, colSpan: 5, className: "sp-btn-ultra-wide" },
  { size: CARD_SIZE_MINI, token: "m", rowSpan: 0.5, colSpan: 0.5, className: "sp-btn-mini" },
];

// Other sizes of a free grid carry their half-cell rows and columns: 1x3 is 10103.
const FREE_SIZE = 10000;
/** The size of a card spanning these half cells, using the ordinary sizes where they match. */
export function freeCardSize(rows: number, cols: number): number {
  for (const definition of CARD_SIZE_DEFINITIONS) {
    if (definition.rowSpan * 2 === rows && definition.colSpan * 2 === cols) return definition.size;
  }
  return FREE_SIZE + rows * 100 + cols;
}
export function isFreeCardSize(size: number | null | undefined): boolean {
  return (size || 0) > FREE_SIZE;
}
function halfRows(size: number | null | undefined): number {
  return cardSizeDefinition(size).rowSpan * 2;
}
function halfCols(size: number | null | undefined): number {
  return cardSizeDefinition(size).colSpan * 2;
}
/** Cards half a cell high or wide show their icon, with the name beside it where there is room. */
export function isCompactSize(size: number | null | undefined): boolean {
  return Math.min(halfRows(size), halfCols(size)) === 1;
}
/** The largest ordinary size inside a free one: it decides what the card shows. */
export function presentationSize(size: number | null | undefined): number {
  return isFreeCardSize(size) ? largestOrdinarySize(halfRows(size), halfCols(size)) : size || CARD_SIZE_SINGLE;
}
function largestOrdinarySize(rows: number, cols: number): number {
  let best = CARD_SIZE_SINGLE_DEFINITION;
  for (const definition of CARD_SIZE_DEFINITIONS) {
    if (definition.rowSpan * 2 <= rows && definition.colSpan * 2 <= cols &&
        definition.rowSpan * definition.colSpan > best.rowSpan * best.colSpan) best = definition;
  }
  return best.size;
}

export interface ParsedGridOrder {
  grid: number[];
  sizes: SlotSizeMap;
}

function copySizes(sizes: SlotSizeMap | undefined): SlotSizeMap {
  return { ...(sizes || {}) };
}

export function cardSizeDefinition(size: number | null | undefined): CardSizeDefinition {
  const normalized = size || CARD_SIZE_SINGLE;
  if (isFreeCardSize(normalized)) {
    const rows = Math.floor((normalized - FREE_SIZE) / 100);
    const cols = normalized % 100;
    const className = rows === 1 ? "sp-btn-mini sp-btn-mini-row" : cols === 1 ? "sp-btn-mini"
      : cardSizeDefinition(largestOrdinarySize(rows, cols)).className;
    return { size: normalized, token: `r${rows}c${cols}`, rowSpan: rows / 2, colSpan: cols / 2, className };
  }
  for (const definition of CARD_SIZE_DEFINITIONS) {
    if (definition.size === normalized) return definition;
  }
  return CARD_SIZE_SINGLE_DEFINITION;
}

export function sizeFromToken(token: string | null | undefined): number {
  const free = /r(\d{1,2})c(\d{1,2})$/.exec(token || "");
  if (free && Number(free[1]) && Number(free[2])) {
    const size = freeCardSize(Number(free[1]), Number(free[2]));
    return subdivision === 2 ? size : sizeFromToken(sizeToken(presentationSize(size)));
  }
  const normalized = /[a-z]?$/.exec(token || "")![0];
  for (const definition of CARD_SIZE_DEFINITIONS) {
    if (definition.token === normalized)
      return definition.size === CARD_SIZE_MINI && subdivision === 1 ? CARD_SIZE_SINGLE : definition.size;
  }
  return CARD_SIZE_SINGLE;
}

export function sizeToken(size: number | null | undefined): string {
  return cardSizeDefinition(size).token;
}

export function sizeRowSpan(size: number | null | undefined): number {
  return Math.max(1, cardSizeDefinition(size).rowSpan * subdivision);
}

export function sizeColSpan(size: number | null | undefined): number {
  return Math.max(1, cardSizeDefinition(size).colSpan * subdivision);
}

export function cardSizeClass(size: number | null | undefined): string {
  return cardSizeDefinition(size).className;
}

export function coveredCells(
  pos: number,
  size: number | null | undefined,
  _maxSlots: number,
  gridCols: number,
  includeOrigin: boolean,
): number[] {
  const cells: number[] = [];
  const rowSpan = sizeRowSpan(size);
  const colSpan = sizeColSpan(size);
  for (let r = 0; r < rowSpan; r += 1) {
    for (let c = 0; c < colSpan; c += 1) {
      if (!includeOrigin && r === 0 && c === 0) continue;
      cells.push(pos + r * gridCols + c);
    }
  }
  return cells;
}

export function sizeFitsAt(
  pos: number,
  size: number | null | undefined,
  maxSlots: number,
  gridCols: number,
): boolean {
  if (pos < 0 || pos >= maxSlots || gridCols <= 0) return false;
  const col = pos % gridCols;
  const row = Math.floor(pos / gridCols);
  const rows = Math.ceil(maxSlots / gridCols);
  return col + sizeColSpan(size) <= gridCols &&
    row + sizeRowSpan(size) <= rows &&
    pos + (sizeRowSpan(size) - 1) * gridCols + sizeColSpan(size) - 1 < maxSlots;
}

export function markSpannedCells(
  grid: number[],
  pos: number,
  size: number | null | undefined,
  maxSlots: number,
  gridCols: number,
): void {
  const cells = coveredCells(pos, size, maxSlots, gridCols, false);
  for (const cell of cells) {
    if (cell >= 0 && cell < maxSlots) grid[cell] = -1;
  }
}

/**
 * Keep every card where it was saved. When cards overlap or leave the grid, as
 * after a rotation, the later ones take the nearest free place, smaller if need
 * be. The firmware repairs orders in the same way (page_renderer_layout.cpp).
 */
function applyDividedSpans(grid: number[], sizes: SlotSizeMap, maxSlots: number, gridCols: number, maxCardId: number): void {
  const cards: { slot: number; pos: number; size: number }[] = [];
  const seen = new Set<number>();
  for (let cell = 0; cell < Math.floor(maxSlots / 4); cell += 1) {
    for (let quarter = 0; quarter < 4; quarter += 1) {
      const pos = cellQuarterPosition(cell, quarter, gridCols);
      const slot = grid[pos] ?? 0;
      if (!(slot === -2 || (slot > 0 && slot <= maxCardId)) || seen.has(slot)) continue;
      seen.add(slot);
      cards.push({ slot, pos, size: sizes[String(slot)] || CARD_SIZE_SINGLE });
    }
  }
  cards.sort((a, b) => Number(b.slot === -2) - Number(a.slot === -2));
  const shrink = (size: number, limit: number) => freeCardSize(Math.min(halfRows(size), limit), Math.min(halfCols(size), limit));
  // Shrink all the cards only when some would not fit at all.
  for (const limit of [99, 2, 1]) {
    const next = Array<number>(maxSlots).fill(0);
    const placed: SlotSizeMap = {};
    const place = (slot: number, size: number, pos: number): boolean => {
      if (!sizeFitsAt(pos, size, maxSlots, gridCols) ||
          coveredCells(pos, size, maxSlots, gridCols, true).some((covered) => next[covered] !== 0)) return false;
      next[pos] = slot;
      markSpannedCells(next, pos, size, maxSlots, gridCols);
      placed[String(slot)] = size;
      return true;
    };
    const homeless = cards.filter((card) => !place(card.slot, shrink(card.size, limit), card.pos));
    const complete = homeless.map((card) => [limit, 2, 1].some((smaller) => {
      const size = shrink(card.size, Math.min(limit, smaller));
      return placementOrder(card.pos, size, maxSlots, gridCols).some((pos) => place(card.slot, size, pos));
    })).every(Boolean);
    if (!complete && limit > 1) continue;
    for (let pos = 0; pos < grid.length; pos += 1) grid[pos] = next[pos] ?? 0;
    for (const { slot } of cards) {
      const size = placed[String(slot)] || CARD_SIZE_SINGLE;
      if (size === CARD_SIZE_SINGLE) delete sizes[String(slot)];
      else sizes[String(slot)] = size;
    }
    return;
  }
}

export function applySpans(
  grid: number[],
  sizes: SlotSizeMap,
  maxSlots: number,
  gridCols: number,
  maxCardId: number = maxSlots,
): void {
  if (subdivision === 2) {
    applyDividedSpans(grid, sizes, maxSlots, gridCols, maxCardId);
    return;
  }
  let entries = grid.slice(0, maxSlots);
  const unavailablePositions: number[] = [];
  for (let i = 0; i < entries.length; i += 1) {
    if (entries[i]! > maxCardId) unavailablePositions.push(i);
  }
  const preservedEntries = unavailablePositions.length > 0
    ? grid.filter((slot) => slot > maxCardId)
    : [];
  const trailingCapacity = Math.max(0, grid.length - maxSlots);
  if (preservedEntries.length > trailingCapacity) return;
  if (unavailablePositions.length > 0) {
    const visibleEntries = entries.filter(
      (slot) => slot === -2 || (slot > 0 && slot <= maxCardId),
    );
    const trailingVisibleEntries = grid.slice(maxSlots).filter(
      (slot) => slot === -2 || (slot > 0 && slot <= maxCardId),
    );
    if (visibleEntries.length + trailingVisibleEntries.length > maxSlots) return;
    visibleEntries.push(...trailingVisibleEntries);
    entries = visibleEntries;
  }

  interface GridEntry {
    readonly slot: number;
    readonly originalPos: number;
    readonly size: number;
    readonly area: number;
    readonly candidates: number[];
  }
  const items: GridEntry[] = [];
  for (let i = 0; i < maxSlots; i += 1) {
    const slot = entries[i] ?? 0;
    if (!(slot > 0 && slot <= maxCardId || slot === -2)) continue;
    const size = sizes[String(slot)] || 1;
    const candidates: number[] = [];
    for (let offset = 0; offset < maxSlots; offset += 1) {
      const candidate = (i + offset) % maxSlots;
      if (sizeFitsAt(candidate, size, maxSlots, gridCols)) candidates.push(candidate);
    }
    items.push({
      slot,
      originalPos: i,
      size,
      area: sizeRowSpan(size) * sizeColSpan(size),
      candidates,
    });
  }
  const multiItems = items
    .filter((item) => item.size > 1)
    .sort((a, b) => a.candidates.length - b.candidates.length || b.area - a.area || a.originalPos - b.originalPos);
  let bestPenalty = Number.POSITIVE_INFINITY;
  let bestGrid: number[] | null = null;
  let bestDowngraded: Record<string, boolean> = {};

  const canPlace = (targetGrid: readonly number[], pos: number, itemSize: number): boolean => {
    if (targetGrid[pos] !== 0) return false;
    return coveredCells(pos, itemSize, maxSlots, gridCols, true).every((cell) => targetGrid[cell] === 0);
  };
  const place = (targetGrid: number[], item: GridEntry, pos: number): void => {
    targetGrid[pos] = item.slot;
    markSpannedCells(targetGrid, pos, item.size, maxSlots, gridCols);
  };
  const completeWithSingles = (
    targetGrid: number[],
    downgraded: Record<string, boolean>,
    penalty: number,
  ): boolean => {
    const singleItems = items.filter((item) => item.size <= 1 || downgraded[String(item.slot)]);
    if (targetGrid.filter((cell) => cell === 0).length < singleItems.length) return false;
    for (const item of singleItems) {
      let destination = targetGrid[item.originalPos] === 0 ? item.originalPos : -1;
      for (let offset = 0; destination < 0 && offset < maxSlots; offset += 1) {
        const candidate = (item.originalPos + offset) % maxSlots;
        if (targetGrid[candidate] === 0) destination = candidate;
      }
      if (destination < 0) return false;
      targetGrid[destination] = item.slot;
    }
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestGrid = targetGrid;
      bestDowngraded = { ...downgraded };
    }
    return penalty === 0;
  };
  const search = (
    index: number,
    targetGrid: number[],
    downgraded: Record<string, boolean>,
    penalty: number,
  ): boolean => {
    if (penalty >= bestPenalty) return false;
    if (index >= multiItems.length) return completeWithSingles(targetGrid, downgraded, penalty);
    const item = multiItems[index]!;
    for (const candidate of item.candidates) {
      if (!canPlace(targetGrid, candidate, item.size)) continue;
      const nextGrid = targetGrid.slice();
      place(nextGrid, item, candidate);
      if (search(index + 1, nextGrid, downgraded, penalty)) return true;
    }
    const slotKey = String(item.slot);
    downgraded[slotKey] = true;
    const foundExact = search(index + 1, targetGrid, downgraded, penalty + item.area - 1);
    delete downgraded[slotKey];
    return foundExact;
  };

  search(0, Array<number>(maxSlots).fill(0), {}, 0);
  const plannedGrid = bestGrid || Array<number>(maxSlots).fill(0);
  for (let i = 0; i < maxSlots; i += 1) grid[i] = plannedGrid[i] ?? 0;
  if (unavailablePositions.length > 0) {
    for (let i = maxSlots; i < grid.length; i += 1) {
      grid[i] = preservedEntries[i - maxSlots] ?? 0;
    }
  }
  for (const item of items) {
    if (item.size <= 1 || bestDowngraded[String(item.slot)]) delete sizes[String(item.slot)];
  }
}

/** The cards named by one saved cell: "4m/5m//6m" lists its quarters in order. */
export function orderCellTokens(value: string | null | undefined): string[] {
  const text = (value || "").trim();
  // A Mini Back can carry its label and colour; a "/" in that label is escaped.
  const part = String.raw`(\d*[a-z]?|\d+r\d+c\d+|B(m|r\d+c\d+)(=[^/]*)?)`;
  return new RegExp(`^${part}(/${part})+$`).test(text) ? text.split("/") : [text];
}

/** Expand saved cells to one token for each position of the current grid. */
export function orderPositionTokens(order: readonly (string | null | undefined)[], positions: number, gridCols: number): string[] {
  const out = Array<string>(positions).fill("");
  const extra: string[] = [];
  order.forEach((value, cell) => {
    const tokens = orderCellTokens(value);
    if (subdivision === 2) {
      tokens.slice(0, 4).forEach((token, quarter) => {
        const pos = cellQuarterPosition(cell, quarter, gridCols);
        if (pos < positions) out[pos] = token;
      });
    } else if (cell < positions) {
      const present = tokens.filter(Boolean);
      out[cell] = present[0] ?? "";
      extra.push(...present.slice(1));
    }
  });
  // An undivided grid cannot stack Mini cards, so spread them over free cells.
  for (let pos = 0; pos < positions && extra.length; pos += 1) if (!out[pos]) out[pos] = extra.shift()!;
  return out;
}

/** Inverse of orderPositionTokens for a grid whose spans are marked. */
export function positionTokensToOrder(tokens: readonly string[], gridCols: number): string[] {
  let order = tokens.slice();
  if (subdivision === 2) {
    order = [];
    for (let cell = 0; cell < Math.floor(tokens.length / 4); cell += 1) {
      const quarters = [0, 1, 2, 3].map((quarter) => tokens[cellQuarterPosition(cell, quarter, gridCols)] || "");
      while (quarters.length > 1 && !quarters[quarters.length - 1]) quarters.pop();
      order.push(quarters.join("/"));
    }
  }
  while (order.length && !order[order.length - 1]) order.pop();
  return order;
}

/** Keep every card in its saved cell when the column count changes. Clears spans. */
export function reflowGridColumns(grid: number[], toCols: number): void {
  const fromCols = gridColumns(grid, toCols);
  setGridColumns(grid, toCols);
  if (fromCols === toCols) return;
  const out = Array<number>(grid.length).fill(0);
  for (let cell = 0; cell < Math.floor(grid.length / 4); cell += 1) {
    for (let quarter = 0; quarter < 4; quarter += 1) {
      const slot = grid[cellQuarterPosition(cell, quarter, fromCols)] ?? 0;
      if (slot > 0 || slot === -2) out[cellQuarterPosition(cell, quarter, toCols)] = slot;
    }
  }
  grid.splice(0, grid.length, ...out);
}

export function parseGridOrder(
  order: string | null | undefined,
  maxSlots: number,
  gridCols: number,
  initialSizes?: SlotSizeMap,
  activeSlots: number = maxSlots,
): ParsedGridOrder {
  const positions = gridPositionCount(maxSlots, activeSlots);
  const grid = Array<number>(positions).fill(0);
  setGridColumns(grid, gridCols);
  const sizes = copySizes(initialSizes);
  if (!order || !order.trim()) return { grid, sizes };
  const parts = orderPositionTokens(order.split(","), positions, gridCols);
  for (let i = 0; i < parts.length; i += 1) {
    const value = (parts[i] || "").trim();
    if (!value) continue;
    const parsedSize = sizeFromToken(value);
    const slot = parseInt(value, 10);
    if (slot >= 1 && slot <= maxSlots && !Number.isNaN(slot)) {
      grid[i] = slot;
      if (parsedSize > 1) sizes[String(slot)] = parsedSize;
    }
  }
  applySpans(grid, sizes, activeSlots, gridCols, gridSubdivision() === 1 ? activeSlots : maxSlots);
  return { grid, sizes };
}

export function serializeGridOrder(grid: readonly number[], sizes: SlotSizeMap, gridCols: number): string {
  return positionTokensToOrder(
    grid.map((slot) => slot > 0 ? String(slot) + sizeToken(sizes[String(slot)]) : ""),
    gridColumns(grid, gridCols),
  ).join(",");
}

export function clearSpans(grid: number[], maxSlots: number): void {
  for (let i = 0; i < maxSlots; i += 1) {
    if (grid[i] === -1) grid[i] = 0;
  }
}
