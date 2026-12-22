import {
  CARD_SIZE_MINI,
  clearSpans,
  coveredCells,
  gridSubdivision,
  sizeColSpan,
  sizeRowSpan,
  isCompactSize,
  placementOrder,
  markSpannedCells,
  sizeFitsAt,
  type SlotSizeMap,
} from "../model/grid";

export interface DuplicatePlacement {
  readonly pos: number;
  readonly size: number;
}

export interface SelectedGridMove {
  readonly accepted: boolean;
  readonly grid: number[];
}

export interface GridSlotResize {
  readonly accepted: boolean;
  readonly grid: number[];
  readonly sizes: SlotSizeMap;
}

export function resolveSpanPosition(
  grid: readonly number[],
  sizes: SlotSizeMap,
  pos: number,
  maxSlots: number,
  gridCols: number,
): number {
  if (grid[pos] !== -1) return pos;
  for (let anchor = 0; anchor < maxSlots; anchor += 1) {
    const slot = grid[anchor] ?? 0;
    if (!(slot > 0 || slot === -2)) continue;
    const cells = coveredCells(anchor, sizes[String(slot)] || 1, maxSlots, gridCols, false);
    if (cells.indexOf(pos) !== -1) return anchor;
  }
  return pos;
}

export function canPlaceSlotAt(
  grid: readonly number[],
  pos: number,
  size: number,
  maxSlots: number,
  gridCols: number,
): boolean {
  if (pos < 0 || pos >= maxSlots || grid[pos] !== 0) return false;
  if (!sizeFitsAt(pos, size, maxSlots, gridCols)) return false;
  const cells = coveredCells(pos, size, maxSlots, gridCols, false);
  return cells.every((cell) => grid[cell] === 0);
}

export function findPlacementCell(
  grid: readonly number[],
  start: number,
  size: number,
  maxSlots: number,
  gridCols: number,
): number {
  return placementOrder(start, size, maxSlots, gridCols)
    .find((candidate) => canPlaceSlotAt(grid, candidate, size, maxSlots, gridCols)) ?? -1;
}

/** A new card fills its cell, or becomes Mini where only part of it is free. */
export function newCardSize(grid: readonly number[], pos: number, maxSlots: number, gridCols: number): number {
  const wholeCell = pos % gridCols % 2 === 0 && Math.floor(pos / gridCols) % 2 === 0;
  return gridSubdivision() === 1 || (wholeCell && canPlaceSlotAt(grid, pos, 1, maxSlots, gridCols)) ? 1 : CARD_SIZE_MINI;
}

/** Where a dragged card lands when the pointer that grabbed it is over a cell. */
export function draggedCardPosition(source: number, grabbed: number, pointer: number, size: number, maxSlots: number, gridCols: number): number {
  if (pointer < 0 || grabbed < 0) return pointer;
  const row = (pos: number) => Math.floor(pos / gridCols);
  const col = (pos: number) => pos % gridCols;
  const limit = (value: number, max: number) => Math.max(0, Math.min(max, value));
  return limit(row(source) + row(pointer) - row(grabbed), maxSlots / gridCols - sizeRowSpan(size)) * gridCols +
    limit(col(source) + col(pointer) - col(grabbed), gridCols - sizeColSpan(size));
}

export function findDuplicatePlacement(
  grid: readonly number[],
  start: number,
  size: number,
  maxSlots: number,
  gridCols: number,
): DuplicatePlacement {
  const targetSize = size || 1;
  let pos = findPlacementCell(grid, start, targetSize, maxSlots, gridCols);
  if (pos >= 0) return { pos, size: targetSize };
  if (targetSize !== 1) {
    pos = findPlacementCell(grid, start, 1, maxSlots, gridCols);
    if (pos >= 0) return { pos, size: 1 };
  }
  if (gridSubdivision() > 1) {
    pos = findPlacementCell(grid, start, CARD_SIZE_MINI, maxSlots, gridCols);
    if (pos >= 0) return { pos, size: CARD_SIZE_MINI };
  }
  return { pos: -1, size: targetSize };
}

