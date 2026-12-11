// A PDF file from pictures of its pages, with nothing to install: each page is one JPEG that fills the sheet. The
// browser draws the sheets (see components/planner/plan-pdf.tsx); this only wraps them, so the file opens anywhere.

export type PdfPage = {
  width: number; // the sheet, in points (1/72 inch)
  height: number;
  jpeg: Uint8Array; // the picture of the whole sheet
  pixelWidth: number;
  pixelHeight: number;
};

const encoder = new TextEncoder();
const text = (value: string) => encoder.encode(value);

// A PDF string in brackets: plain letters only, with the characters that have a meaning escaped.
const literal = (value: string) => `(${value.replace(/[^\x20-\x7e]/g, '?').replace(/[\\()]/g, (c) => `\\${c}`)})`;

const num = (value: number) => String(Math.round(value * 100) / 100);

// A date in the form PDF wants: D:20261208120000Z
const pdfDate = (date: Date) => `D:${date.toISOString().replace(/[-:T]/g, '').slice(0, 14)}Z`;

export function buildPdf(pages: PdfPage[], info: { title: string; creator?: string; date?: Date }): Uint8Array {
  if (pages.length === 0) throw new Error('A PDF needs at least one page.');
  // objects: 1 the catalog, 2 the list of pages, 3 the document information, then three for each page
  const pageObject = (i: number) => 4 + i * 3;
  const parts: Uint8Array[] = [];
  const offsets: number[] = [];
  let length = 0;
  const add = (...chunks: (string | Uint8Array)[]) => {
    for (const chunk of chunks) {
      const bytes = typeof chunk === 'string' ? text(chunk) : chunk;
      parts.push(bytes);
      length += bytes.length;
    }
  };
  const object = (id: number, ...chunks: (string | Uint8Array)[]) => {
    offsets[id] = length;
    add(`${id} 0 obj\n`, ...chunks, '\nendobj\n');
  };

  // the second line of bytes above 127 tells programs that this file is binary
  add('%PDF-1.4\n', new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
  object(1, '<< /Type /Catalog /Pages 2 0 R >>');
  object(
    2,
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${pageObject(i)} 0 R`).join(' ')}] /Count ${pages.length} >>`,
  );
  object(
    3,
    `<< /Title ${literal(info.title)} /Creator ${literal(info.creator ?? 'K4 AV Group room planner')} /Producer ${literal(info.creator ?? 'K4 AV Group room planner')} /CreationDate ${pdfDate(info.date ?? new Date())} >>`,
  );
  pages.forEach((page, i) => {
    const id = pageObject(i);
    const w = num(page.width);
    const h = num(page.height);
    const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
    object(
      id,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${id + 2} 0 R >> >> /Contents ${id + 1} 0 R >>`,
    );
    object(id + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
    object(
      id + 2,
      `<< /Type /XObject /Subtype /Image /Width ${page.pixelWidth} /Height ${page.pixelHeight} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${page.jpeg.length} >>\nstream\n`,
      page.jpeg,
      '\nendstream',
    );
  });

  const count = 3 + pages.length * 3 + 1;
  const xref = length;
  add(`xref\n0 ${count}\n0000000000 65535 f \n`);
  for (let id = 1; id < count; id++) add(`${String(offsets[id]).padStart(10, '0')} 00000 n \n`);
  add(`trailer\n<< /Size ${count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n${xref}\n%%EOF\n`);

  const file = new Uint8Array(length);
  let at = 0;
  for (const part of parts) {
    file.set(part, at);
    at += part.length;
  }
  return file;
}
