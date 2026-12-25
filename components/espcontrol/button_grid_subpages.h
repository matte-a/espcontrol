#pragma once

#ifndef ESPCONTROL_SUBPAGE_PARSER_ONLY
#include "lvgl_object_flags.h"
#endif

#include "button_grid_order_parser.h"

// Internal implementation detail for button_grid.h. Include button_grid.h from device YAML.

// ── Subpage helpers ───────────────────────────────────────────────────

// Button definition parsed from a subpage config (pipe+colon delimited)
using SubpageBtn = ParsedCfg;

inline bool subpage_btn_same_definition(const SubpageBtn &left,
                                        const SubpageBtn &right) {
  return left.entity == right.entity && left.label == right.label &&
         left.icon == right.icon && left.icon_on == right.icon_on &&
         left.sensor == right.sensor && left.unit == right.unit &&
         left.type == right.type && left.precision == right.precision &&
         left.options == right.options;
}

// Both encodings differ only in how they store the nine fields. Apply the
// home-card rules once, before a child is used by the grid or PageStore.
inline SubpageBtn normalize_subpage_btn(SubpageBtn button) {
  return normalize_parsed_cfg(std::move(button));
}

inline ParsedCfg parsed_cfg_from_subpage_btn(const SubpageBtn &button) {
  return button;
}

// One pipe introduces one child, even if the slot is empty or retained
// beyond the visible grid. Encoded pipes are still %7C at this point.
inline size_t subpage_button_count(std::string_view config) {
  return std::count(config.begin(), config.end(), '|');
}

inline SubpageBtn parse_subpage_button(std::string_view row, bool compact) {
  const char separator = compact ? ',' : ':';
  auto field = [&]() {
    const size_t end = row.find(separator);
    const auto value = row.substr(0, end);
    row.remove_prefix(end == std::string_view::npos ? row.size() : end + 1);
    return value;
  };
  auto next = [&]() {
    const auto value = field();
    return compact ? decode_compact_field(value) : std::string(value);
  };

  // Compact rows start with a type code. Legacy rows store the type
  // after the unit. Decode individual fields only after finding boundaries.
  SubpageBtn button;
  if (compact) button.type = card_runtime_subpage_type_from_code(std::string(field()));
  button.entity = next();
  button.label = next();
  button.icon = next();
  button.icon_on = next();
  if (button.icon.empty()) button.icon = "Auto";
  if (button.icon_on.empty()) button.icon_on = "Auto";
  button.sensor = next();
  button.unit = next();
  if (!compact) button.type = next();
  button.precision = next();
  button.options = next();
  return normalize_subpage_btn(std::move(button));
}

template<typename Visitor>
inline void visit_subpage_buttons(std::string_view config, Visitor visit) {
  const bool compact = !config.empty() && config.front() == '~';
  size_t pipe = config.find('|');
  while (pipe != std::string_view::npos) {
    config.remove_prefix(pipe + 1);
    pipe = config.find('|');
    visit(parse_subpage_button(config.substr(0, pipe), compact));
  }
}

inline std::vector<SubpageBtn> parse_subpage_config(std::string_view config) {
  std::vector<SubpageBtn> buttons;
  buttons.reserve(subpage_button_count(config));
  visit_subpage_buttons(config, [&](SubpageBtn button) {
    buttons.push_back(std::move(button));
  });
  return buttons;
}

// Extract the order string (everything before the first pipe) from subpage config
inline std::string get_subpage_order(const std::string &sp_cfg) {
  if (sp_cfg.empty()) return "";
  size_t start = sp_cfg[0] == '~' ? 1 : 0;
  size_t pe = sp_cfg.find('|', start);
  if (pe == std::string::npos) return sp_cfg.substr(start);
  return sp_cfg.substr(start, pe - start);
}

