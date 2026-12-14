import type { Drawing } from '../planner/drawings.ts';
import {
  BLOCK,
  imperialScales,
  metricScales,
  pageGeometry,
  papers,
  pointsPerMetre,
  scaleBarFor,
  type CoverPage,
  type Paper,
  type PaperScale,
  type PlacedDrawing,
  type PrintPage,
  type SheetKey,
  type SheetLine,
} from '../planner/sheet.ts';
import {
  equipmentTable,
  floorPlan,
  frontElevation,
  riggingPlan,
  sideSection,
  type EventDrawingOptions,
} from './drawings.ts';
import type { Analysis, EventPlan } from './model.ts';
import { clientList, hallLine, seatingText, stageLine } from './summary.ts';

// The printed sheets of an event plan: the floor plan, the lighting and rigging plan, then the stage from the audience
// with the section under it, and for the business the equipment list. Each plan and elevation is at a standard scale,
// the largest at which it fits its sheet. The paper, the frame and the scale bar are those of the room planner.

const paperFor = (plan: EventPlan): Paper => (plan.unit === 'm' ? papers.metric : papers.imperial);
// halls are bigger than rooms: two smaller metric scales, and one between 1/8" and 1/16" for the feet
const eventScales: Record<'m' | 'ft', PaperScale[]> = {
  m: [...metricScales, { ratio: 400, label: '1:400' }, { ratio: 500, label: '1:500' }],
  ft: [...imperialScales, { ratio: 128, label: '3/32" = 1\'-0"' }].sort((a, b) => a.ratio - b.ratio),
};
const scalesFor = (plan: EventPlan): PaperScale[] => eventScales[plan.unit];

const KEY: SheetKey['items'] = [
  { style: 'display', label: 'Screens' },
  { style: 'camera', label: 'Video: cameras and projectors' },
  { style: 'speaker', label: 'Audio: loudspeakers and monitors' },
  { style: 'light', label: 'Lighting' },
];

const rigged = (a: Analysis) =>
  a.fixtures.length > 0 || a.trusses.length > 0 || a.speakers.some((s) => s.kind === 'array');

function blockFor(frame: PrintPage['frame'], paper: Paper, plan: EventPlan, heading: string, line: string) {
  return {
    x: frame.x + frame.w - BLOCK.w - 8,
    y: frame.y + frame.h - BLOCK.h - 8,
    w: BLOCK.w,
    h: BLOCK.h,
    lines: [
      { text: 'K4 AV GROUP', style: 'title' },
      { text: heading, style: 'label' },
      { text: hallLine(plan).replace(/\.$/, ''), style: 'label' },
      { text: line, style: 'label' },
      { text: `${paper.name} sheet. Indicative sketch. Check dimensions on site.`, style: 'small' },
    ] satisfies SheetLine[],
  };
}

type Placed = { placed: PlacedDrawing[]; scale: PaperScale; fits: boolean };

// The largest scale at which `build` gives drawings that fit the area, one above the other or, for a tall hall, side by
// side; at the smallest scale they are shrunk to fit.
function atScale(
  plan: EventPlan,
  area: { x: number; y: number; w: number; h: number },
  build: (scale: number) => Drawing[][],
): Placed {
  const scales = scalesFor(plan);
  const size = (drawings: Drawing[], row: boolean) => {
    const sum = (side: 'width' | 'height') => drawings.reduce((n, d) => n + d[side], 0);
    const most = (side: 'width' | 'height') => Math.max(...drawings.map((d) => d[side]));
    return row ? { w: sum('width'), h: most('height') } : { w: most('width'), h: sum('height') };
  };
  // centred, with the free space shared out evenly between the drawings
  const lay = (drawings: Drawing[], row: boolean, k: number): PlacedDrawing[] => {
    const s = size(drawings, row);
    const gap = Math.max(0, (row ? area.w - s.w * k : area.h - s.h * k) / (drawings.length + 1));
    let along = (row ? area.x : area.y) + gap;
    return drawings.map((drawing) => {
      const at = row
        ? { drawing, x: along, y: area.y + Math.max(0, (area.h - s.h * k) / 2), k }
        : { drawing, x: area.x + Math.max(0, (area.w - drawing.width * k) / 2), y: along, k };
      along += (row ? drawing.width : drawing.height) * k + gap;
      return at;
    });
  };
  const ways = (drawings: Drawing[]) => (drawings.length > 1 ? [false, true] : [false]);
  for (const scale of scales) {
    for (const drawings of build(pointsPerMetre(scale.ratio))) {
      for (const row of ways(drawings)) {
        const s = size(drawings, row);
        if (s.w <= area.w && s.h <= area.h) return { placed: lay(drawings, row, 1), scale, fits: true };
      }
    }
  }
  const scale = scales[scales.length - 1];
  const drawings = build(pointsPerMetre(scale.ratio))[0];
  const shrunk = ways(drawings).map((row) => {
    const s = size(drawings, row);
    return { row, k: Math.min(1, area.w / s.w, area.h / s.h) };
  });
  const best = shrunk.reduce((x, y) => (y.k > x.k ? y : x));
  return { placed: lay(drawings, best.row, best.k), scale, fits: false };
}

type Kind = 'floor' | 'rigging' | 'elevations';
const headings: Record<Kind, string> = {
  floor: 'Floor plan',
  rigging: 'Lighting and rigging',
  elevations: 'Stage and section',
};

