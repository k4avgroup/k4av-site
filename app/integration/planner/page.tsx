import './planner.css';
import { PlannerLoader } from '@/components/planner/planner-loader';
import { PageIntro } from '@/components/ui';
import { pageMetadata } from '@/lib/metadata';

// Open to anyone who has the link, but not linked from the site and kept out of search results until the owner decides
// to publish it: to do that, remove `robots` below, add the page to the navigation and to the sitemap.
export const metadata = {
  ...pageMetadata(
    'Meeting Room Planner',
    'Plan a meeting room in 3D: table, display, speakers, microphones and cameras. Download your plan as a PDF or send it to K4 AV Group.',
    '/integration/planner',
  ),
  robots: { index: false, follow: false },
};

const how = [
  ['Describe your room', 'Pick a ready-made room or set the size, table and seats.'],
  ['Choose the equipment', 'Display, sound, cameras and control. See it in 3D, with the cables.'],
  ['Download or send', 'Save the plan as a PDF, or send it to us for the exact equipment and price.'],
] as const;

export default function Page() {
  return (
    <>
      <PageIntro
        eyebrow="AV Integration"
        title="Plan your meeting room in 3D."
        text="Describe the room, choose the display, sound and cameras, and see the result. Download the plan, or send it to us and we come back with the details."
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
        <PlannerLoader />
      </section>
    </>
  );
}
