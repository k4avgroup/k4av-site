import test from 'node:test';
import assert from 'node:assert/strict';
import { labelsClash, labelsInTheWay, textBox, type Drawing, type Prim } from '../lib/planner/drawings.ts';
import { buildEventDrawings, equipmentTable } from '../lib/event-planner/drawings.ts';
import {
  analyze,
  applyScenario,
  defaultPlan,
  formatLength,
  normalizePlan,
  scenarios,
  type EventPlan,
} from '../lib/event-planner/model.ts';
import { buildEventCover, buildEventSheets } from '../lib/event-planner/sheet.ts';
import { clientList } from '../lib/event-planner/summary.ts';
import { anyPlan, dragSome, series } from './event-plans.ts';

const base = normalizePlan(defaultPlan);
const ready = scenarios.map((s) => ({ label: s.id, plan: applyScenario(base, s.id) }));

// Each ready-made event, in both units, with the things that add or move labels.
const changes: Record<string, unknown>[] = [
  {},
  { unit: 'm' },
  {
    sound: 'array',
    subs: 8,
    monitors: 4,
    front: 12,
    frontOn: 'truss',
    back: 8,
    backOn: 'truss',
    far: 4,
    farOn: 'truss',
  },
  { sound: 'array', trussHold: 'flown', frontOn: 'truss', back: 4, backOn: 'truss', movers: 6, mount: 'top' },
  { screen: 'projection', sides: 'led', projector: 'rear', cameras: 3 },
  { screen: 'projection', sides: 'projection', projector: 'back', far: 4, tech: true, techSpot: 'middle' },
  { screen: 'projection', sides: 'projection', projector: 'truss', sideProjector: 'cart', cameras: 3 },
  { screen: 'projection', sides: 'projection', projector: 'floor', sideProjector: 'floor' },
  { screen: 'projection', sides: 'projection', projector: 'floor', sideProjector: 'ceiling', uplights: 6 },
  { screen: 'projection', projector: 'ceiling', frontOn: 'ceiling', back: 6, backOn: 'ceiling' },
  { screen: 'projection', sides: 'projection', projector: 'ceiling', sideProjector: 'ceiling', front: 6 },
  { screen: 'projection', sides: 'projection', projector: 'truss', sideProjector: 'back', front: 0, far: 3 },
  { front: 10, frontOn: 'walls', far: 6, farOn: 'wall', cameras: 3, sound: 'array', delays: true, guests: null },
  { seating: 'classroom', techSpot: 'corner', panel: 'chairs', lectern: 'right' },
  { seating: 'cabaret', roundTable: 'r72', stage: false },
  { seating: 'standing', guests: null, panel: 'table', panelSeats: 8 },
  { seating: 'none', tech: false, uplights: 40, front: 0 },
  { length: 12, width: 8, height: 3.2, stageWidth: 4, stageDepth: 2, guests: 40 },
  { length: 80, width: 60, height: 12, stageWidth: 24, stageDepth: 12, guests: 3000, sound: 'array', delays: true },
  { length: 80, width: 8, height: 4, stageWidth: 6, stageDepth: 3 },
  { length: 14, width: 40, height: 5, stageWidth: 20, stageDepth: 4 },
];
const r = series(20261211);
const events = [
  ...ready.flatMap(({ label, plan }) =>
    changes.map((c, i) => ({ label: `${label} ${i}`, plan: normalizePlan({ ...plan, ...c }) })),
  ),
  // with a good part of what is in them dragged somewhere else
  ...ready.flatMap(({ label, plan }) =>
    Array.from({ length: 6 }, (_, i) => ({ label: `${label} dragged ${i}`, plan: dragSome(plan, r, 10 + 8 * i) })),
  ),
  // and halls and choices nobody would think to try
  ...Array.from({ length: 150 }, (_, i) => ({ label: `random ${i}`, plan: anyPlan(r) })),
];

const get = (all: Drawing[], id: string) => all.find((d) => d.id === id) as Drawing;
const texts = (d: Drawing) => d.prims.filter((p): p is Extract<Prim, { k: 'text' }> => p.k === 'text').map((p) => p.t);
const count = (d: Drawing, style: string, kind?: string) =>
  d.prims.filter((p) => 's' in p && p.s === style && (!kind || p.k === kind)).length;

function screenAndPrint(plan: EventPlan) {
  const a = analyze(plan);
  const printed = (detail: boolean) =>
    buildEventSheets(plan, a, '2026-01-01', detail, !detail).flatMap((page) => page.placed.map((p) => p.drawing));
  return {
    a,
    sets: [
      { how: 'screen', all: buildEventDrawings(plan, a) },
      { how: 'screen, turned', all: buildEventDrawings(plan, a, { turned: true }) },
      { how: 'sheets for us', all: printed(true) },
      { how: "the client's PDF", all: printed(false) },
    ],
  };
}

test('every ready-made event has its drawings, complete and sane', () => {
  for (const { label, plan } of events) {
    const a = analyze(plan);
    const all = buildEventDrawings(plan, a);
    assert.ok(all.length === 3 || all.length === 4, label);
    for (const d of all) {
      assert.ok(d.width > 200 && d.height > 150, `${label} ${d.id} size`);
      for (const p of d.prims) {
        const numbers = Object.values(p).filter((v) => typeof v === 'number') as number[];
        assert.ok(numbers.every(Number.isFinite), `${label} ${d.id} has only real numbers`);
        if (p.k === 'poly') assert.ok(p.pts.flat().every(Number.isFinite), `${label} ${d.id} polygon`);
        if (p.k === 'rect') assert.ok(p.w >= 0 && p.h >= 0, `${label} ${d.id} rectangle`);
        if (p.k === 'circle') assert.ok(p.r > 0, `${label} ${d.id} circle`);
      }
      assert.ok(
        texts(d).some((t) => t.includes('Indicative sketch')),
        `${label} ${d.id} has the disclaimer`,
      );
    }
  }
});

