import type { EstimateSection, ListLine } from '../planner/summary.ts';
import {
  formatLength,
  stageHeightLabel,
  type Analysis,
  type EventPlan,
  type ItemGroup,
  type ProjectorSpot,
} from './model.ts';

// Two readers, as in the room planner. The client sees a short list by function: a stage, screens, sound, light, with
// no equipment list, no brands and no cables. The business gets everything by email, to prepare the quote.

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const projectorPlace: Record<ProjectorSpot, string> = {
  cart: 'on a low cart in front of the screen',
  floor: 'on the floor, right under the screen',
  rear: 'behind the screen',
  ceiling: 'hung from the ceiling',
  truss: 'on the front truss',
  back: 'on a truss at the back of the hall',
};

export function hallLine(plan: EventPlan): string {
  const u = plan.unit;
  return `Hall ${formatLength(plan.length, u)} × ${formatLength(plan.width, u)}, ceiling ${formatLength(plan.height, u)}.`;
}

export function stageLine(plan: EventPlan): string {
  const u = plan.unit;
  const size = `${formatLength(plan.stageWidth, u)} × ${formatLength(plan.stageDepth, u)}`;
  return plan.stage
    ? `Stage ${size}, ${stageHeightLabel(plan.stageHeight, u)} high.`
    : `No stage: a performance area of ${size} on the floor.`;
}

// How the guests sit, in a few words.
export function seatingText(plan: EventPlan, a: Analysis): string {
  const { seated, tables } = a.seating;
  if (plan.seating === 'none') return '';
  if (plan.seating === 'rows') return `${count(seated, 'chair')} in rows`;
  if (plan.seating === 'classroom') return `${count(seated, 'seat')} at classroom tables`;
  if (plan.seating === 'standing') return `standing, ${count(seated, 'guest')}`;
  const kind = plan.seating === 'cabaret' ? 'half-round' : 'round';
  return `${count(tables.length, `${kind} table`)} with ${count(seated, 'seat')}`;
}

export function clientList(plan: EventPlan, a: Analysis): ListLine[] {
  const u = plan.unit;
  const lines: ListLine[] = [];
  const add = (name: string, detail = '') => lines.push({ name, detail });
  const wide = (m: number) => `${formatLength(m, u)} wide`;

  if (a.stage.on)
    add(
      'Stage',
      `${formatLength(a.stage.width, u)} × ${formatLength(a.stage.depth, u)}, ${stageHeightLabel(a.stage.height, u)} high`,
    );
  if (plan.drape) add('Backdrop', 'black drape behind the stage');
  if (a.lectern) add('Lectern', plan.sound === 'none' ? '' : 'with a microphone');
  if (a.panel) {
    const mics = plan.sound === 'none' ? '' : ' with microphones';
    add('Panel discussion', `${a.panel.table ? 'table for' : 'armchairs for'} ${a.panel.seats.length}${mics}`);
  }
  const seating = seatingText(plan, a);
  if (seating) add('Seating', seating);

  const centre = a.screens.find((s) => s.id === 'centre');
  const sides = a.screens.filter((s) => s.id !== 'centre');
  if (centre) add(centre.kind === 'led' ? 'LED wall' : 'Projection screen', wide(centre.width));
  if (sides.length)
    add(
      sides[0].kind === 'led' ? 'LED screens at the sides' : 'Screens at the sides',
      `${sides.length} × ${wide(sides[0].width)}`,
    );
  // the screen behind the stage and the screens at the sides may have their projectors in different places
  const middle = a.projectors.find((p) => p.screen === 'centre');
  const beside = a.projectors.filter((p) => p.screen !== 'centre');
  const placed = (list: Analysis['projectors']) => {
    const spot = list[0].spot;
    if (spot === 'cart' && list.length > 1) return 'on low carts in front of the screens';
    if (spot === 'floor' && list[0].base > 0) return 'on the stage, close to the screen';
    return projectorPlace[spot];
  };
  if (middle && beside.length && (middle.spot !== beside[0].spot || middle.base !== beside[0].base)) {
    add('Projector, middle screen', placed([middle]));
    add(beside.length === 1 ? 'Projector, side screen' : 'Projectors, side screens', placed(beside));
  } else if (a.projectors.length) {
    add(a.projectors.length === 1 ? 'Projector' : 'Projectors', placed(a.projectors));
  }
  if (a.cameras.length) add(a.cameras.length === 1 ? 'Camera' : 'Cameras', `${a.cameras.length}, live on the screens`);

  const array = a.speakers.some((s) => s.kind === 'array');
  if (array) add('Main sound', 'line arrays, left and right');
  else if (a.speakers.some((s) => s.kind === 'stand')) add('Main sound', 'speakers on stands, left and right');
  if (a.subs.length) add('Subwoofers', String(a.subs.length));
  if (a.speakers.some((s) => s.kind === 'delay')) add('Delay speakers', 'for the back of the hall');
  if (a.monitors.length) add('Stage monitors', String(a.monitors.length));
  const wireless = [
    plan.sound !== 'none' && plan.wireless ? `${plan.wireless} handheld` : '',
    plan.sound !== 'none' && plan.headsets ? `${plan.headsets} headset` : '',
  ].filter(Boolean);
  if (wireless.length) add('Wireless microphones', wireless.join(', '));

  const by = (role: string) => a.fixtures.filter((f) => f.role === role).length;
  const stage = [
    by('front') ? `${by('front')} front` : '',
    by('far') ? `${by('far')} from the hall` : '',
    by('back') ? `${by('back')} back` : '',
  ].filter(Boolean);
  if (stage.length) add('Stage lighting', stage.join(', '));
  if (by('mover')) add('Moving heads', String(by('mover')));
  if (by('uplight')) add('Uplighting', count(by('uplight'), 'light'));
  if (a.trusses.length) add('Truss', trussText(a));
  if (a.desk) add('Technical desk', 'in the hall');
  const crew = [
    plan.sound !== 'none' ? 'audio' : '',
    a.screens.length || a.cameras.length ? 'video' : '',
    a.fixtures.length ? 'lighting' : '',
  ].filter(Boolean);
  if (crew.length) add('Our crew', `${crew.join(', ')} ${crew.length === 1 ? 'operator' : 'operators'}`);
  return lines;
}

