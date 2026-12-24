import { normalizeSensorOptions } from "../../src/webserver/application/config_sensor_options";
import { inspectLayoutForGrid, planLayoutForGrid } from "../../src/webserver/features/ai_layout_plan";
import { draggedCardPosition, findDuplicatePlacement, moveDividedGridCards, newCardSize, resizeGridSlot } from "../../src/webserver/features/preview_grid";
import { planBackupButtonLayout } from "../../src/webserver/model/backup";
import {
  applySpans, CARD_SIZE_MINI, clearSpans, freeCardSize, isCompactSize, presentationSize, parseGridOrder, reflowGridColumns, serializeGridOrder, setGridSubdivision,
} from "../../src/webserver/model/grid";
import { capturePageCards, planPageCardDelete, planPageCardPaste } from "../../src/webserver/model/page_card_transfer";
import type { PanelConfigDocument } from "../../src/webserver/model/panel_config";
import { parseRawSubpageConfig } from "../../src/webserver/model";
import { buildSubpageGrid, serializeSubpageGrid } from "../../src/webserver/model/subpage";

function equal(actual: unknown, expected: unknown, message: string): void {
  const [a, e] = [JSON.stringify(actual), JSON.stringify(expected)];
  if (a !== e) throw new Error(`${message}: expected ${e}, received ${a}`);
}

// The 7" panel: 5 x 3 whole cells, so 10 x 6 positions and up to 32 cards.
const COLS = 10;
const CELLS = 60;
const parse = (order: string, cols = COLS) => parseGridOrder(order, 32, cols, {}, CELLS);
const roundTrip = (order: string) => {
  const { grid, sizes } = parse(order);
  return serializeGridOrder(grid, sizes, COLS);
};
const cards = (grid: readonly number[]) => grid.filter((slot) => slot > 0).sort((a, b) => a - b);