export function placeSlotAt(grid: number[], slot: number, pos: number, size: number, gridCols: number): void {
  grid[pos] = slot;
  markSpannedCells(grid, pos, size, grid.length, gridCols);
}

export function placeOrderedGridEntries(
  entries: readonly number[],
  sizes: SlotSizeMap,
  maxSlots: number,
  gridCols: number,
): number[] {
  const grid = Array<number>(maxSlots).fill(0);
  for (let index = 0; index < entries.length && index < maxSlots; index += 1) {
    const slot = entries[index] ?? 0;
    if (!(slot > 0 || slot === -2)) continue;

    let targetSize = sizes[String(slot)] || 1;
    let place = index;
    if (!canPlaceSlotAt(grid, place, targetSize, maxSlots, gridCols)) {
      place = findPlacementCell(grid, place, targetSize, maxSlots, gridCols);
    }
    if (place < 0 && targetSize !== 1) {
      targetSize = 1;
      place = canPlaceSlotAt(grid, index, targetSize, maxSlots, gridCols)
        ? index
        : findPlacementCell(grid, index, targetSize, maxSlots, gridCols);
    }
    if (place < 0 && gridSubdivision() > 1) {
      targetSize = CARD_SIZE_MINI;
      place = findPlacementCell(grid, index, targetSize, maxSlots, gridCols);
    }
    if (place < 0) continue;

    if (targetSize === 1) delete sizes[String(slot)];
    else sizes[String(slot)] = targetSize;
    placeSlotAt(grid, slot, place, targetSize, gridCols);
  }
  return grid;
}

export function resizeGridSlot(
  sourceGrid: readonly number[],
  sourceSizes: SlotSizeMap,
  slot: number,
  currentPos: number,
  targetSize: number,
  maxSlots: number,
  gridCols: number,
  allowCardDisplacement: boolean,
): GridSlotResize {
  const pos = currentPos;
  const grid = sourceGrid.slice(0, maxSlots);
  while (grid.length < maxSlots) grid.push(0);
  const sizes = { ...sourceSizes };
  const currentSize = sizes[String(slot)] || 1;

  if (!sizeFitsAt(pos, targetSize, maxSlots, gridCols)) {
    return { accepted: false, grid: sourceGrid.slice(), sizes: { ...sourceSizes } };
  }

  const targetCells = coveredCells(pos, targetSize, maxSlots, gridCols, true);
  const targetCellSet = new Set(targetCells);
  const displaced: Array<{ slot: number; pos: number; size: number; cells: number[] }> = [];
  for (let anchor = 0; anchor < maxSlots; anchor += 1) {
    const displacedSlot = sourceGrid[anchor] ?? 0;
    if (!(displacedSlot > 0 || displacedSlot === -2) || displacedSlot === slot) continue;
    const displacedSize = sizes[String(displacedSlot)] || 1;
    const displacedCells = coveredCells(anchor, displacedSize, maxSlots, gridCols, true);
    if (!displacedCells.some((cell) => targetCellSet.has(cell))) continue;
    if (displacedSlot > 0 && !allowCardDisplacement) {
      return { accepted: false, grid: sourceGrid.slice(), sizes: { ...sourceSizes } };
    }
    displaced.push({ slot: displacedSlot, pos: anchor, size: displacedSize, cells: displacedCells });
  }

  for (const cell of coveredCells(currentPos, currentSize, maxSlots, gridCols, true)) grid[cell] = 0;
  for (const item of displaced) {
    for (const cell of item.cells) grid[cell] = 0;
  }

  placeSlotAt(grid, slot, pos, targetSize, gridCols);
  const orderedDisplaced = displaced.slice().sort((a, b) => {
    const aArea = coveredCells(0, a.size, maxSlots, gridCols, true).length;
    const bArea = coveredCells(0, b.size, maxSlots, gridCols, true).length;
    return bArea - aArea || a.pos - b.pos;
  });
  let attempts = 0;
  const placeDisplaced = (index: number, plannedGrid: number[]): number[] | null => {
    if (index >= orderedDisplaced.length) return plannedGrid;
    const item = orderedDisplaced[index]!;
    for (const candidate of placementOrder(gridSubdivision() > 1 ? item.pos : item.pos + 1, item.size, maxSlots, gridCols)) {
      // Half cells allow very many arrangements; give up on a crowded page.
      if (gridSubdivision() > 1 && (attempts += 1) > 20000) return null;
      if (!canPlaceSlotAt(plannedGrid, candidate, item.size, maxSlots, gridCols)) continue;
      const nextGrid = plannedGrid.slice();
      placeSlotAt(nextGrid, item.slot, candidate, item.size, gridCols);
      const placed = placeDisplaced(index + 1, nextGrid);
      if (placed) return placed;
    }
    return null;
  };
  // Without enough free area no arrangement works, so skip the search.
  const freeArea = grid.filter((cell) => cell === 0).length;
  const neededArea = displaced.reduce((area, item) => area + item.cells.length, 0);
  const plannedGrid = neededArea > freeArea ? null : placeDisplaced(0, grid);
  if (!plannedGrid) return { accepted: false, grid: sourceGrid.slice(), sizes: { ...sourceSizes } };

  if (targetSize === 1) delete sizes[String(slot)];
  else sizes[String(slot)] = targetSize;
  return { accepted: true, grid: plannedGrid, sizes };
}

