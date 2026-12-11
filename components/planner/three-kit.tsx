'use client';
// The pieces of 3D that both planners use: walls drawn as outlines, shapes that stop at the walls, cones of sound and
// light, labels, and things that can be dragged across the floor.
import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useThree, type ThreeEvent } from '@react-three/fiber';
import {
  CanvasTexture,
  DoubleSide,
  EdgesGeometry,
  Matrix4,
  Plane,
  PlaneGeometry,
  Quaternion,
  Raycaster,
  SRGBColorSpace,
  Vector2,
  Vector3,
} from 'three';
import type { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import type { Vec3 } from '@/lib/planner/model';

// Sound, voices and what the cameras see stop at the walls: their materials are clipped to the room box.
export const ClipContext = createContext<Plane[]>([]);
export function Clipped({ color, opacity }: { color: string; opacity: number }) {
  const clip = useContext(ClipContext);
  return (
    <meshBasicMaterial
      color={color}
      transparent
      opacity={opacity}
      side={DoubleSide}
      depthWrite={false}
      clippingPlanes={clip}
    />
  );
}

// A quaternion that turns an object's +Z axis from `from` towards `to`.
export function facing(from: Vec3, to: Vec3) {
  const m = new Matrix4().lookAt(new Vector3(...to), new Vector3(...from), new Vector3(0, 1, 0));
  return new Quaternion().setFromRotationMatrix(m);
}

// A plane drawn as an outline with a very faint fill, so the room stays readable from every side.
export function Outline({ size, position, rotation }: { size: [number, number]; position: Vec3; rotation: Vec3 }) {
  const edges = useMemo(() => new EdgesGeometry(new PlaneGeometry(size[0], size[1])), [size]);
  useEffect(() => () => edges.dispose(), [edges]);
  return (
    <group position={position} rotation={rotation}>
      <mesh>
        <planeGeometry args={size} />
        <meshBasicMaterial color="#e9eef3" transparent opacity={0.04} side={DoubleSide} depthWrite={false} />
      </mesh>
      <lineSegments geometry={edges}>
        <lineBasicMaterial color="#aeb8c6" transparent opacity={0.75} />
      </lineSegments>
    </group>
  );
}

// Something that can be dragged across the floor: the presenter, the cabinet with the microphones, the rack. While it
// is held, the camera controls step aside. `bounds` is how far it may go; the owner snaps it to a wall if it wants to.
export function Draggable({
  x,
  z,
  bounds,
  onMove,
  hitRadius = 0.36,
  hitHeight = 1.9,
  children,
}: {
  x: number;
  z: number;
  bounds: { x: readonly [number, number]; z: readonly [number, number] };
  onMove: (x: number, z: number) => void;
  hitRadius?: number;
  hitHeight?: number;
  children: (lit: boolean) => ReactNode;
}) {
  const { camera, gl, get } = useThree();
  const [hover, setHover] = useState(false);
  const [held, setHeld] = useState(false);
  const stopDrag = useRef<(() => void) | null>(null);
  const plane = useMemo(() => new Plane(new Vector3(0, 1, 0), 0), []);

  useEffect(
    () => () => {
      stopDrag.current?.();
    },
    [],
  );

  const grab = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    const ray = new Raycaster();
    const ndc = new Vector2();
    const hit = new Vector3();
    const floor = (ev: { clientX: number; clientY: number }) => {
      const r = gl.domElement.getBoundingClientRect();
      ndc.set(((ev.clientX - r.left) / r.width) * 2 - 1, -((ev.clientY - r.top) / r.height) * 2 + 1);
      ray.setFromCamera(ndc, camera);
      return ray.ray.intersectPlane(plane, hit);
    };
    const orbit = get().controls as OrbitControls | null;
    const start = floor(e.nativeEvent);
    if (!start) return;
    const dx = x - start.x;
    const dz = z - start.z;
    const move = (ev: PointerEvent) => {
      const p = floor(ev);
      if (p)
        onMove(
          Math.min(bounds.x[1], Math.max(bounds.x[0], p.x + dx)),
          Math.min(bounds.z[1], Math.max(bounds.z[0], p.z + dz)),
        );
    };
    const end = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', end);
      window.removeEventListener('pointercancel', end);
      if (orbit) orbit.enabled = true;
      get().gl.domElement.style.cursor = '';
      stopDrag.current = null;
      setHeld(false);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', end);
    window.addEventListener('pointercancel', end);
    stopDrag.current = end;
    if (orbit) orbit.enabled = false;
    get().gl.domElement.style.cursor = 'grabbing';
    setHeld(true);
  };

  return (
    <group
      position={[x, 0, z]}
      onPointerDown={grab}
      onPointerOver={(e) => {
        e.stopPropagation();
        setHover(true);
        if (!stopDrag.current) get().gl.domElement.style.cursor = 'grab';
      }}
      onPointerOut={() => {
        setHover(false);
        if (!stopDrag.current) get().gl.domElement.style.cursor = '';
      }}
    >
      <mesh position={[0, hitHeight / 2, 0]}>
        <cylinderGeometry args={[hitRadius, hitRadius, hitHeight, 14]} />
        <meshBasicMaterial transparent opacity={0} depthWrite={false} />
      </mesh>
      {children(hover || held)}
    </group>
  );
}

// A translucent cone with its apex at `apex`, opening towards `base`.
export function ConeVolume({
  apex,
  base,
  halfAngle,
  color,
  opacity,
}: {
  apex: Vec3;
  base: Vec3;
  halfAngle: number;
  color: string;
  opacity: number;
}) {
  const { position, quaternion, radius, length } = useMemo(() => {
    const a = new Vector3(...apex);
    const b = new Vector3(...base);
    const dir = b.clone().sub(a);
    const length = dir.length();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, -1, 0), dir.clone().normalize());
    return {
      position: a.clone().add(b).multiplyScalar(0.5).toArray() as Vec3,
      quaternion: q,
      radius: length * Math.tan((halfAngle * Math.PI) / 180),
      length,
    };
  }, [apex, base, halfAngle]);
  return (
    <mesh position={position} quaternion={quaternion}>
      <coneGeometry args={[radius, length, 40, 1, true]} />
      <Clipped color={color} opacity={opacity} />
    </mesh>
  );
}

export function Disc({
  position,
  radius,
  color,
  opacity,
}: {
  position: Vec3;
  radius: number;
  color: string;
  opacity: number;
}) {
  return (
    <mesh position={position} rotation={[-Math.PI / 2, 0, 0]}>
      <circleGeometry args={[radius, 48]} />
      <Clipped color={color} opacity={opacity} />
    </mesh>
  );
}

// A label that always faces the viewer, for things that are not in the room (the rack outside it).
export function Label({ text, position }: { text: string; position: Vec3 }) {
  const texture = useMemo(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 512;
    canvas.height = 72;
    const g = canvas.getContext('2d');
    if (g) {
      g.fillStyle = 'rgba(20,24,30,0.85)';
      g.beginPath();
      g.roundRect(2, 2, 508, 68, 14);
      g.fill();
      g.fillStyle = '#e8eef5';
      g.font = 'bold 32px Arial, sans-serif';
      g.textAlign = 'center';
      g.fillText(text, 256, 47);
    }
    const t = new CanvasTexture(canvas);
    t.colorSpace = SRGBColorSpace;
    return t;
  }, [text]);
  useEffect(() => () => texture.dispose(), [texture]);
  return (
    <sprite position={position} scale={[1.7, 0.24, 1]}>
      <spriteMaterial map={texture} transparent depthTest={false} />
    </sprite>
  );
}
