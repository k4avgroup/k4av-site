import { analyze as analyzeEvent, decodePlan as decodeEventPlan } from './event-planner/model.ts';
import { estimateSections as eventSections } from './event-planner/summary.ts';
import { analyze, decodePlan } from './planner/model.ts';
import { estimateSections, type EstimateSection } from './planner/summary.ts';
import { siteOrigin } from './site-url.ts';
import type { InquiryInput } from './validation.ts';

// The email the business gets for a new inquiry: what the person typed and, when a room or event plan came with it, the
// full list for it (equipment, schedule, rack, or crew) and a link that opens the plan in the detailed view. Kept apart
// from the sending, so it can be tested.
const HIDDEN = new Set(['website', 'startedAt', 'turnstileToken', 'items', 'kind', 'division', 'plan']);
const labels: Record<string, string> = {
  name: 'Name',
  company: 'Company',
  email: 'Email',
  phone: 'Phone',
  topic: 'Topic',
  service: 'Service',
  projectType: 'Project type',
  eventType: 'Event type',
  attendance: 'Attendance',
  needs: 'Needs',
  startDate: 'Start date',
  endDate: 'End date',
  preferredContact: 'Preferred contact',
  message: 'Message',
};
// for an event, these two mean something particular
const eventLabels: Record<string, string> = { timeline: 'Event date', location: 'Venue' };

const escapeHtml = (value: string) =>
  value.replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string,
  );
const clean = (value: string) => value.replace(/[\r\n]+/g, ' ').trim();
const show = (value: unknown) => (Array.isArray(value) ? value.join(', ') : String(value ?? ''));

// The full list for a plan that came with the request, or nothing if the code does not hold a plan.
export function planEstimate(code: string | undefined, origin = siteOrigin): EstimateSection[] {
  if (!code) return [];
  try {
    // an event plan carries a mark of its own, so it is tried first: a room plan would be read out of any list
    const event = decodeEventPlan(code);
    if (event) return eventSections(event, analyzeEvent(event), `${origin}/events/planner?staff=1#p=${code}`);
    const plan = decodePlan(code);
    if (!plan) return [];
    return estimateSections(plan, analyze(plan), `${origin}/integration/planner?staff=1#p=${code}`);
  } catch {
    return [];
  }
}

export function composeInquiryEmail(id: string, input: InquiryInput, snapshot: unknown, origin = siteOrigin) {
  const rows = Object.entries(input)
    .filter(([name, value]) => !HIDDEN.has(name) && value !== undefined && show(value) !== '')
    .map(([name, value]) => {
      const label = (input.division === 'events' ? eventLabels[name] : undefined) ?? labels[name] ?? name;
      return [label, show(value)] as const;
    });
  const items = Array.isArray(snapshot)
    ? snapshot.map((item: { model?: string; manufacturer?: string; quantity?: number }) =>
        `${item.manufacturer ?? ''} ${item.model ?? ''} x ${item.quantity ?? 1}`.trim(),
      )
    : [];
  if (items.length) rows.push(['Equipment', items.join('; ')]);

  const reference = id.slice(0, 8).toUpperCase();
  const who = clean(input.name || 'a visitor');
  const subject = `[K4 AV] New ${input.division ?? 'website'} ${input.kind} inquiry from ${who}`;
  const estimate = planEstimate(input.plan, origin);
  const text = [
    `New ${input.kind} inquiry (${input.division ?? 'website'}), reference ${reference}`,
    '',
    ...rows.map(([k, v]) => `${k}: ${v}`),
    ...estimate.flatMap((s) => ['', s.title.toUpperCase(), ...s.lines]),
  ].join('\n');
  const html = `<div style="font-family:Arial,sans-serif;font-size:15px;color:#111"><h2 style="margin:0 0 4px">New ${escapeHtml(input.kind)} inquiry</h2><p style="margin:0 0 16px;color:#555">${escapeHtml(String(input.division ?? 'website'))} · reference ${reference}</p><table cellpadding="6" style="border-collapse:collapse">${rows
    .map(
      ([k, v]) =>
        `<tr><td style="color:#555;vertical-align:top;white-space:nowrap"><b>${escapeHtml(k)}</b></td><td style="white-space:pre-wrap">${escapeHtml(v)}</td></tr>`,
    )
    .join('')}</table>${estimate
    .map(
      (s) =>
        `<h3 style="margin:20px 0 6px;font-size:14px;text-transform:uppercase;color:#555">${escapeHtml(s.title)}</h3><div style="white-space:pre-wrap;font-size:14px">${s.lines.map(escapeHtml).join('\n')}</div>`,
    )
    .join('')}</div>`;
  return { subject, text, html };
}
