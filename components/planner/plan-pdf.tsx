import type { Analysis, Plan } from '@/lib/planner/model';
import { buildCover, buildSheets } from '@/lib/planner/sheet';
import { sheetsToPdf } from './pdf-pages';

// The client's PDF: a cover with a picture of the room and what is in it, the plans at one scale, and the cabling.
// `picture` is the 3D view as a data address (or null). `contact` is the lines at the foot of the cover.
export async function planPdf({
  plan,
  analysis,
  picture,
  date,
  contact,
}: {
  plan: Plan;
  analysis: Analysis;
  picture: string | null;
  date: string;
  contact: string[];
}): Promise<Blob> {
  const sheets = buildSheets(plan, analysis, date, false, true);
  const cover = buildCover(plan, analysis, date, sheets.length + 1, contact);
  return sheetsToPdf({ cover, picture, sheets, title: 'Meeting room plan, K4 AV Group' });
}