inline bool subpage_back_token_span(const std::string &order_str, size_t start, size_t end, char &suffix,
                                    size_t *label_start = nullptr) {
  while (start < end && std::isspace(static_cast<unsigned char>(order_str[start]))) start++;
  while (end > start && std::isspace(static_cast<unsigned char>(order_str[end - 1]))) end--;
  size_t eq = order_str.find('=', start);
  size_t base_end = (eq == std::string::npos || eq > end) ? end : eq;
  while (base_end > start && std::isspace(static_cast<unsigned char>(order_str[base_end - 1]))) base_end--;
  size_t len = base_end - start;
  if (len < 1 || len > 2 || order_str[start] != 'B') return false;
  suffix = len == 2 ? order_str[start + 1] : '\0';
  if (suffix != '\0' && !grid_token_has_span_suffix(suffix)) return false;
  if (label_start) *label_start = (eq == std::string::npos || eq >= end) ? std::string::npos : eq + 1;
  return true;
}

// Finds Back in one saved cell and its size in half cells. Only a size that
// ordinary grids never save ("1m/Bm=Home", "/Br2c2") shares a cell with other
// cards, so a "/" in an older label is not taken for a separator.
inline bool subpage_back_in_cell(const std::string &order_str, size_t start, size_t &end,
                                 size_t *label_start = nullptr, int *quarter = nullptr,
                                 int *rows = nullptr, int *cols = nullptr) {
  char suffix = '\0';
  if (subpage_back_token_span(order_str, start, end, suffix, label_start)) {
    int row_span = 1, col_span = 1;
    grid_token_spans(suffix, row_span, col_span);
    if (rows) *rows = row_span * 2;
    if (cols) *cols = col_span * 2;
    if (quarter) *quarter = 0;
    return true;
  }
  for (int part = 0; part < 4 && start <= end; part++) {
    size_t stop = order_str.find(QUARTER_SEPARATOR, start);
    if (stop == std::string::npos || stop > end) stop = end;
    size_t first = start;
    while (first < stop && std::isspace(static_cast<unsigned char>(order_str[first]))) first++;
    if (first < stop && order_str[first] == 'B') {
      size_t base_end = order_str.find('=', first);
      const bool labelled = base_end != std::string::npos && base_end < stop;
      if (!labelled) base_end = stop;
      while (base_end > first && std::isspace(static_cast<unsigned char>(order_str[base_end - 1]))) base_end--;
      const size_t token_end = base_end;
      int half_rows = 2, half_cols = 2;
      take_free_size(order_str, first + 1, base_end, half_rows, half_cols);
      if (base_end == first + 1 && token_end > base_end &&
          (order_str[base_end] == CARD_SIZE_MINI_TOKEN || order_str[base_end] == 'r')) {
        if (label_start) *label_start = labelled ? order_str.find('=', first) + 1 : std::string::npos;
        if (quarter) *quarter = part;
        if (rows) *rows = half_rows;
        if (cols) *cols = half_cols;
        end = stop;
        return true;
      }
    }
    start = stop + 1;
  }
  return false;
}