export function runMiniCardTests(): void {
  setGridSubdivision(2);
  try {
    for (const order of ["", "1,2,3", "1,2d,3b,,4d", "1,,,,,2,,,,,3u", "1m/2m/3m/4m,5w,,6", "/1m,2", "///1m", ",,,,1m//2m",
      "/1,,2r1c3,,3r3c2", "1r1c2//2r1c2,/3w", "1r2c1/2r2c1,,,,,3r1c10", "///1,,2m/3b"]) {
      equal(roundTrip(order), order, "a valid order is saved unchanged");
    }
    // Saved pages without half cells must keep exactly the same layout.
    let seed = 7;
    let compared = 0;
    const random = (limit: number) => (seed = (seed * 1103515245 + 12345) % 2147483648) % limit;
    for (let run = 0; run < 400; run += 1) {
      const order = Array.from({ length: 15 }, (_, cell) =>
        random(3) ? `${cell + 1}${["", "", "", "d", "w", "b", "t", "x"][random(8)]}` : "").join(",");
      for (const cols of [5, 3]) {
        const divided = parse(order, cols * 2);
        const after = serializeGridOrder(divided.grid, divided.sizes, cols * 2);
        setGridSubdivision(1);
        const whole = parseGridOrder(order, 15, cols);
        const before = serializeGridOrder(whole.grid, whole.sizes, cols);
        setGridSubdivision(2);
        if (before !== order.replace(/,+$/, "")) continue; // Repaired orders may settle differently.
        compared += 1;
        equal(after, before, `${order} in ${cols} columns matches an ordinary grid`);
      }
    }
    if (compared < 50) throw new Error(`only ${compared} ordinary layouts compared`);
    equal([freeCardSize(1, 1), freeCardSize(2, 2), freeCardSize(2, 4), freeCardSize(4, 4)], [CARD_SIZE_MINI, 1, 3, 4], "ordinary sizes keep their own letters");
    equal([[1, 2], [2, 1], [3, 3], [3, 4], [5, 5], [2, 8]].map(([rows, cols]) => presentationSize(freeCardSize(rows!, cols!))),
      [1, 1, 1, 3, 4, 6], "a free size shows what the ordinary size inside it shows");
    equal([[1, 1], [1, 4], [3, 1], [2, 3]].map(([rows, cols]) => isCompactSize(freeCardSize(rows!, cols!))), [true, true, true, false], "narrow cards are compact");
    const { grid, sizes } = parse("1m/2m//3m,4,5");
    equal([grid[0], grid[1], grid[10], grid[11]], [1, 2, 0, 3], "quarters read left to right, top to bottom");
    equal([grid[2], grid[3], grid[12], grid[13]], [4, -1, -1, -1], "a single card covers its whole cell");
    equal(sizes["1"], CARD_SIZE_MINI, "the Mini size is read from the order");

    // Conflicting saves must never lose a card.
    for (const order of ["1/2m/3m", "1m/2/3", "1w,2m/3m/4m/5m", "1b,2m/3m,,,,4m,5", "1b,2b,3b,4b", "/1,2,/3,,,4,5"]) {
      const saved = parse(order);
      const slots = [...new Set(order.match(/\d+/g)!.map(Number))];
      equal(cards(saved.grid), slots, `every card of ${order} stays on the page`);
      const text = serializeGridOrder(saved.grid, saved.sizes, COLS);
      equal(roundTrip(text), text, `the repaired form of ${order} is stable`);
    }
    const full = Array.from({ length: 8 }, (_, cell) => [1, 2, 3, 4].map((n) => `${cell * 4 + n}m`).join("/")).join(",");
    equal(roundTrip(full), full, "a page holds 32 Mini cards");

    // Rotation keeps each Mini card in its cell.
    const rotated = parse("1m/2m/3m/4m,5,6m,,7");
    clearSpans(rotated.grid, CELLS);
    reflowGridColumns(rotated.grid, 6);
    applySpans(rotated.grid, rotated.sizes, CELLS, 6);
    equal([rotated.grid[0], rotated.grid[1], rotated.grid[6], rotated.grid[7]], [1, 2, 3, 4], "portrait keeps the quarters");
    equal(serializeGridOrder(rotated.grid, rotated.sizes, COLS), "1m/2m/3m/4m,5,6m,,7", "rotation does not rewrite the order");

    const move = (order: string, moving: number[], from: number, to: number) => {
      const page = parse(order);
      const result = moveDividedGridCards(page.grid, page.sizes, moving, from, to, CELLS, COLS);
      return result.accepted ? serializeGridOrder(result.grid, page.sizes, COLS) : "rejected";
    };
    equal(move("1m/2m,3", [1], 0, 11), "/2m//1m,3", "a Mini card moves to any free half cell");
    equal(move("1m/2m,3", [1], 0, 1), "2m/1m,3", "Mini cards swap places");
    equal(move("1m,3", [1], 0, 3), "rejected", "a Mini card does not push a whole card away");
    equal(move("1m/2m/3m/4m,5", [5], 2, 0), "5,1m/2m/3m/4m", "a whole card swaps with a cell of Mini cards");
    equal(move("1,,,2", [1], 0, 13), ",///1,,2", "a whole card may straddle four cells");
    equal(move("1m,2", [2], 2, 1), "1m/2", "a large card sits right beside a Mini card");
    equal([draggedCardPosition(2, 13, 24, 1, CELLS, COLS), draggedCardPosition(2, 13, 59, 1, CELLS, COLS)], [13, 48], "a card follows the pointer that grabbed it");
    equal([newCardSize(parse("/1m").grid, 0, CELLS, COLS), newCardSize(parse("/1m").grid, 2, CELLS, COLS)], [CARD_SIZE_MINI, 1], "new cards fill whole cells only");
    equal(move("1w,,2", [1], 0, 59), ",,2,,,,,,,,,,,1w", "a wide card stays inside the grid");
    equal(move("1m/2m", [1, 2], 0, 25), ",,,,,,,/1m,2m", "a selection keeps its arrangement");

    const resize = (order: string, slot: number, size: number, displace = true) => {
      const page = parse(order);
      const result = resizeGridSlot(page.grid, page.sizes, slot, page.grid.indexOf(slot), size, CELLS, COLS, displace);
      return result.accepted ? serializeGridOrder(result.grid, result.sizes, COLS) : "rejected";
    };
    equal(resize("1,2", 1, CARD_SIZE_MINI), "1m,2", "a card shrinks to Mini");
    equal(resize("///1m", 1, 1), "///1", "a Mini card grows from where it sits");
    equal(resize("1m,2", 1, freeCardSize(1, 2)), "1r1c2,2", "a card becomes a strip");
    equal(resize("1,2", 1, freeCardSize(3, 3)), "1r3c3,,2", "a card grows by half a cell and moves its neighbour");
    equal(cards(parse(resize("1m/2m/3m/4m,5", 1, 1)).grid), [1, 2, 3, 4, 5], "growing keeps the neighbours");
    equal(resize("1m/2m", 1, 1, false), "rejected", "a subpage does not displace cards");
    const packed = Array.from({ length: 15 }, (_, i) => i ? String(i + 1) : "1m/16m").join(",");
    equal(resize(packed, 1, 1), "rejected", "a full page refuses to grow a card");
    const crowded = parse(packed);
    equal(findDuplicatePlacement(crowded.grid, 0, 1, CELLS, COLS), { pos: 10, size: CARD_SIZE_MINI },
      "a duplicate becomes Mini when only half cells are free");

    const sub = parseRawSubpageConfig("~Bd,1m/2m,3|,light.a|,light.b|,light.c", (code) => code);
    const built = buildSubpageGrid(sub, CELLS, COLS);
    equal(serializeSubpageGrid(built.grid, built.sizes, "Back", undefined, COLS), ["Bd", "1m/2m", "3"], "subpages keep Mini cards");
    const old = buildSubpageGrid({ order: ["1", "2"], buttons: [{}, {}] as any, sizes: {} }, CELLS, COLS);
    equal(serializeSubpageGrid(old.grid, old.sizes, "Back", undefined, COLS), ["B", "1", "2"], "old subpages gain Back in the first cell");

    // Back can be Mini too, and keeps its label and colour among other Mini cards.
    const small = parseRawSubpageConfig("~1m/Bm=Go%2FHome:FF8C00/2m,3|,light.a|,light.b|,light.c", (code) => code);
    equal([small.backLabel, small.backColor], ["Go/Home", "FF8C00"], "a Mini Back keeps its label and colour");
    const page = buildSubpageGrid(small, CELLS, COLS);
    equal([page.grid[0], page.grid[1], page.grid[10], page.sizes["-2"]], [1, -2, 2, CARD_SIZE_MINI], "a Mini Back sits among Mini cards");
    equal(serializeSubpageGrid(page.grid, page.sizes, small.backLabel, small.backColor, COLS),
      ["1m/Bm=Go%2FHome:FF8C00/2m", "3"], "a Mini Back is saved unchanged");
    const grown = resizeGridSlot(built.grid, built.sizes, -2, built.grid.indexOf(-2), CARD_SIZE_MINI, CELLS, COLS, false);
    equal(serializeSubpageGrid(grown.grid, grown.sizes, "Back", undefined, COLS), ["Bm", "1m/2m", "3"], "Back shrinks to Mini");
    const strip = parseRawSubpageConfig("~1m/Br1c3=A%2FB,/3", (code) => code);
    equal([strip.backLabel, strip.order], ["A/B", ["1m/Br1c3", "/3"]], "Back accepts free sizes");
    const inside = buildSubpageGrid(parseRawSubpageConfig("~/Br2c2=A%2FB|,light.a", (code) => code), CELLS, COLS);
    equal([inside.grid[1], serializeSubpageGrid(inside.grid, inside.sizes, "A/B", undefined, COLS)], [-2, ["/Br2c2=A%2FB"]], "an ordinary Back keeps its half cell");
    const slash = parseRawSubpageConfig("~B=A/B,1|,light.a", (code) => code);
    equal([slash.backLabel, slash.order], ["A/B", ["B", "1"]], "a label with a slash is not read as Mini cards");

    equal(["1", "time", "text", "icon"].map((precision) => normalizeSensorOptions("strip_value", precision)),
      ["strip_value", "strip_value", "", ""], "only Numeric and Time sensors can show their reading on a strip");

    const document: PanelConfigDocument = {
      deviceProfile: "test", buttons: { 1: "light.a", 2: "light.b", 3: "light.c" }, subpages: {},
      settings: { button_order: "1m/2m,3" },
    };
    const layout = { slots: CELLS, columns: COLS };
    const pasted = planPageCardPaste(document, 0, 0, capturePageCards(document, 0, [1], layout).entries, layout);
    equal(pasted.document.settings.button_order, "1m/2m/4m,3", "a copied Mini card stays Mini");
    equal(planPageCardDelete(document, capturePageCards(document, 0, [1], layout).origin, layout).settings.button_order, "/2m,3", "deleting leaves the neighbours in place");

    equal(inspectLayoutForGrid(document, 5, 15).cards.map((card) => [card.slot, card.position]),
      [[1, 1], [2, 1], [3, 2]], "assistant positions count whole cells");
    equal(planLayoutForGrid(document, [{ slot: 1, position: 3 }], 5, 15).settings.button_order, "/2m,3,1m",
      "an assistant can move a Mini card");

    const fifteen = Array.from({ length: 15 }, () => ({ entity: "light.a" }));
    equal(planBackupButtonLayout(fifteen, "1m/2m,,3w", 32, COLS, CELLS).button_order, "1m/2m,,3w",
      "a backup taken before Mini cards keeps its layout");
  } finally {
    setGridSubdivision(1);
  }

  // Panels without Mini cards.
  const plain = parseGridOrder("1m/2m,3", 9, 3);
  equal([plain.grid, plain.sizes], [[1, 3, 2, 0, 0, 0, 0, 0, 0], {}], "other panels spread Mini cards as single cards");
  equal(serializeGridOrder(plain.grid, plain.sizes, 3), "1,3,2", "other panels never save Mini cards");
  const other = parseGridOrder("/1r3c4,2r1c3", 9, 3);
  equal(serializeGridOrder(other.grid, other.sizes, 3), "1w,,2", "other panels round free sizes down");
}
