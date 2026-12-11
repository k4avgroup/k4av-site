import {
  declutter,
  labelsClash,
  labelsInTheWay,
  sheet,
  textBox,
  unique,
  wrapPhrases,
  type Prim,
  type Drawing,
  type DrawingId,
  type Sheet,
  type Style,
} from '../planner/drawings.ts';
import {
  drapeHeight,
  drapeWidth,
  drapeZ,
  formatLength,
  rearOpening,
  rules,
  stageHeightLabel,
  type Analysis,
  type EventPlan,
  type Speaker,
} from './model.ts';
import { hallLine } from './summary.ts';

// Drawings of the planned event, as shapes in pixels, made with the same tools as the room drawings: a floor plan, a
// lighting and rigging plan, the stage seen from the audience and a section seen from the side. The stage is at the top
// of a plan; `turned` lays the hall on its side with the stage on the left, which suits a landscape page.

export type EventDrawingOptions = {
  scale?: number; // pixels per metre; by default each drawing is sized to fill the screen
  bare?: boolean; // only the drawing's name and key: no hall line or disclaimer, for a sheet with its own title block
  turned?: boolean; // plans only: the stage on the left
};

const TOP = 28; // above the overall dimensions
const GAP = 24; // between two lines of dimensions outside the plan
const BOTTOM = 84; // for the name and the key under the drawing

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const fit = (across: number, down: number, turned: boolean) =>
  turned ? clamp(Math.min(700 / down, 440 / across), 9, 48) : clamp(Math.min(380 / across, 560 / down), 9, 48);

export const eventDrawingTitles = {
  floor: 'Floor plan',
  ceiling: 'Lighting and rigging',
  front: 'Stage from the audience',
  side: 'Section',
  schedule: 'Equipment list',
} satisfies Partial<Record<DrawingId, string>>;

// ---------------------------------------------------------------- the writing under a drawing

function caption(
  g: Sheet,
  x: number,
  y: number,
  title: string,
  plan: EventPlan,
  legend: string[],
  width: number,
  bare: boolean,
) {
  const max = Math.max(160, width - x - 6);
  g.text(x, y, title, 'title', 'start');
  let at = y + (bare ? 14 : 15);
  if (!bare)
    for (const line of wrapPhrases(hallLine(plan).replace(/\.$/, '').split(', '), max, 11, ', ')) {
      g.text(x, at, line, 'label', 'start');
      at += 13;
    }
  const lines = wrapPhrases(legend.filter(Boolean), max, 9.5, ' · ');
  if (!bare) lines.push('Indicative sketch. Check dimensions on site.');
  for (const line of lines) {
    g.text(x, at, line, 'small', 'start');
    at += 12;
  }
  return at - 12 + 8;
}

// A drawing is at least as wide as its caption, so the name and the key never run off a narrow one.
const widthFor = (natural: number) => Math.max(natural, 300);

// ---------------------------------------------------------------- plan views

type Plan2D = ReturnType<typeof planView>;

// The shapes of a plan, placed in hall coordinates (x across the hall, z from the stage end), whichever way it is laid.
type Label = Extract<Prim, { k: 'text' }>;
// two tags side by side keep this far apart, or on paper they read as one word
const TAG_GAP = 4;

function planView(plan: EventPlan, opts: EventDrawingOptions, chain: number, across: number) {
  const { width: W, length: L } = plan;
  const turned = opts.turned === true;
  const s = opts.scale ?? fit(W, L, turned);
  // room for the dimensions: the overall ones on two sides, a chain on the third
  const spanW = (turned ? L : W) * s;
  const spanH = (turned ? W : L) * s;
  const left = turned ? 40 + across * GAP : 48;
  const right = turned ? 18 : 30 + chain * GAP;
  const topSpace = turned ? 52 : TOP + 6 + across * GAP;
  const below = turned ? 12 + chain * GAP : 12;
  const ox = left;
  const oy = topSpace;
  const P = (x: number, z: number): [number, number] =>
    turned ? [ox + (z + L / 2) * s, oy + (W / 2 - x) * s] : [ox + (x + W / 2) * s, oy + (z + L / 2) * s];
  const g = sheet();
  // a rectangle given by its middle in the hall, its size across the hall and its size along it
  const box = (x: number, z: number, w: number, d: number, style: Style, r?: number, min = 0) => {
    const [px, py] = P(x, z);
    const pw = Math.max(min, (turned ? d : w) * s);
    const ph = Math.max(min, (turned ? w : d) * s);
    g.rect(px - pw / 2, py - ph / 2, pw, ph, style, r);
    return { x: px, y: py, w: pw, h: ph };
  };
  const circle = (x: number, z: number, r: number, style: Style, min = 0) => {
    const [px, py] = P(x, z);
    g.circle(px, py, Math.max(min, r * s), style);
  };
  const line = (x1: number, z1: number, x2: number, z2: number, style: Style) => {
    const a = P(x1, z1);
    const b = P(x2, z2);
    g.line(a[0], a[1], b[0], b[1], style);
  };
  const poly = (pts: [number, number][], style: Style) =>
    g.poly(
      pts.map(([x, z]) => P(x, z)),
      style,
    );
  // a tag beside a point: below it on the page by default
  const tag = (x: number, z: number, t: string, dy = 0, dx = 0) => {
    const [px, py] = P(x, z);
    g.text(px + dx, py + dy, t, 'small');
  };
  // a tag beside a point, on the side away from the middle of the hall
  const tagOut = (x: number, z: number, t: string, by: number) => {
    const [px, py] = P(x, z);
    const [qx, qy] = P(x + Math.sign(x || 1), z);
    g.text(px + Math.sign(qx - px) * by, py + Math.sign(qy - py) * by + 3.5, t, 'small');
  };
  // a dimension across the hall (a width), measured at z and drawn `n` lines beyond the stage-end wall
  const dimAcross = (x0: number, x1: number, z: number, n: number, words: string | string[]) => {
    const a = P(x0, z);
    const b = P(x1, z);
    // turned: the stage-end wall is on the left; otherwise on top
    if (turned) {
      const line = ox - 16 - n * GAP;
      g.dim(b[0], b[1], a[0], a[1], a[0] - line, words);
    } else {
      const line = oy - 16 - n * GAP;
      g.dim(a[0], a[1], b[0], b[1], -(a[1] - line), words);
    }
  };
  // a dimension along the hall, measured at x and drawn `n` lines beyond the chain wall (+x on top, -x when turned)
  const dimAlong = (z0: number, z1: number, x: number, n: number, words: string | string[]) => {
    const a = P(x, z0);
    const b = P(x, z1);
    if (turned) {
      const line = oy + spanH + 16 + n * GAP;
      g.dim(a[0], a[1], b[0], b[1], line - a[1], words);
    } else {
      const line = ox + spanW + 16 + n * GAP;
      g.dim(a[0], a[1], b[0], b[1], -(line - a[0]), words);
    }
  };
  // the overall size of the hall
  const hallDims = (u: EventPlan['unit']) => {
    if (turned) {
      dimAcross(-W / 2, W / 2, -L / 2, across - 1, formatLength(W, u));
      g.dim(ox, oy, ox + spanW, oy, -24, formatLength(L, u));
    } else {
      dimAcross(-W / 2, W / 2, -L / 2, across - 1, formatLength(W, u));
      g.dim(ox, oy, ox, oy + spanH, 28, formatLength(L, u));
    }
  };
  // a tag beside a point, toward the audience (1) or toward the stage (-1)
  const tagAlong = (x: number, z: number, t: string, by: number, dir: 1 | -1) => {
    const [px, py] = P(x, z);
    const [qx, qy] = P(x, z + dir);
    g.text(px + Math.sign(qx - px) * by, py + Math.sign(qy - py) * by + 3.5, t, 'small');
  };
  return {
    g,
    s,
    ox,
    oy,
    turned,
    P,
    box,
    circle,
    line,
    poly,
    tag,
    tagOut,
    tagAlong,
    dimAcross,
    dimAlong,
    hallDims,
    width: ox + spanW + right,
    height: oy + spanH + below,
    spanW,
    spanH,
  };
}

