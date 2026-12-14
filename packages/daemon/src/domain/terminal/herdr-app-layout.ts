// The Rig layout: OpenRig's own herdr-app layout file (`layouts/rig.json`), derived from the person's.
//
// Pure: base layout + views in, layout tree out.
//   - The person's `{tab:"active"}` block becomes child `main` of stack `rig-work`, switched by the `rig-strip` mod.
//     The strip sits at the end of their tab row (the `window_drag` block above the tab block), so it takes no row of
//     its own; a layout with no such row, or a window that draws its own buttons there, gets it as the stack's header.
//     Everything else in their layout is kept as it is; their own file is never written.
//   - Each view is another child of that stack: an equal grid, `cols = ceil(√N)`, padded with `rig-pad` cells, drawn
//     with the tab block's own surface, lines and corners, and following the layout's Settings > Look options.
//     A live cell is a column: a `rig-cell-header` (the `<agent> · <slice>` title), as tall as the person's pane
//     header (else 30 px), over the viewer's terminal block. A cell whose viewer ended is a `rig-ended` mod block, never a reference to a dead terminal (a dead
//     reference makes herdr collapse the layout).
//   - Cell ids are view + seat + op nonce, never positional: herdr keys the person's clicks by id, and a reused id
//     inherits a stale click.
//   - The strip's props carry the write's revision: the strip acknowledges a revision only once its own shown layout
//     carries it (herdr-app-acknowledgement).
import type { ComposedPane } from "./terminal-provider.js";

export type LayoutNode = {
  id?: string;
  type?: string;
  children?: LayoutNode[];
  content?: { tab?: string; terminal?: string; mod?: string; props?: unknown; [k: string]: unknown };
  [k: string]: unknown;
};

export const RIG_LAYOUT = "rig";
export const RIG_STACK = "rig-work";
export const RIG_MAIN = "main";
export const STRIP_HEIGHT = 34;
export const HEADER_HEIGHT = 30;
export const RIG_STRIP = "rig-strip";
export const RIG_TAB_ROW = "rig-tab-row";
/** The most of the tab row the strip takes; its pills scroll past this. */
const STRIP_MAX_WIDTH = 520;

/** The strip's width in the tab row: a fixed block, since herdr-app can't size one to its content. */
function stripWidth(views: readonly RigView[]): number {
  const pills = ["Your tabs", ...views.map((v) => v.name)].map((label) => Math.ceil(label.length * 7.5) + 26);
  return Math.min(STRIP_MAX_WIDTH, pills.reduce((sum, width) => sum + width + 4, 12));
}

export interface RigCell {
  /** Unique, stable for this viewer instance: `<view>-<seat>-<nonce>`. */
  id: string;
  seat: string;
  title: string;
  detail?: string;
  /** The viewer terminal's core address; null for an ended cell. */
  terminal: string | null;
}

export interface RigView {
  id: string;
  name: string;
  cells: RigCell[];
  /** Fixed columns from the composed view; otherwise the auto-grid. */
  columns?: number;
}

/** The auto-grid: `cols = ceil(√N)`, enough rows for N. */
export function gridShape(n: number, columns?: number): { cols: number; rows: number } {
  const cols = Math.max(1, columns && columns > 0 ? Math.min(columns, Math.max(n, 1)) : Math.ceil(Math.sqrt(Math.max(n, 1))));
  return { cols, rows: Math.max(1, Math.ceil(n / cols)) };
}

/** A name herdr accepts as part of an id, from a seat name such as `dev.build@rig`. */
export function idPart(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "x";
}

export function cellId(viewId: string, seat: string, nonce: string): string {
  return `${viewId}-${idPart(seat)}-${nonce}`;
}

/** The title row of a cell, from the composed pane (`<agent> · <slice>`). */
export function cellFor(viewId: string, pane: Pick<ComposedPane, "seat" | "label" | "runtime">, nonce: string, terminal: string | null): RigCell {
  return { id: cellId(viewId, pane.seat, nonce), seat: pane.seat, title: pane.label, ...(pane.runtime ? { detail: pane.runtime } : {}), terminal };
}

function findParent(node: LayoutNode, pred: (n: LayoutNode) => boolean): { parent: LayoutNode; index: number } | null {
  const children = node.children ?? [];
  for (let i = 0; i < children.length; i++) {
    if (pred(children[i]!)) return { parent: node, index: i };
    const hit = findParent(children[i]!, pred);
    if (hit) return hit;
  }
  return null;
}

const isTabBlock = (n: LayoutNode) => n.type === "block" && n.content?.tab === "active";

