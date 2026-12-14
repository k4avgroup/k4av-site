'use client';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import {
  AdditiveBlending,
  BoxGeometry,
  BufferGeometry,
  CanvasTexture,
  CapsuleGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Float32BufferAttribute,
  type InstancedMesh,
  type Mesh,
  MOUSE,
  Object3D,
  type PerspectiveCamera,
  Plane,
  Raycaster,
  RepeatWrapping,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TOUCH,
  Vector2,
  Vector3,
} from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { ClipContext, ConeVolume, Draggable, facing, Outline } from '@/components/planner/three-kit';
import {
  arrayBoxes,
  drapeHeight,
  drapeWidth,
  drapeZ,
  rearOpening,
  rules,
  type Analysis,
  type EventPlan,
  type Fixture,
  type ScreenSpec,
  type TrussLine,
  type Vec3,
} from '@/lib/event-planner/model';

export type EventViewName = 'iso' | 'top' | 'front' | 'side' | 'seat';
export type EventViewState = { name: EventViewName; nonce: number };
// A picture of the 3D view: the view on the screen as a PNG, or another view (the camera goes there and comes back).
export type EventCapture = (options?: {
  view?: EventViewName;
  type?: 'image/png' | 'image/jpeg';
}) => Promise<Blob | null>;

type Place = { x: number; y?: number; z: number; rot?: number };

const BACKGROUND = '#14181e';
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

// ---------------------------------------------------------------- the camera

// The flat views look through a long lens, so a hall reads much like a drawing.
const FOV: Record<EventViewName, number> = { iso: 38, top: 14, front: 14, side: 14, seat: 55 };

type Pose = { position: Vec3; target: Vec3; fov: number };
// The part of the picture that nothing lies over: its middle and half-size, in the picture's own -1 to 1 coordinates.
type Free = { x: number; y: number; w: number; h: number };
const WHOLE: Free = { x: 0, y: 0, w: 1, h: 1 };

// The view buttons lie over the top of the picture on a phone and down its right side on a wide screen, and the note
// lies along the bottom. The hall is framed into what is left.
function freeArea(canvas: HTMLCanvasElement): Free {
  const stage = canvas.closest('.planner-stage');
  const box = canvas.getBoundingClientRect();
  if (!stage || !box.width || !box.height) return WHOLE;
  const views = stage.querySelector('.planner-views')?.getBoundingClientRect();
  const note = stage.querySelector('.planner-disclaimer')?.getBoundingClientRect();
  const row = !!views && views.width > views.height;
  const top = views && row ? Math.max(0, views.bottom - box.top) : 0;
  const right = views && !row ? Math.max(0, box.right - views.left) : 0;
  const bottom = note ? Math.max(0, box.bottom - note.top) : 0;
  return {
    x: -right / box.width,
    y: (bottom - top) / box.height,
    w: Math.max(0.5, 1 - right / box.width),
    h: Math.max(0.5, 1 - (top + bottom) / box.height),
  };
}

// Looking at `target` from `direction`, as far back as it takes for every corner of the hall to be in the free part of
// the picture, and moved sideways so that the hall sits in the middle of that part.
function frame(
  points: Vector3[],
  target: Vector3,
  direction: Vector3,
  fov: number,
  aspect: number,
  free: Free,
): { position: Vec3; target: Vec3 } {
  const half = Math.tan((fov * Math.PI) / 360);
  const tv = half * 0.94;
  const th = tv * aspect;
  const out = direction.clone().normalize();
  const forward = out.clone().negate();
  const right = forward
    .clone()
    .cross(new Vector3(0, 1, 0))
    .normalize();
  const up = right.clone().cross(forward);
  let distance = 1;
  for (const p of points) {
    const q = p.clone().sub(target);
    const depth = q.dot(forward);
    distance = Math.max(
      distance,
      Math.abs(q.dot(right)) / (th * free.w) - depth,
      Math.abs(q.dot(up)) / (tv * free.h) - depth,
    );
  }
  const middle = target
    .clone()
    .addScaledVector(right, -free.x * half * aspect * distance)
    .addScaledVector(up, -free.y * half * distance);
  return {
    position: middle.clone().addScaledVector(out, distance).toArray() as Vec3,
    target: middle.toArray() as Vec3,
  };
}

function viewPose(plan: EventPlan, a: Analysis, name: EventViewName, aspect: number, free = WHOLE): Pose {
  const { length: L, width: W, height: H } = plan;
  const { stage } = a;
  const fov = FOV[name];
  if (name === 'seat') {
    const standing = plan.seating === 'standing';
    // a seat a little past the middle of the audience
    const z = Math.min(L / 2 - 0.6, stage.frontZ + clamp(a.seating.deep * 0.6, 4, 18));
    return {
      position: [Math.min(W * 0.16, 3.2), standing ? 1.65 : 1.3, z],
      target: [0, stage.height + 1.5, stage.backZ],
      fov,
    };
  }
  const points: Vector3[] = [];
  for (const x of [-W / 2, W / 2])
    for (const y of [0, H]) for (const z of [-L / 2, L / 2]) points.push(new Vector3(x, y, z));
  // a hall longer than the picture is tall is turned so that it runs across it, the stage on the left
  const across = aspect > 1.05 && L > W;
  const look: Record<Exclude<EventViewName, 'seat'>, { target: Vec3; direction: Vec3 }> = {
    iso: { target: [0, H * 0.18, 0], direction: across ? [0.78, 0.6, 0.55] : [0.45, 0.62, 0.75] },
    top: { target: [0, 0, 0], direction: across ? [-0.001, 1, 0] : [0, 1, 0.001] },
    front: { target: [0, H / 2, 0], direction: [0, 0.02, 1] },
    side: { target: [0, H / 2, 0], direction: [1, 0.02, 0] },
  };
  const { target, direction } = look[name];
  return { ...frame(points, new Vector3(...target), new Vector3(...direction), fov, aspect, free), fov };
}

// The long lens of the flat views stands far off, where the depth buffer no longer tells apart things a few millimetres
// from each other, such as a picture and the screen it is on. Nothing is nearer than the hall itself, so the near plane
// follows the camera.
function fitDepth(camera: PerspectiveCamera, plan: EventPlan) {
  const radius = Math.hypot(plan.length, plan.width, plan.height) / 2;
  const away = camera.position.distanceTo(new Vector3(0, plan.height / 2, 0));
  const near = Math.max(0.3, (away - radius) * 0.8);
  if (Math.abs(camera.near - near) < 0.01) return;
  camera.near = near;
  camera.updateProjectionMatrix();
}

function place(camera: PerspectiveCamera, controls: OrbitControls, pose: Pose, plan: EventPlan) {
  camera.fov = pose.fov;
  camera.updateProjectionMatrix();
  camera.position.set(...pose.position);
  controls.target.set(...pose.target);
  controls.update();
  fitDepth(camera, plan);
}

function Controls({ plan, a, view }: { plan: EventPlan; a: Analysis; view: EventViewState }) {
  const { gl, invalidate, set, get } = useThree();
  const aspect = useThree((s) => Math.round((s.size.width / Math.max(1, s.size.height)) * 10) / 10);
  const controls = useRef<OrbitControls | null>(null);
  const latest = useRef({ plan, a });
  useEffect(() => {
    latest.current = { plan, a };
  });

  const go = useCallback(
    (name: EventViewName) => {
      const c = controls.current;
      if (!c) return;
      const { camera, size } = get();
      const aspect = size.width / Math.max(1, size.height);
      const pose = viewPose(latest.current.plan, latest.current.a, name, aspect, freeArea(gl.domElement));
      place(camera as PerspectiveCamera, c, pose, latest.current.plan);
      invalidate();
    },
    [gl, get, invalidate],
  );

  useEffect(() => {
    const c = new OrbitControls(get().camera, gl.domElement);
    c.maxPolarAngle = Math.PI / 2 - 0.01;
    c.minDistance = 1.5;
    c.maxDistance = 1500;
    const onChange = () => {
      fitDepth(get().camera as PerspectiveCamera, latest.current.plan);
      invalidate();
    };
    c.addEventListener('change', onChange);
    controls.current = c;
    set({ controls: c });
    return () => {
      c.removeEventListener('change', onChange);
      c.dispose();
      controls.current = null;
      set({ controls: null });
    };
  }, [gl, get, invalidate, set]);

  // a view asked for, a hall of another size, or a picture of another shape: the hall is framed again
  useEffect(() => {
    go(view.name);
  }, [view, plan.length, plan.width, plan.height, aspect, go]);

  // Top, Front and Side keep their direction: dragging moves the picture, the wheel zooms, nothing turns.
  useEffect(() => {
    const c = controls.current;
    if (!c) return;
    const flat = view.name === 'top' || view.name === 'front' || view.name === 'side';
    c.enableRotate = !flat;
    c.mouseButtons = { LEFT: flat ? MOUSE.PAN : MOUSE.ROTATE, MIDDLE: MOUSE.DOLLY, RIGHT: MOUSE.PAN };
    c.touches = { ONE: flat ? TOUCH.PAN : TOUCH.ROTATE, TWO: TOUCH.DOLLY_PAN };
  }, [view.name]);

  return null;
}

