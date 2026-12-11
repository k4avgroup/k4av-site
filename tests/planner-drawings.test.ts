import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildAllDrawings,
  buildDrawings,
  labelsClash,
  labelsInTheWay,
  textBox,
  type Drawing,
  type Prim,
} from '../lib/planner/drawings.ts';
import {
  analyze,
  applyPreset,
  applyRoomType,
  defaultPlan,
  formatLength,
  normalizePlan,
  roomTypes,
  rules,
} from '../lib/planner/model.ts';
import { buildSheets } from '../lib/planner/sheet.ts';

const base = normalizePlan(defaultPlan);
const rooms = (['huddle', 'conference', 'boardroom', 'training'] as const).flatMap((type) =>
  roomTypes[type].shapes.flatMap((shape) =>
    (['essential', 'standard', 'premium'] as const).map((preset) => ({
      label: `${type} ${shape} ${preset}`,
      plan: normalizePlan({ ...applyPreset(applyRoomType(base, type), preset), shape }),
    })),
  ),
);
const texts = (d: Drawing) => d.prims.filter((p): p is Extract<Prim, { k: 'text' }> => p.k === 'text').map((p) => p.t);
const count = (d: Drawing, style: string, kind?: string) =>
  d.prims.filter((p) => 's' in p && p.s === style && (!kind || p.k === kind)).length;
const get = (all: Drawing[], id: string) => all.find((d) => d.id === id) as Drawing;

test('every drawing of every kind of room is complete and sane', () => {
  for (const { label, plan } of rooms) {
    const all = buildDrawings(plan, analyze(plan));
    assert.deepEqual(
      all.map((d) => d.id),
      ['floor', 'ceiling', 'front', 'side'],
      label,
    );
    for (const d of all) {
      assert.ok(d.width > 200 && d.width < 1000 && d.height > 200 && d.height < 800, `${label} ${d.id} size`);
      for (const p of d.prims) {
        const numbers = Object.values(p).filter((v) => typeof v === 'number') as number[];
        assert.ok(numbers.every(Number.isFinite), `${label} ${d.id} has only real numbers`);
        if (p.k === 'poly') assert.ok(p.pts.flat().every(Number.isFinite), `${label} ${d.id} polygon`);
      }
      assert.ok(texts(d).length >= 4 && count(d, 'dim') >= 2, `${label} ${d.id} has dimensions`);
      assert.ok(
        texts(d).some((t) => t.includes('Indicative sketch')),
        `${label} ${d.id} has the disclaimer`,
      );
    }
  }
});

test('the plans show the room size and a chair for every seat', () => {
  for (const { label, plan } of rooms) {
    const a = analyze(plan);
    const all = buildDrawings(plan, a);
    const floor = get(all, 'floor');
    assert.equal(count(floor, 'chair'), a.layout.seats.length, `${label} chairs`);
    assert.equal(count(floor, 'furniture'), a.layout.tables.length, `${label} tables`);
    for (const id of ['floor', 'ceiling']) {
      const t = texts(get(all, id));
      assert.ok(t.includes(formatLength(plan.width, plan.unit)), `${label} ${id} width`);
      assert.ok(t.includes(formatLength(plan.length, plan.unit)), `${label} ${id} length`);
    }
    const front = texts(get(all, 'front'));
    assert.ok(
      front.includes(formatLength(plan.width, plan.unit)) && front.includes(formatLength(plan.height, plan.unit)),
    );
    const side = texts(get(all, 'side'));
    assert.ok(
      side.includes(formatLength(plan.length, plan.unit)) && side.includes(formatLength(plan.height, plan.unit)),
    );
  }
});

test('the ceiling plan has every ceiling device, with the microphone arrays at their real size', () => {
  const plan = normalizePlan({ ...applyPreset(applyRoomType(base, 'conference'), 'premium'), micShape: 'square' });
  const a = analyze(plan);
  const ceiling = get(buildDrawings(plan, a), 'ceiling');
  assert.equal(count(ceiling, 'speaker', 'circle'), a.gear.speakers.length);
  assert.equal(count(ceiling, 'mic'), a.gear.mics.length);
  const room = ceiling.prims.find((p) => p.k === 'rect' && p.s === 'wall') as Extract<Prim, { k: 'rect' }>;
  const array = ceiling.prims.find((p) => p.k === 'rect' && p.s === 'mic') as Extract<Prim, { k: 'rect' }>;
  assert.ok(Math.abs(array.w / room.w - rules.micArray.square.size / plan.width) < 0.002, 'square array to scale');
  assert.equal(array.w, array.h);
  // the size is written in the key, not as a number on the plan, where it would stand on the furniture and the cables
  assert.ok(texts(ceiling).some((t) => t.includes('microphone array, 24 in (604 mm)')));
  assert.ok(!texts(ceiling).includes('24 in (604 mm)'), 'no loose number on the plan');
  const round = normalizePlan({ ...plan, micShape: 'round' });
  const roundCeiling = get(buildDrawings(round, analyze(round)), 'ceiling');
  const circle = roundCeiling.prims.find((p) => p.k === 'circle' && p.s === 'mic') as Extract<Prim, { k: 'circle' }>;
  assert.ok(Math.abs((circle.r * 2) / room.w - rules.micArray.round.size / plan.width) < 0.002, 'round array to scale');
  assert.ok(texts(roundCeiling).some((t) => t.includes('microphone array, 25 in (635 mm)')));
  const none = normalizePlan({ ...plan, speakers: 'front', mics: 'integrated' });
  const empty = get(buildDrawings(none, analyze(none)), 'ceiling');
  assert.equal(count(empty, 'mic'), 0);
  assert.equal(count(empty, 'speaker', 'circle'), 0);
});

