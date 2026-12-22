#pragma once

#include <cstddef>
#include <cstdint>
#include <string>

#include "page_store.h"

namespace espcontrol::pages {
struct PageViewGeometry {
  uint16_t visible_slots{0};
  uint16_t columns{0};
  // Two lets cards start, and end, at half cells.
  uint16_t subdivision{1};
};
struct PageCellLayout {
  CardId card{NO_CARD};
  uint8_t column{0}, row{0}, column_span{1}, row_span{1};
  bool visible{false}, back{false};
  // Where the card sits on the grid's tracks, which a free grid doubles. The
  // spans above are then the ordinary size inside it, which picks its content.
  uint8_t track_column{0}, track_row{0}, track_columns{1}, track_rows{1};
  // Half a cell high or wide: only the icon, with the name beside it if it fits.
  bool compact{false};
  bool inline_label() const { return compact && track_columns > 1; }
};
struct PageBackAppearance {
  // Empty means use the active locale's Back translation at display time.
  std::string custom_label;
  uint32_t background_color{0};
  bool custom_color{false};
};

// Preparation-only adapter over the same parsers used by the existing grid.
// It writes at most capacity cells. No layouts are parsed during navigation.
bool compile_page_layout(const PageStore &store, PageId page, PageViewGeometry geometry,
                         PageCellLayout *cells, size_t capacity, PageBackAppearance *back);
}  // namespace espcontrol::pages
