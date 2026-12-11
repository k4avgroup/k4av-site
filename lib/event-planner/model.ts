// Live event planner model: everything that can be worked out without a browser. All lengths are in metres; the page
// shows feet or metres. The hall spans x in [-width/2, width/2], z in [-length/2, length/2] and y from 0 to height.
// The stage stands at the front end of the hall (z = -length/2) and the audience faces it, towards -z. The back of
// the hall, where the technical desk usually sits, is at z = +length/2.
//
// The numbers in `rules` are starting values taken from common event-production rules of thumb. They are meant to be
// tuned by someone who runs these shows; the planner is an indicative sketch, not a rigging or acoustic design.

import { formatLength, fromUnit, toUnit, type Unit, type Vec3 } from '../planner/model.ts';
export { formatLength, fromUnit, toUnit, type Unit, type Vec3 };

export type Seating = 'rows' | 'classroom' | 'rounds' | 'cabaret' | 'standing' | 'none';
export type RoundTable = 'r60' | 'r72';
export type Lectern = 'none' | 'left' | 'center' | 'right';
export type Panel = 'none' | 'table' | 'chairs'; // a panel discussion: behind a table, or in armchairs
export type Screen = 'none' | 'projection' | 'led';
// How the projectors are set up: on a low cart in front of the screen, on the floor right under it (ultra-short throw),
// behind the screen, hung from the ceiling, on the front truss, or on a truss against the back wall.
export const projectorSpots = ['cart', 'floor', 'rear', 'ceiling', 'truss', 'back'] as const;
export type ProjectorSpot = (typeof projectorSpots)[number];
// The screen behind the stage has people standing in front of it, so a projector low in front of it would be hidden
// by them: it hangs above, stands far back, sits behind the screen or, on a short throw, on the stage beside it.
export const centreSpots = ['floor', 'rear', 'ceiling', 'truss', 'back'] as const;
export type CentreSpot = (typeof centreSpots)[number];
// Things the client dragged to another place: where each one stands (x across the hall, z along it), by its name.
export type Moves = Record<string, [number, number]>;
export type Sound = 'none' | 'stands' | 'array'; // loudspeakers on stands, or line arrays
// Where lights are mounted. Only loudspeakers stand in the room on a stand, beside the stage: lights go on truss, hang
// from the ceiling or are fixed to a wall, so that nothing stands in front of the audience.
export const frontMounts = ['truss', 'ceiling', 'walls'] as const; // 'walls': on brackets on the side walls
export const farMounts = ['truss', 'wall'] as const; // from the back of the hall: a truss, or the back wall
export const backMounts = ['truss', 'ceiling'] as const; // over the back of the stage
export type FrontMount = (typeof frontMounts)[number];
export type FarMount = (typeof farMounts)[number];
export type BackMount = (typeof backMounts)[number];
export type Mount = 'hung' | 'top'; // fixtures hang under the truss or stand on top of it
export type TrussHold = 'towers' | 'flown'; // ground-supported on towers, or hung from the venue's points
export type TechSpot = 'back' | 'corner' | 'middle';

export type EventPlan = {
  unit: Unit;
  length: number;
  width: number;
  height: number; // ceiling or rigging height
  stage: boolean; // without a stage the same area is kept clear on the floor
  stageWidth: number;
  stageDepth: number;
  stageHeight: number;
  drape: boolean; // pipe and drape behind the stage
  lectern: Lectern;
  panel: Panel;
  panelSeats: number;
  seating: Seating;
  guests: number | null; // null: as many as fit
  roundTable: RoundTable;
  tech: boolean; // the technical desk in the hall
  techSpot: TechSpot;
  techX: number | null; // where the desk was dragged to
  techZ: number | null;
  screen: Screen; // behind the middle of the stage
  screenWidth: number | null; // null: recommended
  sides: Screen; // a screen on each side of the stage
  sideWidth: number | null;
  projector: CentreSpot; // the projector of the screen behind the stage
  sideProjector: ProjectorSpot; // and of the screens at the sides
  cameras: number; // 0 to 3
  sound: Sound;
  subs: number;
  delays: boolean; // a second pair of loudspeakers part way down a long hall
  monitors: number; // stage monitors
  wireless: number; // handheld microphones
  headsets: number; // headset or lapel microphones
  front: number; // lights in front of the stage
  frontOn: FrontMount;
  far: number; // lights at the far end of the hall, shining at the stage
  farOn: FarMount;
  back: number; // lights behind the stage
  backOn: BackMount;
  movers: number; // moving heads
  uplights: number; // always an even number: as many on the left as on the right
  mount: Mount;
  trussHold: TrussHold;
  trussHeight: number | null; // null: automatic
  beams: boolean; // view: show the light beams
  coverage: boolean; // view: show where the sound reaches
  projectorThrow: number | null; // a ceiling-hung projector: how far from the screen; null: automatic
  moves: Moves; // what was dragged
};

export const rules = {
  hall: { length: [8, 80], width: [6, 60], height: [3, 20] },
  stage: { width: [2.4, 30], depth: [1.2, 15] },
  stageHeights: [0.2, 0.4, 0.6, 0.8, 1, 1.2],
  // the size of one stage deck: US rental decks are 4 × 8 ft, European ones 2 × 1 m
  deck: { ft: { w: 2.4384, d: 1.2192, name: '4 × 8 ft' }, m: { w: 2, d: 1, name: '2 × 1 m' } },
  seat: { width: 0.55, rowPitch: 0.95, size: 0.46 },
  aisle: 1.5,
  sideMargin: 0.8, // chairs keep this far from the side walls
  backMargin: 0.7, // and from the back wall
  firstRow: 2.2, // stage edge to the first row
  roundTable: {
    r60: { d: 1.524, seats: 8, cabaret: 5, name: '60 in (1.5 m)' },
    r72: { d: 1.829, seats: 10, cabaret: 6, name: '72 in (1.8 m)' },
  },
  classTable: { w: 1.829, d: 0.46, seats: 3, rowPitch: 1.65 },
  cocktail: { d: 0.6, height: 1.07, pitch: 2.8, perPerson: 0.9 },
  lectern: { width: 0.62, depth: 0.5, height: 1.1 },
  desk: { width: 1.83, depth: 0.76 }, // one technical table (6 ft); two make a wide desk
  ledPanel: 0.5,
  screenWidth: [2.4, 12],
  viewing: { centre: 6, side: 8 }, // the farthest guest sits at this many picture heights
  // projector distances as multiples of the picture width
  throwNear: 1.2, // from a low cart (less when there is no room)
  throwCeiling: 1.5, // hung from the ceiling, until it is moved
  throwFloor: 0.3, // on the floor, with an ultra-short-throw lens
  throwRear: 0.8, // behind the screen, with a short lens
  cart: { width: 0.6, depth: 0.55, lens: 0.72 }, // a low projector cart: seated people look over it
  screenClear: 1.22, // 4 ft: the bottom of a screen at least this high, so seated heads do not hide it
  sightAngle: 30, // degrees: the top of a screen no higher than this above the eyes of the nearest guest
  array: { box: 0.3, width: 0.72, depth: 0.42, clear: 2.4 }, // lowest box above the heads
  sub: { w: 0.65, h: 0.55, d: 0.7 },
  delayFrom: 22, // an audience this deep gets delay loudspeakers
  truss: 0.29, // 12 in box truss
  maxGuests: 3000,
  maxMoves: 160, // dragged things a plan keeps, so that its code stays short
} as const;

// Typical widths of a screen to choose from.
export const screenWidths: Record<Unit, number[]> = {
  ft: [9, 12, 14, 16, 18, 20, 24, 30].map((v) => Math.round(fromUnit(v, 'ft') * 100) / 100),
  m: [3, 3.5, 4, 5, 6, 7, 8, 9, 10],
};

const ft = (v: number) => Math.round(fromUnit(v, 'ft') * 100) / 100;

export const defaultPlan: EventPlan = {
  unit: 'ft',
  length: ft(80),
  width: ft(50),
  height: ft(16),
  stage: true,
  stageWidth: ft(24),
  stageDepth: ft(12),
  stageHeight: 0.6,
  drape: true,
  lectern: 'left',
  panel: 'none',
  panelSeats: 4,
  seating: 'rows',
  guests: 150,
  roundTable: 'r60',
  tech: true,
  techSpot: 'back',
  techX: null,
  techZ: null,
  screen: 'projection',
  screenWidth: null,
  sides: 'none',
  sideWidth: null,
  projector: 'truss',
  sideProjector: 'cart',
  cameras: 0,
  sound: 'stands',
  subs: 0,
  delays: true,
  monitors: 0,
  wireless: 2,
  headsets: 0,
  front: 4,
  frontOn: 'truss',
  far: 0,
  farOn: 'truss',
  back: 0,
  backOn: 'truss',
  movers: 0,
  uplights: 8,
  mount: 'hung',
  trussHold: 'towers',
  trussHeight: null,
  beams: false,
  coverage: false,
  projectorThrow: null,
  moves: {},
};

// ---------------------------------------------------------------- clamping and repairing

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
const round2 = (n: number) => Math.round(n * 100) / 100;
const oneOf = <T extends string>(v: unknown, allowed: readonly T[], fallback: T): T =>
  typeof v === 'string' && (allowed as readonly string[]).includes(v) ? (v as T) : fallback;
const num = (v: unknown, lo: number, hi: number, fallback: number) =>
  clamp(typeof v === 'number' && Number.isFinite(v) ? v : fallback, lo, hi);
const whole = (v: unknown, lo: number, hi: number, fallback: number) => Math.round(num(v, lo, hi, fallback));
const bool = (v: unknown, fallback: boolean) => (typeof v === 'boolean' ? v : fallback);
const spot = (v: unknown, limit: number) =>
  typeof v === 'number' && Number.isFinite(v) ? round2(clamp(v, -limit, limit)) : null;
const nearest = (v: unknown, list: readonly number[], fallback: number) => {
  const n = typeof v === 'number' && Number.isFinite(v) ? v : fallback;
  return list.reduce((best, x) => (Math.abs(x - n) < Math.abs(best - n) ? x : best), list[0]);
};
const width = (v: unknown) =>
  typeof v === 'number' && Number.isFinite(v) ? round2(clamp(v, rules.screenWidth[0], rules.screenWidth[1])) : null;
// the names of what can be dragged: a lectern, a chair by where it stands, a light by its place in its row
const MOVE_NAME = /^[a-z]{1,8}[-0-9a-z:.,]{0,24}$/;
function cleanMoves(v: unknown): Moves {
  const out: Moves = {};
  if (!v || typeof v !== 'object' || Array.isArray(v)) return out;
  let n = 0;
  for (const [name, at] of Object.entries(v)) {
    if (n >= rules.maxMoves) break;
    if (!MOVE_NAME.test(name) || !Array.isArray(at) || at.length !== 2) continue;
    const [x, z] = at;
    if (typeof x !== 'number' || typeof z !== 'number' || !Number.isFinite(x) || !Number.isFinite(z)) continue;
    out[name] = [
      round2(clamp(x, -rules.hall.width[1], rules.hall.width[1])),
      round2(clamp(z, -rules.hall.length[1], rules.hall.length[1])),
    ];
    n++;
  }
  return out;
}

