import type { Prim } from '@/lib/planner/drawings';

// The drawings carry their own styles, so a saved SVG looks the same outside the page.
export const drawingStyles = `
.s-wall{fill:none;stroke:#1f2933;stroke-width:2.4;stroke-linejoin:round}
.s-floor{fill:none;stroke:#1f2933;stroke-width:3}
.s-furniture{fill:#f6f2ec;stroke:#c9bda9;stroke-width:1}
.s-ref{fill:none;stroke:#8896a5;stroke-width:1;stroke-dasharray:5 4}
.s-chair{fill:#f0f2f5;stroke:#b4bcc6;stroke-width:.9}
.s-display{fill:#1f2933;stroke:#1f2933}
.s-device{fill:#c9d3de;stroke:#52606d;stroke-width:1}
.s-speaker{fill:#d9f2e3;stroke:#2f9e68;stroke-width:1.2}
.s-mic{fill:#e4f6ec;stroke:#1f8a5a;stroke-width:1.4}
.s-camera{fill:#dbe8ff;stroke:#2b6fd6;stroke-width:1.2}
.s-control{fill:#fff1cc;stroke:#c98a00;stroke-width:1.2}
.s-fov{fill:rgba(43,111,214,.08);stroke:#2b6fd6;stroke-width:.8;stroke-dasharray:3 3}
.s-grid{fill:none;stroke:#dde3e9;stroke-width:.7}
.s-dim,.s-ext{fill:none;stroke:#b4412c;stroke-width:1}
.s-ext{stroke-width:.6}
.s-cable-video{fill:none;stroke:#2b6fd6;stroke-width:1.5;stroke-dasharray:7 3}
.s-cable-audio{fill:none;stroke:#1f8a5a;stroke-width:1.5;stroke-dasharray:7 3}
.s-cable-control{fill:none;stroke:#c98a00;stroke-width:1.5;stroke-dasharray:7 3}
.s-cable-net{fill:none;stroke:#7b8794;stroke-width:1.1;stroke-dasharray:2 3}
.s-rack{fill:#e9eef3;stroke:#1f2933;stroke-width:1.6}
.s-rackfree{fill:none;stroke:#52606d;stroke-width:1.2;stroke-dasharray:6 3}
.s-rack-control{fill:#fff1cc;stroke:#1f2933;stroke-width:1}
.s-rack-video{fill:#dbe8ff;stroke:#1f2933;stroke-width:1}
.s-rack-audio{fill:#dff3e8;stroke:#1f2933;stroke-width:1}
.s-rack-network{fill:#e7ebf0;stroke:#1f2933;stroke-width:1}
.s-rack-compute{fill:#f3f5f7;stroke:#1f2933;stroke-width:1}
.s-rack-laptop{fill:none;stroke:#52606d;stroke-width:1.2;stroke-dasharray:6 3}
.s-rack-power{fill:#ffe0e0;stroke:#1f2933;stroke-width:1}
.s-rack-blank{fill:#f4f6f8;stroke:#8896a5;stroke-width:1}
.s-head{fill:#1f2933}
.s-group{fill:#e9eef3}
.s-table{fill:none;stroke:#8896a5;stroke-width:.7}
.s-person{fill:#cfe0ff;stroke:#3a6fd8;stroke-width:1.2}
.s-stage{fill:#efe3d0;stroke:#8a7556;stroke-width:1.4}
.s-truss{fill:#dfe3e8;stroke:#3d4852;stroke-width:1.2}
.s-tower{fill:#7b8794;stroke:#323f4b;stroke-width:1}
.s-light{fill:#ffe8a3;stroke:#b7791f;stroke-width:1.2}
.s-beam{fill:rgba(240,180,41,.07);stroke:#d69e2e;stroke-width:.7;stroke-dasharray:4 3}
.s-drape{fill:none;stroke:#52606d;stroke-width:3;stroke-dasharray:5 2}
.s-frame{fill:none;stroke:#1f2933;stroke-width:1.4}
.s-rule{fill:none;stroke:#1f2933;stroke-width:.8}
text{font-family:Arial,Helvetica,sans-serif}
.t-label{font-size:11px;fill:#1f2933}
.t-small{font-size:9.5px;fill:#52606d}
.t-dim{font-size:10.5px;fill:#b4412c;paint-order:stroke;stroke:#fff;stroke-width:3px}
.t-title{font-size:13px;font-weight:700;fill:#1f2933}
.t-ondark{font-size:10px;fill:#fff}
.t-brand{font-size:15px;font-weight:700;fill:#1f2933;letter-spacing:.16em}
.t-headline{font-size:34px;font-weight:700;fill:#1f2933}
.t-lead{font-size:14px;fill:#52606d}
.t-item{font-size:12.5px;font-weight:700;fill:#1f2933}
.t-detail{font-size:11.5px;fill:#52606d}
.s-picture{fill:#14181e;stroke:#1f2933;stroke-width:1}
.s-listrule{fill:none;stroke:#c9bda9;stroke-width:.8}
`;

const n = (v: number) => Math.round(v * 10) / 10;

export function Shape({ p }: { p: Prim }) {
  if (p.k === 'rect') {
    return <rect className={`s-${p.s}`} x={n(p.x)} y={n(p.y)} width={n(p.w)} height={n(p.h)} rx={p.r} />;
  }
  if (p.k === 'circle') return <circle className={`s-${p.s}`} cx={n(p.x)} cy={n(p.y)} r={n(p.r)} />;
  if (p.k === 'line') {
    return <line className={`s-${p.s}`} x1={n(p.x1)} y1={n(p.y1)} x2={n(p.x2)} y2={n(p.y2)} />;
  }
  if (p.k === 'poly') {
    return <polygon className={`s-${p.s}`} points={p.pts.map(([x, y]) => `${n(x)},${n(y)}`).join(' ')} />;
  }
  return (
    <text
      className={`t-${p.s}`}
      x={n(p.x)}
      y={n(p.y)}
      textAnchor={p.a ?? 'middle'}
      transform={p.rot ? `rotate(${p.rot} ${n(p.x)} ${n(p.y)})` : undefined}
    >
      {p.t}
    </text>
  );
}
