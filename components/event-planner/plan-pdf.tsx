import { sheetsToPdf } from '@/components/planner/pdf-pages';
import type { Analysis, EventPlan } from '@/lib/event-planner/model';
import { buildEventCover, buildEventSheets } from '@/lib/event-planner/sheet';

// The client's PDF: a cover with a picture of the event and what is in it, then the floor plan, the lighting and rigging
// plan when there is one, and the views of the stage. `picture` is the 3D view as a data address (or null).
export async function eventPdf({
  plan,
  analysis,
  picture,
  date,
  contact,
}: {
  plan: EventPlan;
  analysis: Analysis;
  picture: string | null;
  date: string;
  contact: string[];
}): Promise<Blob> {
  const sheets = buildEventSheets(plan, analysis, date, false, true);
  const cover = buildEventCover(plan, analysis, date, sheets.length + 1, contact);
  return sheetsToPdf({
    cover,
    picture,
    sheets,
    title: 'Live event plan, K4 AV Group',
    creator: 'K4 AV Group event planner',
  });
}
