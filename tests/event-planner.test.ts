import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyze,
  applyScenario,
  decodePlan,
  defaultPlan,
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