// Clamps and repairs a plan, so anything that arrives from the address bar is safe to use.
export function normalizePlan(input: Partial<Record<keyof EventPlan, unknown>> = {}): EventPlan {
  const d = defaultPlan;
  const length = round2(num(input.length, rules.hall.length[0], rules.hall.length[1], d.length));
  const hallWidth = round2(num(input.width, rules.hall.width[0], rules.hall.width[1], d.width));
  const height = round2(num(input.height, rules.hall.height[0], rules.hall.height[1], d.height));
  const stageWidth = round2(
    num(input.stageWidth, rules.stage.width[0], Math.min(rules.stage.width[1], hallWidth - 0.4), d.stageWidth),
  );
  const stageDepth = round2(
    num(input.stageDepth, rules.stage.depth[0], Math.min(rules.stage.depth[1], length - 5), d.stageDepth),
  );
  const panel = oneOf(input.panel, ['none', 'table', 'chairs'] as const, d.panel);
  const wanted = oneOf(input.lectern, ['none', 'left', 'center', 'right'] as const, d.lectern);
  // the panel sits in the middle of the stage, so a lectern stands to one side of it
  const lectern: Lectern = panel !== 'none' && wanted === 'center' ? 'left' : wanted;
  const guests = input.guests === null ? null : whole(input.guests, 1, rules.maxGuests, d.guests ?? rules.maxGuests);
  const frontOn = oneOf(input.frontOn, frontMounts, d.frontOn);
  // lights on the side walls come in pairs, one on each wall, and so do the uplights: as many on the left as on the right
  const front = whole(input.front, 0, 24, d.front);
  const pairs = (n: number) => (n % 2 ? n + 1 : n);
  // older links name one projector spot for every screen
  const older = (v: unknown) => (v === 'near' ? 'cart' : v === 'far' ? 'back' : v);
  const centre = older(input.projector);
  return {
    unit: oneOf(input.unit, ['m', 'ft'] as const, d.unit),
    length,
    width: hallWidth,
    height,
    stage: bool(input.stage, d.stage),
    stageWidth,
    stageDepth,
    stageHeight: nearest(input.stageHeight, rules.stageHeights, d.stageHeight),
    drape: bool(input.drape, d.drape),
    lectern,
    panel,
    panelSeats: whole(input.panelSeats, 2, 8, d.panelSeats),
    seating: oneOf(input.seating, ['rows', 'classroom', 'rounds', 'cabaret', 'standing', 'none'] as const, d.seating),
    guests,
    roundTable: oneOf(input.roundTable, ['r60', 'r72'] as const, d.roundTable),
    tech: bool(input.tech, d.tech),
    techSpot: oneOf(input.techSpot, ['back', 'corner', 'middle'] as const, d.techSpot),
    techX: spot(input.techX, hallWidth / 2),
    techZ: spot(input.techZ, length / 2),
    screen: oneOf(input.screen, ['none', 'projection', 'led'] as const, d.screen),
    screenWidth: width(input.screenWidth),
    sides: oneOf(input.sides, ['none', 'projection', 'led'] as const, d.sides),
    sideWidth: width(input.sideWidth),
    // older links say 'near' (now a low cart) and 'far' (now the truss at the back); a low cart in front of the screen
    // behind the stage would be hidden by the people on it, so it hangs on the front truss instead
    projector: oneOf(centre === 'cart' ? 'truss' : centre, centreSpots, d.projector),
    sideProjector: oneOf(older(input.sideProjector ?? input.projector), projectorSpots, d.sideProjector),
    cameras: whole(input.cameras, 0, 3, d.cameras),
    sound: oneOf(input.sound, ['none', 'stands', 'array'] as const, d.sound),
    subs: nearest(input.subs, [0, 2, 4, 6, 8], d.subs),
    delays: bool(input.delays, d.delays),
    monitors: nearest(input.monitors, [0, 2, 4], d.monitors),
    wireless: nearest(input.wireless, [0, 2, 4, 6, 8], d.wireless),
    headsets: nearest(input.headsets, [0, 2, 4, 6], d.headsets),
    front: frontOn === 'walls' ? pairs(front) : front,
    frontOn,
    far: whole(input.far, 0, 12, d.far),
    farOn: oneOf(input.farOn, farMounts, d.farOn),
    back: whole(input.back, 0, 24, d.back),
    backOn: oneOf(input.backOn, backMounts, d.backOn),
    movers: whole(input.movers, 0, 24, d.movers),
    uplights: pairs(whole(input.uplights, 0, 40, d.uplights)),
    mount: oneOf(input.mount, ['hung', 'top'] as const, d.mount),
    trussHold: oneOf(input.trussHold, ['towers', 'flown'] as const, d.trussHold),
    trussHeight:
      typeof input.trussHeight === 'number' && Number.isFinite(input.trussHeight)
        ? round2(clamp(input.trussHeight, 2.4, rules.hall.height[1]))
        : null,
    beams: bool(input.beams, d.beams),
    coverage: bool(input.coverage, d.coverage),
    projectorThrow:
      typeof input.projectorThrow === 'number' && Number.isFinite(input.projectorThrow)
        ? round2(clamp(input.projectorThrow, 1, rules.hall.length[1]))
        : null,
    moves: cleanMoves(input.moves),
  };
}

// What a change of the plan does to the things that were dragged: a moved light stays where it was put, but when the
// number or the kind of what it belongs to changes, it no longer means the same one, so its place is forgotten.
const forgets: Partial<Record<keyof EventPlan, RegExp>> = {
  lectern: /^lectern$/,
  panel: /^panel$/,
  panelSeats: /^panel$/,
  seating: /^[ct][-0-9]/,
  roundTable: /^[ct][-0-9]/,
  sound: /^(sp|sub|mon)[0-9]/,
  subs: /^sub[0-9]/,
  monitors: /^mon[0-9]/,
  cameras: /^cam[0-9]/,
  front: /^(front|fw)[0-9]/,
  frontOn: /^(front|fw)[0-9]/,
  far: /^far[0-9]/,
  farOn: /^far[0-9]/,
  back: /^back[0-9]/,
  backOn: /^back[0-9]/,
  movers: /^mover[0-9]/,
  uplights: /^u[pw][0-9]/,
  drape: /^u[pw][0-9]/,
  screen: /^(pjcentre|u[pw])/,
  sides: /^pj(left|right)$/,
  projector: /^pjcentre$/,
  sideProjector: /^pj(left|right)$/,
  projectorThrow: /^pj/,
};

// The plan with some choices changed. Whatever was dragged and no longer fits the new choice goes back to its place.
export function change(plan: EventPlan, changes: Partial<EventPlan>): EventPlan {
  const next = normalizePlan({ ...plan, ...changes });
  const moves: Moves = { ...next.moves };
  for (const key of Object.keys(changes) as (keyof EventPlan)[]) {
    const old = forgets[key];
    if (old && JSON.stringify(plan[key]) !== JSON.stringify(next[key]))
      for (const name of Object.keys(moves)) if (old.test(name)) delete moves[name];
  }
  return { ...next, moves };
}

// Something dragged to a new place. The desk has its own two values in the plan.
export function moveTo(plan: EventPlan, name: string, x: number, z: number): EventPlan {
  if (name === 'desk') return normalizePlan({ ...plan, techX: x, techZ: z });
  return normalizePlan({ ...plan, moves: { ...plan.moves, [name]: [x, z] } });
}

// Everything dragged goes back to where the plan puts it.
export const putBack = (plan: EventPlan): EventPlan => ({ ...plan, moves: {}, techX: null, techZ: null });

// How many things were dragged.
export const movedCount = (plan: EventPlan) =>
  Object.keys(plan.moves).length + (plan.techX !== null || plan.techZ !== null ? 1 : 0);

// ---------------------------------------------------------------- the analysis

export type Rect = { x0: number; x1: number; z0: number; z1: number };
// A chair is named by where the plan would put it, so that it keeps its place when other guests are added or removed.
// `of` is the table it belongs to, and goes with it when the table is dragged.
export type Chair = { x: number; z: number; rot: number; id?: string; of?: number };
export type EventTable = {
  id: string;
  kind: 'round' | 'class' | 'cocktail';
  x: number;
  z: number;
  w: number;
  d: number;
};
export type ScreenSpec = {
  id: 'centre' | 'left' | 'right';
  kind: 'projection' | 'led';
  x: number;
  y: number; // the middle of the picture
  z: number;
  width: number;
  height: number;
  rot: number; // turned towards the middle of the hall
  panels: [number, number] | null; // cabinets across and down, for an LED wall
};
export type Projector = {
  screen: ScreenSpec['id'];
  spot: ProjectorSpot;
  pos: Vec3;
  target: Vec3;
  throw: number; // from the screen, along the floor
  lumens: string;
  base: number; // the floor under it: the stage's, or the hall's
};
export type Speaker =
  | { id: string; kind: 'stand' | 'delay'; pos: Vec3 }
  | { id: string; kind: 'array'; pos: Vec3; boxes: number; top: number; bottom: number; flown: boolean };
export type TrussLine = {
  id: 'front' | 'back' | 'far';
  x0: number;
  x1: number;
  z: number;
  h: number;
  towers: number[]; // x of each tower; empty when the truss is flown
  flown: boolean;
};
export type FixtureRole = 'front' | 'far' | 'back' | 'mover' | 'uplight';
// `move` is the name its place is kept under: its own, or one shared with the light that is its pair on the other side.
export type Fixture = {
  id: string;
  move: string;
  role: FixtureRole;
  pos: Vec3;
  target: Vec3;
  on: 'truss' | 'ceiling' | 'wall' | 'floor';
};
export type CameraSpot = { id: string; pos: Vec3; target: Vec3; where: 'back' | 'right' | 'left' }; // a tripod, or a wall
export type Desk = { x: number; z: number; width: number; depth: number; operators: number };
export type Item = { group: ItemGroup; name: string; qty: number; note?: string };
export type ItemGroup =
  'Staging' | 'Seating' | 'Video' | 'Audio' | 'Lighting' | 'Truss and rigging' | 'Desk and power' | 'Crew';

export type Analysis = {
  stage: { on: boolean; width: number; depth: number; height: number; backZ: number; frontZ: number };
  lectern: { x: number; z: number } | null;
  panel: { table: { x: number; z: number; w: number; d: number } | null; seats: Chair[]; mics: Vec3[] } | null;
  screens: ScreenSpec[];
  projectors: Projector[];
  speakers: Speaker[];
  subs: Vec3[];
  monitors: Vec3[];
  cameras: CameraSpot[];
  trusses: TrussLine[];
  fixtures: Fixture[];
  trim: number; // the height of the front and back truss
  desk: Desk | null;
  seating: {
    chairs: Chair[];
    tables: EventTable[];
    capacity: number; // how many fit
    seated: number; // how many the plan seats (standing guests included)
    first: number | null; // stage edge to the first chair
    farthest: number; // the screen to the farthest guest
    deep: number; // stage edge to the last guest
  };
  items: Item[];
  notes: string[]; // things the client should know about this plan
  warnings: string[]; // things to check, for us
};

const rectAt = (x: number, z: number, w: number, d: number): Rect => ({
  x0: x - w / 2,
  x1: x + w / 2,
  z0: z - d / 2,
  z1: z + d / 2,
});
// where something was dragged to, or nothing
type Move = readonly [number, number] | null;
// the name of a chair or a table: where the plan would put it, in centimetres
const spotId = (kind: 'c' | 't', x: number, z: number) => `${kind}${Math.round(x * 100)},${Math.round(z * 100)}`;
const overlaps = (a: Rect, b: Rect) => a.x0 < b.x1 && a.x1 > b.x0 && a.z0 < b.z1 && a.z1 > b.z0;
// how far a circle reaches into a rectangle
const hits = (x: number, z: number, r: number, b: Rect) =>
  Math.hypot(x - clamp(x, b.x0, b.x1), z - clamp(z, b.z0, b.z1)) < r;

// The recommended width of a picture for guests sitting `far` metres away.
const recommended = (far: number, viewing: number) =>
  clamp((far / viewing) * (16 / 9), rules.screenWidth[0], rules.screenWidth[1]);

