import assert from 'node:assert/strict';
import test from 'node:test';
import { filterFlow, signalFlow, simpleFlow } from '../lib/planner/flow.ts';
import {
  analyze,
  applyScenario,
  decodePlan,
  defaultPlan,
  encodePlan,
  normalizePlan,
  scenarios,
} from '../lib/planner/model.ts';
import { buildSheets } from '../lib/planner/sheet.ts';
import { clientList, clientText, estimateSections } from '../lib/planner/summary.ts';
import { composeInquiryEmail } from '../lib/inquiry-email.ts';
import { inquirySchema } from '../lib/validation.ts';

const plan = (over: Record<string, unknown> = {}) => normalizePlan({ ...defaultPlan, ...over });
const room = (id: string) => applyScenario(plan(), id as never);
const brands = /shure|q-sys|logitech|poly |neat|crestron|biamp|extron|yealink|samsung|\bnc-\d|mxa\d/i;

test('the client list names things by function, with no brand, model or cable', () => {
  for (const s of scenarios) {
    const p = room(s.id);
    const a = analyze(p);
    const list = clientList(p, a);
    assert.ok(list.length >= 3, s.id);
    const text = list.map((l) => `${l.name} ${l.detail}`).join(' | ');
    assert.doesNotMatch(text, brands, s.id);
    assert.doesNotMatch(text, /hdmi|usb|cat6|poe|70 v/i, s.id);
    assert.ok(/display|led wall|projector/i.test(list[0].name), `${s.id}: the display comes first`);
  }
});

test('the client list holds the control processor and the audio processor when the room has them', () => {
  const big = room(scenarios.find((s) => s.type === 'boardroom')!.id);
  const names = clientList(big, analyze(big)).map((l) => l.name);
  assert.ok(names.includes('Audio processor (DSP)') || !big.dsp);
  const none = plan({ roomType: 'huddle', dsp: false, bar: 'compact', control: 'none' });
  const light = clientList(none, analyze(none)).map((l) => l.name);
  assert.ok(!light.includes('Audio processor (DSP)'));
  assert.ok(!light.includes('Control processor'));
});

test('the text for the request form is short and has no brands', () => {
  const p = room(scenarios[0].id);
  const text = clientText(p, analyze(p));
  assert.ok(text.length <= 900 && text.length > 40);
  assert.doesNotMatch(text, brands);
  assert.ok(text.includes('Includes:'));
});

test('the plain flow has no power, no cable names, no plumbing boxes and no dangling lines', () => {
  for (const s of scenarios) {
    const p = room(s.id);
    const full = signalFlow(p, analyze(p));
    const simple = simpleFlow(full);
    const ids = new Set(simple.nodes.map((n) => n.id));
    assert.ok(
      simple.links.every((l) => l.signal !== 'power'),
      s.id,
    );
    assert.ok(
      simple.links.every((l) => l.label === '' && !l.analog),
      s.id,
    );
    for (const gone of ['pdu', 'switch', 'vswitch', 'amp']) assert.ok(!ids.has(gone), `${s.id}: ${gone}`);
    assert.ok(
      simple.links.every((l) => ids.has(l.from) && ids.has(l.to)),
      `${s.id}: every line joins two boxes`,
    );
    assert.ok(
      simple.nodes.every((n) => n.detail === undefined),
      s.id,
    );
    const keys = simple.links.map((l) => `${l.from}>${l.to}>${l.signal}`);
    assert.equal(new Set(keys).size, keys.length, `${s.id}: one line for each pair`);
    // the room system still has something coming in and something going out
    assert.ok(
      simple.links.some((l) => l.to === 'system'),
      s.id,
    );
    assert.ok(simple.links.length <= filterFlow(full, 'all').links.length, s.id);
  }
});

test('a line that went through the amplifier or the switch now joins the boxes on either side', () => {
  const p = plan({
    roomType: 'boardroom',
    seats: 12,
    shape: 'boat',
    speakers: 'ceiling',
    dsp: true,
    mics: 'ceiling',
    cameras: 'two',
    bar: 'none',
  });
  const full = signalFlow(p, analyze(p));
  assert.ok(full.nodes.some((n) => n.id === 'amp'));
  const simple = simpleFlow(full);
  assert.ok(simple.links.some((l) => l.from === 'processor' && l.to === 'speakers' && l.signal === 'audio'));
  assert.ok(simple.links.some((l) => l.from === 'cameras' && l.to === 'system' && l.signal === 'video'));
});

