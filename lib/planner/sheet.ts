import {
  buildDrawings,
  cablingPlan,
  rackElevation,
  roomLabel,
  scheduleDrawing,
  type Drawing,
  type Style,
  type TextStyle,
} from './drawings.ts';
import { formatLength, roomLine, type Analysis, type Plan } from './model.ts';
import { clientList, type ListLine } from './summary.ts';

// The printed sheets: first the four drawings at a single standard scale, then the cabling plan, then (for the
// business) the device schedule with the rack elevation. Each has a frame, a title block and, for a scaled drawing, a scale bar.
// Everything is measured in points (1/72 inch), so one drawing pixel is one point on the paper.

const PT_PER_MM = 72 / 25.4;
const round = (n: number, places = 100) => Math.round(n * places) / places;

export type Paper = { name: string; w: number; h: number };
export const papers: Record<'metric' | 'imperial', Paper> = {
  metric: { name: 'A3', w: round(420 * PT_PER_MM), h: round(297 * PT_PER_MM) },
  imperial: { name: 'Tabloid', w: 17 * 72, h: 11 * 72 },
};

export type PaperScale = { ratio: number; label: string };
export const metricScales: PaperScale[] = [20, 25, 50, 75, 100, 125, 150, 200, 250, 300].map((ratio) => ({
  ratio,
  label: `1:${ratio}`,
}));
// the usual architectural scales, in inches of paper to a foot of room
export const imperialScales: PaperScale[] = [
  { ratio: 24, label: '1/2" = 1\'-0"' },
  { ratio: 32, label: '3/8" = 1\'-0"' },
  { ratio: 48, label: '1/4" = 1\'-0"' },
  { ratio: 64, label: '3/16" = 1\'-0"' },
  { ratio: 96, label: '1/8" = 1\'-0"' },
  { ratio: 192, label: '1/16" = 1\'-0"' },
  { ratio: 384, label: '1/32" = 1\'-0"' },
];

// Pixels (points) on the sheet for one metre of the room, at a scale of 1 to `ratio`.
export const pointsPerMetre = (ratio: number) => (1000 * PT_PER_MM) / ratio;

// `k` shrinks a drawing that is not to scale (the schedule, the rack) so that it fits its place
export type PlacedDrawing = { drawing: Drawing; x: number; y: number; k?: number };
export type SheetLine = { text: string; style: TextStyle };
export type ScaleBar = {
  x: number;
  y: number;
  width: number;
  total: number;
  unit: 'm' | 'ft';
  ticks: { x: number; label: string }[];
};
// The colour key: what the colours of the devices mean, the same three as in the signal flow.
export type SheetKey = { x: number; y: number; items: { style: Style; label: string }[] };
// What the printed page needs: the frame, the drawings in it, the title block, and a scale bar and a colour key when
// the page has them (a page of tables has neither).
export type PrintPage = {
  paper: Paper;
  frame: { x: number; y: number; w: number; h: number };
  rule: number; // the line above the strip with the scale bar and the title block
  scale: PaperScale | null;
  placed: PlacedDrawing[];
  block: { x: number; y: number; w: number; h: number; lines: SheetLine[] };
  bar: ScaleBar | null;
  key: SheetKey | null;
};
// The first sheet: the four drawings at one standard scale
export type DrawingSheet = PrintPage & {
  scale: PaperScale;
  pointsPerMetre: number;
  fits: boolean; // every drawing is inside its place at this scale
  bar: ScaleBar;
  key: SheetKey;
};

const MARGIN = 22;
const BAND = 104; // the strip at the bottom, for the scale bar and the title block
export const BLOCK = { w: 330, h: 92 };
const PAD = 6;

type Area = { x: number; y: number; w: number; h: number };