/**
 * Move cards on a free grid. The cards keep their arrangement, and cards in the
 * way take the vacated space or the nearest free one. Nothing moves when a card
 * would be left without a place.
 */
export function moveDividedGridCards(
  sourceGrid: readonly number[],
  sizes: SlotSizeMap,
  moving: readonly number[],
  fromPos: number,
  toPos: number,
  maxSlots: number,
  gridCols: number,
): SelectedGridMove {
  const rejected = { accepted: false, grid: sourceGrid.slice() };
  const grid = sourceGrid.slice(0, maxSlots);
  while (grid.length < maxSlots) grid.push(0);
  const sizeOf = (slot: number) => sizes[String(slot)] || 1;
  const cards = moving.map((slot) => ({ slot, pos: grid.indexOf(slot), size: sizeOf(slot) }));
  if (!cards.length || cards.some((card) => card.pos < 0) || toPos < 0 || toPos >= maxSlots) return rejected;

  const row = (pos: number) => Math.floor(pos / gridCols);
  const col = (pos: number) => pos % gridCols;
  const limit = (delta: number, min: number, max: number) => Math.max(min, Math.min(max, delta));
  const rowDelta = limit(row(toPos) - row(fromPos),
    -Math.min(...cards.map((card) => row(card.pos))),
    maxSlots / gridCols - Math.max(...cards.map((card) => row(card.pos) + sizeRowSpan(card.size))));
  const colDelta = limit(col(toPos) - col(fromPos),
    -Math.min(...cards.map((card) => col(card.pos))),
    gridCols - Math.max(...cards.map((card) => col(card.pos) + sizeColSpan(card.size))));
  const delta = rowDelta * gridCols + colDelta;
  if (delta === 0) return rejected;

  for (const card of cards) {
    for (const cell of coveredCells(card.pos, card.size, maxSlots, gridCols, true)) grid[cell] = 0;
  }
  const targets = new Set(cards.flatMap((card) =>
    coveredCells(card.pos + delta, card.size, maxSlots, gridCols, true)));
  const displaced: { slot: number; pos: number; size: number; cells: number[] }[] = [];
  for (let pos = 0; pos < maxSlots; pos += 1) {
    const slot = grid[pos]!;
    if (!(slot > 0 || slot === -2)) continue;
    const size = sizeOf(slot);
    const cells = coveredCells(pos, size, maxSlots, gridCols, true);
    if (cells.some((cell) => targets.has(cell))) displaced.push({ slot, pos, size, cells });
  }
  // A compact card dropped on a larger one has no equal space to offer in exchange.
  if (cards.every((card) => isCompactSize(card.size)) &&
      displaced.some((card) => !isCompactSize(card.size))) return rejected;
  for (const card of displaced) for (const cell of card.cells) grid[cell] = 0;
  for (const card of cards) {
    if (!canPlaceSlotAt(grid, card.pos + delta, card.size, maxSlots, gridCols)) return rejected;
    placeSlotAt(grid, card.slot, card.pos + delta, card.size, gridCols);
  }
  displaced.sort((a, b) => b.cells.length - a.cells.length || a.pos - b.pos);
  for (const card of displaced) {
    const distance = (pos: number) => Math.abs(row(pos) - row(card.pos)) + Math.abs(col(pos) - col(card.pos));
    const nearest = grid.map((_, pos) => pos).sort((a, b) => distance(a) - distance(b) || a - b);
    const wholeCells = isCompactSize(card.size) ? [] : nearest.filter((pos) => row(pos) % 2 === 0 && col(pos) % 2 === 0);
    const target = [card.pos - delta, ...wholeCells, ...nearest]
      .find((pos) => canPlaceSlotAt(grid, pos, card.size, maxSlots, gridCols));
    if (target === undefined) return rejected;
    placeSlotAt(grid, card.slot, target, card.size, gridCols);
  }
  return { accepted: true, grid };
}