test('the floor plan shows the hall, a chair for every seat and every light on the rigging plan', () => {
  for (const { label, plan } of events) {
    const a = analyze(plan);
    const all = buildEventDrawings(plan, a);
    const floor = get(all, 'floor');
    // the stage tags aside, one chair mark for each seat in the audience and on the panel
    assert.equal(count(floor, 'chair'), a.seating.chairs.length + (a.panel?.seats.length ?? 0), `${label} chairs`);
    const t = texts(floor);
    assert.ok(t.includes(formatLength(plan.width, plan.unit)), `${label} width`);
    assert.ok(t.includes(formatLength(plan.length, plan.unit)), `${label} length`);
    const rigging = get(all, 'ceiling');
    if (a.fixtures.length) assert.ok(count(rigging, 'light') >= a.fixtures.length, `${label} lights`);
    // each truss is named beside it or, in a narrow hall, in the key
    const named = { front: 'front truss', back: 'upstage truss', far: 'rear truss' };
    for (const truss of a.trusses)
      assert.ok(
        texts(rigging).join(' ').toLowerCase().includes(named[truss.id]),
        `${label} ${named[truss.id]} is named`,
      );
    // nothing on a drawing is a light on a stand
    for (const d of all) assert.ok(!texts(d).some((x) => /light stand|\bLS\b/.test(x)), `${label} ${d.id}`);
  }
});

test('no label runs off its sheet or prints on top of another label, in any event', () => {
  let looked = 0;
  for (const { label, plan } of events) {
    for (const { how, all } of screenAndPrint(plan).sets) {
      for (const d of all) {
        const labels = d.prims.filter((p): p is Extract<Prim, { k: 'text' }> => p.k === 'text');
        const boxes = labels.map(textBox);
        const where = `${label} ${how} ${d.id}`;
        boxes.forEach((b, i) => {
          const inside = b.x0 >= -1 && b.y0 >= -1 && b.x1 <= d.width + 2.5 && b.y1 <= d.height + 0.5;
          assert.ok(inside, `${where}: "${labels[i].t}" is cut off by the edge of the sheet`);
          // tags that only touch read as one word, so between them there is room to spare
          const wide = { ...b, x0: b.x0 - 1.75, x1: b.x1 + 1.75 };
          for (let j = i + 1; j < boxes.length; j++) {
            const tags = labels[i].s !== 'dim' && labels[j].s !== 'dim';
            assert.ok(!labelsClash(tags ? wide : b, boxes[j]), `${where}: "${labels[i].t}" runs into "${labels[j].t}"`);
          }
        });
        looked += labels.length;
      }
    }
  }
  assert.ok(looked > 10000, `a great many labels were looked at: ${looked}`);
});

test('no label stands on a line, and no dimension number on a shape', () => {
  const bad: string[] = [];
  for (const { label, plan } of events) {
    for (const { how, all } of screenAndPrint(plan).sets) {
      for (const d of all) {
        for (const p of labelsInTheWay(d)) bad.push(`${label} ${how} ${d.id}: ${p.t}`);
      }
    }
  }
  assert.deepEqual(bad, []);
});

test('each printed sheet holds its drawings at a standard scale, on paper in the plan units', () => {
  for (const { label, plan } of events) {
    const a = analyze(plan);
    const sheets = buildEventSheets(plan, a, '2026-01-01', true, true);
    for (const sheet of sheets) {
      assert.equal(sheet.paper.name, plan.unit === 'm' ? 'A3' : 'Tabloid', label);
      for (const { drawing, x, y, k = 1 } of sheet.placed) {
        assert.ok(x >= sheet.frame.x && y >= sheet.frame.y, `${label} ${drawing.id} starts inside the frame`);
        assert.ok(x + drawing.width * k <= sheet.frame.x + sheet.frame.w + 0.5, `${label} ${drawing.id} width`);
        assert.ok(y + drawing.height * k <= sheet.rule + 0.5, `${label} ${drawing.id} stays above the title strip`);
        if (sheet.scale) assert.equal(k, 1, `${label} ${drawing.id} is at its scale, not shrunk`);
      }
    }
    assert.equal(sheets[sheets.length - 1].scale, null, `${label} the list is last and not to scale`);
    const cover = buildEventCover(plan, a, '2026-01-01', sheets.length + 1, ['K4 AV Group']);
    assert.ok(cover.list.y + 26 + cover.list.row * cover.list.items.length <= cover.rule, `${label} cover list fits`);
    assert.ok(cover.block.lines.some((l) => l.text.includes(`Sheet 1 of ${sheets.length + 1}`)));
  }
});

test('the cover shows every line of the list in full', () => {
  const r = series(21);
  const plans = [...events.map((e) => e.plan), ...Array.from({ length: 2000 }, () => anyPlan(r))];
  for (const plan of plans) {
    const a = analyze(plan);
    const { list, rule } = buildEventCover(plan, a, '2026-01-01', 4, ['K4 AV Group']);
    assert.deepEqual(list.items, clientList(plan, a), 'nothing is cut short');
    assert.ok(list.row >= 18 && list.y + 26 + list.row * list.items.length <= rule, `row ${list.row}`);
  }
});

test('the equipment table lists every item', () => {
  for (const { label, plan } of events) {
    const a = analyze(plan);
    const all = texts(equipmentTable(plan, a)).join('\n');
    for (const item of a.items) assert.ok(all.includes(item.name.split(',')[0]), `${label} ${item.name}`);
  }
});