function drawingSheet(
  kind: Kind,
  plan: EventPlan,
  a: Analysis,
  date: string,
  sheets: number,
  number: number,
): PrintPage & { fits: boolean } {
  const paper = paperFor(plan);
  const { frame, rule, area } = pageGeometry(paper);
  const opts = (scale: number, turned?: boolean): EventDrawingOptions => ({ scale, bare: true, turned });
  // a plan may lie on its side (the stage on the left) or stand up, whichever shows it larger
  const plans = (draw: typeof floorPlan) => (scale: number) => [
    [draw(plan, a, opts(scale, true))],
    [draw(plan, a, opts(scale, false))],
  ];
  const build =
    kind === 'floor'
      ? plans(floorPlan)
      : kind === 'rigging'
        ? plans(riggingPlan)
        : (scale: number) => [[frontElevation(plan, a, opts(scale)), sideSection(plan, a, opts(scale))]];
  const { placed, scale, fits } = atScale(plan, area, build);
  return {
    paper,
    frame,
    rule,
    scale,
    placed,
    fits,
    block: blockFor(
      frame,
      paper,
      plan,
      headings[kind],
      `Scale ${scale.label}   ·   Date ${date}   ·   Sheet ${number} of ${sheets}`,
    ),
    bar: scaleBarFor(frame, pointsPerMetre(scale.ratio), plan.unit === 'm'),
    key: { x: frame.x + 290, y: rule + 24, items: KEY },
  };
}

// The equipment list, not to scale; it shrinks when it is longer than the page.
function listSheet(plan: EventPlan, a: Analysis, date: string, sheets: number, number: number): PrintPage {
  const paper = paperFor(plan);
  const { frame, rule, area } = pageGeometry(paper);
  const drawing = equipmentTable(plan, a, { bare: true });
  const k = Math.min(1, area.w / drawing.width, area.h / drawing.height);
  return {
    paper,
    frame,
    rule,
    scale: null,
    placed: [{ drawing, x: area.x + Math.max(0, (area.w - drawing.width * k) / 2), y: area.y, k }],
    block: blockFor(
      frame,
      paper,
      plan,
      'Equipment list',
      `Not to scale   ·   Date ${date}   ·   Sheet ${number} of ${sheets}`,
    ),
    bar: null,
    key: null,
  };
}

// The set in the order it prints. The client's set is the drawings; the full set, for the business, adds the equipment
// list. With `cover` the sheets are numbered from 2: the cover is sheet 1.
export function buildEventSheets(
  plan: EventPlan,
  a: Analysis,
  date: string,
  detail = false,
  cover = false,
): PrintPage[] {
  const kinds: Kind[] = ['floor', ...(rigged(a) ? (['rigging'] as const) : []), 'elevations'];
  const first = cover ? 2 : 1;
  const sheets = kinds.length + (detail ? 1 : 0) + (cover ? 1 : 0);
  return [
    ...kinds.map((kind, i) => drawingSheet(kind, plan, a, date, sheets, first + i)),
    ...(detail ? [listSheet(plan, a, date, sheets, first + kinds.length)] : []),
  ];
}

// Roughly how wide a line of the list is, in points, so that a long detail is cut short instead of running into the name.
const NAME_PT = 7.2;
const DETAIL_PT = 5.7;

// The cover: a picture of the event, what is in it, and how to reach K4 AV Group.
export function buildEventCover(
  plan: EventPlan,
  a: Analysis,
  date: string,
  sheets: number,
  contact: string[],
): CoverPage {
  const paper = paperFor(plan);
  const { frame, rule, area } = pageGeometry(paper);
  const left = area.x + 18;
  const right = area.x + area.w - 18;
  const top = area.y + 112;
  const height = rule - 18 - top;
  const pictureWidth = Math.round((right - left) * 0.6);
  const listX = left + pictureWidth + 36;
  const items = clientList(plan, a);
  const row = Math.min(30, Math.floor((height - 40) / Math.max(1, items.length)));
  const width = right - listX;
  const fitted = items.map((i) => {
    const room = Math.floor((width - i.name.length * NAME_PT - 16) / DETAIL_PT);
    const detail = i.detail.length > room ? `${i.detail.slice(0, Math.max(0, room - 1)).trimEnd()}…` : i.detail;
    return { name: i.name, detail: room > 3 ? detail : '' };
  });
  const seating = seatingText(plan, a);
  return {
    paper,
    frame,
    rule,
    brand: { x: right, y: area.y + 34, text: 'K4 AV GROUP' },
    headline: { x: left, y: area.y + 56, text: 'Live event plan' },
    lead: {
      x: left,
      y: area.y + 82,
      lines: [
        seating ? `Seating: ${seating}.` : 'A stage and its equipment, without seating.',
        `${hallLine(plan)} ${stageLine(plan)}`,
      ],
    },
    picture: { x: left, y: top, w: pictureWidth, h: height },
    list: { x: listX, right, y: top, row, title: 'What is in your event', items: fitted },
    contact: { x: frame.x + 14, y: rule + 26, lines: contact },
    block: blockFor(frame, paper, plan, 'Live event plan', `Date ${date}   ·   Sheet 1 of ${sheets}`),
  };
}