test('a classroom is dimensioned by desk and row', () => {
  const plan = applyRoomType(base, 'training');
  const t = texts(get(buildDrawings(plan, analyze(plan)), 'floor'));
  assert.ok(t.includes('1.8 m'), 'desk width');
  assert.ok(t.includes('1.3 m'), 'row pitch');
  assert.ok(t.includes('2.2 m'), 'clear space for the presenter');
});

test('the display wall and the section carry the camera and display heights', () => {
  const plan = applyPreset(applyRoomType(base, 'conference'), 'standard');
  const a = analyze(plan);
  const all = buildDrawings(plan, a);
  const bottom = a.displays.centerY - a.displays.height / 2;
  const front = texts(get(all, 'front'));
  assert.ok(front.includes(`bottom ${formatLength(bottom, 'm')}`));
  assert.equal(count(get(all, 'front'), 'camera'), a.gear.cameras.filter((c) => c.pos[2] < 0).length);
  const side = texts(get(all, 'side'));
  assert.ok(side.includes(`display centre ${formatLength(a.displays.centerY, 'm')}`));
  assert.ok(side.some((t) => t.startsWith('seated ear height')));
  assert.equal(count(get(all, 'side'), 'camera'), a.gear.cameras.length);
});

test('drawings follow the chosen unit', () => {
  const plan = normalizePlan({ ...base, unit: 'ft' });
  const all = buildDrawings(plan, analyze(plan));
  assert.ok(texts(get(all, 'floor')).some((t) => t.endsWith(' ft')));
  assert.ok(!texts(get(all, 'floor')).some((t) => t.endsWith(' m')));
});

// Every kind of room, with the things that add labels: a podium, microphones in a few forms, a rack in the room, two
// displays and a whiteboard, and feet instead of metres (their lengths are longer).
const crowded: Record<string, unknown>[] = [
  {},
  { podium: 'lectern', sharing: 'both' },
  { podium: 'table', sharing: 'cable', rack: 'room' },
  { mics: 'pendant', rack: 'outside' },
  { mics: 'gooseneck', cameras: 'pairs' },
  { displays: 2, whiteboard: true },
  { unit: 'ft', podium: 'table', rack: 'room' },
];

test('no label runs off its sheet or prints on top of another label, in any room', () => {
  let looked = 0;
  for (const { label, plan: room } of rooms) {
    for (const extra of crowded) {
      const plan = normalizePlan({ ...room, ...extra });
      const all = buildAllDrawings(plan, analyze(plan));
      for (const d of all) {
        const labels = d.prims.filter((p): p is Extract<Prim, { k: 'text' }> => p.k === 'text');
        const boxes = labels.map(textBox);
        const where = `${label} ${JSON.stringify(extra)} ${d.id}`;
        boxes.forEach((b, i) => {
          // a little slack on the right and at the bottom: the estimate counts room for letters that hang below the line
          const inside = b.x0 >= -1 && b.y0 >= -1 && b.x1 <= d.width + 2.5 && b.y1 <= d.height + 0.5;
          assert.ok(inside, `${where}: "${labels[i].t}" is cut off by the edge of the sheet`);
          for (let j = i + 1; j < boxes.length; j++) {
            assert.ok(!labelsClash(b, boxes[j]), `${where}: "${labels[i].t}" is on top of "${labels[j].t}"`);
          }
        });
        looked += labels.length;
      }
    }
  }
  assert.ok(looked > 20000, `a great many labels were looked at: ${looked}`);
});