function screenSize(
  kind: 'projection' | 'led',
  chosen: number | null,
  want: number,
  maxWidth: number,
  top: number,
  minBottom: number,
  bottom: number,
) {
  let w = Math.min(chosen ?? want, maxWidth, (top - minBottom) * (16 / 9));
  if (w < 1.5) return null;
  let h = (w * 9) / 16;
  let panels: [number, number] | null = null;
  if (kind === 'led') {
    const cab = rules.ledPanel;
    panels = [Math.max(3, Math.floor((w + 0.01) / cab)), Math.max(2, Math.floor((h + 0.01) / cab))];
    w = panels[0] * cab;
    h = panels[1] * cab;
  }
  const low = clamp(bottom, minBottom, Math.max(minBottom, top - h));
  return { w: round2(w), h: round2(h), y: round2(low + h / 2), panels };
}

const lumensFor = (w: number) => (w < 3.7 ? '7,000' : w < 5.5 ? '10,000' : w < 7.3 ? '15,000' : '20,000+');

// The front truss, or the front lights hung in its place, as a projector sees it: where it is along the hall, how low
// and how high it reaches, half its width, and whether it stands on towers.
export type Rig = { z: number; low: number; high: number; half: number; towers: boolean };

// Does it stand in the light from a projector to its screen?
export function shades(
  rig: Rig,
  from: Vec3,
  s: { x: number; y: number; z: number; width: number; height: number },
): boolean {
  const t = (rig.z - s.z) / (from[2] - s.z); // 0 at the screen, 1 at the projector
  if (!(t > 0 && t < 1)) return false;
  const at = (a: number, b: number) => a + (b - a) * t;
  const left = at(s.x - s.width / 2, from[0]);
  const right = at(s.x + s.width / 2, from[0]);
  const low = at(s.y - s.height / 2, from[1]);
  const high = at(s.y + s.height / 2, from[1]);
  const reaches = (x: number, half: number) => right > x - half && left < x + half;
  if (reaches(0, rig.half + 0.15) && high > rig.low && low < rig.high) return true;
  return rig.towers && low < rig.high && [-rig.half, rig.half].some((x) => reaches(x, 0.17));
}

// Evenly spaced places along a length centred on zero.
const spread = (n: number, span: number) =>
  Array.from({ length: n }, (_, i) => round2((span * (i + 0.5)) / n - span / 2));