// Hands the page a function that renders the scene once and returns it as a picture.
function CaptureBridge({
  plan,
  a,
  onReady,
}: {
  plan: EventPlan;
  a: Analysis;
  onReady: (capture: EventCapture) => void;
}) {
  const gl = useThree((s) => s.gl);
  const get = useThree((s) => s.get);
  const advance = useThree((s) => s.advance);
  const latest = useRef({ plan, a });
  useEffect(() => {
    latest.current = { plan, a };
  });
  useEffect(() => {
    onReady(
      ({ view, type = 'image/png' } = {}) =>
        new Promise<Blob | null>((resolve) => {
          const { camera, scene, size, controls } = get();
          const orbit = controls as OrbitControls | null;
          if (view && orbit) {
            // the walls that face the camera fade away, so the camera is really moved and a frame is drawn
            const cam = camera as PerspectiveCamera;
            const back: Pose = {
              position: cam.position.toArray() as Vec3,
              target: orbit.target.toArray() as Vec3,
              fov: cam.fov,
            };
            const aspect = size.width / Math.max(1, size.height);
            const { plan, a } = latest.current;
            place(cam, orbit, viewPose(plan, a, view, aspect), plan);
            advance(performance.now());
            gl.domElement.toBlob(resolve, type, 0.92);
            place(cam, orbit, back, plan);
            advance(performance.now());
          } else {
            gl.render(scene, camera);
            gl.domElement.toBlob(resolve, type, 0.92);
          }
        }),
    );
  }, [gl, get, advance, onReady]);
  return null;
}

// ---------------------------------------------------------------- many of one thing

// A shape or picture made for a component is thrown away with it.
function useDisposal<T extends { dispose: () => void }>(thing: T): T {
  useEffect(() => () => thing.dispose(), [thing]);
  return thing;
}

function Instances({
  geometry,
  color,
  places,
  onGrab,
}: {
  geometry: BufferGeometry;
  color: string;
  places: Place[];
  onGrab?: (index: number, e: ThreeEvent<PointerEvent>) => void;
}) {
  const ref = useRef<InstancedMesh>(null);
  const invalidate = useThree((s) => s.invalidate);
  useLayoutEffect(() => {
    const mesh = ref.current;
    if (!mesh) return;
    const o = new Object3D();
    places.forEach((p, i) => {
      o.position.set(p.x, p.y ?? 0, p.z);
      o.rotation.set(0, p.rot ?? 0, 0);
      o.updateMatrix();
      mesh.setMatrixAt(i, o.matrix);
    });
    mesh.instanceMatrix.needsUpdate = true;
    mesh.computeBoundingSphere();
    invalidate();
  }, [places, invalidate]);
  if (!places.length) return null;
  return (
    // an instanced mesh has room for a fixed number, so another number means another mesh
    <instancedMesh
      key={places.length}
      ref={ref}
      args={[geometry, undefined, places.length]}
      onPointerDown={
        onGrab
          ? (e) => {
              if (e.instanceId !== undefined) onGrab(e.instanceId, e);
            }
          : undefined
      }
    >
      <meshStandardMaterial color={color} />
    </instancedMesh>
  );
}

const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0) => new BoxGeometry(w, h, d).translate(x, y, z);

const chairShape = () =>
  mergeGeometries([
    box(0.46, 0.06, 0.46, 0, 0.46, 0),
    box(0.44, 0.4, 0.05, 0, 0.74, -0.2),
    box(0.04, 0.44, 0.04, -0.19, 0.22, 0.19),
    box(0.04, 0.44, 0.04, 0.19, 0.22, 0.19),
    box(0.04, 0.54, 0.04, -0.19, 0.27, -0.2),
    box(0.04, 0.54, 0.04, 0.19, 0.27, -0.2),
  ]);

const personShape = () =>
  mergeGeometries([
    new CapsuleGeometry(0.17, 0.88, 4, 10).translate(0, 0.76, 0),
    new SphereGeometry(0.12, 12, 10).translate(0, 1.55, 0),
  ]);

const cocktailShape = () =>
  mergeGeometries([
    new CylinderGeometry(rules.cocktail.d / 2, rules.cocktail.d / 2, 0.04, 20).translate(0, rules.cocktail.height, 0),
    new CylinderGeometry(0.04, 0.04, rules.cocktail.height, 8).translate(0, rules.cocktail.height / 2, 0),
    new CylinderGeometry(0.25, 0.25, 0.03, 20).translate(0, 0.015, 0),
  ]);

// Where the people of a standing event stand: loosely, in the free floor in front of the stage.
function crowd(plan: EventPlan, a: Analysis): Place[] {
  if (plan.seating !== 'standing' || a.seating.seated <= 0) return [];
  const x0 = -plan.width / 2 + 0.7;
  const x1 = plan.width / 2 - 0.7;
  const z0 = a.stage.frontZ + 1.1;
  const z1 = plan.length / 2 - 0.7;
  const wanted = Math.min(a.seating.seated, 1200);
  const pitch = clamp(Math.sqrt(((x1 - x0) * (z1 - z0)) / wanted), 0.55, 1.7);
  const taken: { x: number; z: number; r: number }[] = [
    ...a.seating.tables.map((t) => ({ x: t.x, z: t.z, r: 0.55 })),
    ...a.speakers.map((s) => ({ x: s.pos[0], z: s.pos[2], r: 0.7 })),
    ...a.trusses.flatMap((t) => t.towers.map((x) => ({ x, z: t.z, r: 0.7 }))),
    ...a.cameras.map((c) => ({ x: c.pos[0], z: c.pos[2], r: 0.7 })),
    ...(a.desk ? [{ x: a.desk.x, z: a.desk.z + 0.4, r: a.desk.width / 2 + 0.5 }] : []),
  ];
  const out: Place[] = [];
  // a fixed shuffle, so the crowd does not move when something else changes
  const jitter = (i: number, j: number) => ((Math.sin(i * 127.1 + j * 311.7) * 43758.5453) % 1) * pitch * 0.35;
  for (let j = 0; z0 + j * pitch <= z1 && out.length < wanted; j++)
    for (let i = 0; x0 + i * pitch <= x1 && out.length < wanted; i++) {
      const x = clamp(x0 + i * pitch + jitter(i, j), x0, x1);
      const z = clamp(z0 + j * pitch + jitter(j + 7, i + 3), z0, z1);
      if (!taken.some((t) => Math.hypot(t.x - x, t.z - z) < t.r)) out.push({ x, z });
    }
  return out;
}

function Audience({ plan, a, onMove }: { plan: EventPlan; a: Analysis; onMove: Moved }) {
  const { grab } = useGrab();
  // dragged, a chair or a table is held at the height of its seat or its top
  const taking =
    <T extends { id?: string; x: number; z: number }>(list: T[], y: number) =>
    (i: number, e: ThreeEvent<PointerEvent>) => {
      const item = list[i];
      const id = item?.id;
      if (id) grab(e, [item.x, y, item.z], (x, z) => onMove(id, x, z));
    };
  const chair = useDisposal(useMemo(() => chairShape(), []));
  const person = useDisposal(useMemo(() => personShape(), []));
  const cocktail = useDisposal(useMemo(() => cocktailShape(), []));
  const { chairs, tables } = a.seating;
  const rounds = useMemo(() => tables.filter((t) => t.kind === 'round'), [tables]);
  const desks = useMemo(() => tables.filter((t) => t.kind === 'class'), [tables]);
  const high = useMemo(() => tables.filter((t) => t.kind === 'cocktail'), [tables]);
  const round = rules.roundTable[plan.roundTable].d / 2;
  const roundShape = useDisposal(useMemo(() => new CylinderGeometry(round, round * 0.97, 0.75, 32), [round]));
  const deskShape = useDisposal(
    useMemo(() => new BoxGeometry(rules.classTable.w - 0.06, 0.75, rules.classTable.d), []),
  );
  const people = useMemo(() => crowd(plan, a), [plan, a]);
  return (
    <>
      <Instances geometry={chair} color="#8a93a3" places={chairs} onGrab={taking(chairs, 0.5)} />
      <Instances
        geometry={roundShape}
        color="#e6e1d6"
        places={useMemo(() => rounds.map((t) => ({ x: t.x, y: 0.375, z: t.z })), [rounds])}
        onGrab={taking(rounds, 0.75)}
      />
      <Instances
        geometry={deskShape}
        color="#d8d2c4"
        places={useMemo(() => desks.map((t) => ({ x: t.x, y: 0.375, z: t.z })), [desks])}
        onGrab={taking(desks, 0.75)}
      />
      <Instances geometry={cocktail} color="#d8d2c4" places={high} onGrab={taking(high, 1)} />
      <Instances geometry={person} color="#8493ab" places={people} />
    </>
  );
}

