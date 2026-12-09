import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze,
  applyPreset,
  applyRoomType,
  applyScenario,
  computeLayout,
  decodePlan,
  defaultPlan,
  encodePlan,
  gooseneckPath,
  normalizePlan,
  placePodium,
  podiumRange,
  presenterAt,
  presenterSpot,
  rules,
  scenarios,
  type Plan,
  type RoomType,
  type Vec3,
} from '../lib/planner/model.ts';
import { signalFlow } from '../lib/planner/flow.ts';
import { buildAllDrawings, ceilingPlan, floorPlan, section } from '../lib/planner/drawings.ts';
import { deviceSchedule } from '../lib/planner/schedule.ts';
import { clientList, estimateSections } from '../lib/planner/summary.ts';

const plan = (over: Record<string, unknown> = {}) => normalizePlan({ ...defaultPlan, ...over });
const room = (type: RoomType, preset: 'essential' | 'standard' | 'premium', over: Record<string, unknown> = {}) =>
  normalizePlan({ ...applyPreset(applyRoomType(defaultPlan, type), preset), ...over });
const texts = (d: { prims: { k: string }[] }) =>
  d.prims.filter((p) => p.k === 'text').map((p) => (p as unknown as { t: string }).t);
const names = (p: Plan) => analyze(p).items.map((i) => i.name);

// ---------------------------------------------------------------- cables never cross the display

type Box = { x0: number; x1: number; y0: number; y1: number };
// does any stretch of the segment a to b, seen from the front (x and height), lie inside the box?
function crosses(a: Vec3, b: Vec3, box: Box) {
  let t0 = 0;
  let t1 = 1;
  const dx = b[0] - a[0];
  const dy = b[1] - a[1];
  for (const [p, q] of [
    [-dx, a[0] - box.x0],
    [dx, box.x1 - a[0]],
    [-dy, a[1] - box.y0],
    [dy, box.y1 - a[1]],
  ]) {
    if (p === 0) {
      if (q < 0) return false;
    } else {
      const r = q / p;
      if (p < 0) {
        if (r > t1) return false;
        if (r > t0) t0 = r;
      } else {
        if (r < t0) return false;
        if (r < t1) t1 = r;
      }
    }
  }
  return t1 - t0 > 1e-6;
}

const variants: Record<string, unknown>[] = [
  {},
  { bar: 'compact', cameraSpot: 'below' },
  { bar: 'compact', cameraSpot: 'above' },
  { bar: 'large', cameraSpot: 'above', engine: true },
  { bar: 'large', cameraSpot: 'below' },
  { displays: 2 },
  { displayType: 'led' },
  { displayType: 'projector' },
  { whiteboard: true },
  { rack: 'behind' },
  { rack: 'room' },
  { rack: 'outside' },
  { sharing: 'both', control: 'table' },
  { cameras: 'pairs', speakers: 'both' },
  { cameras: 'two', cameraSpot: 'both' },
  { podium: 'lectern', sharing: 'both', rack: 'behind' },
  { podium: 'table', sharing: 'cable', rack: 'room' },
];

test('no cable runs across the display or the video bar, in any room, with any choice', () => {
  let checked = 0;
  for (const type of ['huddle', 'conference', 'boardroom', 'training'] as const) {
    for (const preset of ['essential', 'standard', 'premium'] as const) {
      for (const extra of variants) {
        const p = room(type, preset, extra);
        const a = analyze(p);
        const frontZ = -p.length / 2;
        const label = `${type} ${preset} ${JSON.stringify(extra)}`;
        // what a cable must keep off, inset by 5 cm: the last few centimetres of a run go into the side of the box
        const inset = 0.05;
        const boxes: Box[] = a.displays.xs.map((x) => ({
          x0: x - a.displays.width / 2 + inset,
          x1: x + a.displays.width / 2 - inset,
          y0: a.displays.centerY - a.displays.height / 2 + inset,
          y1: a.displays.centerY + a.displays.height / 2 - inset,
        }));
        if (a.gear.bar) {
          const b = a.gear.bar;
          boxes.push({
            x0: b.pos[0] - b.width / 2 + inset,
            x1: b.pos[0] + b.width / 2 - inset,
            y0: b.pos[1] - b.height / 2 + 0.01,
            y1: b.pos[1] + b.height / 2 - 0.01,
          });
        }
        for (const c of a.gear.cables) {
          for (const q of c.points) assert.ok(q.every(Number.isFinite), `${label}: finite`);
          for (let i = 1; i < c.points.length; i++) {
            const s = c.points[i - 1];
            const e = c.points[i];
            // only what runs on the display wall counts: the drop from the table and the floor are elsewhere
            if (s[2] > frontZ + 0.35 || e[2] > frontZ + 0.35) continue;
            for (const box of boxes) {
              assert.equal(
                crosses(s, e, box),
                false,
                `${label}: ${c.label} crosses the front of the wall at ${s} -> ${e}`,
              );
            }
            checked++;
          }
        }
      }
    }
  }
  assert.ok(checked > 200, `a good number of wall runs were looked at: ${checked}`);
});

