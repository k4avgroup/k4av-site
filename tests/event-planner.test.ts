import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze,
  applyScenario,
  arrayBoxes,
  change,
  decodePlan,
  defaultPlan,
  drapeZ,
  encodePlan,
  movedCount,
  moveTo,
  normalizePlan,
  putBack,
  rules,
  scenarios,
  type Analysis,
  type EventPlan,
} from '../lib/event-planner/model.ts';
import { clientList, clientText, estimateSections } from '../lib/event-planner/summary.ts';
import { composeInquiryEmail, planEstimate } from '../lib/inquiry-email.ts';
import { decodePlan as decodeRoom, defaultPlan as roomPlan, encodePlan as encodeRoom } from '../lib/planner/model.ts';
import { inquirySchema } from '../lib/validation.ts';
import { anyPlan, movable, series } from './event-plans.ts';

const base = normalizePlan(defaultPlan);
const brands = /shure|q-sys|logitech|crestron|biamp|extron|yamaha|allen|l-acoustics|d&b|meyer|jbl|martin|robe|chauvet/i;

function inside(plan: EventPlan, x: number, y: number, z: number, slack = 0.02) {
  return (
    Math.abs(x) <= plan.width / 2 + slack &&
    y >= -slack &&
    y <= plan.height + slack &&
    Math.abs(z) <= plan.length / 2 + slack
  );
}