// The stage, or the area kept clear where it would stand, and the drape behind it.
function stageOnPlan(v: Plan2D, plan: EventPlan, a: Analysis, style: 'stage' | 'ref') {
  const { stage } = a;
  const mid = (stage.backZ + stage.frontZ) / 2;
  v.box(0, mid, stage.width, stage.depth, stage.on ? style : 'ref');
  if (plan.drape) {
    const w = drapeWidth(plan);
    const z = drapeZ(plan, stage.backZ);
    const open = rearOpening(plan, a);
    // behind a rear-projection screen the drape stands open, or the projector could not see its screen
    if (open) {
      v.line(-w / 2, z, -open.width / 2 - 0.1, z, 'drape');
      v.line(open.width / 2 + 0.1, z, w / 2, z, 'drape');
    } else v.line(-w / 2, z, w / 2, z, 'drape');
  }
}

// A screen as a thin bar, turned the way it is turned in the hall.
function screenOnPlan(v: Plan2D, s: Analysis['screens'][number], style: Style = 'display') {
  const cos = Math.cos(s.rot);
  const sin = Math.sin(s.rot);
  // never thinner than 4 pixels, or it would vanish at the scale of a big hall
  const t = Math.max(0.12, 4 / v.s) / 2;
  const w = s.width / 2;
  const corner = (u: number, n: number): [number, number] => [s.x + u * cos + n * sin, s.z - u * sin + n * cos];
  v.poly([corner(-w, -t), corner(w, -t), corner(w, t), corner(-w, t)], style);
}

const speakerTag = { stand: 'SP', delay: 'DL', array: 'LA' } as const;

// A projector's name goes below it on the page; on the truss at the back, clear of the wall right behind it.
function projectorTag(v: ReturnType<typeof planView>, p: Analysis['projectors'][number]) {
  const by = Math.max(5, 0.25 * v.s);
  const [x, , z] = p.pos;
  if (p.spot !== 'back') v.tag(x, z, 'PR', by + 10);
  else if (v.turned) v.tagOut(x, z, 'PR', by + 4);
  else v.tag(x, z, 'PR', -by - 3);
}

// The desk's name: written on it where it fits, otherwise above it, however the desk lies on the page.
function deskName(v: ReturnType<typeof planView>, desk: NonNullable<Analysis['desk']>) {
  const [across, down] = v.turned ? [desk.depth, desk.width] : [desk.width, desk.depth];
  const box = textBox({ k: 'text', x: 0, y: 0, t: 'TECH DESK', s: 'small' });
  const fits = box.x1 - box.x0 + 4 < across * v.s && box.y1 - box.y0 + 1 < down * v.s;
  v.tag(desk.x, desk.z, 'TECH DESK', fits ? -(box.y0 + box.y1) / 2 : -Math.max(5, (down / 2) * v.s) - 5);
}
const projectorKey = {
  cart: 'PR projector on a low cart',
  floor: 'PR projector on the floor',
  rear: 'PR projector behind the screen',
  ceiling: 'PR projector under the ceiling',
  truss: 'PR projector on the front truss',
  back: 'PR projector on the rear truss',
} as const;
// the key to the projectors drawn: one line for each way they are set up
const projectorLegend = (list: Analysis['projectors']) => [...new Set(list.map((p) => projectorKey[p.spot]))];

// The number of each column of people along the audience, front to back.
const rowsOf = (chairs: { z: number }[]) =>
  unique(
    chairs.map((c) => c.z),
    0.25,
  );