/** Every terminal a layout tree shows in a block. */
export function referencedTerminals(node: unknown): string[] {
  const out: string[] = [];
  const walk = (n: unknown) => {
    if (!n || typeof n !== "object") return;
    const terminal = (n as LayoutNode).content?.terminal;
    if (typeof terminal === "string") out.push(terminal);
    for (const child of (n as LayoutNode).children ?? []) walk(child);
    const header = (n as { header?: unknown }).header;
    if (header) walk(header);
  };
  walk(node);
  return out;
}

export type DeriveResult = { ok: true; tree: LayoutNode } | { ok: false; code: "base_has_no_tab_block" | "base_is_rig_layout"; error: string };

type Look = Record<string, unknown>;

/** How the person's tab looks, for a view's cells to look the same: the tab block's surface (the colour between
 *  panes), and its pane style. */
interface TabLook {
  surface?: unknown;
  pane: Look;
}

/** What a mod needs to round itself with its cell, following a Settings > Look choice without a layout write. */
interface Card {
  radius: number;
  option?: string;
  values?: Record<string, number>;
}

const gapOf = (look: TabLook) => (typeof look.pane.gap === "number" ? look.pane.gap : 6);

/** The pane's corner radius: `corners` (herdr 0.1.19 cards), else the older `radius`. herdr-app cuts `corners` only
 *  where no descendant has a visible line, and a cell's focus line is on its terminal, so a cell uses `radius`. */
function radiusOf(pane: Look): number {
  const corners = pane.corners as { radii?: unknown[] } | null | undefined;
  if (typeof corners?.radii?.[0] === "number") return corners.radii[0];
  return typeof pane.radius === "number" ? pane.radius : 0;
}

/** Herdr's stock layouts ring the focused pane in `accent`. In a view of many cells that shouts, so it becomes the
 *  theme's stronger border, at the same width. Any other colour is the person's own choice and is kept. */
function quieten(line: unknown): unknown {
  return (line as Look).color === "accent" ? { ...(line as Look), color: "input" } : line;
}

/** A layout node's own `focus` is a look (`{ border, background }`), not a line, so the line is never copied as is.
 *  The border, and the focused border, go on the terminal block: herdr-app draws a node's focus look only on the
 *  focused terminal block itself (a chrome terminal's ancestors aren't on its focus path). The unfocused border keeps
 *  the same width, so focusing a cell never resizes its terminal. A rounded cell is framed as a whole (header and
 *  terminal), and its terminal's resting line takes the cell's own colour. */
function cellLook(look: TabLook) {
  const { pane } = look;
  const radius = radiusOf(pane);
  const line = pane.border as { width?: number } | null | undefined;
  const framed = radius > 0 && Boolean(line) && typeof pane.background === "string";
  return {
    radius,
    framed,
    node: { ...(radius ? { radius } : {}), ...(pane.background ? { background: pane.background } : {}), ...(line ? { border: line } : {}) } as Look,
    terminal: {
      ...(line ? { border: framed ? { width: line.width ?? 1, color: pane.background } : line } : {}),
      ...(pane.focus ? { focus: { border: quieten(pane.focus) } } : {}),
    } as Look,
  };
}

/** The grid's own spacing: the person's divider surface shows between cells. Hairline dividers stay between cells
 *  only, so no line runs under the strip; wider gaps also part the cards from a strip above them. */
function gridLook(look: TabLook, underStrip: boolean): Look {
  const gap = gapOf(look);
  return look.surface === undefined ? { gap, padding: gap } : { gap, padding: gap > 1 && underStrip ? [gap, 0] : 0, background: look.surface };
}

function cellNode(cell: RigCell | null, padId: string, look: TabLook, card: Card): LayoutNode {
  const { node, terminal, framed } = cellLook(look);
  if (!cell) return { id: padId, type: "block", size: { weight: 1 }, content: { mod: "rig-pad", props: { card } }, ...node };
  if (cell.terminal === null) {
    return { id: cell.id, type: "block", size: { weight: 1 }, content: { mod: "rig-ended", props: { title: cell.title, card } }, ...node };
  }
  const { border, ...column } = node;
  const header = (look.pane.header as { height?: unknown } | undefined)?.height;
  return {
    id: cell.id, type: "column", size: { weight: 1 }, ...column, ...(framed ? { border } : {}),
    children: [
      { id: `${cell.id}-h`, type: "block", size: { px: typeof header === "number" ? header : HEADER_HEIGHT },
        content: { mod: "rig-cell-header", props: { title: cell.title, detail: cell.detail ?? "", seat: cell.seat, terminal: cell.terminal, card } } },
      { id: `${cell.id}-x`, type: "block", content: { terminal: cell.terminal }, ...terminal },
    ],
  };
}