function checks(plan: EventPlan, a: Analysis, where: string) {
  const { seating, stage, desk, screens, trusses, fixtures, speakers, subs, cameras, items } = a;
  assert.ok(stage.width <= plan.width && stage.depth <= plan.length, `${where}: the stage fits the hall`);
  assert.ok(stage.backZ >= -plan.length / 2 && stage.frontZ <= plan.length / 2, `${where}: stage inside`);

  assert.ok(seating.seated <= Math.max(0, seating.capacity), `${where}: no more guests than room for`);
  // round tables are set whole, so the last one may have a seat or two to spare
  const spare =
    plan.seating === 'rounds' || plan.seating === 'cabaret' ? rules.roundTable[plan.roundTable].seats - 1 : 0;
  if (plan.guests !== null) assert.ok(seating.seated <= plan.guests + spare, `${where}: no more seats than asked for`);
  for (const c of seating.chairs) {
    assert.ok(inside(plan, c.x, 0.5, c.z), `${where}: chair inside the hall`);
    assert.ok(c.z > stage.frontZ, `${where}: chair in front of the stage`);
  }
  if (plan.seating === 'rows' && !Object.keys(plan.moves).some((n) => /^[ct][-0-9]/.test(n)))
    for (let i = 1; i < seating.chairs.length; i++) {
      const [p, q] = [seating.chairs[i - 1], seating.chairs[i]];
      assert.ok(Math.hypot(p.x - q.x, p.z - q.z) > rules.seat.size - 0.01, `${where}: chairs apart`);
    }
  if (desk) {
    assert.ok(inside(plan, desk.x - desk.width / 2, 0, desk.z) && inside(plan, desk.x + desk.width / 2, 0, desk.z));
    assert.ok(desk.z > stage.frontZ, `${where}: desk in front of the stage`);
  }
  for (const s of screens) {
    assert.ok(inside(plan, s.x - s.width / 2, s.y - s.height / 2, s.z, 0.3), `${where}: screen ${s.id} inside`);
    assert.ok(inside(plan, s.x + s.width / 2, s.y + s.height / 2, s.z, 0.3), `${where}: screen ${s.id} inside`);
  }
  const centre = screens.find((s) => s.id === 'centre');
  for (const s of screens.filter((x) => x.id !== 'centre')) {
    if (centre) assert.ok(Math.abs(s.x) - s.width / 2 >= centre.width / 2, `${where}: screens side by side`);
  }
  for (const t of trusses) {
    assert.ok(t.h < plan.height, `${where}: truss under the ceiling`);
    assert.ok(Math.abs(t.x0) <= plan.width / 2 && Math.abs(t.x1) <= plan.width / 2, `${where}: truss inside`);
    assert.equal(t.towers.length, t.flown ? 0 : 2, `${where}: a truss is flown or stands on two towers`);
  }
  const byRole = (role: string) => fixtures.filter((f) => f.role === role).length;
  assert.equal(byRole('front'), plan.front, `${where}: front lights`);
  assert.equal(byRole('far'), plan.far, `${where}: far lights`);
  assert.equal(byRole('back'), plan.back, `${where}: back lights`);
  assert.equal(byRole('mover'), plan.movers, `${where}: moving heads`);
  assert.equal(byRole('uplight'), plan.uplights, `${where}: uplights`);
  for (const f of fixtures) assert.ok(inside(plan, ...f.pos, 0.5), `${where}: light inside the hall`);
  // whatever stands on the left of the hall at the sides stands on the right too, in the same place
  for (const kind of ['uplight', 'front-wall'] as const) {
    const side = fixtures.filter((f) =>
      kind === 'uplight' ? f.role === 'uplight' : f.role === 'front' && f.on === 'wall',
    );
    const key = (x: number, z: number) => `${Math.round(x * 100)},${Math.round(z * 100)}`;
    const left = side.filter((f) => f.pos[0] < 0).map((f) => key(-f.pos[0], f.pos[2]));
    const right = side.filter((f) => f.pos[0] > 0).map((f) => key(f.pos[0], f.pos[2]));
    assert.equal(side.length % 2, 0, `${where}: ${kind}s in pairs`);
    assert.deepEqual(left.sort(), right.sort(), `${where}: ${kind}s match left and right`);
  }
  // lights never stand among the guests: they are on truss, ceiling or walls, or sit low by the stage and the drape
  for (const f of fixtures) {
    const [x, y, z] = f.pos;
    if (f.on === 'floor') {
      const upstage = f.role === 'mover' && z <= stage.frontZ;
      assert.ok(f.role === 'uplight' || upstage, `${where}: a ${f.role} light stands on the floor`);
    }
    if (f.on === 'wall')
      assert.ok(Math.abs(x) >= plan.width / 2 - 0.2 || z >= plan.length / 2 - 0.2, `${where}: on a wall`);
    if (f.on === 'ceiling' || f.on === 'wall')
      assert.ok(y >= Math.min(2.2, plan.height - 0.5), `${where}: a ${f.role} light hangs too low`);
  }
  for (const s of speakers.filter((x) => x.kind === 'delay'))
    assert.ok(Math.abs(s.pos[0]) >= plan.width / 2 - 0.3, `${where}: delay loudspeakers are on the side walls`);
  for (const c of cameras)
    if (c.where === 'back') assert.ok(c.pos[2] >= plan.length / 2 - 1, `${where}: the tripod camera is at the back`);
    else assert.ok(Math.abs(c.pos[0]) >= plan.width / 2 - 0.25, `${where}: the other cameras are on the walls`);
  // a projector in front of the guests stays low, or is up out of their way
  for (const p of a.projectors) {
    const [x, y, z] = p.pos;
    assert.ok(inside(plan, x, y, z, 0.3), `${where}: projector inside`);
    if (p.spot === 'cart') assert.ok(y < 1 && (z > stage.frontZ || Math.abs(x) > stage.width / 2), `${where}: cart`);
    if (p.spot === 'floor') assert.ok(y <= p.base + 0.2, `${where}: on the floor`);
    // from the ceiling: up high, or down far enough to look under the front lights, never at head height
    if (p.spot === 'ceiling') assert.ok(y >= Math.min(2.4, plan.height - 0.4) - 0.01, `${where}: under the ceiling`);
    if (p.spot === 'back') assert.ok(z >= plan.length / 2 - 0.6, `${where}: at the very back`);
  }
  for (const s of speakers) assert.ok(inside(plan, ...s.pos, 0.3), `${where}: loudspeaker inside`);
  for (const s of subs) assert.ok(inside(plan, ...s, 0.3), `${where}: subwoofer inside`);
  for (const c of cameras) assert.ok(inside(plan, ...c.pos), `${where}: camera inside`);
  assert.equal(speakers.length > 0, plan.sound !== 'none', `${where}: loudspeakers when there is sound`);
  // loudspeakers part way down the hall stand among the guests, not behind the last of them
  for (const s of speakers.filter((x) => x.kind === 'delay'))
    assert.ok(s.pos[2] < stage.frontZ + seating.deep, `${where}: delay loudspeakers inside the audience`);
  for (const i of items) assert.ok(Number.isInteger(i.qty) && i.qty > 0, `${where}: ${i.name} quantity ${i.qty}`);
  assert.equal(new Set(items.map((i) => `${i.group} ${i.name}`)).size, items.length, `${where}: no item twice`);
}