test('a cable that does not go to a rack in the room ends at the bar, or behind the edge of the display', () => {
  for (const extra of variants) {
    const p = room('conference', 'standard', { ...extra, rack: 'behind' });
    const a = analyze(p);
    if (!a.gear.cables.length) continue;
    for (const c of a.gear.cables) {
      const end = c.points[c.points.length - 1];
      const b = a.gear.bar;
      if (b) {
        assert.ok(Math.abs(end[0] - b.pos[0]) <= b.width / 2 + 0.01, 'at the bar, sideways');
        assert.ok(Math.abs(end[1] - b.pos[1]) <= b.height / 2 + 0.01, 'at the height of the bar');
      } else {
        const wall = a.displays.xs.length === 2 ? a.displays.width * 2 + 0.12 : a.displays.width;
        assert.ok(Math.abs(end[0]) <= wall / 2 + 0.01, 'behind the display');
        assert.ok(Math.abs(end[0]) >= wall / 2 - 0.1, 'at its edge, not in the middle');
        assert.ok(Math.abs(end[1] - a.displays.centerY) < 0.01, 'half way up the display');
      }
    }
  }
});

test('the cables climb the wall beside the display, each in a lane of its own', () => {
  const a = analyze(room('conference', 'standard', { rack: 'behind', control: 'table', sharing: 'cable' }));
  const half = a.displays.width / 2;
  const climbs = a.gear.cables.map((c) => c.points.find((q) => q[1] > 0.5 && q[2] < -4 + 0.35));
  assert.ok(climbs.length >= 2, 'a laptop cable and a control cable');
  const xs = climbs.map((q) => q?.[0] ?? NaN);
  for (const x of xs) assert.ok(x < -half, `to the left of the display: ${x}`);
  assert.equal(new Set(xs).size, xs.length, 'no two on top of each other');
});

// ---------------------------------------------------------------- the presenter's podium

test('a podium or a table for the presenter can be added in every room that has a presenter', () => {
  for (const type of ['conference', 'boardroom', 'training'] as const) {
    for (const podium of ['lectern', 'table'] as const) {
      for (const preset of ['essential', 'standard', 'premium'] as const) {
        const p = room(type, preset, { podium, presenter: true });
        assert.equal(p.podium, podium, `${type} ${preset}`);
        const a = analyze(p);
        const pod = a.gear.podium;
        assert.ok(pod, `${type} ${podium}: there is one`);
        assert.equal(pod.kind, podium);
        assert.deepEqual(
          [pod.width, pod.depth, pod.height],
          [
            rules.podium[podium === 'table' ? 'table' : 'lectern'].width,
            rules.podium[podium === 'table' ? 'table' : 'lectern'].depth,
            rules.podium[podium === 'table' ? 'table' : 'lectern'].height,
          ],
        );
        // inside the room, clear of the furniture and its chairs, and the presenter stands behind it (display side)
        const range = podiumRange(p.width, p.length, podium);
        assert.ok(pod.pos[0] >= range.x[0] - 0.01 && pod.pos[0] <= range.x[1] + 0.01, `${type}: across the room`);
        assert.ok(pod.pos[2] >= range.z[0] - 0.01 && pod.pos[2] <= range.z[1] + 0.01, `${type}: along the room`);
        // the whole body is inside the walls, whatever the displays and the width of the room
        assert.ok(pod.pos[0] - pod.width / 2 >= -p.width / 2, `${type} ${podium} ${preset}: not through the left wall`);
        assert.ok(pod.pos[0] + pod.width / 2 <= p.width / 2, `${type} ${podium} ${preset}: not through the right wall`);
        assert.ok(
          pod.pos[2] - pod.depth / 2 >= -p.length / 2,
          `${type} ${podium} ${preset}: not through the display wall`,
        );
        assert.ok(pod.pos[2] + pod.depth / 2 <= p.length / 2, `${type} ${podium} ${preset}: not through the back wall`);
        for (const o of a.layout.keepOut) {
          if (o.k !== 'rect') continue;
          const overlapX: boolean = pod.pos[0] + pod.width / 2 > o.x0 && pod.pos[0] - pod.width / 2 < o.x1;
          const overlapZ: boolean = pod.pos[2] + pod.depth / 2 > o.z0 && pod.pos[2] - pod.depth / 2 < o.z1;
          assert.ok(!(overlapX && overlapZ), `${type} ${podium} ${preset}: not in the chairs`);
        }
        const who = presenterSpot(p, a.displays);
        assert.ok(who.z < pod.pos[2], `${type}: the presenter stands behind it`);
        assert.ok(Math.abs(who.x - pod.pos[0]) < pod.width / 2 + 0.3, `${type}: in line with it`);
      }
    }
  }
  // a huddle has no presenter, so no podium either
  assert.equal(normalizePlan({ roomType: 'huddle', podium: 'lectern' }).podium, 'none');
  assert.equal(analyze(normalizePlan({ roomType: 'huddle', podium: 'table' })).gear.podium, null);
  assert.equal(plan({ podium: 'stage' }).podium, 'none');
  assert.equal(analyze(plan()).gear.podium, null, 'none by default');
});