test('the numbers of the dimensions never land on furniture, equipment or people', () => {
  const solid = new Set(['furniture', 'chair', 'rack', 'device', 'display', 'camera', 'speaker', 'control', 'person']);
  for (const { label, plan: room } of rooms) {
    for (const extra of crowded) {
      const plan = normalizePlan({ ...room, ...extra });
      for (const d of buildAllDrawings(plan, analyze(plan))) {
        if (d.id === 'rack' || d.id === 'schedule') continue;
        const shapes = d.prims.flatMap((p) => {
          if (!('s' in p) || !solid.has(p.s)) return [];
          if (p.k === 'rect') return [{ x0: p.x, x1: p.x + p.w, y0: p.y, y1: p.y + p.h }];
          if (p.k === 'circle') return [{ x0: p.x - p.r, x1: p.x + p.r, y0: p.y - p.r, y1: p.y + p.r }];
          return [];
        });
        for (const p of d.prims) {
          if (p.k !== 'text' || p.s !== 'dim') continue;
          const b = textBox(p);
          for (const sh of shapes) {
            const over =
              Math.min(b.x1, sh.x1) - Math.max(b.x0, sh.x0) > 2.5 &&
              Math.min(b.y1, sh.y1) - Math.max(b.y0, sh.y0) > 2.5;
            assert.ok(!over, `${label} ${JSON.stringify(extra)} ${d.id}: "${p.t}" lands on a shape`);
          }
        }
      }
    }
  }
});

test('no label stands on a line, and no dimension number on a shape: on the screen and on the printed sheets', () => {
  let looked = 0;
  for (const { label, plan: room } of rooms) {
    for (const extra of crowded) {
      const plan = normalizePlan({ ...room, ...extra });
      const a = analyze(plan);
      const printed = (detail: boolean) =>
        buildSheets(plan, a, '2026-01-01', detail, !detail).flatMap((page) => page.placed.map((p) => p.drawing));
      const sets = [
        { how: 'screen', all: buildAllDrawings(plan, a) },
        { how: 'sheets for us', all: printed(true) },
        { how: "the client's PDF", all: printed(false) },
      ];
      for (const { how, all } of sets) {
        for (const d of all) {
          looked += d.prims.length;
          const hits = labelsInTheWay(d).map((p) => p.t);
          assert.deepEqual(hits, [], `${label} ${JSON.stringify(extra)} ${how} ${d.id}: on a line or a shape`);
        }
      }
    }
  }
  assert.ok(looked > 100000, `a great many shapes were looked at: ${looked}`);
});

test('the speaker tags of the cabling plan are not printed across the speakers', () => {
  let tags = 0;
  for (const { label, plan: room } of rooms) {
    for (const extra of crowded) {
      const plan = normalizePlan({ ...room, ...extra });
      const a = analyze(plan);
      const printed = buildSheets(plan, a, '2026-01-01', false, true).flatMap((page) => page.placed);
      for (const d of [...buildAllDrawings(plan, a), ...printed.map((p) => p.drawing)]) {
        if (d.id !== 'cabling') continue;
        const marks = d.prims.filter((p): p is Extract<Prim, { k: 'circle' }> => p.k === 'circle' && p.s === 'speaker');
        for (const p of d.prims) {
          if (p.k !== 'text' || p.t !== 'CS') continue;
          tags++;
          const b = textBox(p);
          for (const c of marks) {
            const half =
              Math.min(b.x1, c.x + c.r) - Math.max(b.x0, c.x - c.r) > 1.2 &&
              Math.min(b.y1, c.y + c.r) - Math.max(b.y0, c.y - c.r) > 1.2;
            const inside = b.x0 >= c.x - c.r && b.x1 <= c.x + c.r && b.y0 >= c.y - c.r && b.y1 <= c.y + c.r;
            assert.ok(inside || !half, `${label} ${JSON.stringify(extra)}: "CS" lies across a speaker`);
          }
        }
      }
    }
  }
  assert.ok(tags > 500, `a great many tags were looked at: ${tags}`);
});

test('the title block is made of whole lines: nothing is cut at the bottom of a sheet, and a long legend is wrapped', () => {
  const plan = applyPreset(applyRoomType(base, 'huddle'), 'standard');
  const a = analyze(plan);
  const floor = get(buildDrawings(plan, a), 'floor');
  const lines = floor.prims.filter((p): p is Extract<Prim, { k: 'text' }> => p.k === 'text' && p.s === 'small');
  const disclaimer = lines.find((p) => p.t.startsWith('Indicative sketch'));
  assert.ok(disclaimer, 'the disclaimer is there');
  assert.ok(disclaimer.y < floor.height, 'and above the bottom edge');
  // the narrowest sheet (a small huddle) wraps the legend in lines that stay inside it
  for (const p of lines) assert.ok(textBox(p).x1 <= floor.width, `"${p.t}" fits the width ${floor.width}`);
  // the PDF drawings (bare: no room line and no disclaimer) keep their legend inside as well
  for (const d of buildAllDrawings(plan, a, { scale: 40, bare: true })) {
    for (const p of d.prims) {
      if (p.k === 'text') assert.ok(textBox(p).y1 <= d.height + 0.5, `bare ${d.id}: "${p.t}" is inside the sheet`);
    }
  }
});