export function analyze(plan: EventPlan): Analysis {
  const notes: string[] = [];
  const warnings: string[] = [];
  const { length: L, width: W, height: H, unit } = plan;
  const len = (m: number) => formatLength(m, unit);
  const sh = plan.stage ? plan.stageHeight : 0;
  const sw = plan.stageWidth;
  const sd = plan.stageDepth;
  const halfL = L / 2;
  const halfW = W / 2;
  const videoOn = plan.screen !== 'none' || plan.sides !== 'none' || plan.cameras > 0;
  const lightsOn = plan.front + plan.far + plan.back + plan.movers + plan.uplights > 0;
  const soundOn = plan.sound !== 'none';
  // Where something was dragged to, if it was; and a place kept inside what the thing may reach (when there is no such
  // place, the thing stays where the plan puts it).
  const moved = (name: string): Move =>
    Object.prototype.hasOwnProperty.call(plan.moves, name) ? plan.moves[name] : null;
  const within = (v: number, lo: number, hi: number) => (lo <= hi ? round2(clamp(v, lo, hi)) : null);
  const putAt = (
    m: Move,
    x: number,
    z: number,
    xs: readonly [number, number],
    zs: readonly [number, number],
  ): [number, number] => (m ? [within(m[0], xs[0], xs[1]) ?? x, within(m[1], zs[0], zs[1]) ?? z] : [x, z]);

  // ---- the stage, and the free depth behind it
  let behind = plan.drape ? 0.5 : 0.35;
  if (plan.screen === 'led') behind = Math.max(behind, 1);
  if (plan.screen === 'projection' && plan.projector === 'rear') {
    const w = plan.screenWidth ?? Math.min(sw, recommended(L - 2, rules.viewing.centre));
    behind = Math.max(behind, rules.throwRear * w + 0.4);
  }
  const room = Math.max(0.35, Math.min(L * 0.35, L - sd - 4.6));
  const crampedBehind = behind > room + 0.01;
  behind = round2(Math.min(behind, room));
  const backZ = round2(-halfL + behind);
  const frontZ = round2(backZ + sd);
  const depth = round2(halfL - frontZ); // the audience, from the stage edge to the back wall
  const stage = { on: plan.stage, width: sw, depth: sd, height: sh, backZ, frontZ };

  // ---- the technical desk
  const disciplines = Number(soundOn) + Number(videoOn) + Number(lightsOn);
  let desk: Desk | null = null;
  if (plan.tech) {
    const deskWidth = round2(disciplines >= 2 ? rules.desk.width * 2 : rules.desk.width);
    const half = deskWidth / 2;
    const usual = {
      back: [0, halfL - 1.75],
      corner: [-halfW + half + 0.6, halfL - 1.75],
      middle: [0, frontZ + depth * 0.55],
    }[plan.techSpot];
    desk = {
      x: round2(clamp(plan.techX ?? usual[0], -halfW + half + 0.15, halfW - half - 0.15)),
      z: round2(clamp(plan.techZ ?? usual[1], frontZ + 2.4, halfL - 1.45)),
      width: deskWidth,
      depth: rules.desk.depth,
      operators: Math.max(1, disciplines),
    };
  }
  const deskBlock: Rect[] = desk
    ? [{ x0: desk.x - desk.width / 2 - 0.35, x1: desk.x + desk.width / 2 + 0.35, z0: desk.z - 1.05, z1: desk.z + 1.35 }]
    : [];

  // The farthest guest sizes the screens: where the chairs or tables will be, or the back of the hall without any.
  const screenZ = round2(backZ - 0.12);
  const reach = halfL - rules.backMargin - screenZ;
  const draft = seat(plan, { frontZ, depth, blocked: deskBlock });
  const viewer =
    Math.max(
      0,
      ...draft.chairs.map((c) => Math.hypot(c.x, c.z - screenZ)),
      ...(plan.seating === 'standing' ? [] : draft.tables.map((t) => Math.hypot(t.x, t.z - screenZ))),
    ) || reach;

  // How far from the stage the guests reach. The loudspeakers are sized to that, not to the length of the hall.
  const deep =
    plan.seating === 'none'
      ? depth
      : plan.seating === 'standing'
        ? Math.min(depth, 1 + (draft.seated * rules.cocktail.perPerson) / Math.max(1, W - 2 * rules.sideMargin))
        : Math.max(0, ...draft.chairs.map((c) => c.z - frontZ), ...draft.tables.map((t) => t.z - frontZ));

  // ---- truss height
  const frontTruss = plan.front > 0 && plan.frontOn === 'truss';
  const backTruss = plan.back > 0 && plan.backOn === 'truss';
  const wanted = plan.screenWidth ?? Math.min(sw, recommended(viewer, rules.viewing.centre));
  // high enough over the stage, and clear of the top of the screen behind it
  const over = plan.panel === 'none' ? 0.8 : 1.1; // from the stage to the bottom of the screen
  // from the back of the hall the picture passes where the front lights hang, so the screen has to stay under them
  const underFront =
    plan.front > 0 && plan.frontOn !== 'walls' && plan.projector === 'back' && plan.screen === 'projection';
  const above = underFront ? 0.6 : 0.35; // from the top of the screen to the truss
  const clear = plan.screen !== 'none' && (plan.back > 0 || underFront) ? sh + over + (wanted * 9) / 16 + above : 0;
  const auto = Math.min(H - 0.4, Math.max(sh + 3.6, 4.5, Math.min(clear, 7)));
  const trim = round2(clamp(plan.trussHeight ?? auto, Math.min(2.4, H - 0.4), H - 0.3));
  if ((frontTruss || backTruss) && trim < sh + 2.6)
    notes.push(
      `The ceiling is low for a truss over a stage of this height (truss at ${len(trim)}). A lower stage, or lights on the side walls, would work better.`,
    );

  // How far each truss reaches. The line arrays hang beyond its ends and the side screens beyond those, so that nothing
  // stands inside anything else.
  const span = round2(clamp(sw + 2.4, 4, W - 0.8));
  const trussHalf = frontTruss || backTruss ? span / 2 : 0;
  const overStage = plan.front > 0 && plan.frontOn !== 'walls'; // lights that hang as wide as a truss
  const arrayX = Math.min(Math.max(sw / 2 + 0.6, overStage ? span / 2 + 0.55 : 0), halfW - 0.45);

  // where whoever talks stands, and the line of light over the front of the stage, at 45° ahead of them
  const talentZ = frontZ - Math.min(1.2, sd * 0.4);
  const talentY = sh + 1.6;
  const frontZl = round2(clamp(talentZ + (trim - talentY), frontZ + 1.2, halfL - 1.5));
  const farZ = halfL - 0.5; // the rear truss, and the height a projector hangs under it
  const farY = Math.min(trim, H - 0.4) - 0.35;
  // what of the front lighting a projector has to look past
  const rig: Rig | null =
    plan.front > 0 && plan.frontOn !== 'walls'
      ? {
          z: frontZl,
          low: round2(trim - (frontTruss && plan.mount === 'hung' ? 0.55 : 0.25)),
          high: round2(trim + (frontTruss && plan.mount === 'top' ? 0.55 : 0.25)),
          half: span / 2,
          towers: frontTruss && plan.trussHold === 'towers',
        }
      : null;

  // ---- screens
  const screens: ScreenSpec[] = [];
  if (plan.screen !== 'none') {
    const open = Math.min(H - 0.35, plan.back > 0 ? trim - 0.35 : H - 0.35);
    let top = open;
    if (underFront && rig) {
      // the beam climbs from the screen to the rear truss, so the screen sits a little lower than the front one
      const t = (rig.z - screenZ) / (farZ - screenZ);
      top = Math.min(open, (rig.low - 0.05 - farY * t) / (1 - t));
    }
    if (top < open - 0.2)
      notes.push(
        `From the back of the hall the picture passes under the front ${plan.frontOn === 'truss' ? 'truss' : 'lights'}, so the screen sits lower. Front lights on the side walls would free it.`,
      );
    const most = plan.screen === 'led' ? Math.min(sw + 1, W - 1) : Math.min(sw, W - 1);
    const size = screenSize(
      plan.screen,
      plan.screenWidth,
      recommended(viewer, rules.viewing.centre),
      most,
      top,
      sh + 0.45,
      sh + 1.2,
    );
    if (size) {
      screens.push({
        id: 'centre',
        kind: plan.screen,
        x: 0,
        y: size.y,
        z: screenZ,
        width: size.w,
        height: size.h,
        rot: 0,
        panels: size.panels,
      });
      const bottom = size.y - size.h / 2;
      if (plan.panel !== 'none' && bottom < sh + 1)
        notes.push(
          `Under this ceiling the screen hangs low, so the people on the panel cover its lower part.${plan.stage ? ' A lower stage would help.' : ''}`,
        );
      else if (plan.seating !== 'none' && bottom < rules.screenClear)
        notes.push(
          `Under this ceiling the bottom of the screen is below ${len(rules.screenClear)}, so guests further back see it between heads.`,
        );
    } else notes.push('There is no room for a screen above this stage under this ceiling.');
  }
  if (plan.sides !== 'none') {
    // beside the stage, clear of the loudspeakers and of the truss towers
    const inner = Math.max(
      sw / 2 + (soundOn ? 1.25 : 0.7),
      plan.sound === 'array' ? arrayX + 0.65 : 0,
      trussHalf ? trussHalf + 0.45 : 0,
    );
    const free = halfW - 0.2 - inner;
    // when they are the only screens, they are what everyone watches, so they are as large as a middle screen would be
    const view = plan.screen === 'none' ? rules.viewing.centre : rules.viewing.side;
    const size =
      free < 1.8
        ? null
        : screenSize(
            plan.sides,
            plan.sideWidth,
            Math.min(6, recommended(viewer, view)),
            Math.min(free, 8),
            H - 0.35,
            1.5,
            2,
          );
    if (size && size.w >= 1.8) {
      for (const side of [-1, 1] as const) {
        screens.push({
          id: side < 0 ? 'left' : 'right',
          kind: plan.sides,
          x: side * round2(inner + size.w / 2),
          y: size.y,
          // set back, near the line of the middle screen, so a projector in front of it is not among the chairs
          z: round2(backZ + Math.min(0.6, sd * 0.2)),
          width: size.w,
          height: size.h,
          rot: -side * 0.17,
          panels: size.panels,
        });
      }
    } else
      notes.push(
        'The hall is too narrow for screens beside this stage. A wider hall or a narrower stage would fit them.',
      );
  }

  // ---- loudspeakers
  // where the plan puts them; they are set where they were dragged to after the guests are seated
  const speakersBase: Speaker[] = [];
  if (plan.sound === 'stands') {
    const x = Math.min(sw / 2 + 0.55, halfW - 0.45);
    for (const side of [-1, 1])
      speakersBase.push({
        id: `sp${speakersBase.length}`,
        kind: 'stand',
        pos: [side * round2(x), 2.2, round2(frontZ + 0.3)],
      });
  }
  if (plan.sound === 'array') {
    const flown = H >= 4.5;
    let boxes = clamp(Math.ceil(deep / 3.2), 4, 12);
    let top: number;
    if (flown) {
      top = Math.min(H - 0.35, Math.max(sh + 4, rules.array.clear + boxes * rules.array.box + 0.2));
      boxes = Math.max(3, Math.min(boxes, Math.floor((top - rules.array.clear) / rules.array.box + 1e-6)));
    } else {
      boxes = 3;
      top = Math.min(H - 0.2, rules.array.clear + 0.4);
      notes.push('The ceiling is too low to fly line arrays, so they stand on lifting towers, with fewer boxes.');
    }
    top = round2(top);
    const bottom = round2(top - boxes * rules.array.box);
    for (const side of [-1, 1])
      speakersBase.push({
        id: `sp${speakersBase.length}`,
        kind: 'array',
        pos: [side * round2(arrayX), round2((top + bottom) / 2), round2(frontZ + 0.2)],
        boxes,
        top,
        bottom,
        flown: flown && plan.trussHold === 'flown',
      });
  }
  if (soundOn && plan.delays && deep > rules.delayFrom) {
    const z = round2(frontZ + deep * 0.6);
    for (const side of [-1, 1])
      speakersBase.push({
        id: `sp${speakersBase.length}`,
        kind: 'delay',
        pos: [side * round2(halfW - 0.25), round2(Math.min(3.2, H - 0.4)), z],
      });
  }

  const subs: Vec3[] = [];
  if (soundOn && plan.subs > 0) {
    const perSide = plan.subs / 2;
    const columns = Math.max(1, Math.floor(sw / 2 / (rules.sub.w + 0.07)));
    for (const side of [-1, 1])
      for (let i = 0; i < perSide; i++) {
        const x = side * (sw / 2 - rules.sub.w / 2 - 0.05 - (i % columns) * (rules.sub.w + 0.07));
        // dragged, a subwoofer stands on the floor by the stage edge, not on the stack
        const m = moved(`sub${subs.length}`);
        const [px, pz] = putAt(
          m,
          round2(x),
          round2(frontZ + rules.sub.d / 2 + 0.08),
          [-(halfW - 0.5), halfW - 0.5],
          [frontZ + rules.sub.d / 2 + 0.05, frontZ + 1.6],
        );
        subs.push([px, m ? 0 : round2(Math.floor(i / columns) * rules.sub.h), pz]);
      }
  }

  // ---- what stands on the stage
  let lectern =
    plan.lectern === 'none'
      ? null
      : {
          x: round2(plan.lectern === 'center' ? 0 : (plan.lectern === 'left' ? -1 : 1) * Math.max(0.5, sw / 2 - 0.8)),
          z: round2(frontZ - Math.min(0.85, sd / 2)),
        };
  // dragged, it stays on the stage, with room behind it for whoever speaks
  if (lectern) {
    const [x, z] = putAt(
      moved('lectern'),
      lectern.x,
      lectern.z,
      [-(sw / 2 - 0.4), sw / 2 - 0.4],
      [backZ + 0.6, frontZ - 0.3],
    );
    lectern = { x, z };
  }

  const monitors: Vec3[] = [];
  if (soundOn && plan.monitors > 0) {
    const places = plan.monitors === 2 ? [-0.2, 0.2] : [-0.34, -0.13, 0.13, 0.34];
    for (const k of places) {
      const [x, z] = putAt(
        moved(`mon${monitors.length}`),
        round2(k * sw),
        round2(frontZ - 0.32),
        [-(sw / 2 - 0.35), sw / 2 - 0.35],
        [backZ + 0.4, frontZ - 0.25],
      );
      monitors.push([x, sh, z]);
    }
  }

  let panel: Analysis['panel'] = null;
  if (plan.panel !== 'none') {
    const spacing = plan.panel === 'table' ? 0.75 : 1.05;
    const free = sw - (lectern ? 1.7 : 0.5);
    const n = Math.max(1, Math.min(plan.panelSeats, Math.floor(free / spacing)));
    if (n < plan.panelSeats) notes.push(`This stage has room for ${n} panel seats. A wider stage takes more.`);
    const shift = plan.lectern === 'left' ? 0.55 : plan.lectern === 'right' ? -0.55 : 0;
    const w = n * spacing + 0.1;
    const room = Math.max(0, (sw - w) / 2);
    // dragged, the whole group goes: the table, its chairs and its microphones
    const [cx, z] = putAt(
      moved('panel'),
      round2(clamp(shift, -room, room)),
      round2(frontZ - clamp(sd * 0.5, 0.8, 2.4)),
      [-room, room],
      plan.panel === 'table' ? [backZ + 1, frontZ - 0.45] : [backZ + 0.55, frontZ - 0.45],
    );
    const xs = Array.from({ length: n }, (_, i) => round2(cx + (i - (n - 1) / 2) * spacing));
    const table = plan.panel === 'table' ? { x: cx, z, w: round2(w), d: 0.6 } : null;
    panel = {
      table,
      seats: xs.map((x) => ({ x, z: round2(z - (table ? 0.55 : 0)), rot: 0 })),
      mics: table ? xs.map((x): Vec3 => [x, round2(sh + 0.76), round2(z - 0.08)]) : [],
    };
  }

  // ---- truss and lights
  const flown = plan.trussHold === 'flown';
  const truss = (id: TrussLine['id'], z: number, s: number, h: number, hung = flown): TrussLine => ({
    id,
    x0: round2(-s / 2),
    x1: round2(s / 2),
    z: round2(z),
    h: round2(h),
    towers: hung ? [] : [round2(-s / 2), round2(s / 2)],
    flown: hung,
  });
  const fabric = screens.filter((s) => s.kind === 'projection');
  // each screen has a projector place of its own: one for the screen behind the stage, one for the screens at the sides
  const spotOf = (s: ScreenSpec): ProjectorSpot => (s.id === 'centre' ? plan.projector : plan.sideProjector);
  // Projectors on a truss: the front one reaches to the side screens, the other stands against the back wall, where the
  // lights from the back of the hall hang with them.
  const onFront = fabric.filter((s) => spotOf(s) === 'truss');
  const onBack = fabric.filter((s) => spotOf(s) === 'back');
  const farTruss = plan.far > 0 && (plan.farOn === 'truss' || onBack.length > 0);
  // on the rear truss each projector hangs near the middle, or further out where the front truss would be in its light
  const rearX = onBack.map((s) => {
    const xs = [0.35, 0.5, 0.65, 0.8, 1].map((share) => round2(clamp(s.x * share, 0.7 - halfW, halfW - 0.7)));
    return xs.find((x) => !(rig && shades(rig, [x, farY, farZ], s))) ?? xs[0];
  });
  const farSpan = round2(clamp(Math.max(sw, 6, ...rearX.map((x) => 2 * Math.abs(x) + 0.6)), 4, W - 0.8));
  let frontHalf = span / 2;
  let frontFlown = flown;
  if (onFront.length) {
    frontHalf = Math.max(frontHalf, ...onFront.map((s) => Math.abs(s.x) + 0.3));
    const outer = Math.max(0, ...onFront.filter((s) => s.id !== 'centre').map((s) => Math.abs(s.x) + s.width / 2));
    if (outer > 0 && !flown) {
      if (outer + 0.35 <= halfW - 0.45) frontHalf = Math.max(frontHalf, outer + 0.35);
      else {
        frontFlown = true; // towers beside these screens would stand in front of the picture
        warnings.push(
          'The front truss hangs from the venue’s points, because towers would stand in front of the side screens.',
        );
      }
    }
    frontHalf = Math.min(frontHalf, halfW - 0.4);
  }
  // a truss that only carries projectors stands a step behind the front lights, so neither is in the other’s way
  const frontLineZ = frontTruss ? frontZl : Math.min(frontZl + (plan.front > 0 ? 1.2 : 0), halfL - 1.5);
  const trusses: TrussLine[] = [];
  if (frontTruss || onFront.length) trusses.push(truss('front', frontLineZ, round2(frontHalf * 2), trim, frontFlown));
  if (backTruss) trusses.push(truss('back', backZ + 0.35, span, trim));
  if (farTruss || onBack.length) trusses.push(truss('far', farZ, farSpan, Math.min(trim, H - 0.4)));
  // where the projectors hang on each truss
  const farHalf = farSpan / 2 - 0.3;
  const hungAt: Record<TrussLine['id'], number[]> = {
    front: onFront.map((s) => s.x),
    back: [],
    far: rearX.map((x) => round2(clamp(x, -farHalf, farHalf))),
  };

  const fixtures: Fixture[] = [];
  const hangAt = (t: TrussLine) => round2(t.h + (plan.mount === 'hung' ? -0.34 : 0.34));
  // Where each light looks: the front and far ones at whoever stands downstage, the back ones down onto their
  // shoulders, the moving heads over the audience.
  const lookAt = (role: FixtureRole, x: number): Vec3 => {
    if (role === 'back') return [round2(x * 0.8), round2(sh + 1.2), round2(talentZ + 0.4)];
    if (role === 'mover') return [round2(x * 1.5), 0.6, round2(Math.min(halfL - 1, frontZ + depth * 0.35))];
    return [round2(x * (role === 'far' ? 0.5 : 0.7)), round2(talentY), round2(talentZ)];
  };
  // A light is named by its kind and its place in the row. The one that makes it is told where the light was dragged to,
  // if it was; a pair on two sides is dragged together, and keeps its place under one name.
  const seen: Record<FixtureRole, number> = { front: 0, far: 0, back: 0, mover: 0, uplight: 0 };
  const add = (role: FixtureRole, make: (m: Move) => Pick<Fixture, 'pos' | 'target' | 'on'> & { move?: string }) => {
    const id = `${role}${seen[role]++}`;
    fixtures.push({ id, move: id, role, ...make(moved(id)) });
  };

  // lights that go on a truss are spread along it together, so that two kinds never land in one place
  const onTruss: Record<TrussLine['id'], FixtureRole[]> = { front: [], back: [], far: [] };
  const interleave = (a: FixtureRole[], b: FixtureRole[]) => {
    const out: FixtureRole[] = [];
    const total = a.length + b.length;
    let i = 0;
    let j = 0;
    for (let k = 0; k < total; k++) {
      const wantB = j < b.length && (i >= a.length || (j + 0.5) / b.length <= (i + 0.5) / a.length);
      out.push(wantB ? b[j++] : a[i++]);
    }
    return out;
  };
  if (frontTruss) onTruss.front = Array(plan.front).fill('front');
  if (backTruss) onTruss.back = Array(plan.back).fill('back');
  if (farTruss) onTruss.far = Array(plan.far).fill('far');
  const movers: FixtureRole[] = Array(plan.movers).fill('mover');
  const moversOn: TrussLine['id'] | null = backTruss ? 'back' : frontTruss ? 'front' : null;
  if (moversOn) onTruss[moversOn] = interleave(onTruss[moversOn], movers);
  for (const t of trusses) {
    const roles = onTruss[t.id];
    spread(roles.length, t.x1 - t.x0 - 0.3).forEach((x, i) => {
      const role = roles[i];
      // a light that would hang where a projector does moves over
      const home = round2(hungAt[t.id].reduce((v, p) => (Math.abs(v - p) < 0.45 ? p + (v < p ? -0.45 : 0.45) : v), x));
      // dragged, it slides along the truss
      add(role, (m) => {
        const at = m ? (within(m[0], t.x0 + 0.2, t.x1 - 0.2) ?? home) : home;
        return { pos: [at, hangAt(t), t.z], target: lookAt(role, at), on: 'truss' };
      });
    });
  }
  if (!moversOn && plan.movers > 0) {
    // no truss to carry them: moving heads stand on the floor of the stage, upstage
    spread(plan.movers, sw - 0.8).forEach((x) =>
      add('mover', (m) => {
        const [px, pz] = putAt(m, x, round2(backZ + 0.3), [-(sw / 2 - 0.3), sw / 2 - 0.3], [backZ + 0.3, frontZ - 0.5]);
        return {
          pos: [px, round2(sh + 0.28), pz],
          target: [round2(px * 1.5), round2(Math.min(H - 0.5, sh + 3)), round2(Math.min(halfL - 1, frontZ + 3))],
          on: 'floor',
        };
      }),
    );
  }
  // Lights off the truss hang from the ceiling or are fixed to a wall; dragged, they slide over the ceiling or along
  // the wall.
  if (plan.frontOn === 'ceiling')
    spread(plan.front, span).forEach((x) =>
      add('front', (m) => {
        const [px, pz] = putAt(m, x, frontZl, [-(halfW - 0.3), halfW - 0.3], [frontZ + 0.6, halfL - 0.5]);
        return { pos: [px, trim, pz], target: lookAt('front', px), on: 'ceiling' };
      }),
    );
  if (plan.frontOn === 'walls')
    for (let i = 0; i < plan.front; i++) {
      // on both side walls in turn, each pair a little further from the stage than the last; a pair is dragged together
      const side = i % 2 === 0 ? -1 : 1;
      const pair = `fw${Math.floor(i / 2)}`;
      add('front', () => {
        const home = round2(Math.min(halfL - 0.3, frontZl + Math.floor(i / 2) * 0.7));
        const m = moved(pair);
        return {
          pos: [
            side * round2(halfW - 0.15),
            round2(clamp(trim, sh + 2.6, H - 0.3)),
            m ? (within(m[1], frontZ + 0.6, halfL - 0.5) ?? home) : home,
          ],
          target: [side * round2(sw * 0.2), round2(talentY), round2(talentZ)],
          on: 'wall',
          move: pair,
        };
      });
    }
  if (!farTruss)
    spread(plan.far, Math.min(W - 1, Math.max(sw, 6))).forEach((x) =>
      add('far', (m) => {
        const z = round2(halfL - 0.15);
        const [px] = putAt(m, x, z, [-(halfW - 0.5), halfW - 0.5], [z, z]);
        return { pos: [px, round2(Math.min(3.8, H - 0.3)), z], target: lookAt('far', px), on: 'wall' };
      }),
    );
  if (!backTruss)
    spread(plan.back, span).forEach((x) =>
      add('back', (m) => {
        const [px, pz] = putAt(m, x, round2(backZ + 0.35), [-(halfW - 0.3), halfW - 0.3], [backZ - 0.2, frontZ - 0.5]);
        return { pos: [px, trim, pz], target: lookAt('back', px), on: 'ceiling' };
      }),
    );
  const middle = screens.find((s) => s.id === 'centre');
  if (plan.uplights > 0) {
    // Along the drape behind the stage first: in front of it and clear of the screen, so they light the cloth and not
    // the picture. The rest go down the side walls. Whatever stands on the left stands on the right too, in the same
    // place, and dragging one drags its pair.
    const cloth = plan.drape ? drapeZ(plan, backZ) : -halfL + 0.05;
    const reach = (plan.drape ? drapeWidth(plan) : Math.min(W - 0.4, sw + 4)) / 2 - 0.15;
    const keep = middle ? middle.width / 2 + 0.3 : 0;
    const each = plan.uplights / 2;
    const wanted = each <= 2 ? each : Math.ceil(each / 2);
    const fit = (length: number) => (length > 0 ? Math.floor(length / 0.35) + 1 : 0);
    const atBack = Math.min(wanted, keep ? fit(reach - keep) : Math.floor(fit(2 * reach) / 2));
    const between = (n: number, from: number, to: number) =>
      Array.from({ length: n }, (_, i) => round2(from + ((to - from) * (i + 0.5)) / n));
    // the left ones from the outside in; the right ones are the same, turned round
    const left = keep ? between(atBack, -reach, -keep) : spread(2 * atBack, 2 * reach).slice(0, atBack);
    left.forEach((home, k) => {
      const pair = `up${k}`;
      const m = moved(pair);
      const x = m ? (within(-Math.abs(m[0]), -reach, -(keep || 0.2)) ?? home) : home;
      for (const side of [-1, 1])
        add('uplight', () => ({
          pos: [side < 0 ? x : round2(-x), 0.14, round2(cloth + 0.15)],
          target: [side < 0 ? x : round2(-x), Math.min(H, 3.6), round2(cloth)],
          on: 'floor',
          move: pair,
        }));
    });
    const rest = each - atBack;
    for (let p = 0; p < rest; p++) {
      const pair = `uw${p}`;
      const home = round2(-halfL + 1 + (p + 0.5) * ((L * 0.6) / rest));
      const m = moved(pair);
      const z = m ? (within(m[1], -halfL + 0.8, halfL - 0.8) ?? home) : home;
      for (const side of [-1, 1])
        add('uplight', () => ({
          pos: [side * round2(halfW - 0.2), 0.14, z],
          target: [side * round2(halfW - 0.02), Math.min(H, 3.6), z],
          on: 'floor',
          move: pair,
        }));
    }
  }

  // ---- cameras
  const camerasBase: CameraSpot[] = [];
  const aim: Vec3 = lectern ? [lectern.x, sh + 1.4, lectern.z] : [0, sh + 1.4, round2(frontZ - sd / 2)];
  // one on a tripod at the very back of the hall, clear of the desk and the truss towers; the others on brackets on
  // the side walls
  if (plan.cameras >= 1) {
    const z = round2(halfL - 0.8);
    const towers = trusses.flatMap((t) => (Math.abs(t.z - z) < 1 ? t.towers : []));
    const free = (x: number) =>
      Math.abs(x) <= halfW - 0.45 &&
      towers.every((t) => Math.abs(t - x) > 0.8) &&
      !(desk && Math.abs(desk.z - z) < 1.6 && Math.abs(desk.x - x) < desk.width / 2 + 0.55);
    const beside = desk ? [desk.x + desk.width / 2 + 0.7, desk.x - desk.width / 2 - 0.7] : [];
    const x = [2.7, -2.7, 1.8, -1.8, ...beside, halfW - 0.5, 0.5 - halfW, 0].find(free) ?? halfW - 0.5;
    camerasBase.push({ id: 'cam0', where: 'back', pos: [round2(x), 1.8, z], target: aim });
  }
  for (const side of [1, -1].slice(0, Math.max(0, plan.cameras - 1)))
    camerasBase.push({
      id: `cam${camerasBase.length}`,
      where: side > 0 ? 'right' : 'left',
      pos: [side * round2(halfW - 0.2), round2(Math.min(2.8, H - 0.3)), round2(Math.min(frontZ + 3.4, halfL - 1))],
      target: aim,
    });

  // ---- projectors
  const frontLine = trusses.find((t) => t.id === 'front');
  const farLine = trusses.find((t) => t.id === 'far');
  // One projector: where the plan puts it, or where it was dragged to, kept to what its kind of place allows. Hung from
  // the ceiling it goes anywhere over the hall; on a truss it slides along it; on a cart it stands off the stage.
  const projectorFor = (s: ScreenSpec, m: Move): Projector => {
    const spot = spotOf(s);
    let pos: Vec3;
    let base = 0;
    if (spot === 'rear') {
      const home = round2(Math.max(-halfL + 0.25, s.z - rules.throwRear * s.width));
      const [x, z] = putAt(
        m,
        s.x,
        home,
        [s.x - s.width / 2 + 0.3, s.x + s.width / 2 - 0.3],
        [-halfL + 0.25, s.z - 0.5],
      );
      pos = [x, s.y, z];
    } else if (spot === 'floor') {
      // on the floor, or on the stage, right under the screen
      let x = s.x;
      let z = s.z + clamp(rules.throwFloor * s.width, 0.5, 2.5);
      if (Math.abs(s.x) < sw / 2) z = Math.min(z, Math.max(s.z + 0.4, frontZ - 0.25));
      if (m) {
        x = within(m[0], s.x - s.width / 2, s.x + s.width / 2) ?? x;
        z = within(m[1], s.z + 0.3, Math.abs(x) < sw / 2 ? Math.max(s.z + 0.4, frontZ - 0.25) : s.z + 3) ?? z;
      }
      base = plan.stage && Math.abs(x) < sw / 2 && z < frontZ ? sh : 0;
      pos = [x, round2(base + 0.12), round2(z)];
    } else if (spot === 'ceiling') {
      const up = H - 0.35;
      let x = s.x;
      let z = s.z + (plan.projectorThrow ?? rules.throwCeiling * s.width);
      // left to itself, it hangs on the stage side of the front lights, so they are never in its way
      if (plan.projectorThrow === null && rig && z > rig.z - 0.45 && shades(rig, [x, up, z], s)) z = rig.z - 0.45;
      z = round2(clamp(z, s.z + 1, halfL - 0.4));
      if (m) {
        x = within(m[0], -(halfW - 0.4), halfW - 0.4) ?? x;
        z = within(m[1], s.z + 1, halfL - 0.4) ?? z;
      }
      let y = up;
      // set beyond them by hand, it comes down far enough to look under them
      if (rig && shades(rig, [x, up, z], s)) {
        const top = s.y + s.height / 2;
        y = clamp(top + (rig.low - 0.05 - top) / ((rig.z - s.z) / (z - s.z)), 2.4, up);
      }
      pos = [x, round2(y), z];
    } else if (spot === 'truss' && frontLine) {
      const [x] = putAt(m, s.x, frontLine.z, [frontLine.x0 + 0.3, frontLine.x1 - 0.3], [frontLine.z, frontLine.z]);
      pos = [x, round2(frontLine.h - 0.35), frontLine.z];
    } else if (spot === 'back' && farLine) {
      const home = hungAt.far[onBack.indexOf(s)] ?? 0;
      const [x] = putAt(m, home, farLine.z, [farLine.x0 + 0.3, farLine.x1 - 0.3], [farLine.z, farLine.z]);
      pos = [x, round2(farLine.h - 0.35), farLine.z];
    } else {
      // a low cart in front of the screen: seated guests look over it, and it stands off the stage
      let x = s.x;
      let z = Math.max(Math.min(s.z + rules.throwNear * s.width, frontZ + 1.4), s.z + 1.5);
      if (Math.abs(s.x) < sw / 2 + 0.45) z = Math.max(z, frontZ + 0.6);
      z = Math.min(z, halfL - 0.4);
      if (m) {
        x = within(m[0], -(halfW - 0.4), halfW - 0.4) ?? x;
        z = within(m[1], Math.abs(x) < sw / 2 + 0.45 ? frontZ + 0.6 : s.z + 1, Math.min(frontZ + 4, halfL - 0.4)) ?? z;
      }
      pos = [x, rules.cart.lens, round2(z)];
    }
    return {
      screen: s.id,
      spot,
      pos,
      target: [s.x, s.y, s.z],
      throw: round2(Math.hypot(pos[0] - s.x, pos[2] - s.z)),
      lumens: lumensFor(s.width),
      base,
    };
  };
  const projectorsBase = fabric.map((s) => projectorFor(s, null));

  // ---- chairs and tables, clear of everything that stands on the floor
  // The guests are seated around what the plan puts on the floor, not around what was dragged: so a loudspeaker, a
  // camera or a cart that is moved leaves the chairs where they were.
  const blocked: Rect[] = [...deskBlock];
  const block = (x: number, z: number, w: number, d: number) => blocked.push(rectAt(x, z, w, d));
  for (const t of trusses) for (const x of t.towers) block(x, t.z, 1.1, 1.1);
  for (const s of speakersBase) if (s.kind !== 'delay') block(s.pos[0], s.pos[2], 1, 1);
  for (const c of camerasBase) if (c.where === 'back') block(c.pos[0], c.pos[2], 1, 1);
  for (const p of projectorsBase) if (p.spot === 'cart' || p.spot === 'floor') block(p.pos[0], p.pos[2], 0.9, 0.9);

  const placed = seat(plan, { frontZ, depth, blocked });
  const wished = plan.guests;
  if (plan.seating !== 'none' && wished !== null && wished > placed.capacity)
    notes.push(
      `Only ${placed.capacity} of ${wished} guests fit like this. Try a longer or wider hall, a shallower stage or another seating style.`,
    );

  // ---- what was dragged: set after the guests are seated
  const range = (lo: number, hi: number): readonly [number, number] => [lo, hi];
  // the nearest side screen: loudspeakers keep clear of it
  const clearOf = Math.min(
    halfW + 1,
    ...screens.filter((s) => s.id !== 'centre').map((s) => Math.abs(s.x) - s.width / 2),
  );
  const speakers = speakersBase.map((s): Speaker => {
    const m = moved(s.id);
    if (!m) return s;
    const [, y, z] = s.pos;
    if (s.kind === 'delay') {
      // along the wall it hangs on, among the guests
      const last = Math.max(frontZ + 2.5, frontZ + deep - 0.3);
      const [, nz] = putAt(m, s.pos[0], z, range(s.pos[0], s.pos[0]), range(frontZ + 2.5, last));
      return { ...s, pos: [s.pos[0], y, nz] };
    }
    // beside the stage, on the side it is dragged to, and never in front of a side screen
    const lo = sw / 2 + (s.kind === 'array' ? 0.5 : 0.4);
    const hi = Math.min(halfW - 0.45, clearOf - (s.kind === 'array' ? 0.65 : 0.4));
    const side = Math.sign(m[0]) || Math.sign(s.pos[0]) || 1;
    const x = within(Math.abs(m[0]), lo, hi);
    const nz = within(m[1], backZ + 0.5, frontZ + (s.kind === 'array' ? 0.8 : 1.2));
    return { ...s, pos: [x === null ? s.pos[0] : round2(side * x), y, nz ?? z] };
  });
  const cameras = camerasBase.map((c): CameraSpot => {
    const m = moved(c.id);
    if (!m) return c;
    const [x, z] =
      c.where === 'back'
        ? putAt(m, c.pos[0], c.pos[2], [-(halfW - 0.45), halfW - 0.45], [halfL - 0.95, halfL - 0.45])
        : putAt(m, c.pos[0], c.pos[2], range(c.pos[0], c.pos[0]), [frontZ + 1, halfL - 1]);
    return { ...c, pos: [x, c.pos[1], z] };
  });
  const projectors = fabric.map((s) => projectorFor(s, moved(`pj${s.id}`)));

  // Chairs and tables: a table takes its chairs along, unless a chair was dragged on its own.
  let seating = placed;
  if (Object.keys(plan.moves).some((name) => /^[ct][-0-9]/.test(name))) {
    const across: readonly [number, number] = [-(halfW - 0.3), halfW - 0.3];
    const along: readonly [number, number] = [frontZ + 0.6, halfL - 0.3];
    const carried = new Map<number, [number, number]>();
    const tables = placed.tables.map((t, k) => {
      const m = moved(t.id);
      if (!m) return t;
      const [x, z] = putAt(m, t.x, t.z, across, along);
      carried.set(k, [x - t.x, z - t.z]);
      return { ...t, x, z };
    });
    const chairs = placed.chairs.map((c) => {
      const own = c.id ? moved(c.id) : null;
      if (own) {
        const [x, z] = putAt(own, c.x, c.z, across, along);
        return { ...c, x, z };
      }
      const by = c.of === undefined ? undefined : carried.get(c.of);
      return by ? { ...c, x: round2(clamp(c.x + by[0], ...across)), z: round2(clamp(c.z + by[1], ...along)) } : c;
    });
    const nearest = Math.min(
      ...chairs.map((c) => c.z - rules.seat.size / 2),
      ...tables.map((t) => t.z - t.d / 2 - (t.kind === 'round' ? 0.55 : 0)),
    );
    seating = { ...placed, chairs, tables, first: placed.first === null ? null : round2(nearest - frontZ) };
  }
  const farthest = Math.max(
    0,
    ...seating.chairs.map((c) => Math.hypot(c.x, c.z - screenZ)),
    ...seating.tables.map((t) => Math.hypot(t.x, t.z - screenZ)),
  );

  // ---- what the projectors throw on the people on the stage and on the lights
  if (projectors.some((p) => p.spot === 'rear')) {
    const short = projectors.findIndex((p, i) => p.spot === 'rear' && p.throw < 0.6 * fabric[i].width);
    if (short >= 0)
      notes.push(
        `Rear projection needs about ${len(rules.throwRear * fabric[short].width)} behind the screen. A shorter hall would be better served by front projection or an LED wall.`,
      );
    if (crampedBehind && plan.projector === 'rear' && fabric.some((s) => s.id === 'centre'))
      warnings.push('Rear projection: confirm the depth behind the stage on site.');
  }
  if (rig && projectors.some((p, i) => p.spot !== 'rear' && shades(rig, p.pos, fabric[i])))
    notes.push(
      'The front truss or its lights would shade part of the picture. A projector nearer to the screen, screens at the sides or front lights on the side walls would avoid that.',
    );
  // whoever sits or stands on the stage between a projector and its screen throws a shadow on the picture
  const people = [
    ...(panel?.seats.map((c) => ({ x: c.x, z: c.z, top: sh + 1.3 })) ?? []),
    ...(lectern ? [{ x: lectern.x, z: lectern.z - 0.4, top: sh + 1.75 }] : []),
  ];
  const shadowed = projectors.find((p, i) => {
    const s = fabric[i];
    const low = s.y - s.height / 2;
    return people.some((q) => {
      const t = (q.z - s.z) / (p.pos[2] - s.z); // 0 at the screen, 1 at the projector
      if (!(t > 0 && t < 1)) return false;
      const across = s.x + (p.pos[0] - s.x) * t;
      return Math.abs(q.x - across) < (s.width / 2) * (1 - t) + 0.25 && q.top > low + (p.pos[1] - low) * t;
    });
  });
  if (shadowed)
    notes.push(
      `People on stage are in the projector’s light, so they would cast shadows on the screen. ${
        shadowed.spot === 'cart' || shadowed.spot === 'floor'
          ? 'A projector under the ceiling, rear projection or screens at the sides would avoid that.'
          : 'Rear projection, an LED wall or screens at the sides would avoid that.'
      }`,
    );

  const analysis: Analysis = {
    stage,
    lectern,
    panel,
    screens,
    projectors,
    speakers,
    subs,
    monitors,
    cameras,
    trusses,
    fixtures,
    trim,
    desk,
    seating: { ...seating, farthest: round2(farthest || reach), deep: round2(deep) },
    items: [],
    notes,
    warnings,
  };
  analysis.items = equipment(plan, analysis);
  check(plan, analysis);
  return analysis;
}