test('any plan, with any choices and sizes, gives a hall that holds everything', () => {
  const r = series(20261211);
  for (let i = 0; i < 3000; i++) {
    const plan = anyPlan(r);
    checks(plan, analyze(plan), `plan ${i} ${encodePlan(plan)}`);
  }
});

test('a plan survives its link, and the link of a room plan is not read as an event', () => {
  const r = series(7);
  for (let i = 0; i < 300; i++) {
    const plan = anyPlan(r);
    const code = encodePlan(plan);
    assert.ok(code.length <= 8000 && /^[A-Za-z0-9_-]+$/.test(code), 'fits the request form');
    assert.deepEqual(decodePlan(code), plan);
  }
  assert.equal(decodePlan(encodeRoom(roomPlan)), null);
  for (const junk of ['', 'AAAA', 'not a code', btoa('{"a":1}'), btoa('["ev0",1]')])
    assert.equal(decodePlan(junk), null);
});

test('whatever arrives in a link is repaired', () => {
  const plan = normalizePlan({
    length: Number.NaN,
    width: 1e9,
    height: -3,
    stageWidth: 400,
    stageDepth: 'deep',
    guests: -5,
    cameras: 99,
    front: 3.6,
    screen: '<script>',
    lectern: 'center',
    panel: 'table',
  });
  assert.equal(plan.length, defaultPlan.length);
  assert.equal(plan.width, rules.hall.width[1]);
  assert.equal(plan.height, rules.hall.height[0]);
  assert.ok(plan.stageWidth <= rules.stage.width[1]);
  assert.equal(plan.guests, 1);
  assert.equal(plan.cameras, 3);
  assert.equal(plan.front, 4);
  assert.equal(plan.screen, defaultPlan.screen);
  assert.equal(plan.lectern, 'left', 'a lectern stands beside a panel, not in the middle of it');
});

test('the ready-made events are what they say', () => {
  const get = (id: (typeof scenarios)[number]['id']) => {
    const plan = applyScenario(base, id);
    return { plan, a: analyze(plan) };
  };
  const meeting = get('meeting').a;
  assert.equal(meeting.seating.seated, 150);
  assert.ok(meeting.lectern && meeting.screens.length === 1);
  const panel = get('panel').a;
  assert.equal(panel.panel?.seats.length, 4);
  assert.ok(!panel.panel?.table && !panel.lectern);
  const conference = get('conference').a;
  assert.deepEqual(
    conference.screens.map((s) => `${s.id} ${s.kind}`),
    ['centre led', 'left projection', 'right projection'],
  );
  assert.ok(conference.speakers.some((s) => s.kind === 'array') && conference.trusses.length === 2);
  assert.equal(conference.seating.seated, 350);
  // 350 chairs end well short of the back of this hall, so there is nothing for delay loudspeakers to do
  assert.ok(!conference.speakers.some((s) => s.kind === 'delay'));
  const full = analyze(normalizePlan({ ...applyScenario(base, 'conference'), guests: null }));
  assert.ok(
    full.speakers.some((s) => s.kind === 'delay'),
    'a full hall of this length does need them',
  );
  const gala = get('gala').a;
  assert.equal(gala.seating.seated, 200);
  assert.ok(gala.seating.tables.every((t) => t.kind === 'round'));
  const show = get('show');
  assert.equal(show.plan.seating, 'standing');
  assert.ok(show.a.seating.seated > 200 && show.a.subs.length === 6 && show.a.monitors.length === 4);
  // switching between them keeps the units
  assert.equal(applyScenario(normalizePlan({ ...base, unit: 'm' }), 'gala').unit, 'm');
});

test('a screen that a low ceiling pushes down behind a panel is pointed out', () => {
  const low = (height: number) => analyze(normalizePlan({ ...applyScenario(base, 'panel'), height }));
  const note = (a: ReturnType<typeof low>) => a.notes.some((n) => n.includes('people on the panel'));
  assert.ok(note(low(3)), 'a 10 ft room leaves no space above the heads');
  assert.ok(!note(low(4.9)), 'a 16 ft room does');
});

test('projectors at the back stay on a truss against the back wall wherever the desk goes', () => {
  for (const techSpot of ['back', 'middle', 'corner'] as const) {
    const plan = normalizePlan({ ...base, projector: 'back', sideProjector: 'back', techSpot, far: 2 });
    const a = analyze(plan);
    const rear = a.trusses.find((t) => t.id === 'far');
    assert.ok(rear && Math.abs(rear.z - (plan.length / 2 - 0.5)) < 0.02, techSpot);
    assert.ok(
      a.projectors.every((p) => p.pos[2] === rear.z && p.pos[1] > 2),
      techSpot,
    );
    assert.ok(a.fixtures.filter((f) => f.role === 'far').every((f) => f.on === 'truss' && f.pos[2] === rear.z));
  }
});

