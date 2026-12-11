import '../../integration/planner/planner.css';
import './event-planner.css';
import { EventPlannerLoader } from '@/components/event-planner/loader';
import { PageIntro } from '@/components/ui';
import { pageMetadata } from '@/lib/metadata';

// Open to anyone who has the link, but not linked from the site and kept out of search results until the owner decides
// to publish it: to do that, remove `robots` below, add the page to the navigation and to the sitemap.
export const metadata = {
  ...pageMetadata(
    'Live Event Planner',
    'Plan a live event in 3D: hall, stage, seating, screens, sound and light. Download your plan as a PDF or send it to K4 AV Group.',
    '/events/planner',
  ),
  robots: { index: false, follow: false },
};

const how = [
  ['Set up the hall', 'Pick a ready-made event or set the size of the hall, the stage and the seating.'],
  ['Add the technology', 'Screens and LED walls, loudspeakers, lights on truss, ceiling or walls. See it in 3D.'],
  ['Download or send', 'Save the plan as a PDF, or send it to us for the equipment, crew and price.'],
] as const;

export default function Page() {
  return (
    <>
      <PageIntro
        eyebrow="Live Events"
        title="Plan your event in 3D."
        text="Set the hall, build the stage, seat the guests and add screens, sound and light. Download the plan, or send it to us and we come back with the details."
      />
      <section className="container planner-wrap">
        <ol className="planner-how" aria-label="How it works">
          {how.map(([title, text], i) => (
            <li key={title}>
              <b aria-hidden="true">{i + 1}</b>
              <div>
                <strong>{title}</strong>
                <span>{text}</span>
              </div>
            </li>
          ))}
        </ol>
        <EventPlannerLoader />
      </section>
    </>
  );
}