// ---------------------------------------------------------------- the hall

function Hall({ plan }: { plan: EventPlan }) {
  const { width: W, length: L, height: H } = plan;
  // the camera's distance beyond each wall: positive when the wall stands between the camera and the hall
  const walls = [
    { key: 'front', position: [0, H / 2, -L / 2], rot: 0, size: [W, H], beyond: (p: Vector3) => -p.z - L / 2 },
    { key: 'back', position: [0, H / 2, L / 2], rot: 0, size: [W, H], beyond: (p: Vector3) => p.z - L / 2 },
    { key: 'left', position: [-W / 2, H / 2, 0], rot: Math.PI / 2, size: [L, H], beyond: (p: Vector3) => -p.x - W / 2 },
    { key: 'right', position: [W / 2, H / 2, 0], rot: Math.PI / 2, size: [L, H], beyond: (p: Vector3) => p.x - W / 2 },
  ] as const;
  const meshes = useRef<(Mesh | null)[]>([]);
  useFrame(({ camera }) => {
    walls.forEach((w, i) => {
      const m = meshes.current[i];
      if (m) m.visible = w.beyond(camera.position) <= 0.05;
    });
  });
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -0.005, 0]}>
        <planeGeometry args={[W, L]} />
        <meshStandardMaterial color="#3a4356" roughness={0.95} />
      </mesh>
      {walls.map((w, i) => (
        <group key={w.key}>
          <mesh
            ref={(m) => {
              meshes.current[i] = m;
            }}
            position={w.position as unknown as Vec3}
            rotation={[0, w.rot, 0]}
          >
            <planeGeometry args={w.size as unknown as [number, number]} />
            <meshStandardMaterial color="#5a6478" side={DoubleSide} />
          </mesh>
          <Outline
            size={w.size as unknown as [number, number]}
            position={w.position as unknown as Vec3}
            rotation={[0, w.rot, 0]}
          />
        </group>
      ))}
      <Outline size={[W, L]} position={[0, H, 0]} rotation={[Math.PI / 2, 0, 0]} />
    </group>
  );
}

// ---------------------------------------------------------------- the stage and what stands on it

// A cloth with vertical folds, as a picture.
function useFolds(width: number) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 8;
    const g = canvas.getContext('2d');
    if (g) {
      for (let x = 0; x < 64; x++) {
        const v = Math.round(22 + 14 * Math.abs(Math.sin((x / 64) * Math.PI * 4)));
        g.fillStyle = `rgb(${v - 4},${v - 2},${v + 3})`;
        g.fillRect(x, 0, 1, 8);
      }
    }
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping;
    t.repeat.set(Math.max(1, width / 1.2), 1);
    return t;
  }, [width]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

function Drape({ plan, a }: { plan: EventPlan; a: Analysis }) {
  const width = drapeWidth(plan);
  const height = drapeHeight(plan, a);
  const folds = useFolds(width);
  const z = drapeZ(plan, a.stage.backZ);
  const open = rearOpening(plan, a);
  // behind a rear-projection screen the cloth stands open, or the projector could not see its screen
  const parts = open
    ? [
        { x: -(width + open.width) / 4 - 0.05, w: (width - open.width) / 2 - 0.1, y0: 0, y1: height },
        { x: (width + open.width) / 4 + 0.05, w: (width - open.width) / 2 - 0.1, y0: 0, y1: height },
        { x: 0, w: open.width + 0.2, y0: open.y + open.height / 2, y1: height },
        { x: 0, w: open.width + 0.2, y0: 0, y1: open.y - open.height / 2 },
      ]
    : [{ x: 0, w: width, y0: 0, y1: height }];
  return (
    <>
      {parts
        .filter((p) => p.w > 0.05 && p.y1 - p.y0 > 0.05)
        .map((p, i) => (
          <mesh key={i} position={[p.x, (p.y0 + p.y1) / 2, z]}>
            <planeGeometry args={[p.w, p.y1 - p.y0]} />
            <meshStandardMaterial map={folds} side={DoubleSide} />
          </mesh>
        ))}
      <mesh position={[0, height, z]}>
        <boxGeometry args={[width, 0.05, 0.05]} />
        <meshStandardMaterial color="#9aa3af" />
      </mesh>
      {[-1, 1].map((s) => (
        <mesh key={s} position={[(s * width) / 2, height / 2, z]}>
          <boxGeometry args={[0.05, height, 0.05]} />
          <meshStandardMaterial color="#9aa3af" />
        </mesh>
      ))}
    </>
  );
}

function Stage({ a }: { a: Analysis }) {
  const { on, width, depth, height, backZ, frontZ } = a.stage;
  const mid = (backZ + frontZ) / 2;
  const treads = Math.max(1, Math.round(height / 0.2) - 1);
  const outline = useDisposal(
    useMemo(() => {
      const [x, z] = [width / 2, depth / 2];
      const corners = [-x, 0, -z, x, 0, -z, x, 0, -z, x, 0, z, x, 0, z, -x, 0, z, -x, 0, z, -x, 0, -z];
      return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(corners, 3));
    }, [width, depth]),
  );
  if (!on)
    return (
      <lineSegments geometry={outline} position={[0, 0.02, mid]}>
        <lineBasicMaterial color="#c9a87a" />
      </lineSegments>
    );
  return (
    <group position={[0, 0, mid]}>
      {/* the skirt, a little set in, and the deck on top with its pale edge */}
      <mesh position={[0, height / 2 - 0.02, 0]}>
        <boxGeometry args={[width - 0.04, height - 0.04, depth - 0.04]} />
        <meshStandardMaterial color="#15181e" />
      </mesh>
      <mesh position={[0, height - 0.02, 0]}>
        <boxGeometry args={[width, 0.04, depth]} />
        <meshStandardMaterial color="#8a7355" roughness={0.9} />
      </mesh>
      <lineSegments geometry={outline} position={[0, height + 0.002, 0]}>
        <lineBasicMaterial color="#e5cfa8" />
      </lineSegments>
      {/* steps at the front corners, one for every 20 cm of height */}
      {(height >= 0.4 ? [-1, 1] : [1]).map((s) => (
        <group key={s} position={[s * (width / 2 - 0.55), 0, depth / 2]}>
          {Array.from({ length: treads }, (_, i) => {
            const h = (height * (treads - i)) / (treads + 1);
            return (
              <mesh key={i} position={[0, h / 2, 0.14 + i * 0.28]}>
                <boxGeometry args={[0.9, h, 0.28]} />
                <meshStandardMaterial color="#3b4252" />
              </mesh>
            );
          })}
        </group>
      ))}
    </group>
  );
}

// The lectern with the person who speaks behind it, on the stage side: its reading desk slopes up toward them and the
// microphone bends toward their mouth, so both look at whoever stands on the stage and face away from the guests.
function Lectern({ mic }: { mic: boolean }) {
  const { width, depth, height } = rules.lectern;
  const person = useDisposal(useMemo(() => personShape(), []));
  return (
    <>
      <mesh position={[0, (height - 0.08) / 2, 0]}>
        <boxGeometry args={[width, height - 0.08, depth]} />
        <meshStandardMaterial color="#9c7a55" />
      </mesh>
      <mesh position={[0, height - 0.04, -0.02]} rotation={[-0.18, 0, 0]}>
        <boxGeometry args={[width + 0.06, 0.04, depth + 0.06]} />
        <meshStandardMaterial color="#c8a27a" />
      </mesh>
      {mic && (
        <>
          <mesh position={[0, height + 0.17, -0.02]} rotation={[-0.35, 0, 0]}>
            <cylinderGeometry args={[0.008, 0.008, 0.34, 8]} />
            <meshStandardMaterial color="#1b1f26" />
          </mesh>
          <mesh position={[0, height + 0.34, -0.085]}>
            <sphereGeometry args={[0.028, 12, 10]} />
            <meshStandardMaterial color="#1b1f26" />
          </mesh>
        </>
      )}
      <mesh geometry={person} position={[0, 0, -0.42]}>
        <meshStandardMaterial color="#8493ab" />
      </mesh>
    </>
  );
}

