'use client';
import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react';
import { InquiryForm } from '@/components/inquiry-form';
import { Check, Count, Length, More, Seg } from '@/components/planner/controls';
import type { PdfState } from '@/components/planner/plan-drawings';
import { site } from '@/data/site';
import {
  analyze,
  applyScenario,
  change as changePlan,
  decodePlan,
  defaultPlan,
  encodePlan,
  formatLength,
  fromUnit,
  movedCount,
  moveTo,
  normalizePlan,
  putBack,
  rules,
  scenarios,
  screenWidths,
  stageHeightLabel,
  type EventPlan,
  type ItemGroup,
} from '@/lib/event-planner/model';
import { clientList, clientText, hallLine, seatingText, stageLine } from '@/lib/event-planner/summary';
import { sheetDate } from '@/lib/planner/sheet';
import EventDrawings from './plan-drawings';
import EventScene, { type EventCapture, type EventViewName, type EventViewState } from './scene';

const steps = ['Hall', 'Stage', 'Seating', 'Video', 'Sound', 'Light', 'Summary'] as const;
const views: { name: EventViewName; label: string }[] = [
  { name: 'iso', label: '3D' },
  { name: 'top', label: 'Top' },
  { name: 'front', label: 'Front' },
  { name: 'side', label: 'Side' },
  { name: 'seat', label: 'Seat' },
];
// stage sizes that are commonly built, in the chosen unit
const stageSizes: Record<EventPlan['unit'], [number, number][]> = {
  ft: [
    [16, 8],
    [24, 12],
    [32, 16],
    [40, 20],
  ],
  m: [
    [4, 3],
    [6, 4],
    [8, 4],
    [10, 6],
  ],
};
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

// A number of people, typed or stepped by ten.
function Guests({ value, onChange }: { value: number; onChange: (n: number) => void }) {
  const id = useId();
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft !== null) {
      const n = parseInt(draft, 10);
      if (Number.isFinite(n)) onChange(n);
      setDraft(null);
    }
  };
  return (
    <div className="planner-field">
      <label htmlFor={id}>Guests</label>
      <div className="planner-num">
        <button type="button" aria-label="Ten fewer guests" onClick={() => onChange(Math.max(1, value - 10))}>
          −
        </button>
        <input
          id={id}
          inputMode="numeric"
          value={draft ?? String(value)}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === 'Enter' && commit()}
        />
        <button type="button" aria-label="Ten more guests" onClick={() => onChange(value + 10)}>
          +
        </button>
      </div>
    </div>
  );
}

// The width of a screen: the recommended one, or one of the usual sizes.
function Width({
  label,
  value,
  recommended,
  unit,
  onChange,
}: {
  label: string;
  value: number | null;
  recommended: number | null;
  unit: EventPlan['unit'];
  onChange: (v: number | null) => void;
}) {
  const id = useId();
  return (
    <div className="planner-field">
      <label htmlFor={id}>{label}</label>
      <select id={id} value={value ?? ''} onChange={(e) => onChange(e.target.value ? Number(e.target.value) : null)}>
        <option value="">
          {recommended ? `${formatLength(recommended, unit)} (recommended)` : 'Recommended size'}
        </option>
        {screenWidths[unit].map((w) => (
          <option key={w} value={w}>
            {formatLength(w, unit)}
          </option>
        ))}
      </select>
    </div>
  );
}