// ---------------------------------------------------------------- seating

type Area = { frontZ: number; depth: number; blocked: Rect[] };
type Seats = Omit<Analysis['seating'], 'farthest' | 'deep'>;

// Chairs or tables in the free floor in front of the stage, keeping an aisle down the middle of a wide hall.
function seat(plan: EventPlan, { frontZ, blocked }: Area): Seats {
  const halfW = plan.width / 2;
  const x0 = -halfW + rules.sideMargin;
  const x1 = halfW - rules.sideMargin;
  const z1 = plan.length / 2 - rules.backMargin;
  const aisle = x1 - x0 >= 7 ? rules.aisle : 0;
  const empty: Seats = { chairs: [], tables: [], capacity: 0, seated: 0, first: null };
  const clear = (r: Rect) => !blocked.some((b) => overlaps(r, b));
  const round = (x: number, z: number, r: number) => !blocked.some((b) => hits(x, z, r, b));
  // places across the hall, the nearest to the middle first: left and right of the aisle, or centred without one
  const across = (item: number, gap: number) => {
    const out: number[] = [];
    if (aisle) {
      for (let k = 0; ; k++) {
        const x = aisle / 2 + item / 2 + k * (item + gap);
        if (x + item / 2 > x1 + 1e-6) break;
        out.push(-x, x);
      }
    } else {
      const n = Math.floor((x1 - x0 + gap) / (item + gap));
      for (let i = 0; i < n; i++) out.push((i - (n - 1) / 2) * (item + gap));
      out.sort((a, b) => Math.abs(a) - Math.abs(b) || a - b);
    }
    return out.map(round2);
  };
  const wished = (capacity: number) => Math.min(plan.guests ?? capacity, capacity);

  if (plan.seating === 'none') return empty;

  if (plan.seating === 'rows') {
    const { width: sw, rowPitch, size } = rules.seat;
    const chairs: Chair[] = [];
    for (let z = frontZ + rules.firstRow; z + size / 2 <= z1 + 1e-6; z += rowPitch)
      for (const x of across(sw, 0))
        if (clear(rectAt(x, z, size, size)))
          chairs.push({ id: spotId('c', x, round2(z)), x, z: round2(z), rot: Math.PI });
    const taken = chairs.slice(0, wished(chairs.length));
    return {
      ...empty,
      chairs: taken,
      capacity: chairs.length,
      seated: taken.length,
      first: taken.length ? round2(taken[0].z - size / 2 - frontZ) : null,
    };
  }

  if (plan.seating === 'classroom') {
    const t = rules.classTable;
    const places: { table: EventTable; chairs: Chair[] }[] = [];
    for (let z = frontZ + rules.firstRow + 0.2; z + 0.9 <= z1 + 1e-6; z += t.rowPitch)
      for (const x of across(t.w, 0.03)) {
        if (!clear({ x0: x - t.w / 2, x1: x + t.w / 2, z0: z - t.d / 2, z1: z + 0.8 })) continue;
        places.push({
          table: { id: spotId('t', x, round2(z)), kind: 'class', x, z: round2(z), w: t.w, d: t.d },
          chairs: [-0.6, 0, 0.6].map((dx) => ({
            id: spotId('c', round2(x + dx), round2(z + 0.55)),
            x: round2(x + dx),
            z: round2(z + 0.55),
            rot: Math.PI,
          })),
        });
      }
    const capacity = places.length * t.seats;
    const guests = wished(capacity);
    const used = places.slice(0, Math.ceil(guests / t.seats));
    const chairs = used.flatMap((p, k) => p.chairs.map((c) => ({ ...c, of: k }))).slice(0, guests);
    return {
      chairs,
      tables: used.map((p) => p.table),
      capacity,
      seated: chairs.length,
      first: used.length ? round2(used[0].table.z - t.d / 2 - frontZ) : null,
    };
  }

  if (plan.seating === 'rounds' || plan.seating === 'cabaret') {
    const kind = rules.roundTable[plan.roundTable];
    const per = plan.seating === 'cabaret' ? kind.cabaret : kind.seats;
    const r = kind.d / 2 + 0.55; // the table with its chairs
    const places: EventTable[] = [];
    for (let z = frontZ + 1.4 + r; z + r <= z1 + 0.2; z += kind.d + 1.45)
      for (const x of across(2 * r, 0.4))
        if (round(x, z, r))
          places.push({ id: spotId('t', x, round2(z)), kind: 'round', x, z: round2(z), w: kind.d, d: kind.d });
    const capacity = places.length * per;
    const guests = wished(capacity);
    const tables = places.slice(0, Math.ceil(guests / per));
    const chairs: Chair[] = tables.flatMap((t, k) =>
      Array.from({ length: per }, (_, i) => {
        // cabaret leaves the side facing the stage open, so nobody has their back to it
        const a =
          plan.seating === 'cabaret' ? (i - (per - 1) / 2) * ((Math.PI * 1.1) / per) : (2 * Math.PI * (i + 0.5)) / per;
        const away = kind.d / 2 + 0.25;
        const cx = round2(t.x + Math.sin(a) * away);
        const cz = round2(t.z + Math.cos(a) * away);
        return { id: spotId('c', cx, cz), x: cx, z: cz, rot: a + Math.PI, of: k };
      }),
    );
    return {
      chairs,
      tables,
      capacity,
      seated: chairs.length,
      first: tables.length ? round2(tables[0].z - r - frontZ) : null,
    };
  }

  // standing: people between small high tables
  const c = rules.cocktail;
  const places: EventTable[] = [];
  for (let z = frontZ + 2.4; z + 0.6 <= z1 + 1e-6; z += c.pitch)
    for (const x of across(c.d, c.pitch - c.d))
      if (round(x, z, 0.7))
        places.push({ id: spotId('t', x, round2(z)), kind: 'cocktail', x, z: round2(z), w: c.d, d: c.d });
  const area = Math.max(0, x1 - x0) * Math.max(0, z1 - frontZ - 1);
  const capacity = Math.min(rules.maxGuests, Math.floor(area / c.perPerson));
  const guests = wished(capacity);
  return {
    chairs: [],
    tables: places.slice(0, Math.max(0, Math.ceil(guests / 12))),
    capacity,
    seated: guests,
    first: null,
  };
}

