import { platform, signalFlow } from './flow.ts';
import { deviceSchedule } from './schedule.ts';
import { formatLength, roomLine, type Analysis, type Plan } from './model.ts';

// Two readers, two levels of detail. The client sees a short list by function: a control processor, a DSP, microphones,
// with no brands, no models and no cables. The business gets everything, by email, to prepare the detailed estimate.

export type ListLine = { name: string; detail: string };

const rackPlace = { behind: 'behind the display', room: 'in the room', outside: 'outside the room' } as const;

// What is in the room, in plain words and by function. The boxes that only carry signals along (switches, amplifier)
// are left out: they are in the estimate the business gets.
export function clientList(plan: Plan, a: Analysis): ListLine[] {
  const { displays, gear } = a;
  const ids = new Set(signalFlow(plan, a).nodes.map((n) => n.id));
  const lines: ListLine[] = [];
  const add = (name: string, detail = '') => lines.push({ name, detail });

  if (plan.displayType === 'led') add('LED wall', `about ${displays.size}"`);
  else if (plan.displayType === 'projector')
    add(
      displays.count === 1 ? 'Projector and screen' : 'Projectors and screens',
      `${displays.count} × ${displays.size}"`,
    );
  else add(displays.count === 1 ? 'Display' : 'Displays', `${displays.count} × ${displays.size}"`);
  if (plan.whiteboard) add('Interactive whiteboard');

  if (plan.bar !== 'none') add('Video bar', 'camera, microphones and speakers in one unit');
  const cameras = gear.cameras.filter((c) => c.kind !== 'bar').length;
  if (cameras) add(cameras === 1 ? 'Camera' : 'Cameras', String(cameras));

  const mics = gear.mics.length;
  if (mics) {
    const kind =
      plan.mics === 'table'
        ? 'table'
        : plan.mics === 'gooseneck'
          ? 'gooseneck'
          : plan.mics === 'pendant'
            ? 'hanging'
            : 'ceiling';
    add(mics === 1 ? 'Microphone' : 'Microphones', `${mics}, ${kind}`);
  }
  if (plan.wireless > 0) add('Wireless microphones', String(plan.wireless));

  if (gear.speakers.length) add('Ceiling speakers', String(gear.speakers.length));
  if (gear.wallSpeakers.length) add('Wall speakers', String(gear.wallSpeakers.length));
  if (plan.speakers === 'display') add('Speakers', 'in the display');
  if (ids.has('processor')) add('Audio processor (DSP)', 'echo control and mixing');
  if (ids.has('controller')) add('Control processor', 'runs the touch panel and the room');
  if (ids.has('touch')) add('Touch panel', plan.control === 'table' ? 'on the table' : 'on the wall');
  if (ids.has('gateway')) add('Wireless sharing gateway', 'share a laptop without a cable');
  const podium = gear.podium;
  if (plan.tablePanels) add('Table connection panels', 'power and cables for laptops');
  else if (gear.laptopInputs.length) add('Laptop cable', 'at the table');
  if (podium)
    add(
      podium.kind === 'table' ? 'Presenter table' : 'Presenter podium',
      podium.panel || podium.puck ? 'with the laptop connection' : '',
    );
  add('Room system', platform[plan.system]);
  if (gear.rack) add('Equipment rack', rackPlace[gear.rack.mode]);
  return lines;
}

// The first lines of the request message, in the client's own words: room, seats and what the list holds.
export function clientText(plan: Plan, a: Analysis): string {
  const u = plan.unit;
  const list = clientList(plan, a)
    .map((l) => l.name[0].toLowerCase() + l.name.slice(1))
    .join(', ');
  return [
    'Meeting room from the planner.',
    `Room ${formatLength(plan.length, u)} × ${formatLength(plan.width, u)}, ceiling ${formatLength(plan.height, u)}.`,
    roomLine(plan),
    `Includes: ${list}.`,
  ]
    .join('\n')
    .slice(0, 900);
}

export type EstimateSection = { title: string; lines: string[] };

// Everything the business needs, for the email that comes with a request: the whole equipment list with its notes,
// what to check, the device schedule with tags, places and heights (the rack's units are in it), and the cable runs.
export function estimateSections(plan: Plan, a: Analysis, link: string): EstimateSection[] {
  const u = plan.unit;
  const sections: EstimateSection[] = [
    {
      title: 'Room planner',
      lines: [
        `Detailed view: ${link}`,
        `Room ${formatLength(plan.length, u)} × ${formatLength(plan.width, u)}, ceiling ${formatLength(plan.height, u)}.`,
        roomLine(plan),
      ],
    },
    {
      title: 'Equipment',
      lines: a.items.map((i) => `${i.qty} × ${i.name}${i.note ? ` (${i.note})` : ''}`),
    },
  ];
  if (a.warnings.length) sections.push({ title: 'To check', lines: a.warnings });
  for (const group of deviceSchedule(plan, a)) {
    sections.push({
      title: `Schedule: ${group.title}`,
      lines: group.rows.map((r) => `${r.tag} · ${r.qty} × ${r.name} · ${r.where} · ${r.mount}`),
    });
  }
  const cables = [...new Set(a.gear.cables.map((c) => c.label))];
  if (cables.length) sections.push({ title: 'Cable runs on the plan', lines: cables });
  return sections;
}