test('the front truss never stands unnoticed in a projector’s light', () => {
  const r = series(5);
  let checked = 0;
  for (let i = 0; i < 3000; i++) {
    const plan = anyPlan(r);
    const a = analyze(plan);
    const truss = a.trusses.find((t) => t.id === 'front');
    if (!truss || plan.front === 0 || plan.frontOn !== 'truss') continue;
    const warned = a.notes.some((n) => n.includes('shade part of the picture'));
    for (const p of a.projectors) {
      const s = a.screens.find((x) => x.id === p.screen) as (typeof a.screens)[number];
      const t: number = (truss.z - s.z) / (p.pos[2] - s.z); // 0 at the screen, 1 at the projector
      if (p.spot === 'rear' || !(t > 0.001 && t < 0.999)) continue;
      const at = (from: number, to: number): number => from + (to - from) * t;
      const across: boolean =
        at(s.x - s.width / 2, p.pos[0]) < truss.x1 - 0.05 && at(s.x + s.width / 2, p.pos[0]) > truss.x0 + 0.05;
      const level: boolean =
        at(s.y + s.height / 2, p.pos[1]) > truss.h - rules.truss / 2 + 0.01 &&
        at(s.y - s.height / 2, p.pos[1]) < truss.h + rules.truss / 2 - 0.01;
      assert.ok(!(across && level) || warned, `plan ${i} ${encodePlan(plan)}`);
      checked++;
    }
  }
  assert.ok(checked > 100, `${checked} beams crossed a truss line`);
  const panel = applyScenario(base, 'panel');
  const a = analyze(panel);
  const truss = a.trusses.find((t) => t.id === 'front');
  assert.ok(truss && a.projectors[0].pos[2] < truss.z, 'in the panel talk it hangs between the truss and the screen');
  assert.ok(!a.notes.some((n) => n.includes('shade')));
});

test('uplights light the drape from in front of it and stay off the screen', () => {
  const plan = normalizePlan({ ...base, uplights: 16, screen: 'projection', projector: 'rear' });
  const a = analyze(plan);
  const cloth = drapeZ(plan, a.stage.backZ);
  const middle = a.screens.find((s) => s.id === 'centre');
  const along = a.fixtures.filter((f) => f.role === 'uplight' && f.target[2] === cloth);
  assert.ok(middle && along.length >= 6);
  for (const f of along) {
    assert.ok(f.pos[2] > cloth && f.pos[2] < cloth + 0.3, 'just in front of the cloth');
    assert.ok(Math.abs(f.pos[0]) > middle.width / 2, 'beside the picture, not under it');
  }
});

test('links made before the new mounts still open', () => {
  const old = normalizePlan({
    ...base,
    projector: 'near',
    sideProjector: undefined,
    frontOn: 'stands',
    farOn: 'stands',
    backOn: 'stands',
  });
  // one place for all the screens became one for the screen behind the stage and one for the screens at the sides: a
  // low cart never stood in front of the screen behind the stage, so there it hangs from the front truss
  assert.deepEqual(
    [old.projector, old.sideProjector, old.frontOn, old.farOn, old.backOn],
    ['truss', 'cart', 'truss', 'truss', 'truss'],
  );
  const far = normalizePlan({ ...base, projector: 'far', sideProjector: undefined });
  assert.deepEqual([far.projector, far.sideProjector], ['back', 'back']);
  assert.equal(normalizePlan({ ...base, projector: 'cart', sideProjector: undefined }).sideProjector, 'cart');
  const hung = normalizePlan({ ...base, projector: 'ceiling', projectorThrow: 7.5 });
  assert.equal(decodePlan(encodePlan(hung))?.projectorThrow, 7.5);
  assert.equal(analyze(hung).projectors[0].throw, 7.5);
});

test('a screen too high for the front row is pointed out to us', () => {
  const steep = (changes: Partial<EventPlan>) =>
    analyze(normalizePlan({ ...base, ...changes })).warnings.some((w) => w.includes('look up more than'));
  assert.ok(!steep({}), 'the usual meeting is comfortable');
  assert.ok(
    steep({ height: 12, stageHeight: 1.5, stageDepth: 1, screen: 'led', screenWidth: 8 }),
    'a big wall right above the first row is not',
  );
});