// A stage monitor: a wedge whose sloping face looks up and back, at whoever stands on the stage behind it.
function Wedge() {
  const wedge = useDisposal(
    useMemo(() => {
      // seen from the side, with the hall's z turned the other way: low at the front (toward the stage), high at the back
      const side = new Shape();
      side.moveTo(-0.25, 0);
      side.lineTo(0.25, 0);
      side.lineTo(0.25, 0.14);
      side.lineTo(-0.25, 0.34);
      side.closePath();
      return new ExtrudeGeometry(side, { depth: 0.56, bevelEnabled: false })
        .rotateY(Math.PI / 2)
        .translate(-0.28, 0, 0);
    }, []),
  );
  return (
    <>
      <mesh geometry={wedge}>
        <meshStandardMaterial color="#1a1e25" />
      </mesh>
      <mesh position={[0, 0.244, -0.002]} rotation={[-Math.PI / 2 - Math.atan2(0.2, 0.5), 0, 0]}>
        <planeGeometry args={[0.5, 0.5385]} />
        <meshStandardMaterial color="#2f9e68" />
      </mesh>
    </>
  );
}

function Armchair({ x, z, y }: { x: number; z: number; y: number }) {
  const parts: [number, number, number, number, number, number][] = [
    [0.72, 0.2, 0.7, 0, 0.32, 0],
    [0.72, 0.5, 0.18, 0, 0.66, -0.28],
    [0.1, 0.2, 0.62, -0.4, 0.5, 0.02],
    [0.1, 0.2, 0.62, 0.4, 0.5, 0.02],
  ];
  return (
    <group position={[x, y, z]}>
      {parts.map(([w, h, d, px, py, pz], i) => (
        <mesh key={i} position={[px, py, pz]}>
          <boxGeometry args={[w, h, d]} />
          <meshStandardMaterial color="#5c6f93" />
        </mesh>
      ))}
    </group>
  );
}

function Panel({ a }: { a: Analysis }) {
  const chair = useDisposal(useMemo(() => chairShape(), []));
  const { panel, stage } = a;
  const y = stage.height;
  const places = useMemo(() => (panel?.table ? panel.seats.map((s) => ({ ...s, y })) : []), [panel, y]);
  if (!panel) return null;
  const { table } = panel;
  return (
    <>
      <Instances geometry={chair} color="#8a93a3" places={places} />
      {!table && panel.seats.map((s, i) => <Armchair key={i} x={s.x} z={s.z} y={y} />)}
      {table && (
        <group position={[table.x, y, table.z]}>
          <mesh position={[0, 0.37, 0]}>
            <boxGeometry args={[table.w, 0.74, table.d]} />
            <meshStandardMaterial color="#1c1f26" />
          </mesh>
          <mesh position={[0, 0.752, 0]}>
            <boxGeometry args={[table.w + 0.04, 0.025, table.d + 0.04]} />
            <meshStandardMaterial color="#c8a27a" />
          </mesh>
        </group>
      )}
      {panel.mics.map((m, i) => (
        <group key={i} position={m}>
          <mesh position={[0, 0.12, 0]} rotation={[-0.35, 0, 0]}>
            <cylinderGeometry args={[0.007, 0.007, 0.26, 6]} />
            <meshStandardMaterial color="#1b1f26" />
          </mesh>
          <mesh position={[0, 0.24, -0.045]}>
            <sphereGeometry args={[0.024, 10, 8]} />
            <meshStandardMaterial color="#1b1f26" />
          </mesh>
        </group>
      ))}
    </>
  );
}

// ---------------------------------------------------------------- screens and projectors

// What the screens show: the title of the event, or the camera picture of the speaker.
function drawSlide(canvas: HTMLCanvasElement, logo: HTMLImageElement | null, camera: boolean) {
  const g = canvas.getContext('2d');
  if (!g) return;
  const W = canvas.width;
  const H = canvas.height;
  const bg = g.createLinearGradient(0, 0, W, H);
  bg.addColorStop(0, '#141b2b');
  bg.addColorStop(1, '#3a1c14');
  g.fillStyle = bg;
  g.fillRect(0, 0, W, H);
  g.textAlign = 'center';
  if (camera) {
    g.fillStyle = '#ff8a4c';
    g.beginPath();
    g.arc(W / 2, H * 0.4, H * 0.16, 0, Math.PI * 2);
    g.fill();
    g.beginPath();
    g.ellipse(W / 2, H * 0.98, W * 0.22, H * 0.36, 0, Math.PI, Math.PI * 2);
    g.fill();
    g.fillStyle = 'rgba(0,0,0,0.55)';
    g.fillRect(40, H - 120, 300, 70);
    g.fillStyle = '#e8eef5';
    g.font = 'bold 40px Arial, sans-serif';
    g.fillText('LIVE', 190, H - 70);
  } else {
    if (logo) {
      const w = W * 0.42;
      g.drawImage(logo, (W - w) / 2, H * 0.16, w, (w * logo.naturalHeight) / logo.naturalWidth);
    }
    g.fillStyle = '#ffffff';
    g.font = 'bold 110px Arial, sans-serif';
    g.fillText('Your event', W / 2, H * 0.68);
    g.fillStyle = '#ff6b3d';
    g.fillRect(W / 2 - 150, H * 0.76, 300, 10);
  }
}

function useSlide(camera: boolean) {
  const invalidate = useThree((s) => s.invalidate);
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1280;
    canvas.height = 720;
    drawSlide(canvas, null, camera);
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [camera]);
  useEffect(() => {
    if (camera) return;
    const img = new Image();
    img.onload = () => {
      drawSlide(texture.image as HTMLCanvasElement, img, camera);
      texture.needsUpdate = true;
      invalidate();
    };
    img.src = '/images/logo/k4av-logo-final.png';
    return () => {
      img.onload = null;
    };
  }, [texture, camera, invalidate]);
  useEffect(() => () => texture.dispose(), [texture]);
  return texture;
}

// The joints between the cabinets of an LED wall.
function LedSeams({ w, h, across, down }: { w: number; h: number; across: number; down: number }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 64;
    const g = canvas.getContext('2d');
    if (g) {
      g.strokeStyle = 'rgba(0,0,0,0.6)';
      g.lineWidth = 2;
      g.strokeRect(0, 0, 64, 64);
    }
    const t = new CanvasTexture(canvas);
    t.wrapS = t.wrapT = RepeatWrapping;
    t.repeat.set(across, down);
    return t;
  }, [across, down]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <mesh position={[0, 0, 0.056]}>
      <planeGeometry args={[w, h]} />
      <meshBasicMaterial map={texture} transparent depthWrite={false} />
    </mesh>
  );
}

function ScreenBody({ screen, floor, camera }: { screen: ScreenSpec; floor: number; camera: boolean }) {
  const texture = useSlide(camera);
  const { width: w, height: h, y } = screen;
  const led = screen.kind === 'led';
  const bottom = y - h / 2;
  const legs = bottom - floor;
  return (
    <group position={[screen.x, 0, screen.z]} rotation={[0, screen.rot, 0]}>
      <mesh position={[0, y, 0]}>
        <boxGeometry args={[w + (led ? 0.04 : 0.14), h + (led ? 0.04 : 0.14), led ? 0.1 : 0.04]} />
        <meshStandardMaterial color={led ? '#0b0d10' : '#d9dce0'} />
      </mesh>
      <group position={[0, y, 0]}>
        <mesh position={[0, 0, led ? 0.052 : 0.022]}>
          <planeGeometry args={[w, h]} />
          <meshBasicMaterial map={texture} toneMapped={false} />
        </mesh>
        {screen.panels && <LedSeams w={w} h={h} across={screen.panels[0]} down={screen.panels[1]} />}
      </group>
      {legs > 0.02 &&
        [-1, 1].map((s) => (
          <group key={s} position={[s * (w / 2 - 0.15), floor, -0.08]}>
            <mesh position={[0, legs / 2 + 0.05, 0]}>
              <boxGeometry args={[0.06, legs + 0.1, 0.06]} />
              <meshStandardMaterial color="#8b929c" />
            </mesh>
            <mesh position={[0, 0.02, 0]}>
              <boxGeometry args={[0.1, 0.04, 0.7]} />
              <meshStandardMaterial color="#8b929c" />
            </mesh>
          </group>
        ))}
    </group>
  );
}

