import 'server-only';
import { composeInquiryEmail } from '@/lib/inquiry-email';
import type { InquiryInput } from '@/lib/validation';

// Emails the business when a new inquiry has been saved. The inquiry is already stored by then, so a failure here is only logged.
export async function notifyInquiry(id: string, input: InquiryInput, snapshot: unknown) {
  const key = process.env.RESEND_API_KEY;
  if (!key) return;
  const to = process.env.NOTIFY_TO || 'info@k4av.com';
  const from = process.env.NOTIFY_FROM || 'K4 AV Group Website <noreply@k4av.com>';
  const { subject, text, html } = composeInquiryEmail(id, input, snapshot);

  try {
    const res = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from, to: [to], reply_to: input.email, subject, text, html }),
      signal: AbortSignal.timeout(6000),
    });
    if (!res.ok) console.error('Inquiry notification failed with status', res.status);
  } catch {
    console.error('Inquiry notification could not be sent');
  }
}