test('the laptop connection is brought out to the podium: a cable, a wireless button, or both', () => {
  const at = (over: Record<string, unknown>) =>
    analyze(plan({ roomType: 'conference', podium: 'lectern', ...over })).gear;
  const cable = at({ sharing: 'cable' });
  assert.ok(cable.podium?.panel && !cable.podium.puck, 'a panel');
  const wireless = at({ sharing: 'wireless' });
  assert.ok(!wireless.podium?.panel && wireless.podium?.puck, 'a button');
  const both = at({ sharing: 'both' });
  assert.ok(both.podium?.panel && both.podium.puck, 'both');
  const none = at({ sharing: 'none', tablePanels: false });
  assert.ok(!none.podium?.panel && !none.podium?.puck, 'no sharing, no connection');
  // both sit on the working surface of the podium, within its outline
  for (const g of [cable, wireless, both]) {
    const pod = g.podium!;
    for (const q of [pod.panel, pod.puck]) {
      if (!q) continue;
      assert.ok(q[1] >= pod.height - 0.01 && q[1] <= pod.height + 0.05, 'on the top');
      assert.ok(Math.abs(q[0] - pod.pos[0]) <= pod.width / 2, 'within its width');
      assert.ok(Math.abs(q[2] - pod.pos[2]) <= pod.depth / 2, 'within its depth');
    }
  }
  // the cable from the podium goes to the wall, and to the bar or the rack, as a table cable does
  const run = cable.cables.find((c) => c.label.includes('podium'));
  assert.ok(run, 'a cable from the podium');
  assert.equal(run.kind, 'laptop');
  assert.ok(run.points[0][1] > 0.9, 'starts on the top of the podium');
  assert.ok(
    run.points.some((q) => q[1] < 0.02),
    'runs along the floor',
  );
  const table = at({ sharing: 'cable', podium: 'table' }).cables.find((c) => c.label.includes('presenter table'));
  assert.ok(table, 'and from a presenter table');
  assert.ok(table.points[0][1] < 0.9 && table.points[0][1] > 0.7, 'at table height');
  // a cable to the rack in the room ends at the rack
  const racked = at({ sharing: 'cable', rack: 'room' });
  const toRack = racked.cables.find((c) => c.label.includes('podium'))?.points.at(-1);
  const rack = racked.rack!;
  assert.ok(toRack && Math.abs(toRack[0] - rack.pos[0]) < 0.01 && Math.abs(toRack[2] - rack.pos[2]) < 0.01);
});

test('in a classroom the presenter plugs in at the podium, not at the students desks; elsewhere the table keeps its own', () => {
  const school = analyze(room('training', 'standard', { podium: 'table', sharing: 'both', presenter: true }));
  assert.equal(school.gear.laptopInputs.length, 0);
  assert.equal(school.gear.pucks.length, 0);
  assert.ok(school.gear.podium?.panel && school.gear.podium.puck);
  const bare = analyze(room('training', 'standard', { sharing: 'both', presenter: true }));
  assert.ok(bare.gear.laptopInputs.length >= 1 && bare.gear.pucks.length >= 1, 'without a podium, as before');
  const meeting = analyze(room('conference', 'standard', { podium: 'lectern', sharing: 'both' }));
  assert.ok(meeting.gear.laptopInputs.length >= 1 && meeting.gear.pucks.length >= 1, 'the table keeps its own');
  assert.ok(meeting.gear.podium?.panel && meeting.gear.podium.puck);
});