// A short arm from the nearest side or back wall to what is fixed there.
function WallArm({ at, plan }: { at: Vec3; plan: EventPlan }) {
  const [x, y, z] = at;
  const toSide = plan.width / 2 - Math.abs(x);
  const toBack = plan.length / 2 - z;
  const side = toSide < toBack;
  const reach = Math.max(0.02, side ? toSide : toBack);
  return (
    <mesh position={side ? [x + (Math.sign(x) * reach) / 2, y, z] : [x, y, z + reach / 2]}>
      <boxGeometry args={side ? [reach, 0.05, 0.05] : [0.05, 0.05, reach]} />
      <meshStandardMaterial color="#9aa3af" />
    </mesh>
  );
}

// A thin pipe or wire from what hangs to what it hangs from.
function Drop({ at, to }: { at: Vec3; to: number }) {
  const [x, y, z] = at;
  const length = to - y;
  if (length < 0.05) return null;
  return (
    <mesh position={[x, y + length / 2, z]}>
      <cylinderGeometry args={[0.014, 0.014, length, 6]} />
      <meshStandardMaterial color="#9aa3af" />
    </mesh>
  );
}

// ---------------------------------------------------------------- taking hold of things

type Moved = (name: string, x: number, z: number) => void;

// Taking hold of something and dragging it over the hall, with the mouse or a finger, from any view that looks down on
// it. The pointer moves it over a flat plane at its own height; the plan decides how far it may go. A plane seen edge-on
// (Front, Side, Seat) says nothing about where the pointer is, so there the picture is moved instead.
function useGrab() {
  const get = useThree((s) => s.get);
  const held = useRef<(() => void) | null>(null);
  useEffect(() => () => held.current?.(), []);
  const grab = useCallback(
    (e: ThreeEvent<PointerEvent>, at: Vec3, onMove: (x: number, z: number) => void, done?: () => void): boolean => {
      const { gl, camera } = get();
      const ray = new Raycaster();
      const ndc = new Vector2();
      const hit = new Vector3();
      const plane = new Plane(new Vector3(0, 1, 0), -at[1]);
      const aim = (ev: { clientX: number; clientY: number }) => {
        const r = gl.domElement.getBoundingClientRect();
        ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, 1 - ((ev.clientY - r.top) / r.height) * 2);
        ray.setFromCamera(ndc, camera);
        return Math.abs(ray.ray.direction.y) < 0.2 ? null : ray.ray.intersectPlane(plane, hit);
      };
      const start = aim(e.nativeEvent);
      if (!start) return false;
      e.stopPropagation();
      // it is held where it was taken, not by its middle
      const dx = at[0] - start.x;
      const dz = at[2] - start.z;
      const orbit = get().controls as OrbitControls | null;
      const move = (ev: PointerEvent) => {
        const p = aim(ev);
        if (p) onMove(p.x + dx, p.z + dz);
      };
      const end = () => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', end);
        window.removeEventListener('pointercancel', end);
        if (orbit) orbit.enabled = true;
        gl.domElement.style.cursor = '';
        held.current = null;
        done?.();
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', end);
      window.addEventListener('pointercancel', end);
      held.current = end;
      if (orbit) orbit.enabled = false;
      gl.domElement.style.cursor = 'grabbing';
      return true;
    },
    [get],
  );
  return { grab, held };
}

// An invisible grip over something that can be moved: it lights up under the pointer, and the thing goes where it is
// dragged. `at` is the middle of the thing, and the height of the plane it slides on.
function Handle({
  name,
  at,
  size,
  reach = 1,
  onMove,
}: {
  name: string;
  at: Vec3;
  size: Vec3;
  reach?: number; // how wide the grip may grow, in metres, when the thing is only a few pixels wide on the screen
  onMove: Moved;
}) {
  const { grab, held } = useGrab();
  const get = useThree((s) => s.get);
  const [lit, setLit] = useState(false);
  const body = useRef<Mesh>(null);
  // A light or a camera is a few pixels wide in a view of the whole hall: its grip grows, so that a finger or a mouse
  // can take it, but never wider than the gap to its neighbours.
  useFrame(({ camera, size: view }) => {
    const m = body.current;
    if (!m) return;
    const metresPerPixel =
      (2 * Math.tan(((camera as PerspectiveCamera).fov * Math.PI) / 360) * camera.position.distanceTo(m.position)) /
      view.height;
    const base = Math.max(size[0], size[2]);
    const wide = Math.min(Math.max(base, 18 * metresPerPixel), Math.max(base, reach));
    m.scale.set(wide / base, 1, wide / base);
  });
  return (
    <mesh
      ref={body}
      position={at}
      onPointerDown={(e) => {
        if (
          grab(
            e,
            at,
            (x, z) => onMove(name, x, z),
            () => setLit(false),
          )
        )
          setLit(true);
      }}
      onPointerOver={(e) => {
        e.stopPropagation();
        setLit(true);
        if (!held.current) get().gl.domElement.style.cursor = 'grab';
      }}
      onPointerOut={() => {
        if (held.current) return;
        setLit(false);
        get().gl.domElement.style.cursor = '';
      }}
    >
      <boxGeometry args={size} />
      <meshBasicMaterial color="#6aa5ff" transparent opacity={lit ? 0.3 : 0} depthWrite={false} />
    </mesh>
  );
}

// A grip over everything in the hall that may be moved, except the chairs and tables, which are taken by themselves.
function Grips({ a, onMove }: { a: Analysis; onMove: Moved }) {
  const { stage, lectern, panel, speakers, subs, monitors, cameras, fixtures, projectors } = a;
  const h = stage.height;
  const seats = panel?.seats ?? [];
  const across = seats.length ? Math.max(...seats.map((s) => s.x)) - Math.min(...seats.map((s) => s.x)) : 0;
  return (
    <>
      {lectern && <Handle name="lectern" at={[lectern.x, h + 0.9, lectern.z]} size={[1, 1.8, 1.4]} onMove={onMove} />}
      {panel && seats.length > 0 && (
        <Handle
          name="panel"
          at={[
            panel.table ? panel.table.x : (Math.max(...seats.map((s) => s.x)) + Math.min(...seats.map((s) => s.x))) / 2,
            h + 0.7,
            panel.table ? panel.table.z : seats[0].z,
          ]}
          size={[across + 1.1, 1.4, 1.7]}
          onMove={onMove}
        />
      )}
      {speakers.map((s) => {
        const [x, y, z] = s.pos;
        const size: Vec3 =
          s.kind === 'array'
            ? [1, s.top - s.bottom + 0.3, 0.9]
            : s.kind === 'delay'
              ? [0.7, 0.9, 0.7]
              : [0.8, 2.6, 0.8];
        return <Handle key={s.id} name={s.id} at={[x, s.kind === 'stand' ? 1.3 : y, z]} size={size} onMove={onMove} />;
      })}
      {subs.map((p, i) => (
        <Handle
          key={`sub${i}`}
          name={`sub${i}`}
          at={[p[0], p[1] + rules.sub.h / 2, p[2]]}
          size={[0.8, 0.7, 0.85]}
          onMove={onMove}
        />
      ))}
      {monitors.map((m, i) => (
        <Handle
          key={`mon${i}`}
          name={`mon${i}`}
          at={[m[0], m[1] + 0.15, m[2]]}
          size={[0.7, 0.4, 0.6]}
          onMove={onMove}
        />
      ))}
      {cameras.map((c) => (
        <Handle
          key={c.id}
          name={c.id}
          at={[c.pos[0], c.where === 'back' ? 1 : c.pos[1], c.pos[2]]}
          size={c.where === 'back' ? [0.7, 2, 0.7] : [0.5, 0.5, 0.6]}
          onMove={onMove}
        />
      ))}
      {fixtures.map((f) => (
        <Handle
          key={f.id}
          name={f.move}
          at={[f.pos[0], f.pos[1] + (f.role === 'uplight' ? 0 : 0.05), f.pos[2]]}
          size={f.role === 'uplight' ? [0.4, 0.4, 0.4] : [0.5, 0.5, 0.5]}
          reach={f.role === 'uplight' ? 0.45 : 0.9}
          onMove={onMove}
        />
      ))}
      {projectors.map((p) => (
        <Handle key={p.screen} name={`pj${p.screen}`} at={p.pos} size={[0.7, 0.5, 0.8]} onMove={onMove} />
      ))}
    </>
  );
}