// Reads every card of a page on a free grid. In a folder, an order that does
// not place Back keeps the first cell for it and starts at the second.
inline void parse_free_order(const std::string &order, int cells, int slot_limit, bool folder,
                             FreeOrder &result) {
  result = {};
  if (slot_limit > MAX_GRID_SLOTS) slot_limit = MAX_GRID_SLOTS;
  bool seen[MAX_GRID_SLOTS + 1] = {};
  size_t start = 0;
  for (int cell = 0; cell < cells && start <= order.size(); cell++) {
    size_t comma = order.find(',', start);
    if (comma == std::string::npos) comma = order.size();
    int back_quarter = -1, back_rows = 2, back_cols = 2;
    size_t back_end = comma;
    if (folder && subpage_back_in_cell(order, start, back_end, nullptr, &back_quarter, &back_rows, &back_cols)) {
      if (!result.has_back) {
        // Back comes first, so that no other card can take its place.
        for (int index = result.count++; index > 0; index--) result.cards[index] = result.cards[index - 1];
        result.cards[0] = {0, cell, back_quarter, back_rows, back_cols};
        result.has_back = true;
      }
    } else {
      back_quarter = -1;
    }
    for (int quarter = 0; quarter < 4 && start <= comma; quarter++) {
      size_t stop = order.find(QUARTER_SEPARATOR, start);
      if (stop == std::string::npos || stop > comma) stop = comma;
      size_t end = stop;
      while (end > start && std::isspace(static_cast<unsigned char>(order[end - 1]))) end--;
      FreeCard card{0, cell, quarter, 2, 2};
      take_free_size(order, start, end, card.rows, card.cols);
      card.slot = quarter == back_quarter ? 0 : parse_positive_int_span(order, start, end);
      if (card.slot >= 1 && card.slot <= slot_limit && !seen[card.slot]) {
        seen[card.slot] = true;
        result.cards[result.count++] = card;
      }
      start = stop + 1;
    }
    start = comma + 1;
  }
  if (!folder || result.has_back) return;
  for (int index = result.count++; index > 0; index--) {
    result.cards[index] = result.cards[index - 1];
    result.cards[index].cell++;
  }
  result.cards[0] = {};
  while (result.cards[result.count - 1].cell >= cells) result.count--;
}

inline std::string get_subpage_back_custom_label(const std::string &order_str) {
  if (order_str.empty()) return std::string{};
  size_t st = 0;
  while (st <= order_str.length()) {
    size_t cm = order_str.find(',', st);
    if (cm == std::string::npos) cm = order_str.length();
    if (cm > st) {
      size_t label_start = std::string::npos;
      size_t token_end = cm;
      if (subpage_back_in_cell(order_str, st, token_end, &label_start)) {
        if (label_start != std::string::npos) {
          size_t label_end = order_str.find(':', label_start);
          if (label_end == std::string::npos || label_end > token_end) label_end = token_end;
          std::string label = decode_compact_field(order_str, label_start, label_end - label_start);
          return label.empty() ? std::string{} : label;
        }
        return std::string{};
      }
    }
    st = cm + 1;
  }
  return std::string{};
}

inline std::string get_subpage_back_label(const std::string &order_str) {
  const std::string label = get_subpage_back_custom_label(order_str);
  return label.empty() ? espcontrol_i18n(std::string("Back")) : label;
}

// A colour suffix follows the encoded label: B=Return%3AHome:FF8C00.
inline std::string get_subpage_back_color(const std::string &order_str) {
  size_t start = 0;
  while (start < order_str.size()) {
    size_t end = order_str.find(',', start);
    if (end == std::string::npos) end = order_str.size();
    size_t label_start = std::string::npos;
    size_t token_end = end;
    if (subpage_back_in_cell(order_str, start, token_end, &label_start)) {
      if (label_start == std::string::npos) return "";
      const size_t separator = order_str.find(':', label_start);
      if (separator == std::string::npos || separator >= token_end) return "";
      return normalize_card_color_value(order_str.substr(separator + 1, token_end - separator - 1));
    }
    start = end + 1;
  }
  return "";
}

// Subpage grid layout with support for a back button token ("B")
struct SubpageOrder {
  int positions[MAX_GRID_SLOTS] = {};
  int row_span[MAX_GRID_SLOTS] = {};
  int col_span[MAX_GRID_SLOTS] = {};
  int back_pos = 0;
  int back_row_span = 1;
  int back_col_span = 1;
  bool has_back_token = false;
};