// What each way of setting up the projectors means for the room. The screen behind the stage has people standing in
// front of it, so a projector low in front of it would be hidden by them: it hangs above, stands far back, sits behind
// the screen or, on a short throw, stands on the stage beside it. The screens at the sides have nobody in front of them.
const centreHint: Record<EventPlan['projector'], string> = {
  floor:
    'A short-throw projector on the stage, close to the screen, throwing up. Whoever stands in front of it casts a shadow.',
  rear: 'Behind the screen, so nobody stands in the picture. It needs depth behind the stage.',
  ceiling: 'Hung from the ceiling, where the venue allows it. Drag it over the hall in the 3D or Top view.',
  truss: 'Hung under the truss in front of the stage, above the people on it.',
  back: 'On a truss against the back wall, high above and behind the guests.',
};
const sideHint: Record<EventPlan['sideProjector'], string> = {
  cart: 'Low carts in front of the screens. Seated guests look over them.',
  floor: 'On the floor right under each screen, with an ultra-short-throw lens. Nothing stands in the room.',
  rear: 'Behind the screens, so nobody walks through the picture.',
  ceiling: 'Hung from the ceiling, where the venue allows it. Drag them over the hall in the 3D or Top view.',
  truss: 'Hung under the truss in front of the stage.',
  back: 'On a truss against the back wall, above and behind the guests.',
};

// The detailed view is for the business: the equipment list with the crew, and the notes for the quote. The client sees
// the short list. A link from the request email opens it with ?staff. This only hides detail; it is not a login.
function staffFromAddress(): boolean {
  return typeof window !== 'undefined' && new URLSearchParams(window.location.search).has('staff');
}