/** One view as an equal grid. */
function viewGrid(view: RigView, look: TabLook, card: Card, underStrip: boolean): LayoutNode {
  const { cols, rows } = gridShape(view.cells.length, view.columns);
  const cells: (RigCell | null)[] = [...view.cells, ...Array<null>(rows * cols - view.cells.length).fill(null)];
  return {
    id: view.id, type: "column", ...gridLook(look, underStrip),
    children: Array.from({ length: rows }, (_, r) => ({
      id: `${view.id}-r${r}`, type: "row", gap: gapOf(look), size: { weight: 1 },
      children: Array.from({ length: cols }, (_, c) => cellNode(cells[r * cols + c] ?? null, `${view.id}-pad${r * cols + c}`, look, card)),
    })),
  };
}

interface LayoutOption {
  kind?: string;
  default?: unknown;
  choices?: Array<{ value?: unknown }>;
  set?: Record<string, Record<string, { background?: unknown; content?: { pane?: Look } } & Look>>;
}

/** Where Pane gaps starts when the person chose nothing: rounded cards, which part a view's many seats. */
const DEFAULT_PANE_GAPS = "8";

/**
 * Carry the person's Settings > Look onto the views. herdr-app keeps each layout's choices apart, so the Rig layout's
 * options start at what the person chose for their own layout (Pane gaps at 8 when they chose nothing); a choice they
 * make on the Rig layout wins as usual.
 * An option that restyles their tab block restyles the view's grid and cells the same way (herdr-app applies `set`
 * by node id, so the ids written here are added to each such value).
 */
function followOptions(tree: LayoutNode, mainId: string, views: readonly RigView[], look: TabLook, choices: Record<string, unknown>, underStrip: boolean): Card {
  const card: Card = { radius: radiusOf(look.pane) };
  const options = (tree.options ?? {}) as Record<string, LayoutOption>;
  for (const [key, option] of Object.entries(options)) {
    const chosen = choices[key];
    const offers = (value: unknown) => option.choices?.some((c) => c.value === value);
    if (option.kind === "switch" ? typeof chosen === "boolean" : offers(chosen)) option.default = chosen;
    else if (key === "pane_gaps" && offers(DEFAULT_PANE_GAPS)) option.default = DEFAULT_PANE_GAPS;
    for (const [value, patches] of Object.entries(option.set ?? {})) {
      const patch = patches[mainId];
      if (!patch) continue;
      const picked: TabLook = { surface: patch.background ?? look.surface, pane: { ...look.pane, ...patch.content?.pane } };
      const { radius, framed, node, terminal } = cellLook(picked);
      if (patch.content?.pane && radius !== card.radius) {
        card.option = key;
        card.values = { ...card.values, [value]: radius };
      }
      const { border, ...column } = node;
      const whole = { ...column, ...(node.radius === undefined ? { radius: null } : {}) };
      for (const view of views) {
        patches[view.id] = gridLook(picked, underStrip);
        const { cols, rows } = gridShape(view.cells.length, view.columns);
        for (let r = 0; r < rows; r++) patches[`${view.id}-r${r}`] = { gap: gapOf(picked) };
        for (let i = 0; i < rows * cols; i++) {
          const cell = view.cells[i];
          if (!cell) patches[`${view.id}-pad${i}`] = { ...whole, ...(border ? { border } : {}) };
          else if (cell.terminal === null) patches[cell.id] = { ...whole, ...(border ? { border } : {}) };
          else {
            patches[cell.id] = { ...whole, border: framed ? border : null };
            patches[`${cell.id}-x`] = terminal;
          }
        }
      }
    }
  }
  return card;
}

/** The live terminals of a view by grid position (null for pad and ended cells): the strip moves between them. */
export function viewRows(view: RigView): (string | null)[][] {
  const { cols, rows } = gridShape(view.cells.length, view.columns);
  return Array.from({ length: rows }, (_, r) => Array.from({ length: cols }, (_, c) => view.cells[r * cols + c]?.terminal ?? null));
}

export interface StripProps {
  stack: string;
  main: string;
  revision: string;
  views: Array<{ id: string; name: string; rows: (string | null)[][] }>;
  card?: Card;
  /** "row" at the end of the person's tab row; absent as the stack's header. */
  place?: "row";
}