// ---------------------------------------------------------------- the equipment list

const plural = (n: number, one: string, many = `${one}s`) => (n === 1 ? one : many);

// Everything the plan needs, by department. This is the list the business gets; no brands or models, so we choose.
function equipment(plan: EventPlan, a: Analysis): Item[] {
  const items: Item[] = [];
  const add = (group: ItemGroup, name: string, qty: number, note?: string) => {
    if (qty > 0) items.push({ group, name, qty, note });
  };
  const len = (m: number) => formatLength(m, plan.unit);
  const { stage, screens, projectors, speakers, seating } = a;

  if (stage.on) {
    const deck = rules.deck[plan.unit];
    // the deck's long side runs across the stage
    const across = Math.ceil((stage.width - 0.05) / deck.w);
    const down = Math.ceil((stage.depth - 0.05) / deck.d);
    add(
      'Staging',
      `Stage deck panels (${deck.name})`,
      across * down,
      `${len(stage.width)} × ${len(stage.depth)} stage, ${stageHeightLabel(stage.height, plan.unit)} high`,
    );
    add('Staging', 'Stage steps', stage.height >= 0.4 ? 2 : 1, 'with a handrail where the height asks for it');
    add('Staging', 'Stage skirt', 1, `${len(stage.width + stage.depth * 2)} of black skirting`);
    add('Staging', 'Guard rail', stage.height >= 0.8 ? 1 : 0, 'at the back and sides of a high stage');
  }
  add(
    'Staging',
    'Pipe and drape backdrop',
    plan.drape ? 1 : 0,
    `about ${len(Math.min(plan.width - 0.4, stage.width + 4))} wide`,
  );
  add('Staging', 'Lectern', a.lectern ? 1 : 0);
  if (a.panel) {
    if (a.panel.table) add('Staging', 'Panel table with skirt', 1, `${len(a.panel.table.w)} long`);
    add('Staging', a.panel.table ? 'Panel chair' : 'Panel armchair', a.panel.seats.length);
    add('Staging', 'Side table with water', a.panel.table ? 0 : Math.ceil(a.panel.seats.length / 2));
  }

  const chairs = seating.chairs.length;
  add('Seating', 'Audience chair', chairs);
  const rounds = seating.tables.filter((t) => t.kind === 'round').length;
  add('Seating', `Round table, ${rules.roundTable[plan.roundTable].name}, with linen`, rounds);
  add('Seating', 'Classroom table, 6 ft (1.8 m), with linen', seating.tables.filter((t) => t.kind === 'class').length);
  add('Seating', 'High cocktail table', seating.tables.filter((t) => t.kind === 'cocktail').length);

  const led = screens.filter((s) => s.kind === 'led');
  if (led.length) {
    const cabinets = led.reduce((sum, s) => sum + (s.panels ? s.panels[0] * s.panels[1] : 0), 0);
    add(
      'Video',
      'LED wall panel, 500 × 500 mm',
      cabinets,
      led.map((s) => `${s.id} ${len(s.width)} × ${len(s.height)}`).join(', '),
    );
    add('Video', 'LED video processor', 1);
  }
  const fabric = screens.filter((s) => s.kind === 'projection');
  for (const s of fabric)
    add(
      'Video',
      `Projection screen, ${s.id}`,
      1,
      `${len(s.width)} × ${len(s.height)}${a.projectors.find((p) => p.screen === s.id)?.spot === 'rear' ? ', rear-projection fabric' : ''}`,
    );
  const placed: Record<ProjectorSpot, string> = {
    cart: 'on a low cart',
    floor: 'ultra-short throw, on the floor or the stage',
    rear: 'behind the screen',
    ceiling: 'hung from the ceiling',
    truss: 'on the front truss',
    back: 'on the truss at the back of the hall',
  };
  for (const p of projectors)
    add('Video', `Projector, ${p.screen} screen`, 1, `${p.lumens} lumens, ${len(p.throw)} from it, ${placed[p.spot]}`);
  const mounted = (...spots: ProjectorSpot[]) => projectors.filter((p) => spots.includes(p.spot)).length;
  add('Video', 'Low projector cart', mounted('cart'));
  add('Video', 'Projector stand', mounted('rear'), 'behind the screen');
  add('Video', 'Projector ceiling mount', mounted('ceiling'), 'on the venue’s structure');
  add('Video', 'Projector truss mount', mounted('truss', 'back'));
  add('Video', 'Camera with tripod', a.cameras.filter((c) => c.where === 'back').length, 'at the back of the hall');
  add('Video', 'Camera on a wall bracket', a.cameras.filter((c) => c.where !== 'back').length, 'remote controlled');
  add('Video', 'Video switcher', screens.length > 0 || a.cameras.length > 0 ? 1 : 0, 'with presentation inputs');
  add('Video', 'Presentation computer', screens.length ? 2 : 0, 'one in use, one spare');
  add('Video', 'Confidence monitor', screens.length && (a.lectern || a.panel) ? 1 : 0, 'at the front of the stage');

  const stands = speakers.filter((s) => s.kind === 'stand').length;
  add('Audio', 'Powered loudspeaker on stand', stands);
  const arrays = speakers.filter((s): s is Extract<Speaker, { kind: 'array' }> => s.kind === 'array');
  if (arrays.length)
    add(
      'Audio',
      'Line array loudspeaker',
      arrays.reduce((sum, s) => sum + s.boxes, 0),
      `${arrays[0].boxes} a side, ${arrays[0].flown ? 'flown' : 'on lifting towers'}, bottom at ${len(arrays[0].bottom)}`,
    );
  add('Audio', 'Line array lift tower', arrays.filter((s) => !s.flown).length);
  add('Audio', 'Subwoofer', a.subs.length);
  add(
    'Audio',
    'Delay loudspeaker on the side walls',
    speakers.filter((s) => s.kind === 'delay').length,
    'time-aligned with the main system',
  );
  add('Audio', 'Stage monitor', a.monitors.length);
  const panelMics = a.panel ? a.panel.seats.length : 0;
  const mics = (a.lectern ? 1 : 0) + panelMics + (plan.sound === 'none' ? 0 : plan.wireless + plan.headsets);
  if (plan.sound !== 'none') {
    add('Audio', 'Lectern microphone (gooseneck)', a.lectern ? 1 : 0);
    add('Audio', a.panel?.table ? 'Panel table microphone' : 'Panel microphone', panelMics);
    add('Audio', 'Wireless handheld microphone', plan.wireless);
    add('Audio', 'Wireless headset or lapel microphone', plan.headsets);
    add('Audio', 'Digital mixing console', 1, `at least ${mics + 4} inputs: microphones, computers, video`);
    add('Audio', 'Digital stage box', 1);
    add('Audio', 'Loudspeaker processor', arrays.length || speakers.some((s) => s.kind === 'delay') ? 1 : 0);
  }

  const by = (role: FixtureRole) => a.fixtures.filter((f) => f.role === role).length;
  const frontHung = {
    truss: 'on the front truss',
    ceiling: 'hung from the ceiling',
    walls: 'on brackets on the side walls',
  };
  add('Lighting', 'LED wash light, front', by('front'), frontHung[plan.frontOn]);
  add(
    'Lighting',
    'Profile spot, from the back of the hall',
    by('far'),
    a.fixtures.some((f) => f.role === 'far' && f.on === 'truss') ? 'on the truss at the back' : 'on the back wall',
  );
  add(
    'Lighting',
    'LED back light',
    by('back'),
    plan.backOn === 'truss' ? 'on the upstage truss' : 'hung from the ceiling over the stage',
  );
  add(
    'Lighting',
    'Moving head',
    by('mover'),
    a.fixtures.some((f) => f.role === 'mover' && f.on === 'floor') ? 'on the floor of the stage' : 'on the truss',
  );
  add('Lighting', 'LED uplight', by('uplight'), 'battery or cabled');
  add('Lighting', 'Lighting console', a.fixtures.length ? 1 : 0, 'with DMX distribution');

  const trussFor = { front: 'front', back: 'upstage', far: 'rear' } as const;
  for (const t of a.trusses) {
    const span = t.x1 - t.x0;
    add(
      'Truss and rigging',
      `Box truss, 12 in (290 mm), ${trussFor[t.id]}`,
      Math.ceil((span - 0.05) / (plan.unit === 'ft' ? 3.048 : 3)),
      `${len(span)} span in ${plan.unit === 'ft' ? '10 ft' : '3 m'} sections, bottom at ${len(t.h - rules.truss / 2)}`,
    );
  }
  const towers = a.trusses.reduce((sum, t) => sum + t.towers.length, 0);
  add('Truss and rigging', 'Truss tower with base plate', towers, 'with ballast as the manufacturer asks');
  const points = a.trusses.filter((t) => t.flown).length * 2 + arrays.filter((s) => s.flown).length;
  add('Truss and rigging', 'Rigging point with chain hoist', points, 'on the venue’s structure');
  add('Truss and rigging', 'Fixture clamp with safety cable', a.fixtures.filter((f) => f.on !== 'floor').length);

  const departments =
    Number(plan.sound !== 'none') + Number(screens.length > 0 || a.cameras.length > 0) + Number(a.fixtures.length > 0);
  add('Desk and power', 'Technical table with black skirt', a.desk ? Math.round(a.desk.width / rules.desk.width) : 0);
  add(
    'Desk and power',
    'Intercom headset',
    departments >= 2 ? departments + (a.cameras.length ? a.cameras.length : 0) : 0,
  );
  const kw = power(plan, a);
  add('Desk and power', 'Power distribution', departments ? 1 : 0, `about ${Math.ceil(kw)} kW in all`);
  add(
    'Desk and power',
    'Cable package with ramps',
    departments ? 1 : 0,
    'audio, lighting control, video, network and power',
  );

  add('Crew', 'Audio engineer (A1)', plan.sound !== 'none' ? 1 : 0);
  add('Crew', 'Video operator (V1)', screens.length || a.cameras.length ? 1 : 0);
  add('Crew', 'Lighting operator', a.fixtures.length ? 1 : 0);
  add('Crew', `Camera ${plural(a.cameras.length, 'operator')}`, a.cameras.length);
  const heavy = a.trusses.length + led.length + (arrays.length ? 1 : 0) + (seating.chairs.length > 200 ? 1 : 0);
  add('Crew', 'Stagehands for load-in and strike', departments ? Math.min(8, 2 + heavy) : 0);
  add('Crew', 'Technical director', departments >= 3 && (arrays.length > 0 || a.trusses.length > 1) ? 1 : 0);
  return items;
}

