// OpenRig's Rig view cell for a viewer that ended. OpenRig writes it in place of the terminal block, so the layout
// never references a dead terminal. props: { title, card: { radius, option?, values? } }
import { View, div } from "gpui-kit";
import { v_flex } from "gpui-base";
import * as herdr from "herdr";
import { props, theme } from "herdr";

export default class RigEnded extends View {
  render() {
    const t = theme(), p = props() ?? {};
    const card = p.card ?? {};
    const radius = card.values?.[herdr.layoutOptions?.()[card.option]] ?? card.radius ?? 0;
    return v_flex().id("rig-ended").size_full().items_center().justify_center().gap(4).bg(t.background).rounded(radius).text_size(12.5)
      .child(div().text_color(t.muted).child(`${p.title ?? "This viewer"} ended`))
      .child(div().text_color(t.dim).child("Its seat is not touched. Open the view again to reattach."));
  }
}