test('the podium is on the equipment list, the schedule, the flow, the client list and the email', () => {
  const p = room('conference', 'standard', { podium: 'lectern', sharing: 'both' });
  const a = analyze(p);
  const items = a.items.map((i) => i.name);
  assert.ok(items.includes('Presenter podium'));
  assert.ok(items.some((n) => n.startsWith('Connection panel for the presenter podium')));
  assert.ok(items.some((n) => n.startsWith('Wireless sharing button for the presenter podium')));
  assert.ok(names(room('training', 'standard', { podium: 'table' })).includes('Presenter table'));
  assert.ok(!names(room('training', 'standard')).some((n) => n.includes('podium') || n.includes('Presenter table')));
  // the schedule: the podium, its panel, and the wireless buttons counted on the table and on the podium
  const rows = deviceSchedule(p, a).flatMap((g) => g.rows);
  assert.equal(rows.find((r) => r.tag === 'PD')?.qty, 1);
  assert.equal(rows.find((r) => r.tag === 'PB')?.qty, 1);
  assert.equal(rows.find((r) => r.tag === 'WP')?.qty, a.gear.pucks.length + 1);
  assert.ok(rows.find((r) => r.tag === 'WP')?.where.includes('podium'));
  // the flow has the laptops at the table and the podium
  const laptops = signalFlow(p, a).nodes.find((n) => n.id === 'laptops');
  assert.ok(laptops?.title.includes('podium'), String(laptops?.title));
  // the client reads it in plain words, and the business gets the cable from it
  assert.ok(clientList(p, a).some((l) => l.name === 'Presenter podium'));
  const email = estimateSections(p, a, 'link');
  assert.ok(email.some((s) => s.lines.some((l) => l.includes('podium'))));
  const runs = email.find((s) => s.title === 'Cable runs on the plan');
  assert.ok(runs?.lines.some((l) => l.includes('podium')));
});

test('a podium can be dragged, and keeps off the furniture, the walls and the presenter', () => {
  for (const type of ['conference', 'boardroom', 'training'] as const) {
    for (const kind of ['lectern', 'table'] as const) {
      const p = room(type, 'standard', { podium: kind, presenter: true });
      const layout = computeLayout(p);
      const range = podiumRange(p.width, p.length, kind);
      const body = rules.podium[kind];
      // dropped onto the middle of the table, far in a corner, and outside the room
      for (const [x, z] of [
        [layout.table.x, layout.table.z],
        [-p.width, -p.length],
        [p.width, p.length],
        [0, -p.length / 2],
      ]) {
        const at = placePodium(p, x, z);
        assert.ok(at.x >= range.x[0] - 0.01 && at.x <= range.x[1] + 0.01, `${type} ${kind}: x ${at.x}`);
        assert.ok(at.z >= range.z[0] - 0.01 && at.z <= range.z[1] + 0.01, `${type} ${kind}: z ${at.z}`);
        // the whole body stays inside the walls
        assert.ok(Math.abs(at.x) + body.width / 2 <= p.width / 2, `${type} ${kind}: in the side wall at ${at.x}`);
        for (const o of layout.keepOut) {
          if (o.k !== 'rect') continue;
          const w = body.width / 2;
          const d = body.depth / 2;
          const inside = at.x + w > o.x0 && at.x - w < o.x1 && at.z + d > o.z0 && at.z - d < o.z1;
          assert.ok(!inside, `${type} ${kind}: dropped at ${x},${z} it lands at ${at.x},${at.z}, in the chairs`);
        }
      }
      // the presenter cannot be put into the podium, but can stand beside it
      const dragged = normalizePlan({ ...p, podiumX: -1.5, podiumZ: -p.length / 2 + 1.2 });
      const pod = analyze(dragged).gear.podium!;
      const into = presenterAt(dragged, pod.pos[0], pod.pos[2]);
      const inBody = Math.abs(into.x - pod.pos[0]) < pod.width / 2 && Math.abs(into.z - pod.pos[2]) < pod.depth / 2;
      assert.equal(inBody, false, `${type} ${kind}: the presenter is not in the podium`);
    }
  }
  // a dragged podium stays where it was put, and a link carries it
  const moved = plan({ roomType: 'conference', podium: 'table', podiumX: 1.7, podiumZ: -2.4 });
  assert.deepEqual([moved.podiumX, moved.podiumZ], [1.7, -2.4]);
  assert.deepEqual(
    analyze(moved).gear.podium!.pos.map((n) => Math.round(n * 10) / 10),
    [1.7, 0, -2.4],
  );
  const wild = plan({ podium: 'lectern', podiumX: 99, podiumZ: -99 });
  assert.ok(wild.podiumX! <= 2.6 && wild.podiumZ! >= -4 + 1.1 - 0.01);
  // a table is wider, so it keeps further from the side wall
  const wide = plan({ podium: 'table', podiumX: 99, podiumZ: 99 });
  assert.ok(
    wide.podiumX! + rules.podium.table.width / 2 <= wide.width / 2,
    'a dragged table does not go through the wall',
  );
  // taking the podium away takes its place with it
  assert.deepEqual(
    [plan({ podium: 'none', podiumX: 1, podiumZ: 1 }).podiumX, plan({ podium: 'none' }).podiumZ],
    [null, null],
  );
});