// The boxes of a line array, from the top one down. Each hangs from the front edge of the one above and looks a little
// further down, so the array curves like the letter J: straight at the top, and tucked back toward the stage at the
// bottom, with its front bulging toward the guests. `y` and `z` are the middle of the box (z from the array's own
// place, along the hall), `tilt` is how far it looks down, in radians.
export function arrayBoxes(boxes: number, top: number, splay = 0.035) {
  const { box, depth } = rules.array;
  let edgeY = top; // where the front of the next box hangs
  let edgeZ = depth / 2;
  return Array.from({ length: boxes }, (_, i) => {
    const tilt = i * splay;
    const [sin, cos] = [Math.sin(tilt), Math.cos(tilt)];
    // the middle of the front face, then the middle of the box a half depth behind it
    const faceY = edgeY - (box / 2) * cos;
    const faceZ = edgeZ - (box / 2) * sin;
    edgeY -= box * cos;
    edgeZ -= box * sin;
    return { y: faceY + (depth / 2) * sin, z: faceZ - (depth / 2) * cos, tilt };
  });
}

// The pipe and drape behind the stage: where it stands, how wide and how high.
export const drapeZ = (plan: EventPlan, backZ: number) => round2(Math.max(-plan.length / 2 + 0.08, backZ - 0.3));
export const drapeWidth = (plan: EventPlan) => round2(Math.min(plan.width - 0.4, plan.stageWidth + 4));
export function drapeHeight(plan: EventPlan, a: Analysis): number {
  const main = a.screens.find((x) => x.id === 'centre') ?? a.screens[0];
  const top = main ? main.y + main.height / 2 + 0.4 : 0;
  return round2(Math.min(plan.height - 0.15, Math.max(a.stage.height + 3, top)));
}
// The screen the drape has to leave open: the middle one, when its projector stands behind it.
export const rearOpening = (plan: EventPlan, a: Analysis) =>
  plan.projector === 'rear' ? a.screens.find((x) => x.id === 'centre' && x.kind === 'projection') : undefined;