// The two plans stand side by side at full height; the display wall and the section are stacked in a third column.
// Returns null when they do not fit, unless `force` asks for the best it can do.
export function placeDrawings(drawings: Drawing[], area: Area, force = false): PlacedDrawing[] | null {
  const [floor, ceiling, front, side] = drawings;
  const third = Math.max(front.width, side.width);
  const spare = area.w - floor.width - ceiling.width - third;
  const stackSpare = area.h - front.height - side.height;
  const fits = spare >= 0 && stackSpare >= 0 && floor.height <= area.h && ceiling.height <= area.h;
  if (!fits && !force) return null;
  const gap = Math.max(0, spare) / 4;
  const x1 = area.x + gap;
  const x2 = x1 + floor.width + gap;
  const x3 = x2 + ceiling.width + gap;
  const vgap = Math.max(0, stackSpare) / 3;
  return [
    { drawing: floor, x: x1, y: area.y + Math.max(0, (area.h - floor.height) / 2) },
    { drawing: ceiling, x: x2, y: area.y + Math.max(0, (area.h - ceiling.height) / 2) },
    { drawing: front, x: x3, y: area.y + vgap },
    { drawing: side, x: x3, y: area.y + vgap * 2 + front.height },
  ];
}

const paperFor = (plan: Plan) => (plan.unit === 'm' ? papers.metric : papers.imperial);
const scalesFor = (plan: Plan) => (plan.unit === 'm' ? metricScales : imperialScales);

// The frame of a sheet, the rule above the strip at the bottom, and the area inside for the drawings.
export function pageGeometry(paper: Paper) {
  const frame = { x: MARGIN, y: MARGIN, w: paper.w - 2 * MARGIN, h: paper.h - 2 * MARGIN };
  const rule = frame.y + frame.h - BAND;
  const area = { x: frame.x + PAD, y: frame.y + PAD, w: frame.w - 2 * PAD, h: rule - frame.y - 2 * PAD };
  return { frame, rule, area };
}

// A scale bar at most 220 points long, with a round length: 1, 2, 5 m, or 3, 10, 20 ft.
export function scaleBarFor(frame: PrintPage['frame'], ppm: number, metric: boolean): ScaleBar {
  const perUnit = metric ? ppm : ppm * 0.3048; // points for one metre, or one foot
  const totals = metric ? [1, 2, 3, 4, 5, 6, 8, 10, 15, 20] : [3, 5, 10, 15, 20, 30, 40, 60];
  const total = [...totals].reverse().find((t) => t * perUnit <= 220) ?? totals[0];
  return {
    x: frame.x + 14,
    y: frame.y + frame.h - 34,
    width: round(total * perUnit),
    total,
    unit: metric ? 'm' : 'ft',
    ticks: [0, total / 2, total].map((v) => ({
      x: round(frame.x + 14 + v * perUnit),
      label: v === 0 ? '0' : `${v} ${metric ? 'm' : 'ft'}`,
    })),
  };
}

function blockFor(frame: PrintPage['frame'], paper: Paper, plan: Plan, heading: string, line: string) {
  return {
    x: frame.x + frame.w - BLOCK.w - 8,
    y: frame.y + frame.h - BLOCK.h - 8,
    w: BLOCK.w,
    h: BLOCK.h,
    lines: [
      { text: 'K4 AV GROUP', style: 'title' },
      { text: heading, style: 'label' },
      { text: roomLabel(plan), style: 'label' },
      { text: line, style: 'label' },
      { text: `${paper.name} sheet. Indicative sketch. Check dimensions on site.`, style: 'small' },
    ] satisfies SheetLine[],
  };
}