test('nothing is added that was not asked for', () => {
  const bare = normalizePlan({
    ...base,
    stage: false,
    drape: false,
    lectern: 'none',
    seating: 'none',
    tech: false,
    screen: 'none',
    sound: 'none',
    front: 0,
    uplights: 0,
    wireless: 4,
  });
  const a = analyze(bare);
  assert.deepEqual(a.items, []);
  assert.deepEqual(a.warnings, []);
});

test('the client reads a short list by function, without brands, models or cables', () => {
  const r = series(99);
  const plans = [...scenarios.map((s) => applyScenario(base, s.id)), ...Array.from({ length: 200 }, () => anyPlan(r))];
  for (const plan of plans) {
    const a = analyze(plan);
    const list = clientList(plan, a);
    const text = list.map((l) => `${l.name} ${l.detail}`).join(' | ');
    assert.doesNotMatch(text, brands);
    assert.doesNotMatch(text, /cable|dmx|console|processor|power|kw\b|circuit|lumens|throw|undefined|NaN/i);
    assert.equal(new Set(list.map((l) => l.name)).size, list.length, 'no line twice');
    const message = clientText(plan, a);
    assert.ok(message.length > 15 && message.length <= 900);
    assert.doesNotMatch(message, /undefined|NaN/);
  }
});

test('the business gets the full list, with the crew and what to check', () => {
  const plan = applyScenario(base, 'conference');
  const sections = estimateSections(plan, analyze(plan), 'https://example.com/x');
  const titles = sections.map((s) => s.title);
  for (const t of ['Event planner', 'Staging', 'Video', 'Audio', 'Lighting', 'Truss and rigging', 'Crew', 'To check'])
    assert.ok(titles.includes(t), t);
  assert.ok(sections[0].lines[0].includes('https://example.com/x'));
});

test('a request from the event planner reaches us with the full list and the detailed link', () => {
  const plan = applyScenario(base, 'gala');
  const code = encodePlan(plan);
  const input = inquirySchema.parse({
    kind: 'quote',
    division: 'events',
    name: 'Test Person',
    email: 'test@example.com',
    message: clientText(plan, analyze(plan)),
    service: 'Live Event',
    timeline: 'June 12',
    location: 'A hotel ballroom',
    plan: code,
    startedAt: Date.now() - 5000,
  });
  const mail = composeInquiryEmail('abcdef12-0000', input, [], 'https://k4av.com');
  assert.ok(mail.text.includes(`https://k4av.com/events/planner?staff=1#p=${code}`));
  assert.ok(mail.text.includes('Event date: June 12') && mail.text.includes('Venue: A hotel ballroom'));
  for (const t of ['STAGING', 'VIDEO', 'AUDIO', 'LIGHTING', 'CREW']) assert.ok(mail.text.includes(t), t);
  assert.ok(!mail.text.includes('SCHEDULE: DISPLAYS'), 'not read as a meeting room');
  assert.ok(!mail.text.includes(`plan: ${code}`));
  // a room plan still goes to the room planner
  const room = planEstimate(encodeRoom(roomPlan), 'https://k4av.com');
  assert.ok(JSON.stringify(room).includes('https://k4av.com/integration/planner?staff=1'));
  assert.ok(!JSON.stringify(room).includes('/events/planner'));
  assert.ok(decodeRoom(encodeRoom(roomPlan)));
});

const stand = (plan: EventPlan, name: string) => {
  const a = analyze(plan);
  const at = (p: [number, number, number]) => [p[0], p[2]] as [number, number];
  if (name === 'lectern') return a.lectern ? ([a.lectern.x, a.lectern.z] as [number, number]) : null;
  const found =
    a.speakers.find((s) => s.id === name)?.pos ??
    a.fixtures.find((f) => f.move === name)?.pos ??
    a.cameras.find((c) => c.id === name)?.pos ??
    a.projectors.find((p) => `pj${p.screen}` === name)?.pos ??
    (/^sub[0-9]/.test(name) ? a.subs[Number(name.slice(3))] : undefined) ??
    (/^mon[0-9]/.test(name) ? a.monitors[Number(name.slice(3))] : undefined);
  if (found) return at(found);
  const chair = a.seating.chairs.find((c) => c.id === name);
  if (chair) return [chair.x, chair.z] as [number, number];
  const table = a.seating.tables.find((t) => t.id === name);
  return table ? ([table.x, table.z] as [number, number]) : null;
};