// A plan can arrive in the address (#p=...), for example from a shared link. This component only runs in the browser.
function planFromAddress(): EventPlan {
  if (typeof window === 'undefined') return defaultPlan;
  const m = /[#&]p=([^&]+)/.exec(window.location.hash);
  return (m && decodePlan(m[1])) || defaultPlan;
}

const download = (blob: Blob, name: string) => {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
};

export default function EventPlanner() {
  const [plan, setPlan] = useState<EventPlan>(planFromAddress);
  const [staff, setStaff] = useState(staffFromAddress);
  const [step, setStep] = useState(0);
  const [view, setView] = useState<EventViewState>({ name: 'iso', nonce: 0 });
  const [drawings, setDrawings] = useState(false);
  const [copied, setCopied] = useState<'done' | 'failed' | null>(null);
  const [pdf, setPdf] = useState<PdfState>('idle');
  const capture = useRef<EventCapture | null>(null);

  useEffect(() => {
    const t = setTimeout(() => history.replaceState(null, '', `#p=${encodePlan(plan)}`), 400);
    return () => clearTimeout(t);
  }, [plan]);

  const change = useCallback((changes: Partial<EventPlan>) => setPlan((p) => changePlan(p, changes)), []);
  const analysis = useMemo(() => analyze(plan), [plan]);
  // anything dragged in the 3D view: the plan keeps where it was put, within what it may reach
  // a drag sends many moves a second: they are applied once a frame, the latest one
  const waiting = useRef<{ name: string; x: number; z: number } | null>(null);
  const frame = useRef(0);
  const moveItem = useCallback((name: string, x: number, z: number) => {
    const before = waiting.current;
    waiting.current = { name, x, z };
    if (before && before.name !== name) setPlan((p) => moveTo(p, before.name, before.x, before.z));
    if (frame.current) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const last = waiting.current;
      waiting.current = null;
      if (last) setPlan((p) => moveTo(p, last.name, last.x, last.z));
    });
  }, []);
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  const dragged = movedCount(plan);
  const onReady = useCallback((fn: EventCapture) => {
    capture.current = fn;
  }, []);
  const show = (name: EventViewName) => {
    setDrawings(false);
    setView((v) => ({ name, nonce: v.nonce + 1 }));
  };

  const u = plan.unit;
  const { seating, screens, projectors, trusses, items, notes, warnings, speakers } = analysis;
  const list = useMemo(() => clientList(plan, analysis), [plan, analysis]);
  const link = typeof window === 'undefined' ? '' : `${window.location.origin}/events/planner#p=${encodePlan(plan)}`;
  // the request carries the plan as its short code; the server turns it into the full list for the business
  const requestHref = `/events/quote?service=${encodeURIComponent('Live Event')}&plan=${encodePlan(plan)}&context=${encodeURIComponent(clientText(plan, analysis))}`;
  const leaveStaffView = () => {
    history.replaceState(null, '', `${window.location.pathname}${window.location.hash}`);
    setStaff(false);
    setDrawings(false);
  };

  const savePicture = async () => {
    const blob = await capture.current?.();
    if (blob) download(blob, 'k4av-event-plan.png');
  };
  // The client's PDF: a picture of the event from the 3D view, then the cover and the plans, in one file.
  const downloadPdf = async () => {
    if (pdf === 'working') return;
    setPdf('working');
    try {
      const shot = await capture.current?.({ view: 'iso', type: 'image/jpeg' });
      const picture = shot
        ? await new Promise<string | null>((resolve) => {
            const reader = new FileReader();
            reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : null);
            reader.onerror = () => resolve(null);
            reader.readAsDataURL(shot);
          })
        : null;
      const { eventPdf } = await import('./plan-pdf');
      const blob = await eventPdf({
        plan,
        analysis,
        picture,
        date: sheetDate(),
        contact: [
          `${site.name}: AV integration and live events, Seattle`,
          [site.email, site.phone].filter(Boolean).join('   ·   '),
          site.email ? site.email.split('@')[1] : '',
        ].filter(Boolean),
      });
      download(blob, 'k4av-event-plan.pdf');
      setPdf('idle');
    } catch {
      setPdf('failed');
    }
  };
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied('done');
    } catch {
      setCopied('failed');
    }
    setTimeout(() => setCopied(null), 3000);
  };

  // the ready-made event this plan still is, if it has not been changed since
  const ready = useMemo(
    () => scenarios.find((s) => encodePlan(applyScenario(plan, s.id)) === encodePlan(plan)),
    [plan],
  );
  const centre = screens.find((s) => s.id === 'centre');
  const side = screens.find((s) => s.id !== 'centre');
  const hung = projectors.find((p) => p.spot === 'ceiling');
  const trussHeights = Array.from({ length: 40 }, (_, i) => fromUnit(u === 'ft' ? 10 + i * 2 : 3 + i * 0.5, u)).filter(
    (h) => h <= plan.height - 0.3,
  );

  return (
    <section
      className="planner event-planner"
      aria-label="Event planner"
      // the last step has the form, so on a phone the picture scrolls away instead of covering the fields
      data-last={step === steps.length - 1 ? '' : undefined}
    >
      <div className="planner-panel">
        {staff && (
          <p className="planner-staff">
            Detailed view for K4 AV Group.{' '}
            <button type="button" className="planner-link" onClick={leaveStaffView}>
              Show what the client sees
            </button>
          </p>
        )}
        <ol className="planner-steps" aria-label="Steps">
          {steps.map((s, i) => (
            <li key={s}>
              <button
                type="button"
                aria-current={i === step ? 'step' : undefined}
                data-done={i < step || undefined}
                onClick={() => setStep(i)}
              >
                <span>{i + 1}</span>
                {s}
              </button>
            </li>
          ))}
        </ol>

        <div className="planner-body">
          {step === 0 && (
            <>
              <h2>Your hall</h2>
              <div className="planner-field">
                <span className="planner-label">Start from a ready-made event</span>
                <div className="planner-scenarios" role="group" aria-label="Ready-made events">
                  {scenarios.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-pressed={ready?.id === s.id}
                      onClick={() => setPlan((cur) => applyScenario(cur, s.id))}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                <p className="planner-hint">
                  {ready ? ready.about : 'Pick one to start. Everything can be changed afterwards.'}
                </p>
              </div>
              <Seg
                label="Units"
                value={plan.unit}
                options={[
                  { value: 'ft', label: 'Feet' },
                  { value: 'm', label: 'Metres' },
                ]}
                onChange={(v) => change({ unit: v })}
              />
              <Length label="Hall length" metres={plan.length} unit={u} onChange={(m) => change({ length: m })} />
              <Length label="Hall width" metres={plan.width} unit={u} onChange={(m) => change({ width: m })} />
              <Length
                label="Ceiling or rigging height"
                metres={plan.height}
                unit={u}
                onChange={(m) => change({ height: m })}
              />
              <p className="planner-hint">
                Up to {formatLength(rules.hall.length[1], u)} long, {formatLength(rules.hall.width[1], u)} wide and{' '}
                {formatLength(rules.hall.height[1], u)} high. The stage stands at one end and the guests face it.
              </p>
            </>
          )}

          {step === 1 && (
            <>
              <h2>Stage</h2>
              <Check
                label="A raised stage"
                checked={plan.stage}
                onChange={(v) => change({ stage: v })}
                hint="Without it the same area is kept clear on the floor"
              />
              <Seg
                label={`Size, width × depth (${u})`}
                value={
                  stageSizes[u]
                    .find(
                      ([w, d]) =>
                        Math.abs(fromUnit(w, u) - plan.stageWidth) < 0.02 &&
                        Math.abs(fromUnit(d, u) - plan.stageDepth) < 0.02,
                    )
                    ?.join('×') ?? ''
                }
                options={stageSizes[u].map(([w, d]) => ({ value: `${w}×${d}`, label: `${w} × ${d}` }))}
                onChange={(v) => {
                  const [w, d] = v.split('×').map(Number);
                  change({ stageWidth: fromUnit(w, u), stageDepth: fromUnit(d, u) });
                }}
              />
              <Length
                label="Stage width"
                metres={plan.stageWidth}
                unit={u}
                onChange={(m) => change({ stageWidth: m })}
              />
              <Length
                label="Stage depth"
                metres={plan.stageDepth}
                unit={u}
                onChange={(m) => change({ stageDepth: m })}
              />
              {plan.stage && (
                <Seg
                  label="Stage height"
                  value={plan.stageHeight}
                  options={rules.stageHeights.map((h) => ({ value: h, label: stageHeightLabel(h, u) }))}
                  onChange={(v) => change({ stageHeight: v })}
                />
              )}
              <Check label="Black drape behind the stage" checked={plan.drape} onChange={(v) => change({ drape: v })} />
              <Seg
                label="Lectern"
                value={plan.lectern}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'left', label: 'Left' },
                  ...(plan.panel === 'none' ? [{ value: 'center' as const, label: 'Centre' }] : []),
                  { value: 'right', label: 'Right' },
                ]}
                onChange={(v) => change({ lectern: v })}
              />
              <Seg
                label="Panel discussion"
                value={plan.panel}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'table', label: 'At a table' },
                  { value: 'chairs', label: 'In armchairs' },
                ]}
                onChange={(v) => change({ panel: v })}
              />
              {plan.panel !== 'none' && (
                <Count
                  label="People on the panel"
                  value={plan.panelSeats}
                  min={2}
                  max={8}
                  onChange={(n) => change({ panelSeats: n })}
                />
              )}
              <p className="planner-hint">Left and right are as the guests see the stage.</p>
            </>
          )}

          {step === 2 && (
            <>
              <h2>Guests</h2>
              <Seg
                label="How guests sit"
                value={plan.seating}
                options={[
                  { value: 'rows', label: 'Rows of chairs' },
                  { value: 'classroom', label: 'Classroom' },
                  { value: 'rounds', label: 'Round tables' },
                  { value: 'cabaret', label: 'Cabaret' },
                  { value: 'standing', label: 'Standing' },
                  { value: 'none', label: 'No seating' },
                ]}
                onChange={(v) => change({ seating: v })}
              />
              {plan.seating !== 'none' && (
                <>
                  <Check
                    label="As many as fit"
                    checked={plan.guests === null}
                    onChange={(v) => change({ guests: v ? null : Math.max(1, seating.seated) })}
                  />
                  {plan.guests !== null && <Guests value={plan.guests} onChange={(n) => change({ guests: n })} />}
                  {(plan.seating === 'rounds' || plan.seating === 'cabaret') && (
                    <Seg
                      label="Table size"
                      value={plan.roundTable}
                      options={[
                        { value: 'r60', label: rules.roundTable.r60.name },
                        { value: 'r72', label: rules.roundTable.r72.name },
                      ]}
                      onChange={(v) => change({ roundTable: v })}
                    />
                  )}
                  <p className="planner-hint">
                    {seatingText(plan, analysis)}. Room for {seating.capacity} like this.
                  </p>
                </>
              )}
              <Check
                label="Technical desk in the hall"
                checked={plan.tech}
                onChange={(v) => change({ tech: v })}
                hint="The table for the sound, video and lighting operators"
              />
              {plan.tech && (
                <>
                  <Seg
                    label="Where the desk stands"
                    value={plan.techX === null && plan.techZ === null ? plan.techSpot : ''}
                    options={[
                      { value: 'back', label: 'At the back' },
                      { value: 'corner', label: 'Back corner' },
                      { value: 'middle', label: 'In the middle' },
                    ]}
                    onChange={(v) => change({ techSpot: v as EventPlan['techSpot'], techX: null, techZ: null })}
                  />
                  <p className="planner-hint">You can also drag the desk in the 3D view.</p>
                </>
              )}
            </>
          )}

          {step === 3 && (
            <>
              <h2>Video</h2>
              <Seg
                label="Screen behind the stage"
                value={plan.screen}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'projection', label: 'Projection' },
                  { value: 'led', label: 'LED wall' },
                ]}
                onChange={(v) => change({ screen: v })}
              />
              {plan.screen !== 'none' && (
                <Width
                  label="Width of the screen behind the stage"
                  value={plan.screenWidth}
                  recommended={plan.screenWidth === null && centre ? centre.width : null}
                  unit={u}
                  onChange={(v) => change({ screenWidth: v })}
                />
              )}
              <Seg
                label="Screens at the sides"
                value={plan.sides}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'projection', label: 'Projection' },
                  { value: 'led', label: 'LED panels' },
                ]}
                onChange={(v) => change({ sides: v })}
              />
              {plan.sides !== 'none' && (
                <Width
                  label="Width of each side screen"
                  value={plan.sideWidth}
                  recommended={plan.sideWidth === null && side ? side.width : null}
                  unit={u}
                  onChange={(v) => change({ sideWidth: v })}
                />
              )}
              {plan.screen === 'projection' && (
                <>
                  <Seg
                    label="Projector for the screen behind the stage"
                    value={plan.projector}
                    options={[
                      { value: 'truss', label: 'Front truss' },
                      { value: 'ceiling', label: 'From the ceiling' },
                      { value: 'back', label: 'Truss at the back' },
                      { value: 'rear', label: 'Behind the screen' },
                      { value: 'floor', label: 'Short throw on the stage' },
                    ]}
                    onChange={(v) => change({ projector: v })}
                  />
                  <p className="planner-hint">{centreHint[plan.projector]}</p>
                </>
              )}
              {plan.sides === 'projection' && (
                <>
                  <Seg
                    label="Projectors for the side screens"
                    value={plan.sideProjector}
                    options={[
                      { value: 'cart', label: 'Low carts in front' },
                      { value: 'ceiling', label: 'From the ceiling' },
                      { value: 'truss', label: 'Front truss' },
                      { value: 'back', label: 'Truss at the back' },
                      { value: 'rear', label: 'Behind the screens' },
                      { value: 'floor', label: 'On the floor' },
                    ]}
                    onChange={(v) => change({ sideProjector: v })}
                  />
                  <p className="planner-hint">{sideHint[plan.sideProjector]}</p>
                </>
              )}
              {hung && (
                <Length
                  label="Ceiling projector to its screen"
                  metres={hung.throw}
                  unit={u}
                  onChange={(m) => change({ projectorThrow: m })}
                />
              )}
              <Count label="Cameras" value={plan.cameras} min={0} max={3} onChange={(n) => change({ cameras: n })} />
              <p className="planner-hint">
                {screens.length > 0 &&
                  `The farthest guest is ${formatLength(seating.farthest, u)} from the screen; the recommended sizes follow from that. `}
                {screens.length === 0 && plan.cameras === 0 && 'No video.'}
              </p>
            </>
          )}

          {step === 4 && (
            <>
              <h2>Sound</h2>
              <Seg
                label="Loudspeakers"
                value={plan.sound}
                options={[
                  { value: 'none', label: 'None' },
                  { value: 'stands', label: 'On stands' },
                  { value: 'array', label: 'Line arrays' },
                ]}
                onChange={(v) => change({ sound: v })}
              />
              {plan.sound !== 'none' && (
                <>
                  <Seg
                    label="Subwoofers"
                    value={plan.subs}
                    options={[0, 2, 4, 6, 8].map((n) => ({ value: n, label: n ? String(n) : 'None' }))}
                    onChange={(v) => change({ subs: v })}
                  />
                  <Check
                    label="Delay speakers for a deep hall"
                    checked={plan.delays}
                    onChange={(v) => change({ delays: v })}
                    hint={
                      speakers.some((s) => s.kind === 'delay')
                        ? 'Part way down the hall, so the back hears clearly'
                        : `Added when the guests reach more than ${formatLength(rules.delayFrom, u)} from the stage`
                    }
                  />
                  <Seg
                    label="Stage monitors"
                    value={plan.monitors}
                    options={[0, 2, 4].map((n) => ({ value: n, label: n ? String(n) : 'None' }))}
                    onChange={(v) => change({ monitors: v })}
                  />
                  <Seg
                    label="Wireless handheld microphones"
                    value={plan.wireless}
                    options={[0, 2, 4, 6, 8].map((n) => ({ value: n, label: n ? String(n) : 'None' }))}
                    onChange={(v) => change({ wireless: v })}
                  />
                  <Seg
                    label="Headset or lapel microphones"
                    value={plan.headsets}
                    options={[0, 2, 4, 6].map((n) => ({ value: n, label: n ? String(n) : 'None' }))}
                    onChange={(v) => change({ headsets: v })}
                  />
                  <Check
                    label="Show where the sound reaches"
                    checked={plan.coverage}
                    onChange={(v) => change({ coverage: v })}
                  />
                </>
              )}
              <p className="planner-hint">
                {plan.sound === 'none'
                  ? 'No sound system: the loudspeakers and microphones are left out.'
                  : 'A lectern and a panel get their own microphones. Coverage is a simplified sketch, not an acoustic simulation.'}
              </p>
            </>
          )}

          {step === 5 && (
            <>
              <h2>Light</h2>
              {plan.frontOn === 'walls' ? (
                <Count
                  label="Lights on each side wall, in front of the stage"
                  value={plan.front / 2}
                  min={0}
                  max={12}
                  onChange={(n) => change({ front: 2 * n })}
                />
              ) : (
                <Count
                  label="Lights in front of the stage"
                  value={plan.front}
                  min={0}
                  max={24}
                  onChange={(n) => change({ front: n })}
                />
              )}
              {plan.front > 0 && (
                <Seg
                  label="Front lights on"
                  value={plan.frontOn}
                  options={[
                    { value: 'truss', label: 'Front truss' },
                    { value: 'ceiling', label: 'Ceiling' },
                    { value: 'walls', label: 'Side walls' },
                  ]}
                  onChange={(v) => change({ frontOn: v })}
                />
              )}
              <Count
                label="Lights from the back of the hall"
                value={plan.far}
                min={0}
                max={12}
                onChange={(n) => change({ far: n })}
              />
              {plan.far > 0 &&
                (projectors.some((p) => p.spot === 'back') ? (
                  <p className="planner-hint">They hang on the truss at the back, with the projectors.</p>
                ) : (
                  <Seg
                    label="Back-of-hall lights on"
                    value={plan.farOn}
                    options={[
                      { value: 'truss', label: 'Truss at the back' },
                      { value: 'wall', label: 'Back wall' },
                    ]}
                    onChange={(v) => change({ farOn: v })}
                  />
                ))}
              <Count
                label="Back lights behind the stage"
                value={plan.back}
                min={0}
                max={24}
                onChange={(n) => change({ back: n })}
              />
              {plan.back > 0 && (
                <Seg
                  label="Back lights on"
                  value={plan.backOn}
                  options={[
                    { value: 'truss', label: 'Upstage truss' },
                    { value: 'ceiling', label: 'Ceiling' },
                  ]}
                  onChange={(v) => change({ backOn: v })}
                />
              )}
              <Count
                label="Moving heads"
                value={plan.movers}
                min={0}
                max={24}
                onChange={(n) => change({ movers: n })}
              />
              <Count
                label="Uplights on each side"
                value={plan.uplights / 2}
                min={0}
                max={20}
                onChange={(n) => change({ uplights: 2 * n })}
              />
              <p className="planner-hint">The same number on the left and on the right, in the same places.</p>
              <Check label="Show the light beams" checked={plan.beams} onChange={(v) => change({ beams: v })} />
              {trusses.length > 0 && (
                <More label="Truss and rigging">
                  <Seg
                    label="Lights on the truss"
                    value={plan.mount}
                    options={[
                      { value: 'hung', label: 'Hung under it' },
                      { value: 'top', label: 'Standing on it' },
                    ]}
                    onChange={(v) => change({ mount: v })}
                  />
                  <Seg
                    label="The truss is held by"
                    value={plan.trussHold}
                    options={[
                      { value: 'towers', label: 'Towers on the floor' },
                      { value: 'flown', label: 'Points in the ceiling' },
                    ]}
                    onChange={(v) => change({ trussHold: v })}
                  />
                  <div className="planner-field">
                    <label htmlFor="event-truss-height">Truss height</label>
                    <select
                      id="event-truss-height"
                      value={
                        plan.trussHeight === null
                          ? ''
                          : (trussHeights.find((h) => Math.abs(h - plan.trussHeight!) < 0.02) ?? '')
                      }
                      onChange={(e) => change({ trussHeight: e.target.value ? Number(e.target.value) : null })}
                    >
                      <option value="">Automatic ({formatLength(analysis.trim, u)})</option>
                      {trussHeights.map((h) => (
                        <option key={h} value={h}>
                          {formatLength(h, u)}
                        </option>
                      ))}
                    </select>
                  </div>
                </More>
              )}
            </>
          )}

          {step === 6 && (
            <>
              <h2>Your event</h2>
              <p className="planner-hint">
                {hallLine(plan)} {stageLine(plan)}
              </p>
              {staff ? (
                <>
                  {groups.map((group) => {
                    const rows = items.filter((i) => i.group === group);
                    return rows.length ? (
                      <section key={group} className="planner-group">
                        <h3>{group}</h3>
                        <ul className="planner-items">
                          {rows.map((i) => (
                            <li key={i.name}>
                              <b>{i.qty}×</b>
                              <span>
                                {i.name}
                                {i.note && <small>{i.note}</small>}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </section>
                    ) : null;
                  })}
                  {warnings.length > 0 && (
                    <ul className="planner-warnings" aria-label="Things to check">
                      {warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  )}
                </>
              ) : (
                <ul className="planner-list" aria-label="What is in your event">
                  {list.map((l) => (
                    <li key={l.name}>
                      <span>{l.name}</span>
                      {l.detail && <small>{l.detail}</small>}
                    </li>
                  ))}
                </ul>
              )}
              <div className="planner-actions">
                {staff ? (
                  <a className="button" href={requestHref}>
                    Ask K4 AV Group for a quote
                  </a>
                ) : (
                  <button type="button" className="button" disabled={pdf === 'working'} onClick={downloadPdf}>
                    {pdf === 'working' ? 'Preparing your PDF…' : 'Download the plan (PDF)'}
                  </button>
                )}
                <button type="button" className="button secondary" onClick={savePicture}>
                  Download the picture
                </button>
                <button type="button" className="button secondary" onClick={copy}>
                  {copied === 'done'
                    ? 'Link copied'
                    : copied === 'failed'
                      ? 'Copy it from the address bar'
                      : 'Copy the link to this plan'}
                </button>
              </div>
              {pdf === 'failed' && (
                <p className="planner-hint" role="alert">
                  The PDF could not be prepared in this browser. Please try again, or download the picture instead.
                </p>
              )}
              {!staff && (
                <section className="planner-send" aria-labelledby="planner-send-title">
                  <h3 id="planner-send-title">Send this plan to K4 AV Group</h3>
                  <p className="planner-hint">
                    We look at it and come back with the equipment, the crew and the price for your date.
                  </p>
                  <InquiryForm
                    kind="quote"
                    division="events"
                    variant="planner"
                    context={clientText(plan, analysis)}
                    plan={encodePlan(plan)}
                  />
                </section>
              )}
              {staff && (
                <p className="planner-hint">
                  This is a sketch to start the conversation. We confirm equipment, crew, rigging and price after
                  looking at the venue.
                </p>
              )}
            </>
          )}

          {(dragged > 0 || (step > 0 && step < steps.length - 1)) && (
            <p className="planner-hint">
              {step > 0 &&
                step < steps.length - 1 &&
                'Everything can be moved: take hold of the lectern, chairs, tables, loudspeakers, lights or projectors in the 3D or Top view and drag it. '}
              {dragged > 0 && (
                <button type="button" className="planner-link" onClick={() => setPlan((p) => putBack(p))}>
                  Put {dragged === 1 ? 'the moved item' : `the ${dragged} moved items`} back
                </button>
              )}
            </p>
          )}
          {notes.length > 0 && (
            <ul className="planner-warnings" aria-label="Good to know">
              {notes.map((n) => (
                <li key={n}>{n}</li>
              ))}
            </ul>
          )}
        </div>

        <div className="planner-nav">
          <button
            type="button"
            className="button secondary"
            disabled={step === 0}
            onClick={() => setStep((s) => Math.max(0, s - 1))}
          >
            Back
          </button>
          {step < steps.length - 1 ? (
            <button type="button" className="button" onClick={() => setStep((s) => s + 1)}>
              Next: {steps[step + 1]}
            </button>
          ) : (
            <button
              type="button"
              className="button secondary"
              onClick={() => {
                setPlan(normalizePlan({ ...defaultPlan, unit: plan.unit }));
                setStep(0);
              }}
            >
              Start over
            </button>
          )}
        </div>
      </div>

      <div className="planner-stage" data-sheet={drawings ? 'plans' : undefined}>
        <EventScene plan={plan} analysis={analysis} view={view} onReady={onReady} onMove={moveItem} />
        <div className="planner-views" role="group" aria-label="Camera view">
          {views.map((v) => (
            <button key={v.name} type="button" onClick={() => show(v.name)}>
              {v.label}
            </button>
          ))}
          <button type="button" aria-pressed={drawings} onClick={() => setDrawings((s) => !s)}>
            Plans
          </button>
        </div>
        {drawings && (
          <div className="planner-plans-sheet">
            <EventDrawings plan={plan} analysis={analysis} detail={staff} onPdf={downloadPdf} pdf={pdf} />
          </div>
        )}
        {!drawings && plan.seating !== 'none' && (
          <p className="event-count">
            {seating.seated} {plan.seating === 'standing' ? 'guests standing' : 'seats'}
          </p>
        )}
        <p className="planner-disclaimer">Indicative sketch. Check dimensions on site.</p>
      </div>
    </section>
  );
}
