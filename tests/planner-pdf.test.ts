import assert from 'node:assert/strict';
import test from 'node:test';
import { analyze, applyScenario, defaultPlan, normalizePlan, scenarios } from '../lib/planner/model.ts';
import { buildPdf, type PdfPage } from '../lib/planner/pdf.ts';
import { buildCover, buildSheets } from '../lib/planner/sheet.ts';
import { clientList } from '../lib/planner/summary.ts';

const plan = (over: Record<string, unknown> = {}) => normalizePlan({ ...defaultPlan, ...over });
const today = '2026-12-08';

// the smallest JPEG that has the right first and last bytes: the writer only wraps it
const fakeJpeg = (n: number) =>
  Uint8Array.from([0xff, 0xd8, ...Array.from({ length: n }, (_, i) => i % 251), 0xff, 0xd9]);
const page = (w: number, h: number, jpeg = fakeJpeg(300)): PdfPage => ({
  width: w,
  height: h,
  jpeg,
  pixelWidth: 700,
  pixelHeight: 500,
});

test('the PDF is well formed: header, every object where the table says, trailer, end of file', () => {
  const bytes = buildPdf([page(1190.55, 841.89), page(1224, 792), page(1190.55, 841.89)], {
    title: 'Meeting room plan (K4 AV Group)',
    date: new Date('2026-12-08T10:20:30Z'),
  });
  const text = Buffer.from(bytes).toString('latin1'); // one character a byte, so offsets stay offsets
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.endsWith('%%EOF\n'));
  assert.ok(text.includes('/Count 3'));
  assert.ok(text.includes('/MediaBox [0 0 1190.55 841.89]') && text.includes('/MediaBox [0 0 1224 792]'));
  assert.ok(text.includes(String.raw`/Title (Meeting room plan \(K4 AV Group\))`), 'brackets in the title are escaped');
  assert.ok(text.includes('/CreationDate D:20261208102030Z'));

  const start = Number(/startxref\n(\d+)\n%%EOF/.exec(text)?.[1]);
  assert.equal(text.slice(start, start + 4), 'xref');
  const lines = text.slice(start).split('\n');
  const [first, count] = lines[1].split(' ').map(Number);
  assert.equal(first, 0);
  assert.equal(count, 3 + 3 * 3 + 1, 'three objects for the file and three for each page');
  const entries = lines.slice(2, 2 + count);
  assert.equal(entries[0], '0000000000 65535 f ');
  entries.slice(1).forEach((entry, i) => {
    assert.match(entry, /^\d{10} 00000 n $/);
    const at = Number(entry.slice(0, 10));
    assert.ok(text.startsWith(`${i + 1} 0 obj\n`, at), `object ${i + 1} starts at ${at}`);
  });
  assert.ok(text.includes(`/Size ${count} /Root 1 0 R /Info 3 0 R`));
});

test('each page holds its own picture, untouched, with the right length', () => {
  const a = fakeJpeg(900);
  const b = fakeJpeg(1234);
  const bytes = buildPdf([page(100, 100, a), page(100, 100, b)], { title: 'x' });
  const text = Buffer.from(bytes).toString('latin1');
  for (const jpeg of [a, b]) {
    const marker = Buffer.from(jpeg).toString('latin1');
    assert.ok(text.includes(`/Length ${jpeg.length} >>\nstream\n${marker}\nendstream`), `${jpeg.length} bytes`);
  }
  assert.ok(text.includes('/Filter /DCTDecode') && text.includes('/ColorSpace /DeviceRGB'));
  assert.ok(text.includes('q 100 0 0 100 0 0 cm /Im0 Do Q'), 'the picture fills the sheet');
});

test('a PDF needs a page, and a title with other letters still gives a valid string', () => {
  assert.throws(() => buildPdf([], { title: 'x' }));
  const bytes = buildPdf([page(10, 10)], { title: 'Плн ×' });
  assert.ok(Buffer.from(bytes).toString('latin1').includes('/Title (??? ?)'));
});

test('the cover has its picture, the list and the contact inside the frame, above or beside the title block', () => {
  for (const unit of ['m', 'ft'] as const) {
    for (const s of scenarios) {
      const p = { ...applyScenario(plan({ unit }), s.id), unit };
      const a = analyze(p);
      const cover = buildCover(p, a, today, 3, ['K4 AV Group', 'info@k4av.com   ·   (425) 477-9735', 'k4av.com']);
      const label = `${s.id} ${unit}`;
      const { frame, picture, list, rule, contact, block } = cover;
      // everything is inside the frame
      for (const box of [picture, block]) {
        assert.ok(box.x >= frame.x && box.x + box.w <= frame.x + frame.w, `${label}: inside across`);
        assert.ok(box.y >= frame.y && box.y + box.h <= frame.y + frame.h, `${label}: inside down`);
      }
      assert.ok(picture.y + picture.h <= rule, `${label}: the picture ends above the rule`);
      assert.ok(picture.x + picture.w < list.x, `${label}: the list is beside the picture`);
      assert.ok(list.right <= frame.x + frame.w, `${label}: the list ends inside the frame`);
      // every row of the list fits above the rule
      const last = list.y + 26 + list.row * list.items.length;
      assert.ok(last <= rule, `${label}: ${list.items.length} rows end at ${last}, the rule is at ${rule}`);
      assert.ok(list.row >= 18, `${label}: rows are still readable`);
      // the contact is in the strip, left of the title block
      assert.ok(contact.y > rule && contact.x + 330 < block.x, `${label}: contact beside the block`);
      // the list is the client's list, with nothing added
      assert.deepEqual(
        list.items.map((i) => i.name),
        clientList(p, a).map((i) => i.name),
        label,
      );
      assert.ok(
        block.lines.some((l) => l.text.includes('Sheet 1 of 3')),
        label,
      );
    }
  }
});

test('a long detail is cut short so that it does not run into the name', () => {
  const p = applyScenario(plan(), scenarios.find((x) => x.type === 'boardroom')!.id);
  const cover = buildCover(p, analyze(p), today, 3, []);
  const width = cover.list.right - cover.list.x;
  for (const item of cover.list.items) {
    assert.ok(item.name.length * 7.2 + item.detail.length * 5.7 <= width, `${item.name}: ${item.detail}`);
  }
});

test('with a cover the other sheets are numbered 2 and 3', () => {
  const p = applyScenario(plan(), scenarios[1].id);
  const a = analyze(p);
  const sheets = buildSheets(p, a, today, false, true);
  assert.equal(sheets.length, 2);
  assert.ok(sheets[0].block.lines.some((l) => l.text.includes('Sheet 2 of 3')));
  assert.ok(sheets[1].block.lines.some((l) => l.text.includes('Sheet 3 of 3')));
  const full = buildSheets(p, a, today, true);
  assert.ok(
    full[2].block.lines.some((l) => l.text.includes('Sheet 3 of 3')),
    'the full set is unchanged',
  );
});

test('the date on the sheets is the local date, with two digits for the month and the day', async () => {
  const { sheetDate } = await import('../lib/planner/sheet.ts');
  assert.equal(sheetDate(new Date(2026, 0, 5, 23, 59)), '2026-01-05');
  assert.equal(sheetDate(new Date(2026, 11, 31, 0, 1)), '2026-12-31');
  assert.match(sheetDate(), /^\d{4}-\d{2}-\d{2}$/);
});