// The four drawings. `sheets` is how many sheets the set has and `number` which one this is, for "Sheet 1 of 3".
// The date on the sheets: today where the person is, as 2026-12-08 (not the date in London, which can be tomorrow).
export function sheetDate(now = new Date()): string {
  const two = (v: number) => String(v).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

export function buildSheet(plan: Plan, analysis: Analysis, date: string, sheets = 1, number = 1): DrawingSheet {
  const metric = plan.unit === 'm';
  const paper = paperFor(plan);
  const scales = scalesFor(plan);
  const { frame, rule, area } = pageGeometry(paper);

  // the largest standard scale at which all four drawings fit their places
  let chosen = scales[scales.length - 1];
  let placed: PlacedDrawing[] | null = null;
  for (const candidate of scales) {
    const built = buildDrawings(plan, analysis, { scale: pointsPerMetre(candidate.ratio), bare: true });
    placed = placeDrawings(built, area);
    if (placed) {
      chosen = candidate;
      break;
    }
  }
  const fits = placed !== null;
  if (!placed) {
    const built = buildDrawings(plan, analysis, { scale: pointsPerMetre(chosen.ratio), bare: true });
    placed = placeDrawings(built, area, true) as PlacedDrawing[];
  }

  const ppm = pointsPerMetre(chosen.ratio);
  const bar = scaleBarFor(frame, ppm, metric);
  const block = blockFor(
    frame,
    paper,
    plan,
    'Meeting room plan',
    `Scale ${chosen.label}   ·   Date ${date}   ·   Sheet ${number} of ${sheets}`,
  );

  const key: SheetKey = {
    x: frame.x + 290,
    y: rule + 24,
    items: [
      { style: 'camera', label: 'Video: cameras, video bar, projector' },
      { style: 'speaker', label: 'Audio: speakers and microphones' },
      { style: 'control', label: 'Control: touch panels' },
      { style: 'display', label: 'Displays and whiteboard' },
    ],
  };

  return { paper, frame, rule, scale: chosen, pointsPerMetre: ppm, fits, placed, block, bar, key };
}

// Sheet 2: the cabling plan alone, at the largest standard scale that fits the page.
function cablingSheet(plan: Plan, analysis: Analysis, date: string, sheets: number, number: number): PrintPage {
  const metric = plan.unit === 'm';
  const paper = paperFor(plan);
  const scales = scalesFor(plan);
  const { frame, rule, area } = pageGeometry(paper);
  let chosen = scales[scales.length - 1];
  let drawing = cablingPlan(plan, analysis, { scale: pointsPerMetre(chosen.ratio), bare: true });
  for (const candidate of scales) {
    const built = cablingPlan(plan, analysis, { scale: pointsPerMetre(candidate.ratio), bare: true });
    if (built.width <= area.w && built.height <= area.h) {
      chosen = candidate;
      drawing = built;
      break;
    }
  }
  const placed: PlacedDrawing[] = [
    {
      drawing,
      x: area.x + Math.max(0, (area.w - drawing.width) / 2),
      y: area.y + Math.max(0, (area.h - drawing.height) / 2),
    },
  ];
  return {
    paper,
    frame,
    rule,
    scale: chosen,
    placed,
    block: blockFor(
      frame,
      paper,
      plan,
      'Cabling plan',
      `Scale ${chosen.label}   ·   Date ${date}   ·   Sheet ${number} of ${sheets}`,
    ),
    bar: scaleBarFor(frame, pointsPerMetre(chosen.ratio), metric),
    key: null,
  };
}

// Sheet 3: the device schedule, and the rack elevation beside it. Neither is to scale, so both shrink together when
// the page is too small for them at their natural size.
function scheduleSheet(plan: Plan, analysis: Analysis, date: string, sheets: number, number: number): PrintPage {
  const paper = paperFor(plan);
  const { frame, rule, area } = pageGeometry(paper);
  const drawings = [
    scheduleDrawing(plan, analysis, { bare: true }),
    ...(analysis.gear.rack ? [rackElevation(plan, analysis, { bare: true })] : []),
  ];
  const gap = 24;
  const wide = drawings.reduce((sum, d) => sum + d.width, 0) + gap * (drawings.length - 1);
  const tall = Math.max(...drawings.map((d) => d.height));
  const k = Math.min(1, area.w / wide, area.h / tall);
  let x = area.x + Math.max(0, (area.w - wide * k) / 2);
  const placed = drawings.map((drawing): PlacedDrawing => {
    const at = { drawing, x, y: area.y, k };
    x += (drawing.width + gap) * k;
    return at;
  });
  return {
    paper,
    frame,
    rule,
    scale: null,
    placed,
    block: blockFor(
      frame,
      paper,
      plan,
      analysis.gear.rack ? 'Device schedule and AV rack' : 'Device schedule',
      `Not to scale   ·   Date ${date}   ·   Sheet ${number} of ${sheets}`,
    ),
    bar: null,
    key: null,
  };
}

// The cover: a picture of the room, what is in it, and how to reach K4 AV Group. It has no scale and no drawings, so it
// is only data for the layout; the picture itself is supplied when the page is drawn.
export type CoverPage = {
  paper: Paper;
  frame: PrintPage['frame'];
  rule: number;
  brand: { x: number; y: number; text: string };
  headline: { x: number; y: number; text: string };
  lead: { x: number; y: number; lines: string[] };
  picture: { x: number; y: number; w: number; h: number };
  list: { x: number; right: number; y: number; row: number; title: string; items: ListLine[] };
  contact: { x: number; y: number; lines: string[] };
  block: PrintPage['block'];
};

// Roughly how wide a line of the list is, in points, so that a long detail is cut short instead of running into the name.
const NAME_PT = 7.2;
const DETAIL_PT = 5.7;

export function buildCover(plan: Plan, analysis: Analysis, date: string, sheets: number, contact: string[]): CoverPage {
  const paper = paperFor(plan);
  const { frame, rule, area } = pageGeometry(paper);
  const u = plan.unit;
  const left = area.x + 18;
  const right = area.x + area.w - 18;
  const top = area.y + 112;
  const height = rule - 18 - top;
  const pictureWidth = Math.round((right - left) * 0.6);
  const listX = left + pictureWidth + 36;
  const items = clientList(plan, analysis);
  const row = Math.min(30, Math.floor((height - 64) / Math.max(1, items.length)));
  const width = right - listX;
  const fitted = items.map((i) => {
    const room = Math.floor((width - i.name.length * NAME_PT - 16) / DETAIL_PT);
    const detail = i.detail.length > room ? `${i.detail.slice(0, Math.max(0, room - 1)).trimEnd()}…` : i.detail;
    return { name: i.name, detail: room > 3 ? detail : '' };
  });
  return {
    paper,
    frame,
    rule,
    brand: { x: right, y: area.y + 34, text: 'K4 AV GROUP' },
    headline: { x: left, y: area.y + 56, text: 'Meeting room plan' },
    lead: {
      x: left,
      y: area.y + 82,
      lines: [
        roomLine(plan),
        `Room ${formatLength(plan.length, u)} × ${formatLength(plan.width, u)}, ceiling ${formatLength(plan.height, u)}.`,
      ],
    },
    picture: { x: left, y: top, w: pictureWidth, h: height },
    list: { x: listX, right, y: top, row, title: 'What is in your room', items: fitted },
    contact: { x: frame.x + 14, y: rule + 26, lines: contact },
    block: blockFor(frame, paper, plan, 'Meeting room plan', `Date ${date}   ·   Sheet 1 of ${sheets}`),
  };
}

// The whole set, in the order it prints. The client's set is the plans and the cabling; the full set, for the
// business, adds the device schedule with the rack. With `cover` the sheets are numbered from 2: the cover is sheet 1.
export function buildSheets(plan: Plan, analysis: Analysis, date: string, detail = true, cover = false): PrintPage[] {
  const first = cover ? 2 : 1;
  const sheets = (detail ? 3 : 2) + (cover ? 1 : 0);
  return [
    buildSheet(plan, analysis, date, sheets, first),
    cablingSheet(plan, analysis, date, sheets, first + 1),
    ...(detail ? [scheduleSheet(plan, analysis, date, sheets, first + 2)] : []),
  ];
}