export const stageHeightLabel = (height: number, unit: Unit) =>
  unit === 'ft' ? `${Math.round((height * 39.3701) / 8) * 8} in` : `${Math.round(height * 100) / 100} m`;

// A rough figure for what the venue has to supply, to check its circuits against: typical draw, not nameplate peaks.
export function power(plan: EventPlan, a: Analysis): number {
  const watts = { front: 150, far: 250, back: 150, mover: 500, uplight: 40 } as const;
  let w = a.fixtures.reduce((sum, f) => sum + watts[f.role], 0);
  for (const s of a.screens) if (s.kind === 'led') w += s.width * s.height * 250;
  const projector = { '7,000': 600, '10,000': 900, '15,000': 1300, '20,000+': 1800 } as Record<string, number>;
  for (const p of a.projectors) w += projector[p.lumens];
  for (const s of a.speakers) w += s.kind === 'array' ? s.boxes * 200 : 250;
  w += a.subs.length * 400 + a.monitors.length * 200;
  if (plan.sound !== 'none' || a.screens.length || a.fixtures.length) w += 800; // the desk, computers and cameras
  return w / 1000;
}

// What we have to look at before quoting.
function check(plan: EventPlan, a: Analysis) {
  const { warnings } = a;
  if (a.trusses.some((t) => t.flown) || a.speakers.some((s) => s.kind === 'array' && s.flown))
    warnings.push('Flown truss or arrays: confirm the venue’s rigging points and loads, and use a qualified rigger.');
  if (a.trusses.some((t) => t.towers.length))
    warnings.push('Truss towers: check the floor, the ballast and that no exit or aisle is blocked.');
  if (a.trusses.some((t) => t.x1 - t.x0 > 12))
    warnings.push('A truss span over 12 m (40 ft) may need a heavier truss or a third support.');
  const kw = power(plan, a);
  if (kw > 3.5)
    warnings.push(
      `Power: about ${Math.ceil(kw)} kW. Ask the venue for ${Math.ceil(kw / 1.9)} separate 20 A circuits or a tie-in.`,
    );
  if (a.stage.on && a.stage.height >= 0.8)
    warnings.push('Stage of 0.8 m (32 in) or more: guard rails, steps with handrails and a ramp if needed.');
  if (a.seating.seated > 300) warnings.push('Over 300 guests: confirm exits, aisle widths and the venue’s occupancy.');
  const dragged = movedCount(plan);
  if (dragged)
    warnings.push(
      `The client placed ${dragged} ${dragged === 1 ? 'thing' : 'things'} by hand in the planner: the drawings show that layout, so confirm it on site.`,
    );
  if (a.speakers.some((s) => s.kind === 'delay')) warnings.push('Delay loudspeakers: set their delay at sound check.');
  if (a.fixtures.some((f) => f.on === 'ceiling') || a.projectors.some((p) => p.spot === 'ceiling'))
    warnings.push('Hung from the ceiling: confirm that the venue allows it and where it has hanging points.');
  if (
    a.fixtures.some((f) => f.on === 'wall') ||
    a.speakers.some((s) => s.kind === 'delay') ||
    a.cameras.some((c) => c.where !== 'back')
  )
    warnings.push('Wall brackets: confirm that the venue allows fixing to its walls.');
  // every seated guest needs one screen whose top is not too high above their eyes
  const seats = plan.seating === 'standing' ? [] : a.seating.chairs;
  const craned = (c: Chair, x: ScreenSpec) =>
    Math.atan2(x.y + x.height / 2 - 1.2, Math.hypot(c.x - x.x, c.z - x.z)) > (rules.sightAngle * Math.PI) / 180;
  if (a.screens.length && seats.some((c) => a.screens.every((x) => craned(c, x))))
    warnings.push(
      `Some guests in front look up more than ${rules.sightAngle}° at the screen: move the first row back or lower it.`,
    );
}

// ---------------------------------------------------------------- ready-made events

export type ScenarioId = 'meeting' | 'panel' | 'conference' | 'gala' | 'show';
export type Scenario = { id: ScenarioId; label: string; about: string; changes: Partial<EventPlan> };

export const scenarios: Scenario[] = [
  {
    id: 'meeting',
    label: 'Company meeting',
    about: 'A stage with a lectern, one screen, loudspeakers on stands and simple front light, for about 150 people.',
    changes: {},
  },
  {
    id: 'panel',
    label: 'Panel talk',
    about: 'Armchairs on a low stage, a screen behind them, microphones for the panel and questions, 80 guests.',
    changes: {
      length: ft(50),
      width: ft(36),
      height: ft(12),
      stageWidth: ft(20),
      stageDepth: ft(8),
      stageHeight: 0.4,
      lectern: 'none',
      panel: 'chairs',
      projector: 'ceiling',
      guests: 80,
      wireless: 4,
      monitors: 2,
      front: 4,
      uplights: 6,
    },
  },
  {
    id: 'conference',
    label: 'Conference',
    about: 'A general session: LED wall, side screens, line arrays, a panel table, cameras and truss, 350 guests.',
    changes: {
      length: ft(110),
      width: ft(80),
      height: ft(22),
      stageWidth: ft(32),
      stageDepth: ft(16),
      lectern: 'left',
      panel: 'table',
      guests: 350,
      screen: 'led',
      sides: 'projection',
      sideProjector: 'cart',
      cameras: 2,
      sound: 'array',
      subs: 4,
      monitors: 2,
      wireless: 4,
      headsets: 2,
      front: 8,
      frontOn: 'truss',
      back: 6,
      backOn: 'truss',
      movers: 4,
      uplights: 12,
    },
  },
  {
    id: 'gala',
    label: 'Gala dinner',
    about: 'Round tables for 200, a stage with screens on both sides, music and warm light around the room.',
    changes: {
      length: ft(100),
      width: ft(70),
      height: ft(18),
      stageWidth: ft(24),
      stageDepth: ft(12),
      seating: 'rounds',
      guests: 200,
      screen: 'none',
      sides: 'projection',
      sideProjector: 'back',
      subs: 2,
      wireless: 2,
      front: 6,
      far: 2,
      back: 6,
      backOn: 'truss',
      movers: 4,
      uplights: 16,
    },
  },
  {
    id: 'show',
    label: 'Concert or show',
    about: 'A high stage, an LED wall, line arrays with subwoofers, a full light rig and a standing crowd.',
    changes: {
      length: ft(90),
      width: ft(60),
      height: ft(24),
      stageWidth: ft(32),
      stageDepth: ft(20),
      stageHeight: 1,
      lectern: 'none',
      seating: 'standing',
      guests: null,
      screen: 'led',
      sides: 'none',
      sound: 'array',
      subs: 6,
      monitors: 4,
      wireless: 4,
      front: 8,
      frontOn: 'truss',
      far: 4,
      back: 10,
      backOn: 'truss',
      movers: 8,
      uplights: 0,
    },
  },
];

// A ready-made event, in the units already chosen.
export function applyScenario(plan: EventPlan, id: ScenarioId): EventPlan {
  const s = scenarios.find((x) => x.id === id);
  if (!s) return plan;
  return normalizePlan({ ...defaultPlan, ...s.changes, unit: plan.unit, beams: plan.beams, coverage: plan.coverage });
}

// ---------------------------------------------------------------- sharing

// The order of the values in a link. New values go at the end, so old links keep working.
const KEYS = [
  'unit',
  'length',
  'width',
  'height',
  'stage',
  'stageWidth',
  'stageDepth',
  'stageHeight',
  'drape',
  'lectern',
  'panel',
  'panelSeats',
  'seating',
  'guests',
  'roundTable',
  'tech',
  'techSpot',
  'techX',
  'techZ',
  'screen',
  'screenWidth',
  'sides',
  'sideWidth',
  'projector',
  'cameras',
  'sound',
  'subs',
  'delays',
  'monitors',
  'wireless',
  'headsets',
  'front',
  'frontOn',
  'far',
  'farOn',
  'back',
  'backOn',
  'movers',
  'uplights',
  'mount',
  'trussHold',
  'trussHeight',
  'beams',
  'coverage',
  'projectorThrow',
  'sideProjector',
  'moves',
] as const satisfies readonly (keyof EventPlan)[];

// marks the code as an event plan, so it is never read as a room plan or the other way round
const MARK = 'ev1';

export function encodePlan(plan: EventPlan): string {
  const list = [MARK, ...KEYS.map((k) => plan[k])];
  return btoa(JSON.stringify(list)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function decodePlan(text: string): EventPlan | null {
  try {
    const b64 = text.replace(/-/g, '+').replace(/_/g, '/');
    const list: unknown = JSON.parse(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4)));
    if (!Array.isArray(list) || list[0] !== MARK || list.length > KEYS.length + 8) return null;
    const raw: Record<string, unknown> = {};
    KEYS.forEach((k, i) => {
      raw[k] = list[i + 1];
    });
    return normalizePlan(raw);
  } catch {
    return null;
  }
}