test('the podium travels in the link; older links and other rooms do without it', () => {
  const p = plan({ roomType: 'boardroom', podium: 'table', podiumX: -1.6, podiumZ: -3.5, presenter: true });
  assert.deepEqual(decodePlan(encodePlan(p)), p);
  const lectern = room('training', 'premium', { podium: 'lectern' });
  assert.deepEqual(decodePlan(encodePlan(lectern)), lectern);
  // an older link has no podium keys at the end
  const full = JSON.parse(
    atob(
      encodePlan(plan()).replace(/-/g, '+').replace(/_/g, '/') +
        '=='.slice(0, (4 - (encodePlan(plan()).length % 4)) % 4),
    ),
  );
  const old = btoa(JSON.stringify(full.slice(0, full.length - 3)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');
  const decoded = decodePlan(old);
  assert.ok(decoded);
  assert.deepEqual([decoded.podium, decoded.podiumX, decoded.podiumZ], ['none', null, null]);
  // choosing another kind of room starts without a podium; a package keeps the one that was chosen
  assert.equal(applyRoomType(p, 'conference').podium, 'none');
  assert.equal(applyPreset(room('conference', 'standard', { podium: 'lectern' }), 'premium').podium, 'lectern');
  assert.equal(applyScenario(p, 'huddle').podium, 'none');
});

test('every ready-made room draws, lists and flows with a podium or a table added', () => {
  for (const s of scenarios) {
    for (const podium of ['lectern', 'table'] as const) {
      const base = applyScenario(defaultPlan, s.id);
      const p = normalizePlan({ ...base, podium });
      const a = analyze(p);
      const huddle = p.roomType === 'huddle';
      assert.equal(!!a.gear.podium, !huddle, `${s.id} ${podium}`);
      assert.ok(!a.warnings.some((w) => w.includes('podium')));
      const drawings = buildAllDrawings(p, a);
      assert.ok(drawings.length >= 6, `${s.id}: all the drawings`);
      for (const d of drawings)
        for (const prim of d.prims) assert.ok(JSON.stringify(prim).indexOf('NaN') < 0, `${s.id}: ${d.id} has no NaN`);
      if (!huddle) {
        assert.ok(texts(floorPlan(p, a)).includes('PD'), `${s.id}: on the floor plan`);
        assert.ok(texts(section(p, a)).includes('PD'), `${s.id}: in the section`);
        assert.ok(!texts(ceilingPlan(p, a)).includes('PD'), 'the ceiling plan has the podium dashed, without a tag');
      }
    }
  }
});

// ---------------------------------------------------------------- microphones on cords

test('microphones on cords are drawn small and square on the ceiling plan, and hang on cords in the section', () => {
  const p = room('boardroom', 'standard', { mics: 'pendant', micShape: 'round' });
  const a = analyze(p);
  const d = ceilingPlan(p, a);
  const rects = d.prims.filter((q) => q.k === 'rect' && q.s === 'mic') as { w: number; h: number }[];
  assert.equal(rects.length, a.gear.mics.length, 'a square each, whatever the array shape says');
  const big = ceilingPlan(room('boardroom', 'standard', { mics: 'ceiling', micShape: 'square' }), a).prims.find(
    (q) => q.k === 'rect' && q.s === 'mic',
  ) as { w: number };
  for (const r of rects) {
    assert.equal(r.w, r.h, 'square');
    assert.ok(r.w < big.w / 2, `far smaller than an array: ${r.w} against ${big.w}`);
  }
  assert.ok(
    texts(d).some((t) => t.includes('hanging microphone, 5 in (120 mm)')),
    'the size is in the key',
  );
  assert.ok(texts(d).filter((t) => t === 'MIC').length === a.gear.mics.length);
  const side = section(p, a);
  assert.ok(
    side.prims.some((q) => q.k === 'line' && q.s === 'ref'),
    'cords in the section',
  );
});

// ---------------------------------------------------------------- gooseneck microphones

test('a gooseneck neck rises, leans a little and bends over, so it cannot be mistaken for a stick on the table', () => {
  const neck = gooseneckPath();
  assert.ok(neck.length >= 5, 'a curve, not a line');
  const [first, second] = neck;
  const last = neck[neck.length - 1];
  const before = neck[neck.length - 2];
  assert.ok(last[1] - first[1] >= 0.3, 'tall enough to reach the mouth');
  assert.ok(last[0] >= 0.15, 'reaches out towards the person');
  const angle = (a: [number, number], b: [number, number]) => (Math.atan2(b[0] - a[0], b[1] - a[1]) * 180) / Math.PI; // from vertical
  const lean = angle(first, second);
  const top = angle(before, last);
  assert.ok(lean > 1 && lean < 25, `leans a little at the base: ${lean.toFixed(1)}°`);
  assert.ok(top - lean > 40, `bends over at the top: ${(top - lean).toFixed(0)}° more`);
  for (let i = 1; i < neck.length; i++) {
    assert.ok(neck[i][1] > neck[i - 1][1] - 1e-9, 'never goes down');
    assert.ok(neck[i][0] >= neck[i - 1][0], 'always towards the person');
  }
  assert.ok(rules.gooseneck.tilt > 0 && rules.gooseneck.tilt < 0.4, 'the capsule is turned up a little, at the mouth');
});

test('every gooseneck bends towards the person in the chair it serves', () => {
  for (const [type, shape] of [
    ['conference', 'rect'],
    ['conference', 'boat'],
    ['conference', 'round'],
    ['conference', 'u'],
    ['conference', 'semi'],
    ['boardroom', 'boat'],
    ['training', 'rect'],
  ] as const) {
    const p = normalizePlan({ roomType: type, shape, seats: 12, length: 12, width: 12, mics: 'gooseneck' });
    const a = analyze(p);
    assert.equal(a.gear.micFacing.length, a.gear.mics.length, `${type} ${shape}: one direction each`);
    a.gear.mics.forEach((m, i) => {
      const seat = a.layout.seats[i * 2];
      const f = a.gear.micFacing[i];
      // the direction the neck bends in, from the base: the seat is that way, 57 cm off, and not sideways
      const dx = seat.x - m[0];
      const dz = seat.z - m[2];
      const along = dx * Math.sin(f) + dz * Math.cos(f);
      const across = dx * Math.cos(f) - dz * Math.sin(f);
      assert.ok(Math.abs(along - 0.57) < 0.03, `${type} ${shape}: ${along.toFixed(2)} m towards the chair`);
      assert.ok(Math.abs(across) < 0.03, `${type} ${shape}: not to the side (${across.toFixed(2)})`);
    });
  }
  // other microphones turn nowhere in particular, and the lists stay level
  for (const mics of ['table', 'ceiling', 'pendant', 'none'] as const) {
    const a = analyze(plan({ mics }));
    assert.equal(a.gear.micFacing.length, a.gear.mics.length, mics);
  }
});

test('the floor plan shows which way a gooseneck bends, and the section its neck', () => {
  const p = plan({ roomType: 'conference', mics: 'gooseneck', seats: 6 });
  const a = analyze(p);
  const floor = floorPlan(p, a);
  const lines = floor.prims.filter((q) => q.k === 'line' && q.s === 'mic');
  assert.equal(lines.length, a.gear.mics.length, 'a short line from each base');
  const side = section(p, a);
  const necks = side.prims.filter((q) => q.k === 'line' && q.s === 'mic');
  assert.ok(necks.length >= gooseneckPath().length - 1, 'the neck is drawn as a curve');
  const table = floorPlan(plan({ mics: 'table' }), analyze(plan({ mics: 'table' })));
  assert.equal(table.prims.filter((q) => q.k === 'line' && q.s === 'mic').length, 0, 'a table microphone has no neck');
});