test('the client prints two sheets, the business three', () => {
  const p = room(scenarios[1].id);
  const a = analyze(p);
  const client = buildSheets(p, a, '2026-12-08', false);
  const all = buildSheets(p, a, '2026-12-08');
  assert.equal(client.length, 2);
  assert.equal(all.length, 3);
  assert.ok(client[0].block.lines.some((l) => l.text.includes('Sheet 1 of 2')));
  assert.ok(client[1].block.lines.some((l) => l.text.includes('Sheet 2 of 2')));
  assert.ok(all[0].block.lines.some((l) => l.text.includes('Sheet 1 of 3')));
  const ids = client.flatMap((s) => s.placed.map((d) => d.drawing.id));
  assert.ok(!ids.includes('schedule') && !ids.includes('rack'));
});

test('the estimate for the business holds the equipment, the schedule and a link to the detailed view', () => {
  const p = room(scenarios[1].id);
  const a = analyze(p);
  const sections = estimateSections(p, a, 'https://k4av.com/integration/planner?staff=1#p=abc');
  const titles = sections.map((s) => s.title);
  assert.equal(titles[0], 'Room planner');
  assert.ok(sections[0].lines[0].includes('staff=1'));
  assert.ok(titles.includes('Equipment'));
  assert.ok(titles.some((t) => t.startsWith('Schedule: ')));
  const equipment = sections.find((s) => s.title === 'Equipment')!;
  assert.equal(equipment.lines.length, a.items.length);
  assert.ok(sections.every((s) => s.lines.length > 0 && s.lines.every((l) => l.trim().length > 0)));
});

test('a request can carry the plan, and only a plan code', () => {
  const base = {
    kind: 'quote',
    name: 'Test Person',
    email: 'test@example.com',
    message: 'A room for twelve people please.',
    service: 'Commercial AV',
    startedAt: Date.now() - 5000,
  };
  const code = encodePlan(defaultPlan);
  assert.ok(code.length < 1500, `the code is ${code.length} characters`);
  assert.ok(inquirySchema.safeParse({ ...base, plan: code }).success);
  assert.ok(inquirySchema.safeParse(base).success);
  assert.equal(inquirySchema.safeParse({ ...base, plan: 'not a code!' }).success, false);
  assert.equal(inquirySchema.safeParse({ ...base, plan: 'a'.repeat(2001) }).success, false);
  assert.deepEqual(decodePlan(code), defaultPlan);
});

test('the email for a request with a plan carries the whole estimate and the staff link; without a plan it does not', () => {
  const p = room(scenarios[1].id);
  const code = encodePlan(p);
  const input = inquirySchema.parse({
    kind: 'quote',
    name: 'Test Person',
    email: 'test@example.com',
    message: 'Meeting room from the planner.',
    service: 'Commercial AV',
    division: 'integration',
    plan: code,
    startedAt: Date.now() - 5000,
  });
  const mail = composeInquiryEmail('abcdef12-0000', input, [], 'https://k4av.com');
  assert.ok(mail.subject.includes('Test Person'));
  assert.ok(mail.text.includes(`https://k4av.com/integration/planner?staff=1#p=${code}`));
  assert.ok(mail.text.includes('EQUIPMENT'));
  assert.ok(mail.text.includes('SCHEDULE: DISPLAYS'));
  assert.ok(!mail.text.includes(`plan: ${code}`), 'the raw code is not printed as a row');
  assert.ok(mail.html.includes('<h3') && mail.html.includes('Equipment'));

  const plain = composeInquiryEmail('abcdef12-0000', { ...input, plan: undefined }, [], 'https://k4av.com');
  assert.ok(!plain.text.includes('EQUIPMENT'));
  const junk = composeInquiryEmail('abcdef12-0000', { ...input, plan: 'AAAA' }, [], 'https://k4av.com');
  assert.ok(!junk.text.includes('EQUIPMENT'), 'a code that holds no plan adds nothing');
});
