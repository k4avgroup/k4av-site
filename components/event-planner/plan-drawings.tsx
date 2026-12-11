import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { drawingStyles, Shape } from '@/components/planner/drawing-shapes';
import type { PdfState } from '@/components/planner/plan-drawings';
import PrintSheet from '@/components/planner/print-sheet';
import { buildEventDrawings, equipmentTable } from '@/lib/event-planner/drawings';
import type { Analysis, EventPlan } from '@/lib/event-planner/model';
import { buildEventSheets } from '@/lib/event-planner/sheet';
import type { DrawingId } from '@/lib/planner/drawings';
import { sheetDate } from '@/lib/planner/sheet';

const n = (v: number) => Math.round(v * 10) / 10;

function saveSvg(svg: SVGSVGElement | null, name: string) {
  if (!svg) return;
  const text = new XMLSerializer().serializeToString(svg);
  const url = URL.createObjectURL(new Blob([text], { type: 'image/svg+xml' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

const fileNames: Partial<Record<DrawingId, string>> = {
  floor: 'k4av-event-floor-plan.svg',
  ceiling: 'k4av-event-lighting-plan.svg',
  front: 'k4av-event-stage.svg',
  side: 'k4av-event-section.svg',
  schedule: 'k4av-event-equipment.svg',
};

// The drawings one at a time, with dimensions. The client gets the plans and one button that saves them as a PDF with a
// cover (`onPdf`). The full set (`detail`) adds the equipment list and prints on sheets of its own.
export default function EventDrawings({
  plan,
  analysis,
  detail = false,
  onPdf,
  pdf = 'idle',
}: {
  plan: EventPlan;
  analysis: Analysis;
  detail?: boolean;
  onPdf?: () => void;
  pdf?: PdfState;
}) {
  const [id, setId] = useState<DrawingId>('floor');
  const [today] = useState(() => sheetDate());
  // a long hall is turned to lie across a wide screen, and stands upright on a narrow one
  const [wide, setWide] = useState(false);
  const paper = useRef<HTMLDivElement | null>(null);
  const svg = useRef<SVGSVGElement | null>(null);
  const sheetSvgs = useRef<(SVGSVGElement | null)[]>([]);

  useEffect(() => {
    const el = paper.current;
    if (!el) return;
    const observer = new ResizeObserver(() => setWide(el.clientWidth >= 600));
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const drawings = useMemo(() => {
    const all = buildEventDrawings(plan, analysis, { turned: wide && plan.length > plan.width });
    return detail ? [...all, equipmentTable(plan, analysis)] : all;
  }, [plan, analysis, detail, wide]);
  const sheets = useMemo(
    () => (detail ? buildEventSheets(plan, analysis, today, true) : []),
    [plan, analysis, today, detail],
  );
  const drawing = drawings.find((d) => d.id === id) ?? drawings[0];

  // the browser may ask once to allow several downloads
  const saveSheets = () =>
    sheets.forEach((_, i) => setTimeout(() => saveSvg(sheetSvgs.current[i], `k4av-event-sheet-${i + 1}.svg`), i * 400));
  const size = plan.unit === 'm' ? 'A3' : 'Tabloid';

  return (
    <div className="planner-plans">
      <div className="planner-plans-tabs" role="group" aria-label="Drawings">
        {drawings.map((d) => (
          <button key={d.id} type="button" aria-pressed={d.id === drawing.id} onClick={() => setId(d.id)}>
            {d.title}
          </button>
        ))}
      </div>
      <div className="planner-plans-paper" ref={paper}>
        <svg
          ref={svg}
          xmlns="http://www.w3.org/2000/svg"
          viewBox={`0 0 ${n(drawing.width)} ${n(drawing.height)}`}
          role="img"
          aria-label={`${drawing.title} of the event`}
        >
          <title>{`${drawing.title} of the event`}</title>
          <style>{drawingStyles}</style>
          <rect width={n(drawing.width)} height={n(drawing.height)} fill="#fff" />
          {drawing.prims.map((p, i) => (
            <Shape key={i} p={p} />
          ))}
        </svg>
      </div>
      <div className="planner-plans-actions">
        {detail ? (
          <>
            <button
              type="button"
              onClick={() => saveSvg(svg.current, fileNames[drawing.id] ?? 'k4av-event-drawing.svg')}
            >
              Save this drawing (SVG)
            </button>
            <button type="button" onClick={saveSheets}>
              Save the sheets (SVG)
            </button>
            <button type="button" className="primary" onClick={() => window.print()}>
              Print the sheets or save them as PDF
            </button>
          </>
        ) : (
          <button type="button" className="primary" disabled={pdf === 'working'} onClick={onPdf}>
            {pdf === 'working' ? 'Preparing your PDF…' : 'Download the plan (PDF)'}
          </button>
        )}
      </div>
      <p className="planner-plans-note" role={pdf === 'failed' ? 'alert' : undefined}>
        {detail
          ? `${sheets.length} ${size} sheets: the plans, the views and the equipment list. In the print dialog choose Save as PDF, and set margins to none.`
          : pdf === 'failed'
            ? 'The PDF could not be prepared in this browser. Please try again, or save the picture of the event instead.'
            : `A PDF of ${size} sheets: a cover with a picture of the event, then the plans.`}
      </p>
      {detail &&
        createPortal(
          <div className="planner-print-root">
            <style>{`@page { size: ${sheets[0].paper.w}pt ${sheets[0].paper.h}pt; margin: 0 }`}</style>
            {sheets.map((sheet, i) => (
              <div key={i} className="planner-print-page">
                <PrintSheet
                  sheet={sheet}
                  number={i + 1}
                  of={sheets.length}
                  svgRef={(el) => {
                    sheetSvgs.current[i] = el;
                  }}
                />
              </div>
            ))}
          </div>,
          document.body,
        )}
    </div>
  );
}