export function moveSelectedGridEntries(
  sourceGrid: readonly number[],
  sizes: SlotSizeMap,
  selected: readonly number[],
  fromPos: number,
  toPos: number,
  maxSlots: number,
  gridCols: number,
): SelectedGridMove {
  const entriesAtPositions = sourceGrid.slice(0, maxSlots);
  clearSpans(entriesAtPositions, maxSlots);
  const resolvedTarget = resolveSpanPosition(sourceGrid, sizes, toPos, maxSlots, gridCols);
  if (resolvedTarget < 0 || resolvedTarget >= maxSlots) return { accepted: false, grid: sourceGrid.slice() };

  const movingSlot = entriesAtPositions[fromPos] ?? 0;
  if (movingSlot === -2 || selected.indexOf(-2) !== -1) return { accepted: false, grid: sourceGrid.slice() };
  if (selected.length <= 1 || selected.indexOf(movingSlot) === -1) {
    return { accepted: false, grid: sourceGrid.slice() };
  }

  const targetSlot = entriesAtPositions[resolvedTarget] ?? 0;
  if (targetSlot > 0 && selected.indexOf(targetSlot) !== -1) {
    return { accepted: true, grid: sourceGrid.slice() };
  }

  const entries = entriesAtPositions.filter((entry) => !(entry > 0 && selected.indexOf(entry) !== -1));
  while (entries.length < maxSlots) entries.push(0);

  let insertPos: number;
  if (targetSlot > 0 || targetSlot === -2) {
    const targetIndex = entries.indexOf(targetSlot);
    insertPos = targetIndex < 0 ? resolvedTarget : targetIndex + 1;
  } else {
    insertPos = resolvedTarget;
    for (let index = 0; index < resolvedTarget; index += 1) {
      const entry = entriesAtPositions[index] ?? 0;
      if (entry > 0 && selected.indexOf(entry) !== -1) insertPos -= 1;
    }
  }
  insertPos = Math.max(0, Math.min(insertPos, entries.length));
  entries.splice(insertPos, 0, ...selected);

  return {
    accepted: true,
    grid: placeOrderedGridEntries(entries.slice(0, maxSlots), sizes, maxSlots, gridCols),
  };
}
