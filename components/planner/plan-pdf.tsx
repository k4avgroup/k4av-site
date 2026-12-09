import { renderToStaticMarkup } from 'react-dom/server';
import type { Analysis, Plan } from '@/lib/planner/model';
import { buildPdf, type PdfPage } from '@/lib/planner/pdf';
import { buildCover, buildSheets } from '@/lib/planner/sheet';
import CoverSheet from './cover-sheet';
import PrintSheet from './print-sheet';

// The long side of a page, in pixels: about 210 dots to the inch on A3, sharp on a screen and fine on paper.
const LONG_SIDE = 3500;

// An SVG, drawn by the browser as a picture of the given size, then saved as a JPEG.
async function toJpeg(svg: string, w: number, h: number): Promise<Uint8Array> {
  const url = URL.createObjectURL(new Blob([svg], { type: 'image/svg+xml;charset=utf-8' }));
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(new Error('The sheet could not be drawn.'));
      image.src = url;
    });
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    // drawn and read back once, so the processor does it: faster and steadier than asking the graphics card
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) throw new Error('The sheet could not be drawn.');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, w, h);
    context.drawImage(image, 0, 0, w, h);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.92));
    if (!blob) throw new Error('The sheet could not be saved.');
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    URL.revokeObjectURL(url);
  }
}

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
  const pages: { paper: { w: number; h: number }; svg: (w: number, h: number) => string }[] = [
    {
      paper: cover.paper,
      svg: (w, h) => renderToStaticMarkup(<CoverSheet cover={cover} picture={picture} size={{ w, h }} />),
    },
    ...sheets.map((sheet, i) => ({
      paper: sheet.paper,
      svg: (w: number, h: number) =>
        renderToStaticMarkup(<PrintSheet sheet={sheet} number={i + 2} of={sheets.length + 1} size={{ w, h }} />),
    })),
  ];
  const done: PdfPage[] = [];
  // one page at a time: a picture of a sheet is big, and a phone should not hold three of them at once
  for (const page of pages) {
    const k = LONG_SIDE / Math.max(page.paper.w, page.paper.h);
    const w = Math.round(page.paper.w * k);
    const h = Math.round(page.paper.h * k);
    done.push({
      width: page.paper.w,
      height: page.paper.h,
      pixelWidth: w,
      pixelHeight: h,
      jpeg: await toJpeg(page.svg(w, h), w, h),
    });
  }
  const bytes = buildPdf(done, { title: 'Meeting room plan, K4 AV Group', date: new Date() });
  return new Blob([bytes as BlobPart], { type: 'application/pdf' });
}