export function floorPlan(plan: EventPlan, a: Analysis, opts: EventDrawingOptions = {}): Drawing {
  const { unit } = plan;
  const { stage, seating, desk } = a;
  const v = planView(plan, opts, 1, 2);
  const { g, s } = v;
  g.rect(v.ox, v.oy, v.spanW, v.spanH, 'wall');

  // the audience first, so everything else lies over it
  for (const t of seating.tables) {
    if (t.kind === 'class') v.box(t.x, t.z, t.w, t.d, 'furniture');
    else v.circle(t.x, t.z, t.w / 2, 'furniture', 2);
  }
  for (const c of seating.chairs) v.box(c.x, c.z, rules.seat.size, rules.seat.size, 'chair', 2);

  stageOnPlan(v, plan, a, 'stage');
  for (const screen of a.screens) screenOnPlan(v, screen);

  // what stands on the stage
  if (a.panel) {
    if (a.panel.table) v.box(a.panel.table.x, a.panel.table.z, a.panel.table.w, a.panel.table.d, 'furniture');
    for (const seat of a.panel.seats) v.box(seat.x, seat.z, 0.46, 0.46, 'chair', 2, 5);
  }
  if (a.lectern) {
    v.box(a.lectern.x, a.lectern.z, rules.lectern.width, rules.lectern.depth, 'furniture', 1, 10);
    v.tag(a.lectern.x, a.lectern.z, 'L', 3.5);
  }
  for (const p of a.monitors) v.box(p[0], p[2], 0.6, 0.35, 'speaker', 1, 5);
  for (const p of a.subs) v.box(p[0], p[2], rules.sub.w, rules.sub.d, 'speaker', 1, 6);
  for (const sp of a.speakers) {
    const array = sp.kind === 'array';
    v.box(sp.pos[0], sp.pos[2], array ? rules.array.width : 0.5, array ? rules.array.depth : 0.45, 'speaker', 2, 9);
    // on a plan lying on its side, the speakers by the stage are named on their outer side, away from the subwoofers
    if (v.turned && sp.kind !== 'delay') v.tagOut(sp.pos[0], sp.pos[2], speakerTag[sp.kind], Math.max(5, 0.3 * s) + 6);
    else v.tag(sp.pos[0], sp.pos[2], speakerTag[sp.kind], -Math.max(5, 0.3 * s) - 4);
  }
  if (a.subs.length) {
    const first = a.subs[0];
    const by = Math.max(4, 0.4 * s);
    // toward the audience: below it on the page, or beside it on a plan lying on its side
    v.tag(first[0], first[2], 'SB', v.turned ? 3.5 : by + 10, v.turned ? by + 8 : 0);
  }
  if (a.monitors.length) v.tag(a.monitors[0][0], a.monitors[0][2], 'SM', -Math.max(3, 0.2 * s) - 4);

  // projectors and the light they throw
  for (const p of a.projectors) {
    const screen = a.screens.find((x) => x.id === p.screen);
    if (!screen) continue;
    const cos = Math.cos(screen.rot);
    const sin = Math.sin(screen.rot);
    const edge = (u: number): [number, number] => [screen.x + u * cos, screen.z - u * sin];
    v.poly([[p.pos[0], p.pos[2]], edge(-screen.width / 2), edge(screen.width / 2)], 'fov');
    if (p.spot === 'cart') v.box(p.pos[0], p.pos[2], rules.cart.width, rules.cart.depth, 'furniture', 1, 11);
    v.box(p.pos[0], p.pos[2], 0.45, 0.4, 'camera', 2, 9);
    projectorTag(v, p);
  }
  a.cameras.forEach((c, i) => {
    v.box(c.pos[0], c.pos[2], 0.35, 0.35, 'camera', 2, 9);
    v.tag(c.pos[0], c.pos[2], `C${i + 1}`, -Math.max(5, 0.2 * s) - 4);
  });

  // what holds the lights, as it stands on the floor
  for (const t of a.trusses) for (const x of t.towers) v.box(x, t.z, 0.45, 0.45, 'tower', 1, 8);
  if (a.trusses.some((t) => t.towers.length)) {
    const t = a.trusses.find((x) => x.towers.length) as Analysis['trusses'][number];
    v.tagOut(t.towers[0], t.z, 'T', Math.max(4, 0.25 * s) + 7);
  }

  if (desk) {
    // operators sit behind the desk, facing the stage
    const n = desk.operators;
    for (let i = 0; i < n; i++) {
      const x = desk.x + ((i + 0.5) / n - 0.5) * desk.width;
      v.circle(x, desk.z + 0.75, 0.22, 'person', 3);
    }
    v.box(desk.x, desk.z, desk.width, desk.depth, 'device', 2, 10);
    deskName(v, desk);
  }

  v.hallDims(unit);
  // the stage's width, outside the wall with the hall's; its depth, the way to the first seats and the audience in a
  // chain along the side
  const side = v.turned ? -1 : 1;
  // measured from the outside of the stage or of the audience, whichever is wider, so the lines stay off the chairs
  const edgeX = side * Math.max(stage.width / 2, ...seating.chairs.map((c) => side * c.x + rules.seat.size / 2));
  v.dimAcross(-stage.width / 2, stage.width / 2, stage.backZ, 0, formatLength(stage.width, unit));
  v.dimAlong(stage.backZ, stage.frontZ, edgeX, 0, formatLength(stage.depth, unit));
  const rows = rowsOf(seating.chairs);
  const firstZ = seating.first !== null ? stage.frontZ + seating.first : null;
  if (firstZ !== null) {
    v.dimAlong(stage.frontZ, firstZ, edgeX, 0, formatLength(seating.first as number, unit));
    const lastZ = Math.max(
      ...seating.chairs.map((c) => c.z + rules.seat.size / 2),
      ...seating.tables.map((t) => t.z + t.d / 2),
    );
    if (lastZ - firstZ > 1) v.dimAlong(firstZ, lastZ, edgeX, 0, formatLength(lastZ - firstZ, unit));
  }

  const kinds = new Set(a.speakers.map((p) => p.kind));
  const legend = [
    kinds.has('stand') ? 'SP speaker on a stand' : '',
    kinds.has('array') ? 'LA line array' : '',
    kinds.has('delay') ? 'DL delay speaker' : '',
    a.subs.length ? 'SB subwoofers' : '',
    a.monitors.length ? 'SM stage monitors' : '',
    ...projectorLegend(a.projectors),
    a.cameras.length ? 'C camera' : '',
    a.trusses.some((t) => t.towers.length) ? 'T truss tower' : '',
    a.lectern ? 'L lectern' : '',
    seating.chairs.length ? `${seating.chairs.length} chairs` : '',
    seating.tables.length && seating.tables[0].kind === 'round' ? `${seating.tables.length} round tables` : '',
    rows.length && plan.seating === 'rows' ? `${rows.length} rows` : '',
    plan.seating === 'standing' ? `standing, ${seating.seated} guests` : '',
    stage.on ? `stage ${stageHeightLabel(stage.height, unit)} high` : 'dashed: performance area',
    plan.drape ? 'heavy dashes: drape' : '',
  ];
  const width = widthFor(v.width);
  const end = caption(g, v.ox, v.height + 28, eventDrawingTitles.floor, plan, legend, width, !!opts.bare);
  const height = Math.max(v.height + BOTTOM - (opts.bare ? 24 : 0), end);
  declutter(g, { w: width, h: height }, TAG_GAP);
  return {
    id: 'floor',
    title: eventDrawingTitles.floor,
    width,
    height,
    scale: s,
    prims: g.prims,
  };
}