// Which trusses there are and what holds them, short enough for one line of the cover.
function trussText(a: Analysis): string {
  const names = { front: 'front', back: 'upstage', far: 'rear' } as const;
  const join = (list: string[]) =>
    list.length > 1 ? `${list.slice(0, -1).join(', ')} and ${list[list.length - 1]}` : list.join('');
  const towers = join(a.trusses.filter((t) => !t.flown).map((t) => names[t.id]));
  const hung = join(a.trusses.filter((t) => t.flown).map((t) => names[t.id]));
  if (towers && hung) return `${towers} on towers, ${hung} hung`;
  return towers ? `${towers}, on towers` : `${hung}, hung from the ceiling`;
}

// The first lines of the request message, in the client's own words.
export function clientText(plan: EventPlan, a: Analysis): string {
  const list = clientList(plan, a)
    .map((l) => l.name[0].toLowerCase() + l.name.slice(1))
    .join(', ');
  const seating = seatingText(plan, a);
  return [
    'Live event from the planner.',
    `${hallLine(plan)} ${stageLine(plan)}`,
    seating ? `Seating: ${seating}.` : '',
    `Includes: ${list}.`,
  ]
    .filter(Boolean)
    .join('\n')
    .slice(0, 900);
}

const groups: ItemGroup[] = [
  'Staging',
  'Seating',
  'Video',
  'Audio',
  'Lighting',
  'Truss and rigging',
  'Desk and power',
  'Crew',
];

// Everything the business needs, for the email that comes with a request.
export function estimateSections(plan: EventPlan, a: Analysis, link: string): EstimateSection[] {
  const sections: EstimateSection[] = [
    {
      title: 'Event planner',
      lines: [`Detailed view: ${link}`, hallLine(plan), stageLine(plan), `Seating: ${seatingText(plan, a) || 'none'}.`],
    },
  ];
  for (const group of groups) {
    const rows = a.items.filter((i) => i.group === group);
    if (rows.length)
      sections.push({
        title: group,
        lines: rows.map((i) => `${i.qty} × ${i.name}${i.note ? ` (${i.note})` : ''}`),
      });
  }
  if (a.notes.length) sections.push({ title: 'The client was told', lines: a.notes });
  if (a.warnings.length) sections.push({ title: 'To check', lines: a.warnings });
  return sections;
}
