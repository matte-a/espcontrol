#include "page_renderer_layout.h"

#include <algorithm>
#include <array>
#include <cstdlib>

#include "button_grid_subpage_parser.h"

namespace espcontrol::pages {
namespace {
void place(PageCellLayout &cell,CardId card,size_t position,PageViewGeometry geometry,
           int rows,int columns,bool back=false) {
  cell={card,static_cast<uint8_t>(position%geometry.columns),static_cast<uint8_t>(position/geometry.columns),
        static_cast<uint8_t>(columns),static_cast<uint8_t>(rows),true,back};
  cell.track_column=cell.column;cell.track_row=cell.row;cell.track_columns=cell.column_span;cell.track_rows=cell.row_span;
}
// The spans of the largest ordinary size inside a free one. Keep in step with
// largestOrdinarySize() in the web editor.
void ordinary_spans(int rows,int cols,int &row_span,int &column_span) {
  row_span=column_span=1;
  for(const char suffix:{'d','w','b','t','x','q','h','v','p','l','u'}) {
    int r=1,c=1;grid_token_spans(suffix,r,c);
    if(r*2<=rows && c*2<=cols && r*c>row_span*column_span){row_span=r;column_span=c;}
  }
}
// Keeps every card where it was saved. When cards overlap or leave the grid, as
// after a rotation, the later ones take the nearest free place, smaller if need
// be. The web editor repairs orders in the same way (applyDividedSpans).
bool place_free_cards(const FreeOrder &order,const PageDefinition &page,PageViewGeometry geometry,
                      PageCellLayout *cells,size_t capacity) {
  const int cell_columns=geometry.columns,cell_count=geometry.visible_slots;
  const int columns=cell_columns*2,positions=cell_count*4;
  constexpr int MAX_POSITIONS=MAX_GRID_SLOTS*4;
  struct Place{int position{-1},rows{0},cols{0};};
  std::array<Place,MAX_GRID_SLOTS+1> placed;
  const auto quarter_position=[&](int cell,int quarter){
    return (cell/cell_columns*2+quarter/2)*columns+cell%cell_columns*2+quarter%2;
  };
  // Shrink all the cards only when some would not fit at all.
  for(const int limit:{99,2,1}) {
    std::array<bool,MAX_POSITIONS> used{};placed.fill({});
    const auto place_at=[&](int index,int position,int rows,int cols){
      if(position%columns+cols>columns || position+(rows-1)*columns+cols-1>=positions)return false;
      for(int r=0;r<rows;++r)for(int c=0;c<cols;++c)if(used[position+r*columns+c])return false;
      for(int r=0;r<rows;++r)for(int c=0;c<cols;++c)used[position+r*columns+c]=true;
      placed[index]={position,rows,cols};return true;
    };
    for(int index=0;index<order.count;++index) {
      const auto &card=order.cards[index];
      place_at(index,quarter_position(card.cell,card.quarter),std::min(card.rows,limit),std::min(card.cols,limit));
    }
    bool complete=true;
    for(int index=0;index<order.count;++index) {
      const auto &card=order.cards[index];
      for(const int smaller:{limit,2,1}) {
        if(placed[index].position>=0)break;
        const int most=std::min(limit,smaller),rows=std::min(card.rows,most),cols=std::min(card.cols,most);
        // Whole cells first, unless the card is too narrow to fill one.
        for(int quarters=std::min(rows,cols)==1?4:1;quarters<=4&&placed[index].position<0;quarters+=3)
          for(int offset=0;offset<cell_count*quarters&&placed[index].position<0;++offset)
            place_at(index,quarter_position((card.cell+offset/quarters)%cell_count,offset%quarters),rows,cols);
      }
      complete&=placed[index].position>=0;
    }
    if(complete)break;
  }
  // A card at the start of a cell uses that cell's shell; the others borrow from the end.
  size_t free_shell=capacity;
  for(const bool own:{true,false})for(int index=0;index<order.count;++index) {
    const auto &spot=placed[index];if(spot.position<0)continue;
    const int column=spot.position%columns,row=spot.position/columns;
    if((column%2==0&&row%2==0)!=own)continue;
    size_t shell=row/2*cell_columns+column/2;
    if(!own) {
      while(free_shell>0 && cells[free_shell-1].visible)--free_shell;
      if(free_shell==0)return false;
      shell=--free_shell;
    }
    const int slot=order.cards[index].slot;
    int row_span=1,column_span=1;ordinary_spans(spot.rows,spot.cols,row_span,column_span);
    auto &cell=cells[shell];
    cell={slot?static_cast<CardId>(page.first_card+slot-1):NO_CARD,static_cast<uint8_t>(column/2),
          static_cast<uint8_t>(row/2),static_cast<uint8_t>(column_span),static_cast<uint8_t>(row_span),true,slot==0};
    cell.track_column=column;cell.track_row=row;cell.track_columns=spot.cols;cell.track_rows=spot.rows;
    cell.compact=std::min(spot.rows,spot.cols)==1;
  }
  return true;
}
}  // namespace
bool compile_page_layout(const PageStore &store,PageId page_id,PageViewGeometry geometry,
                         PageCellLayout *cells,size_t capacity,PageBackAppearance *back) {
  const auto *page=store.page(page_id);
  if (cells==nullptr || back==nullptr || page==nullptr || !page->navigable ||
      geometry.columns==0 || geometry.columns>UINT8_MAX || geometry.visible_slots==0 ||
      geometry.visible_slots>capacity || geometry.visible_slots>MAX_GRID_SLOTS ||
      geometry.visible_slots>UINT8_MAX) return false;
  std::fill_n(cells,capacity,PageCellLayout{});
  *back={};
  const std::string order(store.string(page->order));
  const auto back_appearance=[&] {
    back->custom_label=get_subpage_back_custom_label(order);
    const std::string color=get_subpage_back_color(order);
    back->custom_color=!color.empty();
    if(back->custom_color)back->background_color=static_cast<uint32_t>(std::strtoul(color.c_str(),nullptr,16));
  };
  if(geometry.subdivision>1) {
    FreeOrder free;
    parse_free_order(order,geometry.visible_slots,std::min<int>(page->card_count,MAX_GRID_SLOTS),page_id!=0,free);
    if(page_id!=0)back_appearance();
    return place_free_cards(free,*page,geometry,cells,capacity);
  }
  if (page_id==0) {
    OrderResult parsed,normalized;
    parse_order_string(order,geometry.visible_slots,parsed);
    clear_spanned_cells(parsed,geometry.visible_slots,geometry.columns,normalized);
    for (size_t position=0;position<geometry.visible_slots;++position) {
      const int number=normalized.positions[position];
      if (number<1 || static_cast<size_t>(number)>page->card_count) continue;
      const auto id=static_cast<CardId>(page->first_card+number-1);
      // Existing root widgets are keyed by card, so repeated references finish
      // at their last surviving position rather than creating extra widgets.
      for (size_t earlier=0;earlier<position;++earlier)
        if(cells[earlier].card==id) cells[earlier]={};
      place(cells[position],id,position,geometry,normalized.row_span[number-1],normalized.col_span[number-1]);
    }
    return true;
  }
  SubpageOrder parsed;
  parse_subpage_order(order,geometry.visible_slots,page->card_count,parsed);
  normalize_subpage_order_spans(parsed,geometry.visible_slots,geometry.columns);
  place(cells[parsed.back_pos],NO_CARD,parsed.back_pos,geometry,parsed.back_row_span,parsed.back_col_span,true);
  back_appearance();
  for(size_t position=0;position<geometry.visible_slots;++position) {
    const int number=parsed.positions[position];
    if(number<1 || static_cast<size_t>(number)>page->card_count)continue;
    const size_t cell=parsed.has_back_token?position:position+1;
    if(cell>=geometry.visible_slots)continue;
    place(cells[cell],static_cast<CardId>(page->first_card+number-1),cell,geometry,
          parsed.row_span[number-1],parsed.col_span[number-1]);
  }
  return true;
}
}  // namespace espcontrol::pages
