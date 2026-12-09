import type { CoverPage } from '@/lib/planner/sheet';
import { drawingStyles } from './drawing-shapes';

// The first sheet of the client's plan: the picture of the room, what is in it, and how to reach K4 AV Group.
export default function CoverSheet({
  cover,
  picture,
  size,
}: {
  cover: CoverPage;
  picture: string | null; // the picture as a data address, or null when the 3D view could not be captured
  size?: { w: number; h: number };
}) {
  const { paper, frame, rule, brand, headline, lead, list, contact, block } = cover;
  const box = cover.picture;
  const label = `Cover sheet, ${paper.name}`;
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      viewBox={`0 0 ${paper.w} ${paper.h}`}
      width={size ? size.w : `${paper.w}pt`}
      height={size ? size.h : `${paper.h}pt`}
      role="img"
      aria-label={label}
    >
      <title>{label}</title>
      <style>{drawingStyles}</style>
      <rect width={paper.w} height={paper.h} fill="#fff" />
      <rect className="s-frame" x={frame.x} y={frame.y} width={frame.w} height={frame.h} />
      <text className="t-brand" x={brand.x} y={brand.y} textAnchor="end">
        {brand.text}
      </text>
      <text className="t-headline" x={headline.x} y={headline.y}>
        {headline.text}
      </text>
      {lead.lines.map((line, i) => (
        <text key={line} className="t-lead" x={lead.x} y={lead.y + i * 20}>
          {line}
        </text>
      ))}
      <rect className="s-picture" x={box.x} y={box.y} width={box.w} height={box.h} />
      {picture && (
        <image href={picture} x={box.x} y={box.y} width={box.w} height={box.h} preserveAspectRatio="xMidYMid meet" />
      )}
      <text className="t-title" x={list.x} y={list.y + 14}>
        {list.title}
      </text>
      <line className="s-listrule" x1={list.x} y1={list.y + 26} x2={list.right} y2={list.y + 26} />
      {list.items.map((item, i) => {
        const y = list.y + 26 + list.row * (i + 1) - Math.round(list.row * 0.3);
        return (
          <g key={item.name}>
            <text className="t-item" x={list.x} y={y}>
              {item.name}
            </text>
            {item.detail && (
              <text className="t-detail" x={list.right} y={y} textAnchor="end">
                {item.detail}
              </text>
            )}
            <line
              className="s-listrule"
              x1={list.x}
              y1={y + Math.round(list.row * 0.3)}
              x2={list.right}
              y2={y + Math.round(list.row * 0.3)}
            />
          </g>
        );
      })}
      <line className="s-rule" x1={frame.x} y1={rule} x2={frame.x + frame.w} y2={rule} />
      {contact.lines.map((line, i) => (
        <text key={line} className={i === 0 ? 't-label' : 't-small'} x={contact.x} y={contact.y + i * 17}>
          {line}
        </text>
      ))}
      <rect className="s-frame" x={block.x} y={block.y} width={block.w} height={block.h} />
      {block.lines.map((line, i) => (
        <text key={i} className={`t-${line.style}`} x={block.x + 10} y={block.y + 20 + i * 15}>
          {line.text}
        </text>
      ))}
    </svg>
  );
}