test('everything in the hall can be dragged, and goes where it is put when it may', () => {
  const plan = normalizePlan({
    ...applyScenario(base, 'conference'),
    guests: 120,
    sideProjector: 'ceiling',
    movers: 3,
    uplights: 6,
    cameras: 3,
    monitors: 2,
  });
  const a = analyze(plan);
  const sw = a.stage.width;
  const goes = (name: string, x: number, z: number, wantX = x, wantZ = z) => {
    const there = stand(moveTo(plan, name, x, z), name);
    assert.ok(there, name);
    assert.ok(
      Math.abs(there[0] - wantX) < 0.02 && Math.abs(there[1] - wantZ) < 0.02,
      `${name}: ${there} not ${wantX},${wantZ}`,
    );
  };
  // the lectern and the monitors stay on the stage
  goes('lectern', 1, a.stage.frontZ - 1.2);
  goes('mon0', -1, a.stage.frontZ - 0.6);
  // a loudspeaker beside the stage moves along it; dragged into the hall it stops at the stage edge
  const sp = a.speakers.find((s) => s.kind === 'stand' || s.kind === 'array');
  assert.ok(sp);
  goes(sp.id, sp.pos[0], sp.pos[2] - 0.4);
  assert.ok((stand(moveTo(plan, sp.id, sp.pos[0], a.stage.frontZ + 9), sp.id) as number[])[1] <= a.stage.frontZ + 1.2);
  assert.ok(sw > 0);
  // chairs go anywhere behind the stage, and a table takes its chairs along
  const chair = a.seating.chairs[40];
  goes(chair.id as string, chair.x + 1, chair.z + 1);
  // hanging from the ceiling, a projector moves over the hall in both ways
  const hung = a.projectors.find((p) => p.spot === 'ceiling');
  assert.ok(hung);
  goes(`pj${hung.screen}`, 2, plan.length / 2 - 3);
  // a light on a truss slides along it and stays in its line
  const lamp = a.fixtures.find((f) => f.on === 'truss');
  assert.ok(lamp);
  const slid = analyze(moveTo(plan, lamp.move, 1.5, 3)).fixtures.find((f) => f.id === lamp.id);
  assert.ok(slid && Math.abs(slid.pos[0] - 1.5) < 0.02 && slid.pos[2] === lamp.pos[2] && slid.pos[1] === lamp.pos[1]);
  // the desk keeps its own place in the plan
  assert.equal(moveTo(plan, 'desk', 3, 9).techX, 3);
  // and all of it goes back
  const moved = moveTo(
    moveTo(moveTo(plan, 'lectern', 1, a.stage.frontZ - 1.2), chair.id as string, 0, 8),
    'desk',
    3,
    9,
  );
  assert.equal(movedCount(moved), 3);
  assert.deepEqual(putBack(moved), { ...plan, moves: {}, techX: null, techZ: null });
  assert.equal(movedCount(putBack(moved)), 0);
});

test('a table carries its chairs, and a chair dragged on its own leaves the table', () => {
  const plan = applyScenario(base, 'gala');
  const a = analyze(plan);
  const table = a.seating.tables[5];
  const mine = a.seating.chairs.filter((c) => c.of === 5);
  assert.ok(mine.length >= 6);
  const b = analyze(moveTo(plan, table.id, table.x + 1.5, table.z + 1));
  const [t2] = b.seating.tables.filter((t) => t.id === table.id);
  assert.ok(Math.abs(t2.x - table.x - 1.5) < 0.02 && Math.abs(t2.z - table.z - 1) < 0.02);
  for (const c of mine) {
    const after = b.seating.chairs.find((x) => x.id === c.id) as (typeof mine)[number];
    assert.ok(
      Math.abs(after.x - c.x - 1.5) < 0.02 && Math.abs(after.z - c.z - 1) < 0.02,
      'the chair went with its table',
    );
  }
  const one = analyze(
    moveTo(moveTo(plan, table.id, table.x + 1.5, table.z + 1), mine[0].id as string, mine[0].x, mine[0].z + 2),
  );
  const c0 = one.seating.chairs.find((x) => x.id === mine[0].id);
  assert.ok(
    c0 && Math.abs(c0.x - mine[0].x) < 0.02 && Math.abs(c0.z - mine[0].z - 2) < 0.02,
    'a chair dragged itself stays where put',
  );
});