// A projector with its cone of light to the screen: on a low cart, on the floor, on a stand behind the screen, hung
// from the ceiling or on a truss.
function ProjectorBody({
  projector,
  screen,
  plan,
  truss,
}: {
  projector: Analysis['projectors'][number];
  screen: ScreenSpec;
  plan: EventPlan;
  truss: TrussLine | undefined;
}) {
  const [x, y, z] = projector.pos;
  const { spot, base } = projector;
  const yaw = Math.atan2(screen.x - x, screen.z - z);
  const cone = useDisposal(
    useMemo(() => {
      const cos = Math.cos(screen.rot);
      const sin = Math.sin(screen.rot);
      const corners = [
        [-screen.width / 2, screen.height / 2],
        [screen.width / 2, screen.height / 2],
        [screen.width / 2, -screen.height / 2],
        [-screen.width / 2, -screen.height / 2],
      ].map(([dx, dy]) => [screen.x + dx * cos - x, screen.y + dy - y, screen.z - dx * sin - z]);
      const g = new BufferGeometry();
      g.setAttribute('position', new Float32BufferAttribute([0, 0, 0, ...corners.flat()], 3));
      g.setIndex([0, 1, 2, 0, 2, 3, 0, 3, 4, 0, 4, 1]);
      return g;
    }, [screen, x, y, z]),
  );
  const pole = y - base - 0.12;
  const cart = rules.cart.lens - 0.1; // the top of the cart
  return (
    <group position={[x, y, z]}>
      <group rotation={[0, yaw, 0]}>
        <mesh>
          <boxGeometry args={[0.48, 0.18, 0.46]} />
          <meshStandardMaterial color="#e4e7ea" />
        </mesh>
        <mesh position={[0.12, 0, 0.25]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.055, 0.06, 0.05, 20]} />
          <meshStandardMaterial color="#0c0f14" />
        </mesh>
      </group>
      {spot === 'cart' && (
        <mesh position={[0, cart / 2 - y + 0.03, 0]}>
          <boxGeometry args={[rules.cart.width, cart - 0.06, rules.cart.depth]} />
          <meshStandardMaterial color="#232932" />
        </mesh>
      )}
      {spot === 'rear' && pole > 0.1 && (
        <>
          <mesh position={[0, -pole / 2 - 0.1, 0]}>
            <cylinderGeometry args={[0.035, 0.035, pole, 10]} />
            <meshStandardMaterial color="#8b929c" />
          </mesh>
          <mesh position={[0, base - y + 0.02, 0]}>
            <boxGeometry args={[0.6, 0.04, 0.6]} />
            <meshStandardMaterial color="#8b929c" />
          </mesh>
        </>
      )}
      {spot === 'ceiling' && <Drop at={[0, 0.09, 0]} to={plan.height - y} />}
      {(spot === 'truss' || spot === 'back') && truss && <Drop at={[0, 0.09, 0]} to={truss.h - y} />}
      <mesh geometry={cone} raycast={() => null}>
        <meshBasicMaterial color="#fff6d6" transparent opacity={0.06} side={DoubleSide} depthWrite={false} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- sound

// A pole on three legs.
function Tripod({ height, spread = 0.45, color = '#9aa3af' }: { height: number; spread?: number; color?: string }) {
  const hub = Math.min(0.9, height * 0.5);
  const leg = Math.hypot(spread, hub * 0.8);
  return (
    <>
      <mesh position={[0, height / 2 + hub * 0.25, 0]}>
        <cylinderGeometry args={[0.025, 0.025, Math.max(0.05, height - hub * 0.5), 8]} />
        <meshStandardMaterial color={color} />
      </mesh>
      {[0, 1, 2].map((i) => {
        const angle = (i * Math.PI * 2) / 3;
        const foot: Vec3 = [Math.sin(angle) * spread, 0, Math.cos(angle) * spread];
        const top: Vec3 = [0, hub * 0.8, 0];
        return (
          <group key={i} position={[foot[0] / 2, hub * 0.4, foot[2] / 2]} quaternion={facing(foot, top)}>
            <mesh rotation={[Math.PI / 2, 0, 0]}>
              <cylinderGeometry args={[0.018, 0.018, leg, 6]} />
              <meshStandardMaterial color={color} />
            </mesh>
          </group>
        );
      })}
    </>
  );
}

function Loudspeaker({ x, y, z, aim, stand }: { x: number; y: number; z: number; aim: Vec3; stand: boolean }) {
  const quaternion = useMemo(() => facing([x, y, z], aim), [x, y, z, aim]);
  return (
    <group position={[x, 0, z]}>
      {stand && <Tripod height={y - 0.3} />}
      <group position={[0, y, 0]} quaternion={quaternion}>
        <mesh>
          <boxGeometry args={[0.42, 0.66, 0.36]} />
          <meshStandardMaterial color="#1a1e25" />
        </mesh>
        <mesh position={[0, 0, 0.182]}>
          <planeGeometry args={[0.38, 0.62]} />
          <meshStandardMaterial color="#2f9e68" />
        </mesh>
      </group>
    </group>
  );
}

function LineArray({
  speaker,
  ceiling,
}: {
  speaker: Extract<Analysis['speakers'][number], { kind: 'array' }>;
  ceiling: number;
}) {
  const [x, , z] = speaker.pos;
  const { box: h, width, depth } = rules.array;
  const hung = speaker.flown;
  const top = speaker.top;
  // each box looks a little further down than the one above it and tucks back toward the stage: a J, not a banana
  const boxes = useMemo(() => arrayBoxes(speaker.boxes, top), [speaker.boxes, top]);
  return (
    <group position={[x, 0, z]}>
      {boxes.map((b, i) => (
        <group key={i} position={[0, b.y, b.z]} rotation={[b.tilt, 0, 0]}>
          <mesh>
            <boxGeometry args={[width, h - 0.03, depth]} />
            <meshStandardMaterial color="#1a1e25" />
          </mesh>
          <mesh position={[0, 0, depth / 2 + 0.002]}>
            <planeGeometry args={[width - 0.06, h - 0.1]} />
            <meshStandardMaterial color="#2f9e68" />
          </mesh>
        </group>
      ))}
      <mesh position={[0, top + 0.05, 0]}>
        <boxGeometry args={[width * 0.8, 0.08, depth * 0.8]} />
        <meshStandardMaterial color="#9aa3af" />
      </mesh>
      {hung ? (
        <mesh position={[0, (top + ceiling) / 2, 0]}>
          <cylinderGeometry args={[0.012, 0.012, Math.max(0.02, ceiling - top), 6]} />
          <meshStandardMaterial color="#9aa3af" />
        </mesh>
      ) : (
        <group position={[0, 0, -depth / 2 - 0.2]}>
          <mesh position={[0, (top + 0.2) / 2, 0]}>
            <boxGeometry args={[0.14, top + 0.2, 0.14]} />
            <meshStandardMaterial color="#9aa3af" />
          </mesh>
          <mesh position={[0, top + 0.1, 0.25]}>
            <boxGeometry args={[0.12, 0.08, 0.5]} />
            <meshStandardMaterial color="#9aa3af" />
          </mesh>
          <mesh position={[0, 0.03, 0.1]}>
            <boxGeometry args={[1.2, 0.06, 1.2]} />
            <meshStandardMaterial color="#6f7885" />
          </mesh>
        </group>
      )}
    </group>
  );
}

function Sound({ plan, a }: { plan: EventPlan; a: Analysis }) {
  const { stage, speakers, subs, monitors } = a;
  const depth = plan.length / 2 - stage.frontZ;
  return (
    <>
      {speakers.map((s, i) => {
        if (s.kind === 'array') return <LineArray key={i} speaker={s} ceiling={plan.height} />;
        const aim: Vec3 = [s.pos[0] * 0.4, 1.3, s.pos[2] + depth * 0.6];
        return (
          <group key={i}>
            <Loudspeaker x={s.pos[0]} y={s.pos[1]} z={s.pos[2]} aim={aim} stand={s.kind !== 'delay'} />
            {s.kind === 'delay' && <WallArm at={s.pos} plan={plan} />}
          </group>
        );
      })}
      {subs.map((p, i) => (
        <group key={i} position={[p[0], p[1] + rules.sub.h / 2, p[2]]}>
          <mesh>
            <boxGeometry args={[rules.sub.w, rules.sub.h - 0.02, rules.sub.d]} />
            <meshStandardMaterial color="#171a20" />
          </mesh>
          <mesh position={[0, 0, rules.sub.d / 2 + 0.002]}>
            <planeGeometry args={[rules.sub.w - 0.1, rules.sub.h - 0.12]} />
            <meshStandardMaterial color="#27795a" />
          </mesh>
        </group>
      ))}
      {monitors.map((m, i) => (
        <group key={i} position={m}>
          <Wedge />
        </group>
      ))}
    </>
  );
}

// Where the sound goes, as soft cones from each loudspeaker.
function Coverage({ a }: { a: Analysis }) {
  const depth = Math.max(6, a.seating.deep);
  return (
    <>
      {a.speakers.map((s, i) => {
        const [x, y, z] = s.pos;
        const reach = s.kind === 'delay' ? depth * 0.35 : s.kind === 'array' ? depth * 0.8 : Math.min(depth, 16) * 0.75;
        return (
          <ConeVolume
            key={i}
            apex={s.pos}
            base={[x * (s.kind === 'delay' ? 0.45 : 0.3), Math.min(1.2, y - 0.5), z + reach]}
            halfAngle={s.kind === 'array' ? 26 : 30}
            color="#3ddc84"
            opacity={0.07}
          />
        );
      })}
    </>
  );
}

// ---------------------------------------------------------------- cameras and the desk

function CameraBody({ pos, target, stand }: { pos: Vec3; target: Vec3; stand: boolean }) {
  const yaw = Math.atan2(target[0] - pos[0], target[2] - pos[2]);
  return (
    <group position={[pos[0], 0, pos[2]]}>
      {stand && <Tripod height={pos[1] - 0.1} spread={0.4} />}
      <group position={[0, pos[1], 0]} rotation={[0, yaw, 0]}>
        <mesh>
          <boxGeometry args={[0.18, 0.2, 0.34]} />
          <meshStandardMaterial color="#2c333f" />
        </mesh>
        <mesh position={[0, 0, 0.24]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.065, 0.075, 0.16, 20]} />
          <meshStandardMaterial color="#4f8cff" />
        </mesh>
      </group>
    </group>
  );
}

