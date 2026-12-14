import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, expect } from "vitest";
import { HerdrAppClientFiles } from "../src/domain/terminal/herdr-app-state.js";
import { cellId, deriveRigLayout, gridShape, referencedTerminals, viewRows, type LayoutNode, type RigView } from "../src/domain/terminal/herdr-app-layout.js";

// A person's layout shaped like herdr's shipped `main`: a sidebar, then a column with the tab bar and the tab block,
// and a hidden single-child side panel (the shape herdr's collapse damages).
const BASE: LayoutNode = {
  id: "root", type: "row", preview: "layouts/main.svg",
  children: [
    { id: "sidebar", type: "block", size: { px: 260 }, content: { mod: "workspace-chrome" } },
    { id: "work", type: "column", size: { weight: 1 }, children: [
      { id: "tabbar", type: "block", size: { px: 36 }, content: { mod: "tabs" } },
      { id: "tabs", type: "block", size: { weight: 1 }, min: 200, content: { tab: "active", pane: { gap: 4, radius: 8, border: { width: 1, color: "border" } } } },
    ] },
    { id: "panel", type: "column", hidden: true, min: 240, children: [{ id: "panel-body", type: "stack", active: "files", children: [] }] },
  ],
};

const view = (id: string, n: number, opts: Partial<RigView> = {}): RigView => ({
  id, name: `View ${id}`,
  cells: Array.from({ length: n }, (_, i) => ({ id: cellId(id, `dev.s${i}@rig`, `n${i}`), seat: `dev.s${i}@rig`, title: `dev.s${i} · S1`, terminal: `t${10 + i}` })),
  ...opts,
});

function stackOf(tree: LayoutNode): LayoutNode {
  const find = (n: LayoutNode): LayoutNode | null => n.id === "rig-work" ? n : (n.children ?? []).map(find).find(Boolean) ?? null;
  return find(tree)!;
}

describe("gridShape", () => {
  it("is the equal auto-grid cols = ceil(√N)", () => {
    expect([1, 2, 3, 4, 5, 9, 10, 16].map((n) => gridShape(n))).toEqual([
      { cols: 1, rows: 1 }, { cols: 2, rows: 1 }, { cols: 2, rows: 2 }, { cols: 2, rows: 2 },
      { cols: 3, rows: 2 }, { cols: 3, rows: 3 }, { cols: 4, rows: 3 }, { cols: 4, rows: 4 },
    ]);
    expect(gridShape(5, 2)).toEqual({ cols: 2, rows: 3 });
  });
});