test('what was dragged stays through other changes, and is forgotten when it no longer means the same thing', () => {
  const plan = normalizePlan({ ...applyScenario(base, 'conference'), guests: 80 });
  const a = analyze(plan);
  const chair = a.seating.chairs[30];
  const lamp = a.fixtures.find((f) => f.role === 'front' && f.on === 'truss');
  assert.ok(lamp, 'the conference has front lights on a truss');
  const names = (q: EventPlan) => Object.keys(q.moves);
  let p = moveTo(moveTo(plan, chair.id as string, chair.x + 1, chair.z), lamp.move, 2, lamp.pos[2]);
  assert.ok(names(p).includes(chair.id as string) && names(p).includes(lamp.move));
  // a chair is named by where the plan seats it, so more guests leave it where it was dragged to
  p = change(p, { guests: 160 });
  assert.ok(names(p).includes(chair.id as string));
  const there = analyze(p).seating.chairs.find((c) => c.id === chair.id);
  assert.ok(there && Math.abs(there.x - chair.x - 1) < 0.02);
  // a different kind of seating is another chair altogether
  assert.ok(!names(change(p, { seating: 'rounds' })).includes(chair.id as string));
  // the same for a light when the row it hangs in changes
  assert.ok(!names(change(p, { front: p.front + 1 })).includes(lamp.move));
  assert.ok(!names(change(p, { frontOn: 'ceiling' })).includes(lamp.move));
  // the screens at the sides keep their projectors when the middle screen changes, and lose them when they change
  const cart = a.projectors.find((x) => x.screen === 'left');
  assert.ok(cart);
  const car = moveTo(plan, 'pjleft', cart.pos[0], cart.pos[2] + 1);
  assert.ok('pjleft' in change(car, { screen: 'projection' }).moves);
  assert.ok(!('pjleft' in change(car, { sides: 'led' }).moves));
  assert.ok(!('pjleft' in change(car, { sideProjector: 'ceiling' }).moves));
  // other changes leave everything alone
  assert.deepEqual(change(p, { movers: p.movers + 1 }).moves, p.moves);
  assert.deepEqual(change(p, { stageDepth: p.stageDepth + 0.5 }).moves, p.moves);
});

test('a plan with a hundred and sixty things dragged still fits the request form', () => {
  const moves: Record<string, [number, number]> = {};
  for (let i = 0; i < 200; i++) moves[`c${-5000 - i},${-9000 + i}`] = [-69.99 + i / 1000, -89.99 + i / 1000];
  const plan = normalizePlan({ ...base, moves });
  assert.equal(Object.keys(plan.moves).length, rules.maxMoves);
  const code = encodePlan(plan);
  assert.ok(code.length <= 8000, `${code.length} characters`);
  assert.deepEqual(decodePlan(code), plan);
  const request = (division: 'events' | 'integration') =>
    inquirySchema.safeParse({
      kind: 'quote',
      division,
      name: 'Test Person',
      email: 'test@example.com',
      message: 'Hello, a small event.',
      service: 'Live Event',
      plan: code,
      startedAt: Date.now() - 5000,
    }).success;
  assert.ok(code.length > 2000, 'a long code, longer than a room plan ever is');
  assert.equal(request('events'), true);
  assert.equal(request('integration'), false, 'the room planner keeps its short limit');
  // names that could do harm are not kept
  const rough = normalizePlan({
    moves: JSON.parse(
      '{"__proto__":[1,2],"a b":[1,2],"<x>":[1,2],"lectern":[null,2],"desk":"no","sp0":[1,2,3],"ok1":[1e9,-1e9]}',
    ),
  });
  assert.deepEqual(Object.keys(rough.moves), ['ok1']);
  assert.equal(Object.getPrototypeOf(rough.moves), Object.prototype);
  assert.ok(
    Math.abs(rough.moves.ok1[0]) <= rules.hall.width[1] && Math.abs(rough.moves.ok1[1]) <= rules.hall.length[1],
  );
});