// The technical desk with the operators' places; it can be dragged around the hall.
function Desk({
  a,
  bounds,
  onMove,
}: {
  a: Analysis;
  bounds: { x: readonly [number, number]; z: readonly [number, number] };
  onMove: (x: number, z: number) => void;
}) {
  const chair = useDisposal(useMemo(() => chairShape(), []));
  const desk = a.desk;
  const operators = desk?.operators ?? 0;
  const width = desk?.width ?? 0;
  const places = useMemo(
    () =>
      Array.from({ length: operators }, (_, i) => ({
        x: ((i + 0.5) / operators - 0.5) * width * 0.9,
        z: 0.72,
        rot: Math.PI,
      })),
    [operators, width],
  );
  if (!desk) return null;
  return (
    <Draggable x={desk.x} z={desk.z} bounds={bounds} onMove={onMove} hitRadius={desk.width / 2} hitHeight={1.4}>
      {(lit) => (
        <>
          <mesh position={[0, 0.37, 0]}>
            <boxGeometry args={[desk.width, 0.74, desk.depth]} />
            <meshStandardMaterial color="#1c1f26" />
          </mesh>
          <mesh position={[0, 0.755, 0]}>
            <boxGeometry args={[desk.width + 0.04, 0.03, desk.depth + 0.04]} />
            <meshStandardMaterial color={lit ? '#6aa5ff' : '#4a5466'} />
          </mesh>
          {places.map((p, i) => (
            <group key={i} position={[p.x, 0.78, -0.08]}>
              <mesh position={[0, 0.14, -0.1]} rotation={[-0.12, 0, 0]}>
                <boxGeometry args={[0.46, 0.28, 0.02]} />
                <meshStandardMaterial color="#12151b" />
              </mesh>
              <mesh position={[0, 0.14, -0.087]} rotation={[-0.12, 0, 0]}>
                <planeGeometry args={[0.42, 0.24]} />
                <meshBasicMaterial color={['#2f9e68', '#4f8cff', '#ffb703'][i % 3]} />
              </mesh>
              <mesh position={[0, 0.015, 0.14]}>
                <boxGeometry args={[0.46, 0.03, 0.26]} />
                <meshStandardMaterial color="#2c333f" />
              </mesh>
            </group>
          ))}
          <Instances geometry={chair} color="#8a93a3" places={places} />
        </>
      )}
    </Draggable>
  );
}

// ---------------------------------------------------------------- truss, stands and lights

// A box truss from one point to another: four tubes with the lacing between them.
function Truss({ from, to }: { from: Vec3; to: Vec3 }) {
  const half = rules.truss / 2;
  const length = Math.hypot(to[0] - from[0], to[1] - from[1], to[2] - from[2]);
  const lacing = useDisposal(
    useMemo(() => {
      // built along +Z from the origin, then turned to point from `from` to `to`
      const points: number[] = [];
      const bays = Math.max(1, Math.round(length / 0.45));
      const corners: [number, number][] = [
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ];
      for (let side = 0; side < 4; side++) {
        const [ax, ay] = corners[side];
        const [bx, by] = corners[(side + 1) % 4];
        for (let i = 0; i < bays; i++) {
          const z0 = (i * length) / bays;
          const z1 = ((i + 1) * length) / bays;
          const [p, q] =
            i % 2
              ? [
                  [bx, by],
                  [ax, ay],
                ]
              : [
                  [ax, ay],
                  [bx, by],
                ];
          points.push(p[0], p[1], z0, q[0], q[1], z1);
        }
      }
      return new BufferGeometry().setAttribute('position', new Float32BufferAttribute(points, 3));
    }, [length, half]),
  );
  const quaternion = useMemo(() => facing(from, to), [from, to]);
  return (
    <group position={from} quaternion={quaternion}>
      {[
        [-half, -half],
        [half, -half],
        [half, half],
        [-half, half],
      ].map(([x, y], i) => (
        <mesh key={i} position={[x, y, length / 2]} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[0.024, 0.024, length, 8]} />
          <meshStandardMaterial color="#c3cbd6" metalness={0.4} roughness={0.45} />
        </mesh>
      ))}
      <lineSegments geometry={lacing}>
        <lineBasicMaterial color="#9aa5b4" />
      </lineSegments>
    </group>
  );
}

function TrussRun({ truss, ceiling }: { truss: TrussLine; ceiling: number }) {
  const { x0, x1, z, h, towers, flown } = truss;
  const ends = useMemo(() => ({ from: [x0, h, z] as Vec3, to: [x1, h, z] as Vec3 }), [x0, x1, h, z]);
  const legs = useMemo(
    () => towers.map((x) => ({ x, from: [x, 0.03, z] as Vec3, to: [x, h + rules.truss / 2, z] as Vec3 })),
    [towers, h, z],
  );
  return (
    <>
      <Truss from={ends.from} to={ends.to} />
      {legs.map((leg) => (
        <group key={leg.x}>
          <Truss from={leg.from} to={leg.to} />
          <mesh position={[leg.x, 0.02, z]}>
            <boxGeometry args={[0.8, 0.04, 0.8]} />
            <meshStandardMaterial color="#8b929c" />
          </mesh>
        </group>
      ))}
      {flown &&
        [x0 + 0.2, x1 - 0.2].map((x) => (
          <mesh key={x} position={[x, (h + ceiling) / 2, z]}>
            <cylinderGeometry args={[0.012, 0.012, Math.max(0.02, ceiling - h), 6]} />
            <meshStandardMaterial color="#9aa3af" />
          </mesh>
        ))}
    </>
  );
}

const LIGHT: Record<Fixture['role'], string> = {
  front: '#ffe3a3',
  far: '#fff1cf',
  back: '#8fb8ff',
  mover: '#c98cff',
  uplight: '#ffa24d',
};