inline void parse_subpage_order(const std::string &order_str, int num_slots, int num_btns,
                                SubpageOrder &result) {
  int slot_limit = bounded_grid_slots(num_slots);
  int btn_limit = bounded_grid_slots(num_btns);
  for (int i = 0; i < MAX_GRID_SLOTS; i++) {
    result.row_span[i] = 1;
    result.col_span[i] = 1;
  }
  if (order_str.empty()) return;
  size_t gp2 = 0, st2 = 0;
  while (st2 <= order_str.length() && gp2 < (size_t)slot_limit) {
    size_t cm = order_str.find(',', st2);
    if (cm == std::string::npos) cm = order_str.length();
    if (cm > st2) {
      char back_suffix = '\0';
      if (subpage_back_token_span(order_str, st2, cm, back_suffix)) {
        result.back_pos = gp2;
        grid_token_spans(back_suffix, result.back_row_span, result.back_col_span);
        result.has_back_token = true;
      } else {
        size_t token_end = cm;
        int row_span = 1, col_span = 1;
        while (token_end > st2 && std::isspace(static_cast<unsigned char>(order_str[token_end - 1]))) {
          token_end--;
        }
        if (token_end > st2 && grid_token_has_span_suffix(order_str[token_end - 1])) {
          grid_token_spans(order_str[token_end - 1], row_span, col_span);
          token_end--;
        }
        int v = parse_positive_int_span(order_str, st2, token_end);
        if (v >= 1 && v <= btn_limit) {
          result.positions[gp2] = v;
          result.row_span[v - 1] = row_span;
          result.col_span[v - 1] = col_span;
        }
      }
    }
    gp2++;
    st2 = cm + 1;
  }
}

inline void normalize_subpage_order_spans(SubpageOrder &order, int num_slots,
                                          int cols) {
  int slot_limit = bounded_grid_slots(num_slots);
  if (order.has_back_token) {
    normalize_grid_span_for_position(order.back_pos, slot_limit, cols,
                                     order.back_row_span,
                                     order.back_col_span);
  }
  for (int position = 0; position < slot_limit; position++) {
    int button_index = order.positions[position];
    if (button_index < 1 || button_index > MAX_GRID_SLOTS) continue;
    int rendered_position = order.has_back_token ? position : position + 1;
    if (rendered_position >= slot_limit) {
      order.positions[position] = 0;
      continue;
    }
    int &row_span = order.row_span[button_index - 1];
    int &col_span = order.col_span[button_index - 1];
    normalize_grid_span_for_position(rendered_position, slot_limit, cols,
                                     row_span, col_span);
  }
}


#ifndef ESPCONTROL_SUBPAGE_PARSER_ONLY

inline lv_obj_t *create_grid_card_button(lv_obj_t *parent, lv_coord_t radius,
                                         lv_coord_t pad,
                                         const lv_font_t *label_font,
                                         lv_color_t text_color,
                                         bool continuous_corners = false) {
  lv_obj_t *btn = lv_btn_create(parent);
  apply_grid_card_corners(btn, radius, continuous_corners);
  lv_obj_set_style_pad_all(btn, pad, LV_PART_MAIN);
  if (label_font) lv_obj_set_style_text_font(btn, label_font, LV_PART_MAIN);
  lv_obj_set_style_text_color(btn, text_color, LV_PART_MAIN);
  lv_obj_set_style_shadow_width(btn, 0, LV_PART_MAIN);
  return btn;
}