/** The person's tab row: the nearest `window_drag` block above the tab block, in one of the columns holding it. */
function findTabRow(tree: LayoutNode, mainId: string): { parent: LayoutNode; index: number } | null {
  const path: Array<{ parent: LayoutNode; index: number }> = [];
  const walk = (node: LayoutNode): boolean => (node.children ?? []).some((child, index) => {
    path.push({ parent: node, index });
    if (child.id === mainId || walk(child)) return true;
    path.pop();
    return false;
  });
  if (!walk(tree)) return null;
  for (let i = path.length - 1; i >= 0; i--) {
    const { parent, index } = path[i]!;
    if (parent.type !== "column") continue;
    for (let above = index - 1; above >= 0; above--) {
      const node = parent.children![above]!;
      if (node.type === "block" && node.window_drag === true) return { parent, index: above };
    }
  }
  return null;
}

/** Puts the strip at the end of the tab row; the row keeps its size, and the tab row mod the rest of its width. */
function joinTabRow(row: { parent: LayoutNode; index: number }, strip: StripProps, width: number): void {
  const tabs = { ...row.parent.children![row.index]! };
  const wrapper: LayoutNode = { id: RIG_TAB_ROW, type: "row", gap: 0, resizable: false };
  for (const key of ["size", "min", "max"] as const) {
    if (key in tabs) { wrapper[key] = tabs[key]; delete tabs[key]; }
  }
  tabs.size = { weight: 1 };
  wrapper.children = [tabs, { id: RIG_STRIP, type: "block", size: { px: width }, window_drag: true, content: { mod: "rig-strip", props: { ...strip, place: "row" } } }];
  row.parent.children![row.index] = wrapper;
}

/**
 * Derive the Rig layout. `base` is the person's layout tree as read from its file; it is not modified.
 * The stack's file `active` is always the person's tabs: herdr lets a file edit beat a click on the same field, so a
 * changing `active` would pull the person out of the view they chose. An explicit open shows its view with
 * `layout.select`, which is the person's click state, and every later rewrite leaves it alone.
 */
export function deriveRigLayout(base: LayoutNode, views: readonly RigView[], opts: { revision: string; choices?: Record<string, unknown>; stripInTabRow?: boolean }): DeriveResult {
  const tree = structuredClone(base) as LayoutNode;
  if (findParent(tree, n => n.id === RIG_STACK)) return { ok: false, code: "base_is_rig_layout", error: "The base layout already holds OpenRig's Rig stack; derive from the person's own layout." };
  const hit = isTabBlock(tree) ? null : findParent(tree, isTabBlock);
  if (!hit) return { ok: false, code: "base_has_no_tab_block", error: "The base layout has no {\"tab\":\"active\"} block for OpenRig's views to sit beside." };
  const tabBlock = hit.parent.children![hit.index]!;
  const look: TabLook = { surface: tabBlock.background, pane: (tabBlock.content?.pane ?? {}) as Look };
  // The person's tab block keeps its own id (their clicks on it stay theirs); `main` only when it has none.
  const mainId = typeof tabBlock.id === "string" && tabBlock.id ? tabBlock.id : RIG_MAIN;
  const main: LayoutNode = { ...tabBlock, id: mainId };
  const strip: StripProps = {
    stack: RIG_STACK, main: mainId, revision: opts.revision,
    views: views.map(v => ({ id: v.id, name: v.name, rows: viewRows(v) })),
  };
  const tabRow = opts.stripInTabRow ? findTabRow(tree, mainId) : null;
  const card = followOptions(tree, mainId, views, look, opts.choices ?? {}, !tabRow);
  strip.card = card;
  const stack: LayoutNode = {
    id: RIG_STACK, type: "stack", active: mainId,
    ...(tabRow ? {} : { header: { content: { mod: "rig-strip", props: strip }, height: STRIP_HEIGHT } }),
    children: [main, ...views.map(v => viewGrid(v, look, card, !tabRow))],
  };
  for (const key of ["size", "min", "max"] as const) {
    if (key in main) { stack[key] = main[key]; delete main[key]; }
  }
  hit.parent.children![hit.index] = stack;
  if (tabRow) joinTabRow(tabRow, strip, stripWidth(views));
  delete tree.preview;
  delete tree.cloned_from;
  return { ok: true, tree };
}

/** Whether the Rig layout can be derived from this one; only such a layout is adopted as the base. */
export function canBuildOn(tree: LayoutNode | null): boolean {
  return tree !== null && deriveRigLayout(tree, [], { revision: "" }).ok;
}