export function riggingPlan(plan: EventPlan, a: Analysis, opts: EventDrawingOptions = {}): Drawing {
  const { width: W, length: L, unit } = plan;
  const { stage, seating, desk } = a;
  const v = planView(plan, opts, 2, 2);
  const { g, s } = v;
  g.rect(v.ox, v.oy, v.spanW, v.spanH, 'wall');

  // the stage and where the audience is, dashed, to place the lights against
  stageOnPlan(v, plan, a, 'ref');
  const spots = [...seating.chairs, ...seating.tables];
  const area = spots.length
    ? {
        x0: Math.min(...spots.map((p) => p.x)) - 0.4,
        x1: Math.max(...spots.map((p) => p.x)) + 0.4,
        z0: Math.min(...spots.map((p) => p.z)) - 0.4,
        z1: Math.max(...spots.map((p) => p.z)) + 0.4,
      }
    : null;
  if (area) v.box((area.x0 + area.x1) / 2, (area.z0 + area.z1) / 2, area.x1 - area.x0, area.z1 - area.z0, 'ref');
  for (const screen of a.screens) screenOnPlan(v, screen);

  // light beams first, short, so the lights lie over them
  for (const f of a.fixtures) {
    if (f.role === 'uplight') continue;
    const dx = f.target[0] - f.pos[0];
    const dz = f.target[2] - f.pos[2];
    const len = Math.hypot(dx, dz) || 1;
    const reach = Math.min(len, Math.max(0.9, 12 / s));
    v.line(f.pos[0], f.pos[2], f.pos[0] + (dx / len) * reach, f.pos[2] + (dz / len) * reach, 'light');
  }

  const bar = Math.max(rules.truss, 7 / s);
  for (const t of a.trusses) {
    v.box((t.x0 + t.x1) / 2, t.z, t.x1 - t.x0, bar, 'truss');
    for (const x of t.towers) v.box(x, t.z, 0.45, 0.45, 'tower', 1, 9);
    if (t.flown) for (const x of [t.x0 + 0.2, t.x1 - 0.2]) v.circle(x, t.z, 0.16, 'tower', 4);
  }

  const r = Math.max(0.17, 4.2 / s);
  for (const f of a.fixtures) {
    const [x, , z] = f.pos;
    // an arm to the nearest side or back wall
    if (f.on === 'wall') {
      const toSide = W / 2 - Math.abs(x) < L / 2 - z;
      v.line(x, z, toSide ? (Math.sign(x) * W) / 2 : x, toSide ? z : L / 2, 'truss');
    }
    if (f.role === 'mover') {
      v.box(x, z, r * 2, r * 2, 'light', 1);
      v.circle(x, z, r * 0.45, 'light');
    } else if (f.role === 'uplight') v.box(x, z, r * 1.5, r * 1.5, 'light');
    else if (f.role === 'far') {
      v.circle(x, z, r, 'light');
      v.circle(x, z, r * 0.45, 'light');
    } else v.circle(x, z, r, 'light');
    if (f.on === 'ceiling') v.circle(x, z, r * 0.35, 'tower', 2);
  }
  const hung = a.projectors.filter((p) => p.spot === 'ceiling' || p.spot === 'truss' || p.spot === 'back');
  for (const p of hung) {
    v.box(p.pos[0], p.pos[2], 0.45, 0.4, 'camera', 2, 9);
    projectorTag(v, p);
  }
  for (const sp of a.speakers.filter((p): p is Extract<Speaker, { kind: 'array' }> => p.kind === 'array')) {
    v.box(sp.pos[0], sp.pos[2], rules.array.width, rules.array.depth, 'speaker', 2, 9);
    v.tag(sp.pos[0], sp.pos[2], 'LA', -Math.max(5, 0.3 * s) - 4);
  }
  if (desk) {
    v.box(desk.x, desk.z, desk.width, desk.depth, 'device', 2, 10);
    deskName(v, desk);
  }

  v.hallDims(unit);
  // the trusses, measured from the stage-end wall
  const side = v.turned ? -1 : 1;
  const along = [...a.trusses].sort((p, q) => p.z - q.z);
  let from = -L / 2;
  for (const t of along) {
    v.dimAlong(from, t.z, side * (W / 2), 0, formatLength(t.z - from, unit));
    from = t.z;
  }
  v.dimAlong(stage.backZ, stage.frontZ, side * (stage.width / 2), 1, formatLength(stage.depth, unit));
  const longest = a.trusses.find((t) => t.id === 'front') ?? a.trusses[0];
  if (longest) v.dimAcross(longest.x0, longest.x1, longest.z, 0, formatLength(longest.x1 - longest.x0, unit));
  else v.dimAcross(-stage.width / 2, stage.width / 2, stage.backZ, 0, formatLength(stage.width, unit));

  // The writing of this plan goes where it stands free of lines, marks and other writing.
  const marks = new Set<Style>(['device', 'camera', 'speaker', 'tower', 'light']);
  const free = (p: Label) => {
    const b = textBox(p);
    if (b.x0 < 2 || b.y0 < 2 || b.x1 > widthFor(v.width) - 2 || b.y1 > v.height + 20) return false;
    const wide = { ...b, x0: b.x0 - TAG_GAP, x1: b.x1 + TAG_GAP };
    if (g.prims.some((q) => q.k === 'text' && labelsClash(wide, textBox(q)))) return false;
    const onMark = g.prims.some(
      (q) =>
        (q.k === 'rect' && marks.has(q.s) && labelsClash(b, { x0: q.x, x1: q.x + q.w, y0: q.y, y1: q.y + q.h })) ||
        (q.k === 'circle' &&
          marks.has(q.s) &&
          labelsClash(b, { x0: q.x - q.r, x1: q.x + q.r, y0: q.y - q.r, y1: q.y + q.r })),
    );
    return !onMark && !labelsInTheWay({ prims: [...g.prims, p] }).includes(p);
  };
  const put = (p: Label) => g.text(p.x, p.y, p.t, p.s, p.a, p.rot);

  // the name and the height of each truss: beside it or past one of its ends; in a hall too tight for that, a tag
  // that the key explains
  const trussName = { front: 'FRONT TRUSS', back: 'UPSTAGE TRUSS', far: 'REAR TRUSS' } as const;
  const trussTag = { front: 'FT', back: 'UT', far: 'RT' } as const;
  const keyed: string[] = [];
  for (const t of a.trusses) {
    const long = `${trussName[t.id]}, ${formatLength(t.h - rules.truss / 2, unit)} up`;
    // toward the audience for the trusses at the stage, toward the stage for the far one
    const away = t.id === 'far' ? -1 : 1;
    const [px, py] = v.P(0, t.z);
    const [p0, p1] = [v.P(t.x0, t.z), v.P(t.x1, t.z)];
    const places = (words: string): Label[] => {
      const at = (x: number, y: number, a: Label['a'] = 'middle', rot?: number): Label => ({
        k: 'text',
        x,
        y,
        t: words,
        s: 'label',
        a,
        rot,
      });
      if (v.turned) {
        // lying on its side, the writing runs along the truss
        return [
          at(px + (away > 0 ? 34 : -24), py, 'middle', -90),
          at(px + (away > 0 ? -24 : 34), py, 'middle', -90),
          at(px, Math.min(p0[1], p1[1]) - 14),
          at(px, Math.max(p0[1], p1[1]) + 22),
        ];
      }
      const below = 19 + Math.max(0, 0.55 * s - 15);
      return [
        at(px, py + (away > 0 ? below : -12)),
        at(px, py + (away > 0 ? -12 : below)),
        at(Math.max(p0[0], p1[0]) + 14, py + 4, 'start'),
        at(Math.min(p0[0], p1[0]) - 14, py + 4, 'end'),
      ];
    };
    const written = places(long).find(free);
    if (written) put(written);
    else {
      const tag = trussTag[t.id];
      put(places(tag).find(free) ?? places(tag)[0]);
      keyed.push(`${tag} ${long.toLowerCase()}`);
    }
  }
  if (area) {
    const place = (kx: number, kz: number): Label => {
      const [x, y] = v.P(area.x0 + (area.x1 - area.x0) * kx, area.z0 + (area.z1 - area.z0) * kz);
      return { k: 'text', x, y: y + 4, t: 'audience', s: 'small' };
    };
    const shares = [0.5, 0.3, 0.7, 0.15, 0.85];
    const written = shares.flatMap((kz) => shares.map((kx) => place(kx, kz))).find(free);
    if (written) put(written);
  }

  const roles = new Set(a.fixtures.map((f) => f.role));
  const washes = [roles.has('front') ? 'front' : '', roles.has('back') ? 'back' : ''].filter(Boolean);
  const legend = [
    washes.length ? `○ ${washes.join(' and ')} light` : '',
    roles.has('far') ? '◎ spot from the back of the hall' : '',
    roles.has('mover') ? '□ moving head' : '',
    roles.has('uplight') ? 'small □ uplight on the floor' : '',
    a.trusses.some((t) => t.towers.length) ? 'dark squares: truss towers' : '',
    a.trusses.some((t) => t.flown) || a.fixtures.some((f) => f.on === 'ceiling') ? 'dark dots: hanging points' : '',
    a.fixtures.some((f) => f.on === 'wall') ? 'short lines: wall brackets' : '',
    ...projectorLegend(hung),
    a.speakers.some((p) => p.kind === 'array') ? 'LA line array' : '',
    a.fixtures.some((f) => f.on === 'truss') ? `lights ${plan.mount === 'hung' ? 'under' : 'on top of'} the truss` : '',
    ...keyed,
    'dashed: stage and audience',
  ];
  const width = widthFor(v.width);
  const end = caption(g, v.ox, v.height + 28, eventDrawingTitles.ceiling, plan, legend, width, !!opts.bare);
  const height = Math.max(v.height + BOTTOM - (opts.bare ? 24 : 0), end);
  declutter(g, { w: width, h: height }, TAG_GAP);
  return {
    id: 'ceiling',
    title: eventDrawingTitles.ceiling,
    width,
    height,
    scale: s,
    prims: g.prims,
  };
}

