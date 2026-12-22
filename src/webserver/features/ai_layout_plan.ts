import { parseRawButtonConfig } from "../model/card";
import { cellQuarterPosition, coveredCells, gridSubdivision, parseGridOrder, serializeGridOrder } from "../model/grid";
import type { PanelConfigDocument } from "../model/panel_config";
import { canPlaceSlotAt, placeSlotAt } from "./preview_grid";

/** `columns` and `cells` count whole cells, and so do the positions of the cards. */
export function inspectLayoutForGrid(document: PanelConfigDocument, columns: number, cells: number) {
  const divided = gridSubdivision();
  const gridCols = columns * divided;
  const positions = cells * divided * divided;
  const tokens = (document.settings.button_order ?? "").split(",");
  const { grid, sizes } = parseGridOrder(tokens.slice(0, cells).join(","), 32, gridCols, {}, positions);
  const cards = grid.slice(0, positions).flatMap((slot, position) => {
    if (slot <= 0) return [];
    const card = parseRawButtonConfig(document.buttons[slot]);
    const privateCard = card.type === "wifi_qr" || card.type === "wifi_qr_card";
    const entityLabel = /^[a-z_]+\.[a-z0-9_]+$/.test(card.entity) ? card.entity : "";
    return [{
      slot, position: Math.floor(Math.floor(position / gridCols) / divided) * columns + Math.floor(position % gridCols / divided) + 1, size: sizes[slot] ?? 1,
      type: card.type || "switch",
      label: privateCard ? "Wi-Fi Sharing" : card.label || entityLabel || `Card ${slot}`,
    }];
  });
  return { columns, cells, gridCols, positions, grid, sizes, cards, tokens };
}

export type LayoutChange = { slot: number; position: number; size?: number | undefined };

export function planLayoutForGrid(document: PanelConfigDocument, changes: LayoutChange[], columns: number, cells: number) {
  const before = inspectLayoutForGrid(document, columns, cells);
  // Decline malformed or overlapping saved layouts rather than normalize away cards.
  const saved = serializeGridOrder(before.grid, before.sizes, before.gridCols).split(",");
  if (before.tokens.slice(0, before.cells).some((token, index) =>
    token.trim() && token.trim() !== saved[index]) ||
    new Set(before.cards.map(card => card.slot)).size !== before.cards.length) {
    throw new Error("The saved home screen has conflicting placements. Review it in the panel editor first.");
  }
  const { grid, sizes } = before;
  for (const change of changes) {
    const card = before.cards.find(card => card.slot === change.slot);
    if (!card) throw new Error(`Card ${change.slot} is not on the home screen.`);
    if (!Number.isInteger(change.position) || change.position < 1 || change.position > before.cells) {
      throw new Error(`Choose a cell from 1 to ${before.cells}.`);
    }
    const currentSize = sizes[change.slot] ?? 1;
    const size = change.size ?? currentSize;
    if (change.size !== undefined && (!Number.isInteger(size) || size < 1 || size > 7)) {
      throw new Error("Choose a size from 1 to 7.");
    }
    if (size !== currentSize && ["wifi_qr", "wifi_qr_card"].includes(card.type)) {
      throw new Error("Resize Wi-Fi Sharing from the panel editor.");
    }
    const oldPosition = grid.indexOf(change.slot);
    for (const cell of coveredCells(oldPosition, currentSize, before.positions, before.gridCols, true)) grid[cell] = 0;
    const cell = change.position - 1;
    const position = gridSubdivision() === 1 ? cell
      : [0, 1, 2, 3].map(quarter => cellQuarterPosition(cell, quarter, before.gridCols))
        .find(target => canPlaceSlotAt(grid, target, size, before.positions, before.gridCols)) ?? -1;
    if (!canPlaceSlotAt(grid, position, size, before.positions, before.gridCols)) {
      throw new Error(`Card ${change.slot} does not fit in cell ${change.position}. Clear the destination first.`);
    }
    placeSlotAt(grid, change.slot, position, size, before.gridCols);
    sizes[change.slot] = size;
  }
  const visibleOrder = serializeGridOrder(grid, sizes, before.gridCols);
  const inactive = before.tokens.slice(before.cells);
  const active = visibleOrder.split(",");
  while (inactive.length && active.length < before.cells) active.push("");
  const order = inactive.length ? [...active, ...inactive].join(",") : visibleOrder;
  if (order === (document.settings.button_order ?? "")) throw new Error("The draft has no changes.");
  return { ...document, settings: { ...document.settings, button_order: order } };
}
