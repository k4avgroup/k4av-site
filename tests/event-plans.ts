// Random events for the tests: any combination of choices, with sizes also beyond what is allowed.
import {
  analyze,
  backMounts,
  farMounts,
  frontMounts,
  normalizePlan,
  projectorSpots,
  screenWidths,
  type Analysis,
  type EventPlan,
} from '../lib/event-planner/model.ts';

// A fixed series of "random" numbers, so a failure can be run again.
export function series(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// The names of everything in a hall that can be dragged somewhere else.
export function movable(a: Analysis): string[] {
  return [
    ...(a.lectern ? ['lectern'] : []),
    ...(a.panel ? ['panel'] : []),
    ...a.speakers.map((s) => s.id),
    ...a.subs.map((_, i) => `sub${i}`),
    ...a.monitors.map((_, i) => `mon${i}`),
    ...a.cameras.map((c) => c.id),
    ...new Set(a.fixtures.map((f) => f.move)),
    ...a.projectors.map((p) => `pj${p.screen}`),
    ...a.seating.chairs.flatMap((c) => (c.id ? [c.id] : [])),
    ...a.seating.tables.map((t) => t.id),
  ];
}

export function anyPlan(r: () => number): EventPlan {
  const pick = <T>(list: readonly T[]) => list[Math.floor(r() * list.length)];
  const between = (lo: number, hi: number) => lo + r() * (hi - lo);
  const whole = (lo: number, hi: number) => Math.floor(between(lo, hi + 1));
  const chance = () => r() < 0.5;
  const plan = normalizePlan({
    unit: pick(['m', 'ft']),
    length: between(6, 90),
    width: between(5, 70),
    height: between(2.5, 22),
    stage: chance(),
    stageWidth: between(2, 32),
    stageDepth: between(1, 16),
    stageHeight: between(0, 1.5),
    drape: chance(),
    lectern: pick(['none', 'left', 'center', 'right']),
    panel: pick(['none', 'table', 'chairs']),
    panelSeats: whole(1, 9),
    seating: pick(['rows', 'classroom', 'rounds', 'cabaret', 'standing', 'none']),
    guests: chance() ? null : whole(1, 3200),
    roundTable: pick(['r60', 'r72']),
    tech: chance(),
    techSpot: pick(['back', 'corner', 'middle']),
    techX: chance() ? null : between(-40, 40),
    techZ: chance() ? null : between(-50, 50),
    screen: pick(['none', 'projection', 'led']),
    screenWidth: chance() ? null : pick(screenWidths.ft),
    sides: pick(['none', 'projection', 'led']),
    sideWidth: chance() ? null : pick(screenWidths.m),
    projector: pick([...projectorSpots, 'near', 'far']),
    sideProjector: pick([...projectorSpots, 'near', 'far']),
    projectorThrow: chance() ? null : between(-5, 60),
    cameras: whole(0, 3),
    sound: pick(['none', 'stands', 'array']),
    subs: whole(0, 8),
    delays: chance(),
    monitors: whole(0, 4),
    wireless: whole(0, 8),
    headsets: whole(0, 6),
    front: chance() ? 0 : whole(1, 24),
    frontOn: pick([...frontMounts, 'stands']),
    far: chance() ? 0 : whole(1, 12),
    farOn: pick([...farMounts, 'stands']),
    back: chance() ? 0 : whole(1, 24),
    backOn: pick([...backMounts, 'stands']),
    movers: chance() ? 0 : whole(1, 24),
    uplights: chance() ? 0 : whole(1, 40),
    mount: pick(['hung', 'top']),
    trussHold: pick(['towers', 'flown']),
    trussHeight: chance() ? null : between(2, 20),
  });
  // in half of them, some of what is in the hall is dragged somewhere else, also beyond what it may reach
  return chance() ? plan : dragSome(plan, r, whole(1, 14));
}

// A plan with some of what is in the hall dragged to random places, in the hall or beyond it.
export function dragSome(plan: EventPlan, r: () => number, count: number): EventPlan {
  const names = movable(analyze(plan));
  const moves: Record<string, [number, number]> = {};
  for (let n = count; n > 0 && names.length; n--)
    moves[names[Math.floor(r() * names.length)]] = [(r() - 0.5) * 120, (r() - 0.5) * 140];
  return normalizePlan({ ...plan, moves });
}