inline lv_obj_t *create_card_sensor_container(lv_obj_t *parent,
                                              const lv_font_t *value_font,
                                              const lv_font_t *unit_font,
                                              lv_color_t text_color,
                                              lv_obj_t **value_lbl,
                                              lv_obj_t **unit_lbl) {
  lv_obj_t *container = lv_obj_create(parent);
  lv_obj_set_align(container, LV_ALIGN_TOP_LEFT);
  lv_obj_set_size(container, LV_SIZE_CONTENT, LV_SIZE_CONTENT);
  espcontrol::lvgl_flags::set<LV_OBJ_FLAG_CLICKABLE>(container, false);
  espcontrol::lvgl_flags::set<LV_OBJ_FLAG_SCROLLABLE>(container, false);
  espcontrol::lvgl_flags::set<LV_OBJ_FLAG_HIDDEN>(container, true);
  lv_obj_set_style_bg_opa(container, LV_OPA_TRANSP, LV_PART_MAIN);
  lv_obj_set_style_border_width(container, 0, LV_PART_MAIN);
  lv_obj_set_style_pad_all(container, 0, LV_PART_MAIN);
  lv_obj_set_style_pad_column(container, 0, LV_PART_MAIN);
  lv_obj_set_layout(container, LV_LAYOUT_FLEX);
  lv_obj_set_style_flex_flow(container, LV_FLEX_FLOW_ROW, LV_PART_MAIN);
  lv_obj_set_style_flex_cross_place(container, LV_FLEX_ALIGN_END, LV_PART_MAIN);

  lv_obj_t *value = lv_label_create(container);
  if (value_font) lv_obj_set_style_text_font(value, value_font, LV_PART_MAIN);
  lv_obj_set_style_text_color(value, text_color, LV_PART_MAIN);
  lv_label_set_display_text(value, "--");

  lv_obj_t *unit = lv_label_create(container);
  if (unit_font) lv_obj_set_style_text_font(unit, unit_font, LV_PART_MAIN);
  lv_obj_set_style_text_color(unit, text_color, LV_PART_MAIN);
  lv_obj_set_style_pad_bottom(unit, 6, LV_PART_MAIN);
  lv_label_set_display_text(unit, "");

  if (value_lbl) *value_lbl = value;
  if (unit_lbl) *unit_lbl = unit;
  return container;
}

inline BtnSlot create_dynamic_card_slot(lv_obj_t *btn,
                                        const lv_font_t *icon_font,
                                        const lv_font_t *value_font,
                                        const lv_font_t *label_font,
                                        lv_color_t text_color,
                                        const lv_font_t *subpage_icon_font = nullptr) {
  BtnSlot slot{};
  slot.config = nullptr;
  slot.btn = btn;
  slot.icon_lbl = lv_label_create(btn);
  if (icon_font) lv_obj_set_style_text_font(slot.icon_lbl, icon_font, LV_PART_MAIN);
  lv_obj_set_style_text_color(slot.icon_lbl, text_color, LV_PART_MAIN);
  lv_label_set_display_text(slot.icon_lbl, "\U000F0493");
  lv_obj_align(slot.icon_lbl, LV_ALIGN_TOP_LEFT, 0, 0);

  slot.sensor_container = create_card_sensor_container(
    btn, value_font, label_font, text_color, &slot.sensor_lbl, &slot.unit_lbl);

  slot.text_lbl = lv_label_create(btn);
  if (label_font) lv_obj_set_style_text_font(slot.text_lbl, label_font, LV_PART_MAIN);
  lv_obj_set_style_text_color(slot.text_lbl, text_color, LV_PART_MAIN);
  lv_label_set_display_text(slot.text_lbl, espcontrol_i18n("Configure"));
  lv_obj_align(slot.text_lbl, LV_ALIGN_BOTTOM_LEFT, 0, 0);
  configure_button_label_wrap(slot.text_lbl);

  slot.subpage_lbl = lv_label_create(btn);
  const lv_font_t *chevron_font = subpage_icon_font ? subpage_icon_font : icon_font;
  if (chevron_font) lv_obj_set_style_text_font(slot.subpage_lbl, chevron_font, LV_PART_MAIN);
  lv_obj_set_style_text_color(slot.subpage_lbl, text_color, LV_PART_MAIN);
  lv_obj_set_style_text_opa(slot.subpage_lbl, LV_OPA_50, LV_PART_MAIN);
  lv_label_set_display_text(slot.subpage_lbl, "\U000F0142");
  lv_obj_align(slot.subpage_lbl, LV_ALIGN_BOTTOM_RIGHT, 0, 2);
  espcontrol::lvgl_flags::set<LV_OBJ_FLAG_HIDDEN>(slot.subpage_lbl, true);
  return slot;
}