// ---------------------------------------------------------------- the stage from the audience

export function frontElevation(plan: EventPlan, a: Analysis, opts: EventDrawingOptions = {}): Drawing {
  const { width: W, height: H, unit } = plan;
  const { stage, screens, trusses } = a;
  const s = opts.scale ?? clamp(Math.min(640 / W, 300 / H), 14, 60);
  const ox = 104;
  const oy = 58;
  const X = (x: number) => ox + (x + W / 2) * s;
  const Y = (y: number) => oy + (H - y) * s;
  const g = sheet();
  const box = (x: number, y: number, w: number, h: number, style: Style, r?: number, min = 0) =>
    g.rect(X(x) - Math.max(min, w * s) / 2, Y(y + h), Math.max(min, w * s), Math.max(min, h * s), style, r);
  g.rect(ox, oy, W * s, H * s, 'wall');
  g.line(ox - 10, Y(0), ox + W * s + 10, Y(0), 'floor');

  const centre = screens.find((x) => x.id === 'centre');
  if (plan.drape) box(0, 0, drapeWidth(plan), drapeHeight(plan, a), 'ref');
  const front = trusses.find((t) => t.id === 'front');
  const back = trusses.find((t) => t.id === 'back');
  const shown = front ?? back;

  // uplights on the wall behind the stage, as far as the stage does not hide them
  for (const f of a.fixtures.filter((x) => x.role === 'uplight' && x.pos[2] < stage.backZ))
    box(f.pos[0], 0, 0.22, 0.16, 'light', 0, 4);

  for (const sc of screens) {
    const w = sc.width * Math.cos(sc.rot);
    box(sc.x, sc.y - sc.height / 2, w, sc.height, 'display');
    const words = `${sc.kind === 'led' ? 'LED ' : ''}${formatLength(sc.width, unit)}`;
    if (textBox({ k: 'text', x: 0, y: 0, t: words, s: 'ondark' }).x1 * 2 < w * s - 4)
      g.text(X(sc.x), Y(sc.y) + 4, words, 'ondark');
  }

  if (stage.on) box(0, 0, stage.width, stage.height, 'stage');
  if (a.panel) {
    if (a.panel.table) {
      for (const seat of a.panel.seats) box(seat.x, stage.height + 0.5, 0.46, 0.55, 'chair', 3);
      box(a.panel.table.x, stage.height, a.panel.table.w, 0.76, 'furniture');
    } else for (const seat of a.panel.seats) box(seat.x, stage.height, 0.7, 0.85, 'chair', 4);
    for (const m of a.panel.mics) g.line(X(m[0]), Y(stage.height + 0.76), X(m[0]), Y(stage.height + 1.05), 'mic');
  }
  if (a.lectern) {
    box(a.lectern.x, stage.height, rules.lectern.width, rules.lectern.height, 'furniture');
    g.text(X(a.lectern.x), Y(stage.height + 0.5) + 3, 'L', 'small');
  }
  for (const p of a.monitors) box(p[0], p[1], 0.55, 0.28, 'speaker', 2, 5);
  for (const p of a.subs) box(p[0], p[1], rules.sub.w, rules.sub.h, 'speaker', 2, 6);

  // loudspeakers beside the stage: a stand and its box, or the boxes of an array under their rigging
  for (const sp of a.speakers.filter((p) => p.kind !== 'delay')) {
    const x = sp.pos[0];
    if (sp.kind === 'array') {
      if (sp.flown) g.line(X(x), Y(H), X(x), Y(sp.top), 'ref');
      else g.line(X(x), Y(sp.top), X(x), Y(0), 'ref');
      const h = (sp.top - sp.bottom) / sp.boxes;
      for (let i = 0; i < sp.boxes; i++) box(x, sp.bottom + i * h, rules.array.width, h, 'speaker', 1);
    } else {
      g.line(X(x), Y(sp.pos[1] - 0.35), X(x), Y(0.45), 'ref');
      g.line(X(x), Y(0.45), X(x - 0.35), Y(0), 'ref');
      g.line(X(x), Y(0.45), X(x + 0.35), Y(0), 'ref');
      box(x, sp.pos[1] - 0.35, 0.45, 0.7, 'speaker', 2, 6);
    }
  }
  if (a.speakers.some((p) => p.kind !== 'delay')) {
    const sp = a.speakers.find((p) => p.kind !== 'delay') as Speaker;
    const top = sp.kind === 'array' ? sp.top : sp.pos[1] + 0.35;
    g.text(X(sp.pos[0]), Y(top) - 5, speakerTag[sp.kind], 'small');
  }

  // the front truss (or, without one, the back truss) and the lights on it
  const T = rules.truss;
  if (shown) {
    box((shown.x0 + shown.x1) / 2, shown.h - T / 2, shown.x1 - shown.x0, T, 'truss', 0, 0);
    for (const x of shown.towers) box(x, 0, T, shown.h + T / 2, 'truss', 0, 4);
    if (shown.flown)
      for (const x of [shown.x0 + 0.2, shown.x1 - 0.2]) g.line(X(x), Y(H), X(x), Y(shown.h + T / 2), 'ref');
  }
  const seen = a.fixtures.filter(
    (f) =>
      f.role !== 'uplight' && f.role !== 'far' && (f.on !== 'truss' || !shown || Math.abs(f.pos[2] - shown.z) < 0.01),
  );
  for (const f of seen) {
    const [x, y] = f.pos;
    if (f.on === 'ceiling') g.line(X(x), Y(H), X(x), Y(y), 'ref');
    if (f.on === 'wall') g.line(X((Math.sign(x) * W) / 2), Y(y), X(x), Y(y), 'truss');
    g.circle(X(x), Y(y), Math.max(3.4, 0.15 * s), 'light');
  }
  // the projectors in front of the audience: low on their carts or the floor, or up out of the way
  const inView = a.projectors.filter((p) => p.spot !== 'rear' && p.spot !== 'back');
  for (const p of inView) {
    const [x, y] = p.pos;
    if (p.spot === 'cart') box(x, 0, rules.cart.width, y - 0.1, 'furniture', 0, 5);
    if (p.spot === 'ceiling') g.line(X(x), Y(H), X(x), Y(y), 'ref');
    box(x, y - 0.1, 0.48, 0.2, 'camera', 2, 7);
    g.text(X(x), Y(y + 0.1) - 4, 'PR', 'small');
  }

  // sizes: the hall across the top and up the left; the stage and the screen on the right
  g.dim(X(-W / 2), Y(H), X(W / 2), Y(H), -26, formatLength(W, unit));
  g.dim(X(-W / 2), Y(H), X(-W / 2), Y(0), 30, formatLength(H, unit));
  if (shown) g.dim(X(-W / 2), Y(shown.h - T / 2), X(-W / 2), Y(0), 64, formatLength(shown.h - T / 2, unit));
  g.dim(X(-stage.width / 2), Y(0), X(stage.width / 2), Y(0), 22, formatLength(stage.width, unit));
  const rightX = X(W / 2);
  if (stage.on) g.dim(rightX, Y(stage.height), rightX, Y(0), -26, stageHeightLabel(stage.height, unit));
  const main = centre ?? screens[0];
  if (main) {
    g.dim(rightX, Y(main.y - main.height / 2), rightX, Y(0), -56, formatLength(main.y - main.height / 2, unit));
    g.dim(rightX, Y(main.y + main.height / 2), rightX, Y(0), -86, formatLength(main.y + main.height / 2, unit));
  }

  const legend = [
    stage.on ? `stage ${stageHeightLabel(stage.height, unit)} high` : 'no stage',
    main ? 'right: bottom and top of the screen' : '',
    shown ? `left: height to the ${shown.id} truss` : '',
    a.lectern ? 'L lectern' : '',
    a.speakers.some((p) => p.kind === 'array') ? 'LA line array' : '',
    a.speakers.some((p) => p.kind === 'stand') ? 'SP speaker on a stand' : '',
    ...projectorLegend(inView),
    a.fixtures.length ? 'yellow: lights' : '',
    plan.drape ? 'dashed: drape' : '',
    front && back ? 'the upstage truss is behind the front one' : '',
  ];
  const width = ox + W * s + 112;
  const bottom = Y(0) + 62;
  const end = caption(g, ox, bottom, eventDrawingTitles.front, plan, legend, width, !!opts.bare);
  const height = Math.max(bottom + 48 - (opts.bare ? 20 : 0), end);
  declutter(g, { w: width, h: height }, TAG_GAP);
  return {
    id: 'front',
    title: eventDrawingTitles.front,
    width,
    height,
    scale: s,
    prims: g.prims,
  };
}