function Lamp({ fixture }: { fixture: Fixture }) {
  const { pos, target, role } = fixture;
  const quaternion = useMemo(() => facing(pos, target), [pos, target]);
  const color = LIGHT[role];
  if (role === 'uplight')
    return (
      <group position={pos}>
        <mesh position={[0, -0.05, 0]}>
          <cylinderGeometry args={[0.1, 0.11, 0.18, 16]} />
          <meshStandardMaterial color="#232932" />
        </mesh>
        <mesh position={[0, 0.045, 0]}>
          <cylinderGeometry args={[0.085, 0.085, 0.01, 16]} />
          <meshBasicMaterial color={color} />
        </mesh>
      </group>
    );
  const mover = role === 'mover';
  return (
    <group position={pos}>
      {mover && (
        <mesh position={[0, 0.16, 0]}>
          <boxGeometry args={[0.26, 0.1, 0.22]} />
          <meshStandardMaterial color="#3b4352" />
        </mesh>
      )}
      <group quaternion={quaternion}>
        <mesh rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[mover ? 0.12 : 0.11, mover ? 0.14 : 0.13, 0.26, 18]} />
          <meshStandardMaterial color={mover ? '#2b3140' : '#232932'} />
        </mesh>
        <mesh position={[0, 0, 0.135]}>
          <circleGeometry args={[mover ? 0.1 : 0.095, 18]} />
          <meshBasicMaterial color={color} side={DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}

function Beam({ fixture }: { fixture: Fixture }) {
  const { pos, target, role } = fixture;
  const base = useMemo(() => {
    const d: Vec3 = [target[0] - pos[0], target[1] - pos[1], target[2] - pos[2]];
    const k = role === 'uplight' ? 1 : role === 'mover' ? 1.6 : 1.2;
    return [pos[0] + d[0] * k, pos[1] + d[1] * k, pos[2] + d[2] * k] as Vec3;
  }, [pos, target, role]);
  return (
    <ConeVolume
      apex={pos}
      base={base}
      halfAngle={role === 'mover' ? 4.5 : role === 'uplight' ? 9 : 8}
      color={LIGHT[role]}
      opacity={role === 'uplight' ? 0.1 : 0.065}
    />
  );
}

// The glow an uplight throws on the drape or the wall behind it.
function Washes({ plan, fixtures }: { plan: EventPlan; fixtures: Fixture[] }) {
  const art = useDisposal(
    useMemo(() => {
      const canvas = document.createElement('canvas');
      canvas.width = 64;
      canvas.height = 256;
      const g = canvas.getContext('2d');
      if (g) {
        g.translate(32, 256);
        g.scale(1, 8);
        const glow = g.createRadialGradient(0, 0, 0, 0, 0, 32);
        glow.addColorStop(0, 'rgba(255, 162, 77, 0.85)');
        glow.addColorStop(0.55, 'rgba(255, 162, 77, 0.3)');
        glow.addColorStop(1, 'rgba(255, 162, 77, 0)');
        g.fillStyle = glow;
        g.fillRect(-32, -32, 64, 32);
      }
      const t = new CanvasTexture(canvas);
      t.colorSpace = SRGBColorSpace;
      return t;
    }, []),
  );
  const height = Math.min(plan.height - 0.1, 3.4);
  return (
    <>
      {fixtures
        .filter((f) => f.role === 'uplight')
        .map((f, i) => {
          const [x, , z] = f.pos;
          const [tx, , tz] = f.target;
          const side = Math.abs(tx - x) > Math.abs(tz - z);
          return (
            <mesh
              key={i}
              position={side ? [tx - Math.sign(x) * 0.015, height / 2, z] : [x, height / 2, tz + 0.015]}
              rotation={[0, side ? -Math.sign(x) * (Math.PI / 2) : 0, 0]}
              raycast={() => null}
            >
              <planeGeometry args={[1.1, height]} />
              <meshBasicMaterial
                map={art}
                transparent
                depthWrite={false}
                blending={AdditiveBlending}
                toneMapped={false}
              />
            </mesh>
          );
        })}
    </>
  );
}

function Lights({ plan, a }: { plan: EventPlan; a: Analysis }) {
  return (
    <>
      {a.trusses.map((t) => (
        <TrussRun key={t.id} truss={t} ceiling={plan.height} />
      ))}
      {a.fixtures.map((f, i) =>
        f.on === 'ceiling' ? (
          <Drop key={i} at={f.pos} to={plan.height} />
        ) : f.on === 'wall' ? (
          <WallArm key={i} at={f.pos} plan={plan} />
        ) : null,
      )}
      <Washes plan={plan} fixtures={a.fixtures} />
      {a.fixtures.map((f, i) => (
        <Lamp key={i} fixture={f} />
      ))}
      {plan.beams && a.fixtures.map((f, i) => <Beam key={i} fixture={f} />)}
    </>
  );
}

// ----------------------------------------------------------------

export default function EventScene({
  plan,
  analysis,
  view,
  onReady,
  onMove,
}: {
  plan: EventPlan;
  analysis: Analysis;
  view: EventViewState;
  onReady: (capture: EventCapture) => void;
  onMove: Moved; // something was dragged: its name and where the pointer took it
}) {
  const { stage, screens, projectors, lectern, cameras } = analysis;
  const clip = useMemo(
    () => [
      new Plane(new Vector3(1, 0, 0), plan.width / 2),
      new Plane(new Vector3(-1, 0, 0), plan.width / 2),
      new Plane(new Vector3(0, 0, 1), plan.length / 2),
      new Plane(new Vector3(0, 0, -1), plan.length / 2),
      new Plane(new Vector3(0, 1, 0), 0),
      new Plane(new Vector3(0, -1, 0), plan.height),
    ],
    [plan.width, plan.length, plan.height],
  );
  const bounds = useMemo(
    () => ({
      x: [-plan.width / 2, plan.width / 2] as const,
      z: [stage.frontZ + 2.4, plan.length / 2 - 1.45] as const,
    }),
    [plan.width, plan.length, stage.frontZ],
  );
  const initial = viewPose(plan, analysis, 'iso', 1.1);
  return (
    <Canvas
      frameloop="demand"
      dpr={[1, 2]}
      camera={{ fov: initial.fov, near: 0.3, far: 4000, position: initial.position }}
      gl={{ antialias: true, preserveDrawingBuffer: true, localClippingEnabled: true }}
      style={{ position: 'absolute', inset: 0 }}
      aria-label="3D view of the event"
    >
      <color attach="background" args={[BACKGROUND]} />
      <ambientLight intensity={1.25} />
      <directionalLight position={[6, 14, 9]} intensity={1.25} />
      <ClipContext.Provider value={clip}>
        <Hall plan={plan} />
        <Stage a={analysis} />
        {plan.drape && <Drape plan={plan} a={analysis} />}
        {lectern && (
          <group position={[lectern.x, stage.height, lectern.z]}>
            <Lectern mic={plan.sound !== 'none'} />
          </group>
        )}
        <Panel a={analysis} />
        {screens.map((s) => (
          <ScreenBody
            key={s.id}
            screen={s}
            floor={s.id === 'centre' ? stage.height : 0}
            camera={s.id !== 'centre' && cameras.length > 0 && screens.some((x) => x.id === 'centre')}
          />
        ))}
        {projectors.map((p) => {
          const screen = screens.find((s) => s.id === p.screen);
          if (!screen) return null;
          const truss = analysis.trusses.find((t) => t.id === (p.spot === 'back' ? 'far' : 'front'));
          return <ProjectorBody key={p.screen} projector={p} screen={screen} plan={plan} truss={truss} />;
        })}
        <Sound plan={plan} a={analysis} />
        {plan.coverage && <Coverage a={analysis} />}
        {cameras.map((c, i) => (
          <group key={i}>
            <CameraBody pos={c.pos} target={c.target} stand={c.where === 'back'} />
            {c.where !== 'back' && <WallArm at={c.pos} plan={plan} />}
          </group>
        ))}
        <Lights plan={plan} a={analysis} />
        <Audience plan={plan} a={analysis} onMove={onMove} />
        <Desk a={analysis} bounds={bounds} onMove={(x, z) => onMove('desk', x, z)} />
        {/* seen from the side or from a seat, the pointer says nothing about where on the floor it is: there the picture is moved instead */}
        {(view.name === 'iso' || view.name === 'top') && <Grips a={analysis} onMove={onMove} />}
      </ClipContext.Provider>
      <Controls plan={plan} a={analysis} view={view} />
      <CaptureBridge plan={plan} a={analysis} onReady={onReady} />
    </Canvas>
  );
}
