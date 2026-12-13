// OpenRig's Rig view padding cell: fills an equal grid when the seats don't.
// props: { card: { radius, option?, values? } }
import { View, div } from "gpui-kit";
import * as herdr from "herdr";
import { props, theme } from "herdr";

export default class RigPad extends View {
  render() {
    const t = theme(), card = props()?.card ?? {};
    const radius = card.values?.[herdr.layoutOptions?.()[card.option]] ?? card.radius ?? 0;
    return div().id("rig-pad").size_full().rounded(radius).bg(t.background);
  }
}
