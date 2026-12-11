import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze,
  applyScenario,
  decodePlan,
  defaultPlan,
  drapeZ,
  encodePlan,
  normalizePlan,
  rules,
  scenarios,
  type Analysis,
  type EventPlan,
} from '../lib/event-planner/model.ts';
import { clientList, clientText, estimateSections } from '../lib/event-planner/summary.ts';
import { composeInquiryEmail, planEstimate } from '../lib/inquiry-email.ts';
import { decodePlan as decodeRoom, defaultPlan as roomPlan, encodePlan as encodeRoom } from '../lib/planner/model.ts';
import { inquirySchema } from '../lib/validation.ts';
import { anyPlan, series } from './event-plans.ts';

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
  if (plan.seating === 'rows')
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
  // lights never stand among the guests: they are on truss, ceiling or walls, or sit low by the stage and the drape
  for (const f of fixtures) {
    const [x, y, z] = f.pos;
    if (f.on === 'floor') {
      const upstage = f.role === 'mover' && z <= stage.backZ + 0.35;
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
    assert.ok(code.length <= 2000 && /^[A-Za-z0-9_-]+$/.test(code), 'fits the request form');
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
    const plan = normalizePlan({ ...base, projector: 'back', techSpot, far: 2 });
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
  const old = normalizePlan({ ...base, projector: 'near', frontOn: 'stands', farOn: 'stands', backOn: 'stands' });
  assert.deepEqual([old.projector, old.frontOn, old.farOn, old.backOn], ['cart', 'truss', 'truss', 'truss']);
  assert.equal(normalizePlan({ ...base, projector: 'far' }).projector, 'back');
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