// ---------------------------------------------------------------- the section

export function sideSection(plan: EventPlan, a: Analysis, opts: EventDrawingOptions = {}): Drawing {
  const { length: L, height: H, unit } = plan;
  const { stage, screens, trusses, seating, desk } = a;
  const s = opts.scale ?? clamp(Math.min(700 / L, 300 / H), 9, 56);
  const ox = 66;
  const oy = 42;
  const X = (z: number) => ox + (z + L / 2) * s;
  const Y = (y: number) => oy + (H - y) * s;
  const g = sheet();
  const box = (z: number, y: number, d: number, h: number, style: Style, r?: number, min = 0) =>
    g.rect(X(z) - Math.max(min, d * s) / 2, Y(y + h), Math.max(min, d * s), Math.max(min, h * s), style, r);
  g.line(X(-L / 2), Y(H), X(L / 2), Y(H), 'wall');
  g.line(X(-L / 2), Y(0), X(L / 2), Y(0), 'floor');
  g.line(X(-L / 2), Y(H), X(-L / 2), Y(0), 'wall');
  g.line(X(L / 2), Y(H), X(L / 2), Y(0), 'wall');

  const mid = (stage.backZ + stage.frontZ) / 2;
  if (stage.on) box(mid, 0, stage.depth, stage.height, 'stage');
  const main = screens.find((x) => x.id === 'centre') ?? screens[0];
  if (plan.drape) {
    const z = drapeZ(plan, stage.backZ);
    const open = rearOpening(plan, a);
    const parts = open
      ? [
          [0, open.y - open.height / 2],
          [open.y + open.height / 2, drapeHeight(plan, a)],
        ]
      : [[0, drapeHeight(plan, a)]];
    for (const [from, to] of parts) if (to > from) g.line(X(z), Y(from), X(z), Y(to), 'drape');
  }

  // light from each truss and stand, one beam for each kind
  const done = new Set<string>();
  for (const f of a.fixtures) {
    if (f.role === 'uplight' || f.role === 'mover' || done.has(f.role)) continue;
    done.add(f.role);
    g.line(X(f.pos[2]), Y(f.pos[1]), X(f.target[2]), Y(f.target[1]), 'ref');
  }

  const projector = a.projectors.find((p) => p.screen === main?.id);
  if (main && projector) {
    g.poly(
      [
        [X(projector.pos[2]), Y(projector.pos[1])],
        [X(main.z), Y(main.y + main.height / 2)],
        [X(main.z), Y(main.y - main.height / 2)],
      ],
      'fov',
    );
  }
  if (main) box(main.z, main.y - main.height / 2, 0.08, main.height, 'display', 0, 4);
  if (projector) {
    const [, y, z] = projector.pos;
    if (projector.spot === 'cart') box(z, 0, rules.cart.depth, y - 0.12, 'furniture', 0, 6);
    if (projector.spot === 'ceiling') g.line(X(z), Y(H), X(z), Y(y), 'ref');
    if (projector.spot === 'rear') g.line(X(z), Y(y - 0.12), X(z), Y(projector.base), 'ref');
    box(z, y - 0.12, 0.4, 0.24, 'camera', 2, 8);
    g.text(X(z), Y(y + 0.12) - 5, 'PR', 'small');
  }

  if (a.panel) for (const seat of a.panel.seats.slice(0, 1)) box(seat.z, stage.height, 0.55, 0.85, 'chair', 3);
  if (a.lectern) {
    box(a.lectern.z, stage.height, rules.lectern.depth, rules.lectern.height, 'furniture');
    g.text(X(a.lectern.z), Y(stage.height + rules.lectern.height) - 5, 'L', 'small');
  }
  for (const sp of a.speakers.filter((_, i) => i % 2 === 1)) {
    const z = sp.pos[2];
    if (sp.kind === 'array') {
      if (sp.flown) g.line(X(z), Y(H), X(z), Y(sp.top), 'ref');
      else g.line(X(z), Y(sp.top), X(z), Y(0), 'ref');
      const h = (sp.top - sp.bottom) / sp.boxes;
      for (let i = 0; i < sp.boxes; i++) box(z, sp.bottom + i * h, rules.array.depth, h, 'speaker', 1, 4);
      g.text(X(z), Y(sp.top) - 5, 'LA', 'small');
    } else {
      // a delay speaker is fixed to a wall
      if (sp.kind !== 'delay') g.line(X(z), Y(sp.pos[1] - 0.35), X(z), Y(0), 'ref');
      box(z, sp.pos[1] - 0.35, 0.4, 0.7, 'speaker', 2, 6);
      g.text(X(z), Y(sp.pos[1] + 0.35) - 5, speakerTag[sp.kind], 'small');
    }
  }
  for (const p of a.subs.slice(0, 1)) box(p[2], 0, rules.sub.d, rules.sub.h, 'speaker', 1, 6);

  const T = rules.truss;
  for (const t of trusses) {
    if (t.towers.length) g.line(X(t.z), Y(t.h), X(t.z), Y(0), 'tower');
    if (t.flown) g.line(X(t.z), Y(H), X(t.z), Y(t.h), 'ref');
    box(t.z, t.h - T / 2, T, T, 'truss', 0, 8);
  }
  const lit = new Set<string>();
  for (const f of a.fixtures.filter((x) => x.role !== 'uplight' && x.on !== 'floor')) {
    const key = `${Math.round(f.pos[2] * 10)}:${Math.round(f.pos[1] * 10)}`;
    if (lit.has(key)) continue;
    lit.add(key);
    if (f.on === 'ceiling') g.line(X(f.pos[2]), Y(H), X(f.pos[2]), Y(f.pos[1]), 'ref');
    if (f.on === 'wall' && L / 2 - f.pos[2] < 0.5) g.line(X(L / 2), Y(f.pos[1]), X(f.pos[2]), Y(f.pos[1]), 'truss');
    g.circle(X(f.pos[2]), Y(f.pos[1]), Math.max(3.4, 0.15 * s), 'light');
  }

  // the audience: a head and a back for each row, or people standing
  const standing = plan.seating === 'standing';
  const round = seating.tables.filter((t) => t.kind === 'round');
  // round tables are seen with a person on each side
  const rows = standing
    ? Array.from(
        { length: Math.floor(Math.max(0, L / 2 - 1 - stage.frontZ - 2) / 1.6) + 1 },
        (_, i) => stage.frontZ + 2 + i * 1.6,
      )
    : unique(
        round.length
          ? round.flatMap((t) => [t.z - t.d / 2 - 0.25, t.z + t.d / 2 + 0.25])
          : seating.chairs.map((c) => c.z),
        0.4,
      );
  for (const t of round) box(t.z, 0.72, t.d, 0.04, 'furniture', 0, 3);
  for (const z of rows) {
    if (desk && Math.abs(z - desk.z) < 1) continue;
    const head = standing ? 1.68 : 1.2;
    g.circle(X(z), Y(head), Math.max(2.6, 0.11 * s), 'person');
    g.line(X(z), Y(head - 0.11), X(z), Y(standing ? 0 : 0.46), 'person');
  }
  if (desk) {
    box(desk.z, 0, desk.depth, 0.76, 'device', 1, 8);
    g.circle(X(desk.z + 0.75), Y(1.2), Math.max(2.6, 0.11 * s), 'person');
    g.line(X(desk.z + 0.75), Y(1.09), X(desk.z + 0.75), Y(0.46), 'person');
    g.text(X(desk.z), Y(1.45) - 5, 'TECH', 'small');
  }

  // heights on the left and the right, lengths along the floor
  g.dim(X(L / 2), Y(H), X(L / 2), Y(0), -30, formatLength(H, unit));
  const top = trusses[0];
  if (top) g.dim(X(-L / 2), Y(top.h - T / 2), X(-L / 2), Y(0), 30, formatLength(top.h - T / 2, unit));
  else if (main)
    g.dim(X(-L / 2), Y(main.y + main.height / 2), X(-L / 2), Y(0), 30, formatLength(main.y + main.height / 2, unit));
  g.dim(X(stage.backZ), Y(0), X(stage.frontZ), Y(0), 22, formatLength(stage.depth, unit));
  if (seating.first !== null)
    g.dim(X(stage.frontZ), Y(0), X(stage.frontZ + seating.first), Y(0), 22, formatLength(seating.first, unit));
  g.dim(X(-L / 2), Y(0), X(L / 2), Y(0), 48, formatLength(L, unit));

  const legend = [
    projector ? 'PR projector' : '',
    a.speakers.some((p) => p.kind === 'array') ? 'LA line array' : '',
    a.speakers.some((p) => p.kind === 'stand') ? 'SP speaker' : '',
    a.speakers.some((p) => p.kind === 'delay') ? 'DL delay speaker' : '',
    a.lectern ? 'L lectern' : '',
    a.fixtures.length ? 'yellow: lights, dashed: where they point' : '',
    top ? `left: height to the truss` : main ? 'left: top of the screen' : '',
    `farthest guest ${formatLength(seating.farthest, unit)} from the screen`,
  ];
  const width = ox + L * s + 62;
  const bottom = Y(0) + 86;
  const end = caption(g, ox, bottom, eventDrawingTitles.side, plan, legend, widthFor(width), !!opts.bare);
  const height = Math.max(bottom + 48 - (opts.bare ? 20 : 0), end);
  declutter(g, { w: widthFor(width), h: height }, TAG_GAP);
  return {
    id: 'side',
    title: eventDrawingTitles.side,
    width: widthFor(width),
    height,
    scale: s,
    prims: g.prims,
  };
}