test('uplights always stand in matching pairs, the same on the left and on the right', () => {
  for (const asked of [1, 2, 3, 5, 6, 7, 11, 40, 41]) {
    const plan = normalizePlan({ ...base, uplights: asked, screen: 'led' });
    assert.equal(plan.uplights % 2, 0);
    assert.equal(plan.uplights, Math.min(40, asked + (asked % 2)));
    const lights = analyze(plan).fixtures.filter((f) => f.role === 'uplight');
    assert.equal(lights.filter((f) => f.pos[0] < 0).length, lights.filter((f) => f.pos[0] > 0).length);
  }
  const walls = normalizePlan({ ...base, frontOn: 'walls', front: 5 });
  assert.equal(walls.front, 6);
  const sides = analyze(walls).fixtures.filter((f) => f.on === 'wall' && f.role === 'front');
  assert.equal(sides.filter((f) => f.pos[0] < 0).length, 3);
  assert.equal(sides.filter((f) => f.pos[0] > 0).length, 3);
  // dragging one drags its twin
  const a = analyze(normalizePlan({ ...base, uplights: 8, screen: 'led' }));
  const first = a.fixtures.filter((f) => f.role === 'uplight' && f.pos[0] < 0)[1];
  const b = analyze(
    moveTo(normalizePlan({ ...base, uplights: 8, screen: 'led' }), first.move, first.pos[0] - 0.6, 0),
  ).fixtures;
  const left = b.find((f) => f.id === first.id) as (typeof b)[number];
  const twin = b.find((f) => f.move === first.move && f.id !== first.id) as (typeof b)[number];
  assert.ok(
    Math.abs(left.pos[0] - first.pos[0]) > 0.3 &&
      Math.abs(left.pos[0] + twin.pos[0]) < 0.011 &&
      left.pos[2] === twin.pos[2],
  );
});

test('the screen behind the stage never has its projector on a low cart, the screens at the sides may', () => {
  const r = series(808);
  let carts = 0;
  for (let i = 0; i < 1500; i++) {
    const plan = anyPlan(r);
    assert.notEqual(plan.projector, 'cart');
    for (const p of analyze(plan).projectors) {
      if (p.screen === 'centre') assert.notEqual(p.spot, 'cart', encodePlan(plan));
      else carts += p.spot === 'cart' ? 1 : 0;
    }
  }
  assert.ok(carts > 20, 'the side screens do get them');
  // a short throw projector for the middle screen stands on the stage and throws up, no taller than a cart
  const short = analyze(normalizePlan({ ...base, projector: 'floor', screen: 'projection', sides: 'none' }));
  const [p] = short.projectors;
  assert.ok(
    p.spot === 'floor' && p.pos[2] < short.stage.frontZ && p.base === short.stage.height && p.pos[1] < p.base + 0.3,
  );
  // the two groups of screens have their own places
  const mixed = analyze(
    normalizePlan({ ...base, screen: 'projection', sides: 'projection', projector: 'back', sideProjector: 'cart' }),
  );
  assert.deepEqual(mixed.projectors.map((q) => `${q.screen} ${q.spot}`).sort(), [
    'centre back',
    'left cart',
    'right cart',
  ]);
});

test('a line array hangs like a J: its boxes look further down and tuck back toward the stage', () => {
  const boxes = arrayBoxes(8, 6);
  assert.equal(boxes.length, 8);
  for (let i = 1; i < boxes.length; i++) {
    assert.ok(boxes[i].tilt > boxes[i - 1].tilt, 'each looks further down than the one above');
    assert.ok(boxes[i].y < boxes[i - 1].y, 'and hangs below it');
    assert.ok(boxes[i].z < boxes[i - 1].z, 'and sits further back toward the stage, where z is smaller');
  }
  assert.equal(boxes[0].tilt, 0);
  assert.ok(Math.abs(boxes[0].z) < 1e-9 && boxes[0].y < 6 && boxes[0].y > 5.5);
  // the bottom of the array reaches into the audience: its front still leans out toward the guests
  const { depth } = rules.array;
  const last = boxes[boxes.length - 1];
  const front = last.z + (depth / 2) * Math.cos(last.tilt);
  assert.ok(
    front < depth / 2 && front > depth / 2 - 0.5,
    'the J is gentle: the front moves back a little, never forward',
  );
});

test('anything dragged to the far corners of the world still ends up inside the hall, where it may be', () => {
  for (const s of scenarios) {
    const plan = applyScenario(base, s.id);
    // every light, loudspeaker, camera, projector and the rest; of the chairs and tables, every fortieth
    const names = movable(analyze(plan)).filter((n, i) => !/^[ct][-0-9]/.test(n) || i % 40 === 0);
    for (const name of names)
      for (const [x, z] of [
        [-80, -90],
        [80, 90],
        [0, 90],
        [-80, 0],
      ]) {
        const dragged = moveTo(plan, name, x, z);
        checks(dragged, analyze(dragged), `${s.id}: ${name} dragged to ${x}, ${z}`);
      }
  }
});