describe("deriveRigLayout", () => {
  it("puts the person's tab block in OpenRig's stack and leaves the rest of their layout, and their file's tree, untouched", () => {
    const before = structuredClone(BASE);
    const derived = deriveRigLayout(BASE, [view("rv-a", 3)], { revision: "r-1" });
    expect(derived.ok).toBe(true);
    if (!derived.ok) return;
    expect(BASE).toEqual(before);
    const tree = derived.tree;
    expect(tree.preview).toBeUndefined();
    expect((tree.children![0] as LayoutNode).id).toBe("sidebar");
    expect(tree.children![2]).toEqual(BASE.children![2]); // the hidden panel wrapper is kept as written
    const stack = stackOf(tree);
    expect(stack).toMatchObject({ type: "stack", active: "tabs", size: { weight: 1 }, min: 200,
      header: { height: 34, content: { mod: "rig-strip", props: { stack: "rig-work", main: "tabs", revision: "r-1" } } } });
    const main = stack.children![0]!;
    expect(main).toMatchObject({ id: "tabs", content: { tab: "active" } });
    expect(main.size).toBeUndefined(); // the stack carries the size now
  });

  it("lays each view out as an equal grid, padded, a title row over every live cell", () => {
    const derived = deriveRigLayout(BASE, [view("rv-a", 3)], { revision: "r-1" });
    if (!derived.ok) throw new Error(derived.error);
    const grid = stackOf(derived.tree).children![1]!;
    expect(grid).toMatchObject({ id: "rv-a", type: "column", gap: 4, padding: 4 });
    expect(grid.children!.map((row) => row.children!.length)).toEqual([2, 2]);
    const cells = grid.children!.flatMap((row) => row.children!);
    expect(cells.every((c) => (c.size as { weight: number }).weight === 1)).toBe(true);
    expect(cells.every((c) => c.radius === 8)).toBe(true); // the person's pane frame
    expect(cells[3]).toMatchObject({ type: "block", content: { mod: "rig-pad" } });
    expect(cells[0]).toMatchObject({ type: "column", children: [
      { size: { px: 30 }, content: { mod: "rig-cell-header", props: { title: "dev.s0 · S1", seat: "dev.s0@rig" } } },
      { content: { terminal: "t10" } },
    ] });
  });

  it("frames each live cell's terminal block with the pane border and herdr's focus look, so a focused cell shows its ring", () => {
    // herdr's shipped frame: `focus` is a line here, but on a layout node it is a look ({ border, background }).
    const framed = structuredClone(BASE);
    const tabs = (framed.children![1]!.children![1]!.content as { pane: Record<string, unknown> }).pane;
    tabs.focus = { width: 1, color: "accent" };
    const derived = deriveRigLayout(framed, [view("rv-a", 3)], { revision: "r-1" });
    if (!derived.ok) throw new Error(derived.error);
    const cells = stackOf(derived.tree).children![1]!.children!.flatMap((row) => row.children!);
    const [header, terminal] = cells[0]!.children!;
    // herdr-app draws a node's focus look only on the focused chrome terminal block itself.
    expect(terminal).toMatchObject({ content: { terminal: "t10" }, border: { width: 1, color: "border" }, focus: { border: { width: 1, color: "input" } } });
    // The same border width unfocused, so focusing never resizes the terminal; the card keeps radius, not a second border.
    expect(cells[0]).toMatchObject({ type: "column", radius: 8 });
    expect(cells[0]!.border).toBeUndefined();
    expect(cells[0]!.focus).toBeUndefined();
    expect(header!.focus).toBeUndefined();
    // A pad cell is framed like a pane, and never gets the line where a look belongs.
    expect(cells[3]).toMatchObject({ content: { mod: "rig-pad" }, border: { width: 1, color: "border" } });
    expect(cells[3]!.focus).toBeUndefined();
  });

  it("keeps a focus colour the person chose; only herdr's stock accent ring is quietened", () => {
    const framed = structuredClone(BASE);
    const tabs = (framed.children![1]!.children![1]!.content as { pane: Record<string, unknown> }).pane;
    tabs.focus = { width: 2, color: "#ff8800" };
    const derived = deriveRigLayout(framed, [view("rv-a", 1)], { revision: "r-1" });
    if (!derived.ok) throw new Error(derived.error);
    const terminal = stackOf(derived.tree).children![1]!.children![0]!.children![0]!.children![1];
    expect(terminal).toMatchObject({ focus: { border: { width: 2, color: "#ff8800" } } });
  });

  it("writes an ended viewer as a rig-ended cell, never a reference to its dead terminal", () => {
    const v = view("rv-a", 2);
    v.cells[1]!.terminal = null;
    const derived = deriveRigLayout(BASE, [v], { revision: "r-2" });
    if (!derived.ok) throw new Error(derived.error);
    expect(referencedTerminals(derived.tree)).toEqual(["t10"]);
    const cells = stackOf(derived.tree).children![1]!.children!.flatMap((r) => r.children!);
    expect(cells[1]).toMatchObject({ id: v.cells[1]!.id, content: { mod: "rig-ended", props: { title: "dev.s1 · S1" } } });
    expect(viewRows(v)).toEqual([["t10", null]]);
  });

  it("gives every cell an id unique to its view, seat and op, so a new cell never inherits an old cell's clicks", () => {
    const a = view("rv-a", 4);
    const again = { ...view("rv-a", 4), cells: view("rv-a", 4).cells.map((c, i) => ({ ...c, id: cellId("rv-a", c.seat, `m${i}`) })) };
    const ids = (v: RigView) => { const d = deriveRigLayout(BASE, [v], { revision: "r" }); if (!d.ok) throw new Error(); return JSON.stringify(d.tree).match(/"id":"rv-a-[^"]+"/g)!; };
    expect(new Set(ids(a)).size).toBe(ids(a).length);
    expect(ids(a).filter((id) => ids(again).includes(id)).filter((id) => !/-r\d"|-pad\d"/.test(id))).toEqual([]);
    expect(cellId("rv-a", "dev.build@my-rig", "ab12")).toBe("rv-a-dev-build-my-rig-ab12");
  });

  it("never moves the stack's active child: the person's choice of view is their click, not the file's", () => {
    const one = deriveRigLayout(BASE, [view("rv-a", 1)], { revision: "r-1" });
    const two = deriveRigLayout(BASE, [view("rv-a", 1), view("rv-b", 2)], { revision: "r-2" });
    if (!one.ok || !two.ok) throw new Error();
    expect(stackOf(one.tree).active).toBe("tabs");
    expect(stackOf(two.tree).active).toBe("tabs");
    expect(stackOf(two.tree).header).toMatchObject({ content: { props: { views: [
      { id: "rv-a", name: "View rv-a", rows: [["t10"]] },
      { id: "rv-b", name: "View rv-b", rows: [["t10", "t11"]] },
    ] } } });
  });

  it("refuses a base without a tab block, and the Rig layout itself as a base", () => {
    expect(deriveRigLayout({ id: "root", type: "row", children: [{ id: "x", type: "block", content: { mod: "files" } }] }, [], { revision: "r" }))
      .toMatchObject({ ok: false, code: "base_has_no_tab_block" });
    const rig = deriveRigLayout(BASE, [], { revision: "r" });
    if (!rig.ok) throw new Error();
    expect(deriveRigLayout(rig.tree, [], { revision: "r2" })).toMatchObject({ ok: false, code: "base_is_rig_layout" });
  });
});

// herdr's `main` from 0.1.19 on: the tab block paints the divider lines, each pane is square on the terminal surface
// under a 32 px header, and Settings > Look > Pane gaps turns panes into rounded cards.
const SHEET: LayoutNode = {
  id: "root", type: "row",
  options: { pane_gaps: { kind: "choice", label: "Pane gaps", default: "off", choices: [{ value: "off", label: "Off" }, { value: "8", label: "8" }],
    set: { "8": { main: { background: "chrome", content: { pane: { gap: 8, border: { width: 1, color: "border" }, corners: { radii: [11, 11, 11, 11], outside: "chrome" } } } } } } } },
  children: [
    { id: "main", type: "block", background: "border", content: { tab: "active", pane: {
      gap: 1, background: "background", border: { width: 1, color: "background" }, focus: { width: 1, color: "accent" },
      header: { content: { mod: "sheet-pane" }, height: 32 } } } },
  ],
};

describe("deriveRigLayout in herdr's sheet look", () => {
  const derive = (choices?: Record<string, unknown>) => {
    const d = deriveRigLayout(SHEET, [view("rv-a", 3)], { revision: "r-1", ...(choices ? { choices } : {}) });
    if (!d.ok) throw new Error(d.error);
    return d.tree;
  };

  it("draws a view like the person's tab: its divider lines, its surface, its header height", () => {
    const grid = stackOf(derive()).children![1]!;
    expect(grid).toMatchObject({ gap: 1, padding: 0, background: "border" });
    const [live, , , pad] = grid.children!.flatMap((row) => row.children!);
    expect(live).toMatchObject({ type: "column", background: "background", children: [{ size: { px: 32 } }, { border: { color: "background" } }] });
    expect(live!.radius).toBeUndefined();
    expect(live!.border).toBeUndefined();
    expect(pad).toMatchObject({ background: "background", content: { mod: "rig-pad" } });
  });

  it("follows Pane gaps: each choice that restyles the tab restyles the view's cells the same way", () => {
    const tree = derive();
    const set = (tree.options as { pane_gaps: { set: Record<string, Record<string, unknown>> } }).pane_gaps.set["8"]!;
    const cell = view("rv-a", 3).cells[0]!.id;
    expect(set["rv-a"]).toEqual({ gap: 8, padding: [8, 0], background: "chrome" });
    // Both grid axes: the rows hold the space between columns.
    expect([set["rv-a-r0"], set["rv-a-r1"]]).toEqual([{ gap: 8 }, { gap: 8 }]);
    expect(set[cell]).toEqual({ radius: 11, background: "background", border: { width: 1, color: "border" } });
    expect(set[`${cell}-x`]).toEqual({ border: { width: 1, color: "background" }, focus: { border: { width: 1, color: "input" } } });
    expect(set["rv-a-pad3"]).toEqual({ radius: 11, background: "background", border: { width: 1, color: "border" } });
    const header = stackOf(tree).children![1]!.children![0]!.children![0]!.children![0]!;
    expect((header.content!.props as { card: unknown }).card).toEqual({ radius: 0, option: "pane_gaps", values: { "8": 11 } });
    expect((SHEET.options as { pane_gaps: { set: Record<string, object> } }).pane_gaps.set["8"]).not.toHaveProperty("rv-a");
  });

  it("gives the strip the card too, so it can sit on the window surface above rounded cards", () => {
    const strip = stackOf(derive()).header as { content: { props: { card: unknown } } };
    expect(strip.content.props.card).toEqual({ radius: 0, option: "pane_gaps", values: { "8": 11 } });
  });

  it("starts the Rig layout at the choice the person made for their own layout", () => {
    const def = (tree: LayoutNode) => (tree.options as { pane_gaps: { default: string } }).pane_gaps.default;
    expect(def(derive({ pane_gaps: "8" }))).toBe("8");
    expect(def(derive({ pane_gaps: "off" }))).toBe("off");
  });

  it("starts at rounded cards, Pane gaps 8, when the person has chosen nothing", () => {
    const def = (tree: LayoutNode) => (tree.options as { pane_gaps: { default: string } }).pane_gaps.default;
    expect(def(derive())).toBe("8");
    expect(def(derive({ pane_gaps: "99" }))).toBe("8");
    expect((SHEET.options as { pane_gaps: { default: string } }).pane_gaps.default).toBe("off");
  });

  it("reads that choice from the app home's settings.json, and none when it can't", async () => {
    const appHome = mkdtempSync(join(tmpdir(), "herdr-app-look-"));
    try {
      const files = new HerdrAppClientFiles(appHome, appHome);
      expect(await files.readLayoutChoices("main")).toEqual({});
      writeFileSync(join(appHome, "settings.json"), JSON.stringify({ layouts: { main: { pane_gaps: "8" } } }));
      expect(await files.readLayoutChoices("main")).toEqual({ pane_gaps: "8" });
      writeFileSync(join(appHome, "settings.json"), "{");
      expect(await files.readLayoutChoices("main")).toEqual({});
    } finally {
      rmSync(appHome, { recursive: true, force: true });
    }
  });
});

describe("deriveRigLayout: the strip in herdr's tab row", () => {
  // herdr's `main` marks its tab row as the window's drag handle.
  const withTabRow = () => {
    const base = structuredClone(BASE);
    Object.assign(base.children![1]!.children![0]!, { window_drag: true });
    return base;
  };
  const nodeOf = (tree: LayoutNode, id: string): LayoutNode | undefined => {
    const find = (n: LayoutNode): LayoutNode | null => n.id === id ? n : (n.children ?? []).map(find).find(Boolean) ?? null;
    return find(tree) ?? undefined;
  };
  const derive = (views = [view("rv-a", 3)], stripInTabRow = true) => {
    const derived = deriveRigLayout(withTabRow(), views, { revision: "r-1", stripInTabRow });
    if (!derived.ok) throw new Error(derived.error);
    return derived.tree;
  };

  it("sets the strip beside the tab row instead of on a row of its own", () => {
    const tree = derive();
    expect(stackOf(tree).header).toBeUndefined();
    const work = nodeOf(tree, "work")!;
    expect(work.children![0]).toMatchObject({ type: "row", size: { px: 36 }, children: [
      { id: "tabbar", size: { weight: 1 }, window_drag: true, content: { mod: "tabs" } },
      { id: "rig-strip", window_drag: true, content: { mod: "rig-strip", props: { stack: "rig-work", main: "tabs", revision: "r-1", place: "row" } } },
    ] });
    expect((nodeOf(tree, "rig-strip")!.size as { px: number }).px).toBeGreaterThan(100);
  });

  it("gives the pills more room for more views, up to a limit that leaves the tabs theirs", () => {
    const width = (n: number) => (nodeOf(derive(Array.from({ length: n }, (_, i) => view(`rv-${i}`, 1))), "rig-strip")!.size as { px: number }).px;
    expect(width(2)).toBeGreaterThan(width(1));
    expect(width(30)).toBe(520);
  });

  it("keeps the strip as the stack's header where there is no tab row to share, or when asked not to", () => {
    const plain = deriveRigLayout(BASE, [view("rv-a", 1)], { revision: "r-1", stripInTabRow: true });
    if (!plain.ok) throw new Error(plain.error);
    expect(stackOf(plain.tree).header).toMatchObject({ content: { mod: "rig-strip" } });
    expect(stackOf(derive(undefined, false)).header).toMatchObject({ content: { mod: "rig-strip" } });
  });

  it("still knows its own file after herdr rewrites it", async () => {
    const appHome = mkdtempSync(join(tmpdir(), "herdr-app-row-"));
    try {
      const files = new HerdrAppClientFiles(appHome, appHome);
      mkdirSync(join(appHome, "layouts"));
      writeFileSync(files.rigPath, JSON.stringify(derive()));
      expect(await files.rigOwnership({ writtenSha: "another", revision: "r-1" })).toEqual({ ours: true });
      expect((await files.rigOwnership({ writtenSha: "another", revision: "r-2" })).ours).toBe(false);
    } finally {
      rmSync(appHome, { recursive: true, force: true });
    }
  });
});
