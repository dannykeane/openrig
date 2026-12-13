// OpenRig's Rig view cell header: the `<agent> · <slice>` title over a viewer, drawn like herdr's own pane header
// (the theme's terminal surface, one with the terminal below) and independent of terminal titles, so tmux `set-titles`
// can't overwrite it. The viewer's folder and branch aren't the seat's, so none is shown.
// props: { title, detail, seat, terminal, card: { radius, option?, values? } }
import { View, div } from "gpui-kit";
import { h_flex } from "gpui-base";
import * as herdr from "herdr";
import { focused, props, theme } from "herdr";

export default class RigCellHeader extends View {
  render() {
    const t = theme(), p = props() ?? {};
    const card = p.card ?? {};
    const radius = card.values?.[herdr.layoutOptions?.()[card.option]] ?? card.radius ?? 0;
    const here = Boolean(p.terminal) && focused()?.terminal === p.terminal;
    return h_flex().id("rig-cell-header").size_full().px(14).gap(8).items_center().bg(t.background).text_size(12.5)
      .when(radius > 0, (el) => el.rounded_t(radius))
      .child(div().flex_none().truncate().max_w(320).font_medium().text_color(here ? t.foreground : t.muted).child(p.title ?? ""))
      .child(div().flex_1().truncate().text_color(t.dim).child(p.detail ?? ""));
  }
}