// ---------------------------------------------------------------- the equipment list

const COLUMNS = { qty: 36, name: 238, note: 232 };
const TABLE = COLUMNS.qty + COLUMNS.name + COLUMNS.note;
const wrap = (text: string, width: number, size: number) => wrapPhrases(text.split(', '), width - 12, size, ', ');

// Everything the plan needs, by department, as a table; a long list continues in a second column.
export function equipmentTable(plan: EventPlan, a: Analysis, opts: EventDrawingOptions = {}): Drawing {
  const g = sheet();
  const groups: { title: string; rows: { qty: number; name: string[]; note: string[]; h: number }[] }[] = [];
  for (const item of a.items) {
    let group = groups.find((x) => x.title === item.group);
    if (!group) groups.push((group = { title: item.group, rows: [] }));
    const name = wrap(item.name, COLUMNS.name, 11);
    const note = item.note ? wrap(item.note, COLUMNS.note, 9.5) : [];
    group.rows.push({ qty: item.qty, name, note, h: Math.max(name.length, note.length || 1) * 12 + 8 });
  }
  const heights = groups.map((x) => 20 + x.rows.reduce((sum, r) => sum + r.h, 0));
  const total = heights.reduce((sum, h) => sum + h, 0);
  // two columns once the list is longer than a page is tall, split between groups
  const split = total > 520 ? total / 2 : total;
  const columns: number[][] = [[]];
  let sum = 0;
  heights.forEach((h, i) => {
    if (columns.length === 1 && sum + h / 2 > split && columns[0].length) columns.push([]);
    columns[columns.length - 1].push(i);
    sum += h;
  });

  const ox = 16;
  const oy = 20;
  let tallest = oy;
  columns.forEach((list, c) => {
    const x = ox + c * (TABLE + 20);
    let y = oy;
    g.rect(x, y, TABLE, 22, 'head');
    g.text(x + COLUMNS.qty / 2, y + 15, 'QTY', 'ondark');
    g.text(x + COLUMNS.qty + 6, y + 15, 'ITEM', 'ondark', 'start');
    g.text(x + COLUMNS.qty + COLUMNS.name + 6, y + 15, 'NOTES', 'ondark', 'start');
    y += 22;
    for (const i of list) {
      g.rect(x, y, TABLE, 20, 'group');
      g.text(x + 6, y + 14, groups[i].title, 'label', 'start');
      y += 20;
      for (const row of groups[i].rows) {
        g.text(x + COLUMNS.qty / 2, y + 14, String(row.qty), 'label');
        row.name.forEach((t, k) => g.text(x + COLUMNS.qty + 6, y + 14 + k * 12, t, 'label', 'start'));
        row.note.forEach((t, k) => g.text(x + COLUMNS.qty + COLUMNS.name + 6, y + 14 + k * 12, t, 'small', 'start'));
        y += row.h;
        g.line(x, y, x + TABLE, y, 'table');
      }
    }
    g.rect(x, oy, TABLE, y - oy, 'table');
    tallest = Math.max(tallest, y);
  });
  const width = ox * 2 + columns.length * TABLE + (columns.length - 1) * 20;
  const end = caption(g, ox, tallest + 30, eventDrawingTitles.schedule, plan, [], width, !!opts.bare);
  return { id: 'schedule', title: eventDrawingTitles.schedule, width, height: end + 6, scale: 1, prims: g.prims };
}

// The drawings of the planned event, in the order they are shown. The rigging plan is there only when there is
// something to hang or to light.
export function buildEventDrawings(plan: EventPlan, a: Analysis, opts: EventDrawingOptions = {}): Drawing[] {
  const rigging = a.fixtures.length > 0 || a.trusses.length > 0 || a.speakers.some((p) => p.kind === 'array');
  return [
    floorPlan(plan, a, opts),
    ...(rigging ? [riggingPlan(plan, a, opts)] : []),
    frontElevation(plan, a, opts),
    sideSection(plan, a, opts),
  ];
}