inline void subscribe_subpage_parent_indicator(
    const std::string &entity_id,
    lv_obj_t *parent_btn, lv_obj_t *parent_icon,
    int parent_idx, bool *child_was_on,
    bool has_alt_icon, const char *off_glyph, const char *on_glyph,
    int *sp_on_count,
    bool (*is_active_state)(esphome::StringRef) = is_entity_on_ref) {
  ha_subscribe_state(
    entity_id,
    std::function<void(esphome::StringRef)>(
      [parent_btn, parent_icon, parent_idx, child_was_on,
       has_alt_icon, off_glyph, on_glyph, sp_on_count,
       is_active_state](esphome::StringRef state) {
        bool is_on = is_active_state(state);
        if (is_on && !*child_was_on) {
          sp_on_count[parent_idx]++;
          *child_was_on = true;
        } else if (!is_on && *child_was_on) {
          sp_on_count[parent_idx]--;
          *child_was_on = false;
        }
        if (sp_on_count[parent_idx] > 0) {
          set_card_checked_state(parent_btn, true);
          if (has_alt_icon) lv_label_set_display_text(parent_icon, on_glyph);
        } else {
          set_card_checked_state(parent_btn, false);
          if (has_alt_icon) lv_label_set_display_text(parent_icon, off_glyph);
        }
      })
  );
}

struct ClimateSubpageParentIndicatorCtx {
  std::string hvac_mode = "off";
  std::string hvac_action;
  bool available = true;
  lv_obj_t *parent_btn = nullptr;
  lv_obj_t *parent_icon = nullptr;
  bool has_alt_icon = false;
  const char *off_glyph = nullptr;
  const char *on_glyph = nullptr;
};

inline void apply_climate_subpage_parent_indicator(ClimateSubpageParentIndicatorCtx *ctx) {
  if (!ctx) return;
  bool working = espcontrol::climate::parent_indicator_active(
      ctx->available, ctx->hvac_mode, ctx->hvac_action);
  set_card_checked_state(ctx->parent_btn, working);
  if (ctx->has_alt_icon && ctx->parent_icon)
    lv_label_set_display_text(ctx->parent_icon, working ? ctx->on_glyph : ctx->off_glyph);
}

inline void subscribe_climate_subpage_parent_indicator(
    const std::string &entity_id,
    lv_obj_t *parent_btn, lv_obj_t *parent_icon,
    bool has_alt_icon, const char *off_glyph, const char *on_glyph) {
  if (entity_id.empty()) return;
  ClimateSubpageParentIndicatorCtx *ctx = new ClimateSubpageParentIndicatorCtx();
  ctx->parent_btn = parent_btn;
  ctx->parent_icon = parent_icon;
  ctx->has_alt_icon = has_alt_icon;
  ctx->off_glyph = off_glyph;
  ctx->on_glyph = on_glyph;
  apply_climate_subpage_parent_indicator(ctx);

  ha_subscribe_state(
    entity_id,
    std::function<void(esphome::StringRef)>(
      [ctx](esphome::StringRef state) {
        ctx->hvac_mode = climate_hvac_service_value(string_ref_limited(state, HA_SHORT_STATE_MAX_LEN));
        ctx->available = !climate_unavailable_value(ctx->hvac_mode);
        if (!ctx->available) ctx->hvac_mode = "off";
        apply_climate_subpage_parent_indicator(ctx);
      })
  );
  ha_subscribe_attribute(
    entity_id, std::string("hvac_action"),
    std::function<void(esphome::StringRef)>(
      [ctx](esphome::StringRef value) {
        ctx->hvac_action = climate_lower(climate_trim(string_ref_limited(value, HA_SHORT_STATE_MAX_LEN)));
        apply_climate_subpage_parent_indicator(ctx);
      })
  );
}

// Parse subpage order CSV; "B"/"Bd"/"Bw"/"Bb"/"Bt"/"Bx" tokens mark the back button position
#endif  // ESPCONTROL_SUBPAGE_PARSER_ONLY
