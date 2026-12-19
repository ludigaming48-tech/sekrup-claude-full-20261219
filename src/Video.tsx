/**
 * SEKRUP RAKSASA YANG MENGANGKAT AIR KE ATAS  —  Shorts 1080x1920 / 30fps / 60 detik / 15 take
 * Remotion 4 + @react-three/fiber 8 + three 0.160. SATU FILE, tanpa aset eksternal, tanpa fetch,
 * deterministik (RNG bersemai), semua material meshBasicMaterial (tanpa lampu/bayangan/postproc).
 *
 * Render:  npx remotion render src/Video.tsx Short out/short.mp4 --gl=angle
 * Studio:  npx remotion studio src/Video.tsx
 */
import React, { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { AbsoluteFill, Composition, registerRoot, useCurrentFrame } from 'remotion';
import { ThreeCanvas } from '@remotion/three';
import { useThree } from '@react-three/fiber';

/* ============================================================================================
   KONSTANTA & UTIL
   ========================================================================================== */
const W = 1080;
const H = 1920;
const FPS = 30;
const TAKE_FRAMES = 120; // 4 detik
const N_TAKES = 15;
const TOTAL = TAKE_FRAMES * N_TAKES; // 1800 frame = 60 detik

type V3 = [number, number, number];
const INK = '#0e0e12';
const WATER = '#4fb4ee';

const clamp = (x: number, a = 0, b = 1) => Math.min(b, Math.max(a, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const lerp3 = (a: V3, b: V3, t: number): V3 => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const smooth = (a: number, b: number, x: number) => {
  const t = clamp((x - a) / (b - a));
  return t * t * (3 - 2 * t);
};
const easeIO = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const fract = (x: number) => x - Math.floor(x);
const wrapPi = (a: number) => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
const mix = (a: string, b: string, k: number) => '#' + new THREE.Color(a).lerp(new THREE.Color(b), k).getHexString();

function mulberry(seed: number) {
  let s = seed | 0;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================================================================================
   PRIMITIF DATAR BERGARIS HITAM
   ========================================================================================== */
const Inked: React.FC<{
  color: string;
  ink?: number;
  pos?: V3;
  rot?: V3;
  scale?: V3;
  op?: number;
  children: React.ReactNode;
}> = ({ color, ink = 0.06, pos = [0, 0, 0], rot = [0, 0, 0], scale = [1, 1, 1], op = 1, children }) => (
  <group position={pos} rotation={rot} scale={scale}>
    <mesh>
      <meshBasicMaterial color={color} transparent={op < 1} opacity={op} depthWrite={op >= 1} />
      {children}
    </mesh>
    {ink > 0 && (
      <mesh scale={1 + ink}>
        <meshBasicMaterial color={INK} side={THREE.BackSide} transparent={op < 1} opacity={op} />
        {children}
      </mesh>
    )}
  </group>
);

/** Batang silinder antara dua titik (garis lidi). ink>0 = batang berwarna dengan kontur hitam. */
const Seg: React.FC<{ a: V3; b: V3; r?: number; color?: string; ink?: number }> = ({
  a,
  b,
  r = 0.075,
  color = INK,
  ink = 0,
}) => {
  const va = new THREE.Vector3(a[0], a[1], a[2]);
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const d = vb.clone().sub(va);
  const len = Math.max(d.length(), 1e-4);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().divideScalar(len));
  const mid = va.clone().add(vb).multiplyScalar(0.5);
  return (
    <group position={mid} quaternion={q}>
      <mesh scale={[1, len, 1]}>
        <cylinderGeometry args={[r, r, 1, 8]} />
        <meshBasicMaterial color={color} />
      </mesh>
      {ink > 0 && (
        <mesh scale={[1 + ink, len + r * ink * 2, 1 + ink]}>
          <cylinderGeometry args={[r, r, 1, 8]} />
          <meshBasicMaterial color={INK} side={THREE.BackSide} />
        </mesh>
      )}
    </group>
  );
};

const Ball: React.FC<{ p: V3; r: number; color?: string }> = ({ p, r, color = INK }) => (
  <mesh position={p}>
    <sphereGeometry args={[r, 12, 10]} />
    <meshBasicMaterial color={color} />
  </mesh>
);

const Box: React.FC<{ pos: V3; size: V3; color: string; ink?: number; rot?: V3 }> = ({ pos, size, color, ink = 0, rot = [0, 0, 0] }) => (
  <Inked color={color} ink={ink} pos={pos} rot={rot}>
    <boxGeometry args={size} />
  </Inked>
);

const Arrow3: React.FC<{ a: V3; b: V3; color?: string; r?: number; pulse?: number }> = ({
  a,
  b,
  color = '#ffc21a',
  r = 0.08,
  pulse = 1,
}) => {
  const vb = new THREE.Vector3(b[0], b[1], b[2]);
  const d = vb.clone().sub(new THREE.Vector3(a[0], a[1], a[2]));
  const L = Math.max(d.length(), 1e-3);
  const dir = d.clone().divideScalar(L);
  const hl = Math.min(0.5, L * 0.4);
  const base = vb.clone().sub(dir.clone().multiplyScalar(hl));
  const mid = vb.clone().sub(dir.clone().multiplyScalar(hl / 2));
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), dir);
  return (
    <group>
      <Seg a={a} b={[base.x, base.y, base.z]} r={r * pulse} color={color} ink={0.5} />
      <group position={mid} quaternion={q}>
        <Inked color={color} ink={0.14}>
          <coneGeometry args={[r * 2.6 * pulse, hl, 10]} />
        </Inked>
      </group>
    </group>
  );
};

const Stream: React.FC<{ from: V3; to: V3; t: number; amt: number; n?: number; r?: number }> = ({ from, to, t, amt, n = 20, r = 0.09 }) => {
  if (amt < 0.02) return null;
  return (
    <group>
      {Array.from({ length: n }, (_, j) => {
        const p = fract(t * 1.7 + j / n);
        const x = lerp(from[0], to[0], p);
        const z = lerp(from[2], to[2], p);
        const y = lerp(from[1], to[1], p * p);
        const sz = r * amt * (0.8 + 0.4 * Math.sin(j * 3.1));
        return (
          <mesh key={j} position={[x, y, z]} scale={[1, 1.5, 1]}>
            <sphereGeometry args={[sz, 8, 8]} />
            <meshBasicMaterial color={WATER} />
          </mesh>
        );
      })}
    </group>
  );
};

const Ripple: React.FC<{ pos: V3; t: number; amt: number; r?: number }> = ({ pos, t, amt, r = 0.7 }) => (
  <group position={pos} rotation={[-Math.PI / 2, 0, 0]}>
    {[0, 0.5].map((o) => {
      const k = fract(t * 1.2 + o);
      return (
        <mesh key={o} scale={[0.25 + k * r, 0.25 + k * r, 1]}>
          <ringGeometry args={[0.85, 1, 24]} />
          <meshBasicMaterial color="#ffffff" transparent opacity={(1 - k) * 0.85 * amt} depthWrite={false} side={THREE.DoubleSide} />
        </mesh>
      );
    })}
  </group>
);

/** Goresan kilau air yang bergerak sepanjang sumbu (sungai / saluran). */
const Streaks: React.FC<{
  cx: number;
  cz: number;
  y: number;
  w: number;
  d: number;
  axis: 'x' | 'z';
  speed: number;
  t: number;
  n?: number;
  seed?: number;
  alpha?: number;
}> = ({ cx, cz, y, w, d, axis, speed, t, n = 28, seed = 1, alpha = 0.7 }) => {
  const rand = mulberry(seed);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const u = rand();
        const v = rand();
        const len = 0.7 + rand() * 1.4;
        const run = axis === 'x' ? w : d;
        const lat = axis === 'x' ? d : w;
        const pos = (fract(u + t * speed / run) - 0.5) * run;
        const off = (v - 0.5) * lat * 0.86;
        const px = axis === 'x' ? cx + pos : cx + off;
        const pz = axis === 'x' ? cz + off : cz + pos;
        return (
          <mesh key={i} position={[px, y, pz]} rotation={[-Math.PI / 2, 0, axis === 'x' ? 0 : Math.PI / 2]}>
            <planeGeometry args={[len, 0.07]} />
            <meshBasicMaterial color="#ffffff" transparent opacity={alpha} depthWrite={false} />
          </mesh>
        );
      })}
    </group>
  );
};

/* ============================================================================================
   IK 2-TULANG (lengan & kaki lidi)
   ========================================================================================== */
function ik2(s: V3, t: V3, l1: number, l2: number, pole: V3): { e: V3; h: V3 } {
  const S = new THREE.Vector3(s[0], s[1], s[2]);
  const d = new THREE.Vector3(t[0] - s[0], t[1] - s[1], t[2] - s[2]);
  let dist = d.length();
  const maxD = l1 + l2 - 0.02;
  if (dist > maxD) {
    d.multiplyScalar(maxD / dist);
    dist = maxD;
  }
  if (dist < 0.08) {
    d.set(0, -0.08, 0);
    dist = 0.08;
  }
  const dir = d.clone().divideScalar(dist);
  const a = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist);
  const h = Math.sqrt(Math.max(0, l1 * l1 - a * a));
  const p = new THREE.Vector3(pole[0], pole[1], pole[2]);
  const perp = p.clone().sub(dir.clone().multiplyScalar(p.dot(dir)));
  if (perp.lengthSq() < 1e-6) perp.set(0, 0, 1);
  perp.normalize();
  const e = S.clone().add(dir.clone().multiplyScalar(a)).add(perp.multiplyScalar(h));
  const hand = S.clone().add(d);
  return { e: [e.x, e.y, e.z], h: [hand.x, hand.y, hand.z] };
}

/* ============================================================================================
   KARAKTER: PAK DARMA (petani, caping + selendang + sarung) & SEKAR (anak, cepol + sepatu bot kuning)
   Kepala sangat besar, badan kapsul kecil, lengan/kaki lidi panjang, garis hitam tebal.
   ========================================================================================== */
type Emote = 'smile' | 'worry' | 'wow' | 'grin';
type CharProps = {
  who: 'darma' | 'sekar';
  pos: V3;
  yaw?: number;
  s?: number;
  t: number;
  walk?: number;
  emote?: Emote;
  talk?: boolean;
  look?: V3;
  rh?: V3; // target tangan kanan (dunia)
  lh?: V3; // target tangan kiri (dunia)
  rhL?: V3; // target lokal
  lhL?: V3;
  rProp?: React.ReactNode;
  lProp?: React.ReactNode;
  lift?: number;
  rPole?: V3;
  lPole?: V3;
};
const AL = 0.9; // panjang tiap ruas lengan
const LL = 0.68; // panjang tiap ruas kaki
const SHY = 2.1;
const SHX = 0.36;
const HIPY = 1.3;

const sz = (x: number, y: number) => Math.sqrt(Math.max(0.81 - x * x - y * y, 0.05)) + 0.02;

const Face: React.FC<{ who: 'darma' | 'sekar'; emote: Emote; talk: boolean; t: number }> = ({ who, emote, talk, t }) => {
  const open = talk ? 0.25 + 0.75 * Math.abs(Math.sin(t * 14)) : emote === 'grin' ? 0.8 : 0;
  const bt = emote === 'worry' ? 0.38 : emote === 'wow' ? 0 : -0.08;
  const by = emote === 'wow' ? 0.34 : 0.26;
  const my = who === 'darma' ? -0.38 : -0.3;
  let mouth: React.ReactNode;
  if (emote === 'wow' || open > 0) {
    const hh = emote === 'wow' ? 0.15 : 0.05 + 0.13 * open;
    mouth = (
      <group position={[0, my, sz(0, my)]}>
        <mesh scale={[emote === 'wow' ? 0.12 : 0.2, hh, 1]}>
          <circleGeometry args={[1, 16]} />
          <meshBasicMaterial color="#3a0e12" />
        </mesh>
        <mesh position={[0, -hh * 0.45, 0.002]} scale={[0.1, hh * 0.45, 1]}>
          <circleGeometry args={[1, 12]} />
          <meshBasicMaterial color="#f0707a" />
        </mesh>
      </group>
    );
  } else if (emote === 'worry') {
    mouth = (
      <mesh position={[0, my - 0.12, sz(0, my)]}>
        <torusGeometry args={[0.15, 0.04, 6, 14, Math.PI]} />
        <meshBasicMaterial color={INK} />
      </mesh>
    );
  } else {
    mouth = (
      <mesh position={[0, my + 0.12, sz(0, my)]} rotation={[0, 0, Math.PI]}>
        <torusGeometry args={[0.17, 0.04, 6, 14, Math.PI]} />
        <meshBasicMaterial color={INK} />
      </mesh>
    );
  }
  return (
    <group>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <mesh position={[sd * 0.3, 0.1, sz(0.3, 0.1)]} scale={[1, 1.35, 1]}>
            <circleGeometry args={[0.1, 14]} />
            <meshBasicMaterial color={INK} />
          </mesh>
          <mesh position={[sd * 0.3 + 0.035, 0.16, sz(0.3, 0.1) + 0.004]}>
            <circleGeometry args={[0.035, 8]} />
            <meshBasicMaterial color="#ffffff" />
          </mesh>
          <mesh position={[sd * 0.3, by, sz(0.3, by) - 0.03]} rotation={[0, 0, -sd * bt]}>
            <boxGeometry args={[0.28, 0.065, 0.03]} />
            <meshBasicMaterial color={INK} />
          </mesh>
          {who === 'sekar' && (
            <mesh position={[sd * 0.52, -0.12, sz(0.52, -0.12)]} scale={[1, 0.7, 1]}>
              <circleGeometry args={[0.11, 12]} />
              <meshBasicMaterial color="#f6a0a8" />
            </mesh>
          )}
          {who === 'darma' && (
            <mesh position={[sd * 0.15, -0.16, sz(0.15, -0.16) + 0.01]} rotation={[0, 0, sd * 0.25]} scale={[0.21, 0.075, 0.05]}>
              <sphereGeometry args={[1, 10, 8]} />
              <meshBasicMaterial color={INK} />
            </mesh>
          )}
        </group>
      ))}
      {mouth}
    </group>
  );
};

const Hero: React.FC<CharProps> = ({
  who,
  pos,
  yaw = 0,
  s = 0.7,
  t,
  walk,
  emote = 'smile',
  talk = false,
  look,
  rh,
  lh,
  rhL,
  lhL,
  rProp,
  lProp,
  lift = 0,
  rPole = [-1, -0.4, -0.5],
  lPole = [1, -0.4, -0.5],
}) => {
  const toLocal = (w: V3): V3 => {
    const dx = w[0] - pos[0];
    const dy = w[1] - pos[1] - lift;
    const dz = w[2] - pos[2];
    const a = -yaw;
    return [(dx * Math.cos(a) + dz * Math.sin(a)) / s, dy / s, (-dx * Math.sin(a) + dz * Math.cos(a)) / s];
  };
  const walking = walk !== undefined;
  const ph = walk ?? 0;
  const sw = Math.sin(ph);
  const sway = Math.sin(t * 2.0) * 0.05;
  const rIdle: V3 = walking ? [-SHX - 0.2, SHY - 1.45, -sw * 0.6] : [-SHX - 0.26, SHY - 1.5 + sway, 0.06];
  const lIdle: V3 = walking ? [SHX + 0.2, SHY - 1.45, sw * 0.6] : [SHX + 0.26, SHY - 1.5 - sway, 0.06];
  const rT = rhL ?? (rh ? toLocal(rh) : rIdle);
  const lT = lhL ?? (lh ? toLocal(lh) : lIdle);
  const rs: V3 = [-SHX, SHY, 0];
  const ls: V3 = [SHX, SHY, 0];
  const R = ik2(rs, rT, AL, AL, rPole);
  const L = ik2(ls, lT, AL, AL, lPole);

  const hipR: V3 = [-0.2, HIPY, 0];
  const hipL: V3 = [0.2, HIPY, 0];
  const foot = (side: number, p: number): V3 =>
    walking ? [side * 0.24, 0.26 * Math.max(0, Math.cos(p)), 0.5 * Math.sin(p)] : [side * 0.24, 0, 0];
  const fL = ik2(hipL, foot(1, ph), LL, LL, [0, 0.1, 1]);
  const fR = ik2(hipR, foot(-1, ph + Math.PI), LL, LL, [0, 0.1, 1]);
  const bobY = walking ? Math.abs(Math.sin(ph)) * 0.06 : 0;

  let headYaw = 0.07 * Math.sin(t * 1.3);
  if (look) headYaw = clamp(wrapPi(Math.atan2(look[0] - pos[0], look[2] - pos[2]) - yaw), -0.95, 0.95);

  const skin = who === 'darma' ? '#e8b07f' : '#f8d4b0';
  const boot = who === 'sekar';
  const legCol = INK;
  const bootDir = (knee: V3, ft: V3): V3 => {
    const d = new THREE.Vector3(knee[0] - ft[0], knee[1] - ft[1], knee[2] - ft[2]).normalize().multiplyScalar(0.34);
    return [ft[0] + d.x, ft[1] + d.y, ft[2] + d.z];
  };

  return (
    <group position={[pos[0], pos[1] + lift + bobY * s, pos[2]]} rotation={[0, yaw, 0]} scale={s}>
      {/* kaki */}
      {[
        { hip: hipL, f: fL },
        { hip: hipR, f: fR },
      ].map((l, i) => (
        <group key={i}>
          <Seg a={l.hip} b={l.f.e} r={0.075} color={legCol} />
          <Seg a={l.f.e} b={l.f.h} r={0.075} color={legCol} />
          <Ball p={l.f.e} r={0.075} />
          {boot ? (
            <>
              <Seg a={l.f.h} b={bootDir(l.f.e, l.f.h)} r={0.12} color="#f6c51c" ink={0.45} />
              <mesh position={[l.f.h[0], l.f.h[1] + 0.06, l.f.h[2] + 0.1]} scale={[0.17, 0.1, 0.3]}>
                <sphereGeometry args={[1, 10, 8]} />
                <meshBasicMaterial color="#f6c51c" />
              </mesh>
            </>
          ) : (
            <mesh position={[l.f.h[0], l.f.h[1] + 0.05, l.f.h[2] + 0.1]} scale={[0.15, 0.08, 0.27]}>
              <sphereGeometry args={[1, 10, 8]} />
              <meshBasicMaterial color={INK} />
            </mesh>
          )}
        </group>
      ))}

      {/* badan kapsul + kostum */}
      {who === 'darma' ? (
        <>
          <Inked color="#2f7a78" ink={0.07} pos={[0, 1.76, 0]}>
            <capsuleGeometry args={[0.27, 0.46, 6, 14]} />
          </Inked>
          <Box pos={[-0.09, 1.8, 0.265]} size={[0.045, 0.85, 0.02]} color={INK} />
          <Box pos={[0.09, 1.8, 0.265]} size={[0.045, 0.85, 0.02]} color={INK} />
          <Inked color="#8e3f2c" ink={0.06} pos={[0, 1.22, 0]}>
            <cylinderGeometry args={[0.3, 0.46, 0.55, 18]} />
          </Inked>
          <mesh position={[0, 1.1, 0]} rotation={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.43, 0.03, 6, 20]} />
            <meshBasicMaterial color="#f3d99a" />
          </mesh>
          <Inked color="#f2b134" ink={0.1} pos={[0, 1.48, 0]} rot={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.29, 0.07, 8, 18]} />
          </Inked>
          <Inked color="#e0502f" ink={0.1} pos={[0, 2.2, 0]} rot={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.33, 0.1, 8, 18]} />
          </Inked>
          <Inked color="#e0502f" ink={0.1} pos={[0.2, 1.88, 0.3]} rot={[0, 0, 0.12]}>
            <boxGeometry args={[0.2, 0.72, 0.05]} />
          </Inked>
        </>
      ) : (
        <>
          <Inked color="#4aa564" ink={0.07} pos={[0, 1.76, 0]}>
            <capsuleGeometry args={[0.26, 0.46, 6, 14]} />
          </Inked>
          <Inked color="#4aa564" ink={0.06} pos={[0, 1.18, 0]}>
            <cylinderGeometry args={[0.27, 0.56, 0.62, 18]} />
          </Inked>
          <Inked color="#fff4d6" ink={0.08} pos={[0, 1.55, 0.27]}>
            <boxGeometry args={[0.36, 0.8, 0.05]} />
          </Inked>
          <mesh position={[0.08, 1.7, 0.31]}>
            <circleGeometry args={[0.055, 10]} />
            <meshBasicMaterial color="#f0507a" />
          </mesh>
          <mesh position={[-0.08, 1.45, 0.31]}>
            <circleGeometry args={[0.055, 10]} />
            <meshBasicMaterial color="#f0507a" />
          </mesh>
          <Inked color="#3d8cd8" ink={0.1} pos={[0, 2.2, 0]} rot={[Math.PI / 2, 0, 0]}>
            <torusGeometry args={[0.3, 0.07, 8, 18]} />
          </Inked>
        </>
      )}

      {/* lengan */}
      <Seg a={rs} b={R.e} r={0.075} />
      <Seg a={R.e} b={R.h} r={0.075} />
      <Ball p={R.e} r={0.075} />
      <Ball p={R.h} r={0.125} />
      <Seg a={ls} b={L.e} r={0.075} />
      <Seg a={L.e} b={L.h} r={0.075} />
      <Ball p={L.e} r={0.075} />
      <Ball p={L.h} r={0.125} />
      {rProp && <group position={R.h}>{rProp}</group>}
      {lProp && <group position={L.h}>{lProp}</group>}

      {/* kepala besar */}
      <group position={[0, 3.12, 0]} rotation={[0, headYaw, 0]}>
        <Inked color={skin} ink={0.055}>
          <sphereGeometry args={[0.9, 30, 22]} />
        </Inked>
        <Face who={who} emote={emote} talk={talk} t={t} />
        {who === 'darma' ? (
          <>
            <Inked color="#ecc96a" ink={0.05} pos={[0, 0.8, 0]} rot={[0.08, 0, 0]}>
              <coneGeometry args={[1.42, 0.82, 28]} />
            </Inked>
            <mesh position={[0, 0.5, 0]} rotation={[Math.PI / 2 + 0.08, 0, 0]}>
              <torusGeometry args={[1.12, 0.04, 6, 36]} />
              <meshBasicMaterial color="#a8742a" />
            </mesh>
            <Ball p={[0, 1.24, 0]} r={0.13} color="#f2b134" />
          </>
        ) : (
          <>
            <Inked color="#1b1b22" ink={0.05} pos={[0, 0.03, -0.04]} rot={[-0.3, 0, 0]}>
              <sphereGeometry args={[0.94, 26, 14, 0, Math.PI * 2, 0, 1.12]} />
            </Inked>
            {[-1, 1].map((sd) => (
              <group key={sd}>
                <Inked color="#1b1b22" ink={0.08} pos={[sd * 0.78, 0.72, -0.05]}>
                  <sphereGeometry args={[0.3, 14, 12]} />
                </Inked>
                <Inked color="#ef5a8a" ink={0.12} pos={[sd * 0.64, 0.6, 0.05]} rot={[0, 0, sd * 0.5]}>
                  <boxGeometry args={[0.34, 0.12, 0.1]} />
                </Inked>
              </group>
            ))}
          </>
        )}
      </group>
    </group>
  );
};

/* Properti genggam */
const Ember: React.FC<{ tilt?: number }> = ({ tilt = 0 }) => (
  <group rotation={[0, 0, tilt]}>
    <mesh position={[0, -0.28, 0]}>
      <torusGeometry args={[0.28, 0.03, 6, 14, Math.PI]} />
      <meshBasicMaterial color={INK} />
    </mesh>
    <Inked color="#5aa9d6" ink={0.07} pos={[0, -0.52, 0]}>
      <cylinderGeometry args={[0.3, 0.22, 0.44, 14]} />
    </Inked>
  </group>
);
const Gulungan: React.FC = () => (
  <group rotation={[0, 0, 1.2]}>
    <Inked color="#fff1c8" ink={0.1} pos={[0, 0.1, 0]}>
      <cylinderGeometry args={[0.13, 0.13, 0.9, 12]} />
    </Inked>
    <Inked color="#8b5a2b" ink={0.1} pos={[0, 0.58, 0]}>
      <cylinderGeometry args={[0.16, 0.16, 0.1, 10]} />
    </Inked>
    <Inked color="#8b5a2b" ink={0.1} pos={[0, -0.38, 0]}>
      <cylinderGeometry args={[0.16, 0.16, 0.1, 10]} />
    </Inked>
  </group>
);
const Tangkai: React.FC<{ droop: number }> = ({ droop }) => (
  <group>
    <Seg a={[0, 0, 0]} b={[0.05, 0.55, 0]} r={0.03} color="#b79a3c" />
    <Seg a={[0.05, 0.55, 0]} b={[0.05 + droop * 0.5, 0.55 - droop * 0.25, 0]} r={0.03} color="#b79a3c" />
    <Seg a={[0.05 + droop * 0.5, 0.55 - droop * 0.25, 0]} b={[0.05 + droop * 0.62, 0.55 - droop * 0.72, 0]} r={0.05} color="#d9b84a" ink={0.4} />
  </group>
);

function pointAt(pos: V3, s: number, dir: V3, reach = 1.45): V3 {
  const l = Math.hypot(dir[0], dir[1], dir[2]) || 1;
  return [pos[0] + (dir[0] / l) * reach * s, pos[1] + SHY * s + (dir[1] / l) * reach * s, pos[2] + (dir[2] / l) * reach * s];
}

/* ============================================================================================
   SEKRUP ARCHIMEDES  (ulir heliks di dalam tabung miring, kantong air naik sepanjang sumbu)
   - ulir kiri (k<0) dalam bingkai lokal agar dz/dphi > 0 : kantong naik saat engkol diputar
   - air diam di titik TERENDAH tiap kantong (arah gravitasi diproyeksikan ke penampang)
   ========================================================================================== */
type Rig = { pos: V3; tilt: number; len: number; R: number; pitch: number; crank?: boolean; crankR?: number };
const CRANK_OFF = 0.5;
const ZV = new THREE.Vector3(0, 0, 1);

function rigFrame(rig: Rig) {
  const a = (rig.tilt * Math.PI) / 180;
  const dir = new THREE.Vector3(Math.cos(a), Math.sin(a), 0);
  const q = new THREE.Quaternion().setFromUnitVectors(ZV, dir);
  return { a, dir, q };
}
function rigPoint(rig: Rig, l: V3, phi = 0): V3 {
  const { q } = rigFrame(rig);
  const v = new THREE.Vector3(l[0], l[1], l[2]).applyAxisAngle(ZV, phi).applyQuaternion(q);
  return [v.x + rig.pos[0], v.y + rig.pos[1], v.z + rig.pos[2]];
}
function thetaLow(rig: Rig) {
  const { q } = rigFrame(rig);
  const d = new THREE.Vector3(0, -1, 0).applyQuaternion(q.clone().invert());
  return Math.atan2(d.y, d.x);
}
/** jarak sepanjang sumbu tempat garis terendah tabung memotong muka air y0 */
function waterS(rig: Rig, y0: number) {
  const a = (rig.tilt * Math.PI) / 180;
  return (y0 - rig.pos[1] + rig.R * Math.cos(a)) / Math.sin(a);
}
const crankGrip = (rig: Rig, phi: number) => rigPoint(rig, [rig.crankR ?? 0.4, 0, rig.len + CRANK_OFF + 0.22], phi);

class HelixCurve extends THREE.Curve<THREE.Vector3> {
  len: number;
  r: number;
  pitch: number;
  constructor(len: number, r: number, pitch: number) {
    super();
    this.len = len;
    this.r = r;
    this.pitch = pitch;
  }
  getPoint(t: number, target = new THREE.Vector3()) {
    const z = this.len * t;
    const th = (-2 * Math.PI * z) / this.pitch;
    return target.set(this.r * Math.cos(th), this.r * Math.sin(th), z);
  }
}
function bladeGeo(len: number, R: number, pitch: number) {
  const N = Math.ceil((len / pitch) * 28);
  const r0 = 0.12;
  const r1 = R * 0.93;
  const k = (-2 * Math.PI) / pitch;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= N; i++) {
    const z = (len * i) / N;
    const th = k * z;
    pos.push(r0 * Math.cos(th), r0 * Math.sin(th), z, r1 * Math.cos(th), r1 * Math.sin(th), z);
  }
  for (let i = 0; i < N; i++) {
    const a = i * 2;
    idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  return g;
}
function edgeGeo(len: number, R: number, pitch: number) {
  const N = Math.ceil((len / pitch) * 28);
  return new THREE.TubeGeometry(new HelixCurve(len, R * 0.93, pitch), N, 0.045, 5, false);
}

const Screw: React.FC<{
  rig: Rig;
  phi: number;
  t: number;
  zw: number;
  front?: number;
  mode?: 'ok' | 'steep';
  spill?: { to: V3; amt: number };
  halo?: boolean;
}> = ({ rig, phi, t, zw, front = 999, mode = 'ok', spill, halo = false }) => {
  const { len, R, pitch } = rig;
  const { q } = rigFrame(rig);
  const geo = useMemo(() => ({ blade: bladeGeo(len, R, pitch), edge: edgeGeo(len, R, pitch) }), [len, R, pitch]);
  const th = thetaLow(rig);
  const radial: V3 = [Math.cos(th), Math.sin(th), 0];
  const zbase = ((((phi - th) / (2 * Math.PI)) * pitch) % pitch + pitch) % pitch;

  const pockets: { z: number; f: number }[] = [];
  for (let n = -1; n <= Math.ceil(len / pitch) + 1; n++) {
    const zc = mode === 'ok' ? zbase + n * pitch + 0.38 * pitch : n * pitch + 0.38 * pitch + 0.05 * Math.sin(t * 5 + n);
    if (zc < 0.2 || zc > len - 0.05) continue;
    let f = smooth(zw - 0.7, zw + 0.3, zc);
    f *= 1 - smooth(len - 0.6, len - 0.05, zc) * 0.92;
    f *= 1 - smooth(front - 0.2, front + 0.5, zc);
    if (mode === 'steep') f *= 0.55;
    if (f > 0.04) pockets.push({ z: zc, f });
  }
  let haloIdx = -1;
  if (halo) {
    let best = 1e9;
    pockets.forEach((p, i) => {
      const dd = Math.abs(p.z - len * 0.5);
      if (p.f > 0.6 && dd < best) {
        best = dd;
        haloIdx = i;
      }
    });
  }
  const lip = rigPoint(rig, [radial[0] * R * 0.92, radial[1] * R * 0.92, len], 0);
  const low = rigPoint(rig, [radial[0] * R * 0.92, radial[1] * R * 0.92, 0.1], 0);
  const Rc = rig.crankR ?? 0.4;

  return (
    <group>
      <group position={rig.pos} quaternion={q}>
        <group rotation={[0, 0, phi]}>
          <mesh geometry={geo.blade}>
            <meshBasicMaterial color="#e6a85a" side={THREE.DoubleSide} />
          </mesh>
          <mesh geometry={geo.edge}>
            <meshBasicMaterial color={INK} />
          </mesh>
          <Seg a={[0, 0, -0.35]} b={[0, 0, len + (rig.crank ? CRANK_OFF + 0.06 : 0.3)]} r={0.1} color="#8a5a32" ink={0.55} />
          {rig.crank && (
            <>
              <Seg a={[0, 0, len + CRANK_OFF]} b={[Rc, 0, len + CRANK_OFF]} r={0.075} color="#7b4a2a" ink={0.55} />
              <Seg a={[Rc, 0, len + CRANK_OFF - 0.08]} b={[Rc, 0, len + CRANK_OFF + 0.45]} r={0.1} color="#f0b95b" ink={0.5} />
              <Ball p={[0, 0, len + CRANK_OFF]} r={0.13} color="#5a3a20" />
            </>
          )}
        </group>
        {/* tabung transparan + rusuk bambu */}
        <mesh position={[0, 0, len / 2]} rotation={[Math.PI / 2, 0, 0]} renderOrder={5}>
          <cylinderGeometry args={[R, R, len, 28, 1, true]} />
          <meshBasicMaterial color="#d6ecf7" transparent opacity={0.2} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
        {[0, 1, 2, 3].map((i) => {
          const a = (i * Math.PI) / 2 + 0.4;
          return <Seg key={i} a={[R * Math.cos(a), R * Math.sin(a), 0]} b={[R * Math.cos(a), R * Math.sin(a), len]} r={0.035} />;
        })}
        {[0, len / 2, len].map((z, i) => (
          <mesh key={i} position={[0, 0, z]}>
            <torusGeometry args={[R, 0.05, 6, 30]} />
            <meshBasicMaterial color={INK} />
          </mesh>
        ))}
        {/* kantong air */}
        {pockets.map((p, i) => {
          const a = Math.max(0.05, 0.27 * R * p.f);
          const rho = R * 0.9 - a * 0.9;
          return (
            <group key={i} position={[radial[0] * rho, radial[1] * rho, p.z]} rotation={[0, 0, th]}>
              <Inked color="#3da9e8" ink={0.1} scale={[a, R * 0.74, Math.max(0.05, 0.3 * pitch * p.f)]}>
                <sphereGeometry args={[1, 14, 10]} />
              </Inked>
              {i === haloIdx && (
                <Arrow3 a={[0, 0, 0]} b={[R * 1.7, 0, 0]} color="#ff6a2a" r={0.07} pulse={1 + 0.2 * Math.sin(t * 8)} />
              )}
            </group>
          );
        })}
        {mode === 'steep' &&
          Array.from({ length: 8 }, (_, j) => {
            const z = len * (1 - fract(t * 0.7 + j / 8));
            if (z < 0.5 || z > len - 0.3) return null;
            return (
              <mesh key={j} position={[radial[0] * R * 0.78, radial[1] * R * 0.78, z]}>
                <sphereGeometry args={[0.08, 8, 8]} />
                <meshBasicMaterial color={WATER} />
              </mesh>
            );
          })}
      </group>
      {spill && <Stream from={lip} to={spill.to} t={t} amt={spill.amt} />}
      {mode === 'steep' && <Stream from={low} to={[low[0] - 0.2, low[1] - 1.0, low[2]]} t={t} amt={0.8} n={10} r={0.07} />}
    </group>
  );
};

/* ============================================================================================
   LATAR 3D PAINTERLY BERLAPIS (langit, 3 lapis bukit makin jauh makin pucat-biru, awan, matahari)
   ========================================================================================== */
type Pal = { skyTop: string; skyHor: string; far: string; mid: string; near: string; ground: string; sun: string };
const PAL: Record<string, Pal> = {
  S: { skyTop: '#86bfe9', skyHor: '#fff0c8', far: '#c3d9ec', mid: '#aed2c6', near: '#a3d27c', ground: '#dcc080', sun: '#fff6c0' },
  A: { skyTop: '#6cb6ee', skyHor: '#eaf6ff', far: '#bcd8f0', mid: '#a2cfd9', near: '#84c47c', ground: '#d9c58c', sun: '#fffbd8' },
  G: { skyTop: '#7aa6e6', skyHor: '#ffdcae', far: '#e7c9cc', mid: '#d2c7b9', near: '#a4c872', ground: '#d9c58c', sun: '#fff0b0' },
  W: { skyTop: '#82c5f0', skyHor: '#fdf3de', far: '#c8def2', mid: '#aedac9', near: '#90d083', ground: '#f0dca8', sun: '#fffbd8' },
  K: { skyTop: '#5eabf0', skyHor: '#f1fbff', far: '#b4d6f5', mid: '#99ced6', near: '#80cf7a', ground: '#8fd37a', sun: '#fffbd8' },
  E: { skyTop: '#7cc0f0', skyHor: '#ffeed0', far: '#f1dcb9', mid: '#ecc98d', near: '#e5b56f', ground: '#efcb86', sun: '#fff6c8' },
};

const SkyDome: React.FC<{ top: string; hor: string }> = ({ top, hor }) => {
  const geo = useMemo(() => {
    const g = new THREE.SphereGeometry(300, 24, 16);
    const p = g.attributes.position;
    const cols: number[] = [];
    const ct = new THREE.Color(top);
    const ch = new THREE.Color(hor);
    const c = new THREE.Color();
    for (let i = 0; i < p.count; i++) {
      const y = p.getY(i) / 300;
      const k = clamp((y + 0.04) / 0.7);
      c.copy(ch).lerp(ct, Math.pow(k, 0.75));
      cols.push(c.r, c.g, c.b);
    }
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    return g;
  }, [top, hor]);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial vertexColors side={THREE.BackSide} depthWrite={false} fog={false} />
    </mesh>
  );
};

const HillRing: React.FC<{ r: number; color: string; base: number; amp: number; seed: number }> = ({ r, color, base, amp, seed }) => {
  const geo = useMemo(() => {
    const rand = mulberry(seed);
    const ph = [rand() * 6.28, rand() * 6.28, rand() * 6.28];
    const seg = 180;
    const pos: number[] = [];
    const idx: number[] = [];
    for (let i = 0; i <= seg; i++) {
      const a = (i / seg) * Math.PI * 2;
      const h = base + amp * (0.5 * Math.sin(a * 3 + ph[0]) + 0.3 * Math.sin(a * 7 + ph[1]) + 0.2 * Math.sin(a * 13 + ph[2]));
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      pos.push(x, -12, z, x, h, z);
    }
    for (let i = 0; i < seg; i++) {
      const a = i * 2;
      idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    return g;
  }, [r, base, amp, seed]);
  return (
    <mesh geometry={geo}>
      <meshBasicMaterial color={color} side={THREE.DoubleSide} />
    </mesh>
  );
};

const Cloud: React.FC<{ p: V3; s: number }> = ({ p, s }) => {
  const ry = Math.atan2(-p[0], -p[2]);
  const blobs: number[][] = [
    [0, 0, 0, 1.5],
    [1.6, -0.1, 0, 1.1],
    [-1.7, -0.2, 0, 1.0],
    [0.5, 0.7, 0, 1.0],
    [-0.8, 0.5, 0, 0.8],
  ];
  return (
    <group position={p} rotation={[0, ry, 0]} scale={s}>
      {blobs.map((b, i) => (
        <mesh key={i} position={[b[0], b[1], b[2]]} scale={[1, 0.8, 0.25]}>
          <sphereGeometry args={[b[3], 14, 10]} />
          <meshBasicMaterial color={i < 3 ? '#ffffff' : '#f5fbff'} />
        </mesh>
      ))}
      <mesh position={[0, -0.9, 0.1]} scale={[3.6, 0.35, 0.2]}>
        <sphereGeometry args={[1, 12, 8]} />
        <meshBasicMaterial color="#d9eaf8" />
      </mesh>
    </group>
  );
};

const PatchField: React.FC<{ x0: number; x1: number; z0: number; z1: number; y: number; n: number; seed: number; cols: string[] }> = ({
  x0,
  x1,
  z0,
  z1,
  y,
  n,
  seed,
  cols,
}) => {
  const rand = mulberry(seed);
  return (
    <group>
      {Array.from({ length: n }, (_, i) => {
        const w = 1.8 + rand() * 6;
        const d = 1 + rand() * 3.2;
        return (
          <mesh
            key={i}
            position={[lerp(x0, x1, rand()), y + 0.02, lerp(z0, z1, rand())]}
            rotation={[-Math.PI / 2, 0, rand() * 3.14]}
            scale={[w, d, 1]}
            renderOrder={2}
          >
            <circleGeometry args={[1, 14]} />
            <meshBasicMaterial color={cols[i % cols.length]} polygonOffset polygonOffsetFactor={-2} polygonOffsetUnits={-2} depthWrite={false} />
          </mesh>
        );
      })}
    </group>
  );
};

const Backdrop: React.FC<{
  pal: Pal;
  seed: number;
  t: number;
  groundY?: number;
  rings?: [[number, number], [number, number], [number, number]];
  patches?: boolean;
}> = ({ pal, seed, t, groundY = 0, rings = [[4.8, 1.8], [9, 5], [15, 8]], patches = true }) => {
  const rand = mulberry(seed + 7);
  const clouds = Array.from({ length: 16 }, () => {
    const az = rand() * Math.PI * 2;
    const rad = 190 + rand() * 25;
    return { p: [Math.cos(az) * rad, 45 + rand() * 55, Math.sin(az) * rad] as V3, s: 7 + rand() * 7 };
  });
  const sunP: V3 = [60, 100, -215];
  return (
    <group>
      <SkyDome top={pal.skyTop} hor={pal.skyHor} />
      <group rotation={[0, t * 0.004, 0]}>
        {clouds.map((c, i) => (
          <Cloud key={i} p={c.p} s={c.s} />
        ))}
      </group>
      {/* matahari */}
      <group position={sunP} rotation={[0, Math.atan2(-sunP[0], -sunP[2]), 0]}>
        <mesh position={[0, 0, -0.1]}>
          <circleGeometry args={[34, 40]} />
          <meshBasicMaterial color={pal.sun} transparent opacity={0.35} depthWrite={false} />
        </mesh>
        <mesh>
          <circleGeometry args={[19, 40]} />
          <meshBasicMaterial color={pal.sun} />
        </mesh>
      </group>
      {/* gunung jauh */}
      <group position={[-70, 0, -165]}>
        <mesh position={[0, 14, 0]}>
          <coneGeometry args={[38, 44, 7]} />
          <meshBasicMaterial color={mix(pal.far, '#8fb0d6', 0.4)} />
        </mesh>
        <mesh position={[0, 31, 0]}>
          <coneGeometry args={[9.5, 12, 7]} />
          <meshBasicMaterial color="#ffffff" />
        </mesh>
      </group>
      <HillRing r={135} color={pal.far} base={rings[2][0]} amp={rings[2][1]} seed={seed + 1} />
      <HillRing r={100} color={pal.mid} base={rings[1][0]} amp={rings[1][1]} seed={seed + 2} />
      <HillRing r={70} color={pal.near} base={rings[0][0]} amp={rings[0][1]} seed={seed + 3} />
      <mesh position={[0, groundY, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[170, 48]} />
        <meshBasicMaterial color={pal.ground} />
      </mesh>
      {patches && (
        <PatchField
          x0={-55}
          x1={55}
          z0={-55}
          z1={55}
          y={groundY}
          n={40}
          seed={seed + 9}
          cols={[mix(pal.ground, '#ffffff', 0.22), mix(pal.ground, pal.mid, 0.35), mix(pal.ground, '#b98a4c', 0.2)]}
        />
      )}
    </group>
  );
};

/* ============================================================================================
   PROPERTI LINGKUNGAN
   ========================================================================================== */
const Slab: React.FC<{ x0: number; x1: number; top: number; bodyBottom?: number; z0?: number; z1?: number; grass: string; body: string }> = ({
  x0,
  x1,
  top,
  bodyBottom = -1.2,
  z0 = -85,
  z1 = 85,
  grass,
  body,
}) => (
  <group>
    <mesh position={[(x0 + x1) / 2, (bodyBottom + top - 0.3) / 2, (z0 + z1) / 2]}>
      <boxGeometry args={[x1 - x0, top - 0.3 - bodyBottom, z1 - z0]} />
      <meshBasicMaterial color={body} />
    </mesh>
    <mesh position={[(x0 + x1) / 2, top - 0.15, (z0 + z1) / 2]}>
      <boxGeometry args={[x1 - x0, 0.3, z1 - z0]} />
      <meshBasicMaterial color={grass} />
    </mesh>
  </group>
);

const Palm: React.FC<{ pos: V3; h?: number; seed?: number }> = ({ pos, h = 5, seed = 1 }) => {
  const rand = mulberry(seed);
  const lean = (rand() - 0.5) * 1.0;
  const top: V3 = [pos[0] + lean, pos[1] + h, pos[2]];
  const mid: V3 = [pos[0] + lean * 0.35, pos[1] + h * 0.5, pos[2]];
  return (
    <group>
      <Seg a={pos} b={mid} r={0.22} color="#b98a4f" ink={0.35} />
      <Seg a={mid} b={top} r={0.18} color="#b98a4f" ink={0.35} />
      {Array.from({ length: 7 }, (_, i) => {
        const a = (i / 7) * Math.PI * 2 + rand();
        return (
          <group key={i} position={top} rotation={[0, a, 0]}>
            <Inked color={i % 2 ? '#4fa45a' : '#63b866'} ink={0.08} pos={[1.15, -0.25, 0]} rot={[0, 0, -0.5]} scale={[1.6, 0.07, 0.34]}>
              <sphereGeometry args={[1, 10, 8]} />
            </Inked>
          </group>
        );
      })}
      <Ball p={[top[0] + 0.15, top[1] - 0.25, top[2] + 0.1]} r={0.2} color="#7b4a2a" />
      <Ball p={[top[0] - 0.15, top[1] - 0.3, top[2] - 0.1]} r={0.2} color="#7b4a2a" />
    </group>
  );
};

/** Bak/saluran kayu terbuka. axis = arah panjang. dir = arah aliran (+1/-1). */
const Trough: React.FC<{ c: V3; len: number; axis: 'x' | 'z'; w: number; h: number; flow: number; dir: number; t: number; seed?: number }> = ({
  c,
  len,
  axis,
  w,
  h,
  flow,
  dir,
  t,
  seed = 5,
}) => {
  const sx = axis === 'x' ? len : w;
  const sz = axis === 'x' ? w : len;
  const wall = 0.1;
  return (
    <group position={c}>
      <Box pos={[0, h / 2 - 0.02, 0]} size={[sx, 0.1, sz]} color="#a8723f" />
      {axis === 'x' ? (
        <>
          <Box pos={[0, h / 2, w / 2]} size={[len, h, wall]} color="#c18b52" ink={0.0} />
          <Box pos={[0, h / 2, -w / 2]} size={[len, h, wall]} color="#c18b52" ink={0.0} />
        </>
      ) : (
        <>
          <Box pos={[w / 2, h / 2, 0]} size={[wall, h, len]} color="#c18b52" />
          <Box pos={[-w / 2, h / 2, 0]} size={[wall, h, len]} color="#c18b52" />
        </>
      )}
      {flow > 0.02 && (
        <group>
          <mesh position={[0, h * 0.62, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[sx - (axis === 'x' ? 0 : wall * 2), sz - (axis === 'x' ? wall * 2 : 0)]} />
            <meshBasicMaterial color="#63bff0" />
          </mesh>
          <Streaks cx={0} cz={0} y={h * 0.62 + 0.02} w={sx} d={sz} axis={axis} speed={3.2 * dir * flow} t={t} n={20} seed={seed} />
        </group>
      )}
    </group>
  );
};

/** bak penampung (4 dinding + air) */
const Tank: React.FC<{ cx: number; cz: number; y: number; w: number; d: number; h: number; level: number; amt: number; t: number }> = ({
  cx,
  cz,
  y,
  w,
  d,
  h,
  level,
  amt,
  t,
}) => (
  <group position={[cx, y, cz]}>
    <Box pos={[0, 0.04, 0]} size={[w, 0.08, d]} color="#a8723f" />
    <Box pos={[0, h / 2, d / 2]} size={[w, h, 0.12]} color="#c18b52" ink={0.0} />
    <Box pos={[0, h / 2, -d / 2]} size={[w, h, 0.12]} color="#c18b52" />
    <Box pos={[w / 2, h / 2, 0]} size={[0.12, h, d]} color="#c18b52" />
    <Box pos={[-w / 2, h / 2, 0]} size={[0.12, h, d]} color="#c18b52" />
    {amt > 0.02 && (
      <mesh position={[0, level, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w - 0.12, d - 0.12]} />
        <meshBasicMaterial color="#63bff0" />
      </mesh>
    )}
    {amt > 0.02 && <Ripple pos={[-w * 0.1, level + 0.03, 0]} t={t} amt={amt} r={0.5} />}
  </group>
);

/** Petak sawah: kering retak -> tergenang & padi tegak */
const Rice: React.FC<{ x: number; z: number; w: number; d: number; y: number; wet: number; seed: number; n: number }> = ({ x, z, w, d, y, wet, seed, n }) => {
  const ref = useRef<THREE.InstancedMesh>(null);
  const pts = useMemo(() => {
    const r = mulberry(seed);
    return Array.from({ length: n }, () => ({
      px: (r() - 0.5) * (w - 1),
      pz: (r() - 0.5) * (d - 1),
      ry: r() * 6.28,
      dr: r() < 0.5 ? -1 : 1,
      k: 0.7 + r() * 0.6,
    }));
  }, [seed, n, w, d]);
  useLayoutEffect(() => {
    const m = ref.current;
    if (!m) return;
    const o = new THREE.Object3D();
    pts.forEach((p, i) => {
      const h = lerp(0.5, 1.15, wet) * p.k;
      const tilt = lerp(1.05, 0.05, wet) * p.dr;
      o.position.set(x + p.px, y + h * 0.45, z + p.pz);
      o.rotation.set(0, p.ry, tilt);
      o.scale.set(1, h, 1);
      o.updateMatrix();
      m.setMatrixAt(i, o.matrix);
    });
    m.instanceMatrix.needsUpdate = true;
  });
  return (
    <instancedMesh ref={ref} args={[undefined, undefined, n]} frustumCulled={false}>
      <coneGeometry args={[0.09, 1, 5]} />
      <meshBasicMaterial color={mix('#c8a84a', '#4fb04a', wet)} />
    </instancedMesh>
  );
};

const Paddy: React.FC<{ x: number; z: number; w: number; d: number; wet: number; seed: number; y?: number; n?: number }> = ({
  x,
  z,
  w,
  d,
  wet,
  seed,
  y = 0,
  n = 80,
}) => {
  const rand = mulberry(seed + 100);
  const crackK = 1 - smooth(0.15, 0.5, wet);
  return (
    <group>
      <mesh position={[x, y + 0.04, z]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[w, d]} />
        <meshBasicMaterial color={mix('#d9b26a', '#7d5c3a', wet)} />
      </mesh>
      {crackK > 0.01 &&
        Array.from({ length: 16 }, (_, i) => (
          <mesh
            key={i}
            position={[x + (rand() - 0.5) * (w - 2), y + 0.06, z + (rand() - 0.5) * (d - 2)]}
            rotation={[-Math.PI / 2, 0, rand() * 3.14]}
            scale={[crackK, 1, 1]}
          >
            <planeGeometry args={[1.4 + rand() * 2.4, 0.09]} />
            <meshBasicMaterial color="#7a5326" />
          </mesh>
        ))}
      {wet > 0.02 && (
        <mesh position={[x, y + 0.13, z]} rotation={[-Math.PI / 2, 0, 0]}>
          <planeGeometry args={[w - 0.4, d - 0.4]} />
          <meshBasicMaterial color="#86cdea" transparent opacity={wet * 0.82} depthWrite={false} />
        </mesh>
      )}
      <Box pos={[x, y + 0.14, z + d / 2]} size={[w + 0.4, 0.3, 0.35]} color="#c9915a" />
      <Box pos={[x, y + 0.14, z - d / 2]} size={[w + 0.4, 0.3, 0.35]} color="#c9915a" />
      <Box pos={[x + w / 2, y + 0.14, z]} size={[0.35, 0.3, d]} color="#c9915a" />
      <Box pos={[x - w / 2, y + 0.14, z]} size={[0.35, 0.3, d]} color="#c9915a" />
      <Rice x={x} z={z} w={w} d={d} y={y} wet={wet} seed={seed} n={n} />
    </group>
  );
};

/* ---------- kincir angin & kerbau ---------- */
const Windmill: React.FC<{ pos: V3; psi: number }> = ({ pos, psi }) => (
  <group position={pos}>
    <Inked color="#f6efdc" ink={0.04} pos={[0, 3.4, 0]}>
      <cylinderGeometry args={[0.55, 1.05, 6.8, 16]} />
    </Inked>
    <Inked color="#d65a43" ink={0.05} pos={[0, 7.3, 0]}>
      <coneGeometry args={[0.95, 1.3, 16]} />
    </Inked>
    <Ball p={[0, 6.7, 0.8]} r={0.28} color="#5a3a20" />
    <group position={[0, 6.7, 0.95]} rotation={[0, 0, psi]}>
      {[0, 1, 2, 3].map((i) => (
        <group key={i} rotation={[0, 0, (i * Math.PI) / 2]}>
          <Box pos={[0, 1.9, 0]} size={[0.2, 3.5, 0.1]} color="#8a5a32" ink={0.2} />
          <Box pos={[0.5, 2.3, 0.03]} size={[0.9, 2.3, 0.05]} color="#fff7e2" ink={0.06} />
        </group>
      ))}
    </group>
  </group>
);

const Kerbau: React.FC<{ pos: V3; yawY: number; walk: number }> = ({ pos, yawY, walk }) => {
  const legs = [
    [0.75, 0.3],
    [0.75, -0.3],
    [-0.75, 0.3],
    [-0.75, -0.3],
  ].map(([x, z], i) => {
    const ph = walk + (i % 2 === 0 ? 0 : Math.PI) + (x < 0 ? Math.PI * 0.5 : 0);
    const hip: V3 = [x, 1.0, z];
    const ft: V3 = [x + 0.3 * Math.sin(ph), 0.22 * Math.max(0, Math.cos(ph)), z];
    return { hip, ...ik2(hip, ft, 0.55, 0.55, [0.4, 0, 0]) };
  });
  return (
    <group position={pos} rotation={[0, yawY, 0]}>
      {legs.map((l, i) => (
        <group key={i}>
          <Seg a={l.hip} b={l.e} r={0.1} />
          <Seg a={l.e} b={l.h} r={0.1} />
          <Ball p={l.h} r={0.14} />
        </group>
      ))}
      <Inked color="#6c7a89" ink={0.05} pos={[0, 1.3, 0]} rot={[0, 0, Math.PI / 2]} scale={[1, 1, 0.9]}>
        <capsuleGeometry args={[0.58, 1.25, 8, 16]} />
      </Inked>
      <Inked color="#6c7a89" ink={0.06} pos={[1.4, 1.22, 0]} scale={[1.1, 0.9, 0.9]}>
        <sphereGeometry args={[0.42, 14, 12]} />
      </Inked>
      <Inked color="#8d99a6" ink={0.08} pos={[1.82, 1.05, 0]}>
        <sphereGeometry args={[0.24, 12, 10]} />
      </Inked>
      {[-1, 1].map((sd) => (
        <group key={sd}>
          <Seg a={[1.3, 1.5, sd * 0.3]} b={[0.9, 1.85, sd * 0.95]} r={0.09} color="#2a2a30" ink={0.3} />
          <Ball p={[1.28, 1.35, sd * 0.45]} r={0.14} color="#556270" />
        </group>
      ))}
      <Seg a={[-1.2, 1.5, 0]} b={[-1.55, 0.7, 0.1]} r={0.06} />
      <mesh position={[1.62, 1.32, 0.32]}>
        <circleGeometry args={[0.06, 8]} />
        <meshBasicMaterial color={INK} />
      </mesh>
      <mesh position={[1.62, 1.32, -0.32]} rotation={[0, Math.PI, 0]}>
        <circleGeometry args={[0.06, 8]} />
        <meshBasicMaterial color={INK} />
      </mesh>
    </group>
  );
};

const Pyramid: React.FC<{ pos: V3; b: number; h: number; cols: [string, string, string, string] }> = ({ pos, b, h, cols }) => {
  const geos = useMemo(() => {
    const c: V3[] = [
      [-b, 0, b],
      [b, 0, b],
      [b, 0, -b],
      [-b, 0, -b],
    ];
    const apex = new THREE.Vector3(0, h, 0);
    return [0, 1, 2, 3].map((i) => {
      const p0 = new THREE.Vector3(...c[i]);
      const p1 = new THREE.Vector3(...c[(i + 1) % 4]);
      return new THREE.BufferGeometry().setFromPoints([p0, p1, apex]);
    });
  }, [b, h]);
  return (
    <group position={pos}>
      {geos.map((g, i) => (
        <mesh key={i} geometry={g}>
          <meshBasicMaterial color={cols[i]} side={THREE.DoubleSide} />
        </mesh>
      ))}
    </group>
  );
};

/* ============================================================================================
   RIG SEKRUP & WAKTU GLOBAL
   ========================================================================================== */
const RIG_A: Rig = { pos: [-3.8, -0.9, 0], tilt: 36, len: 8, R: 0.62, pitch: 1.6, crank: true, crankR: 0.38 };
const ZW_A = waterS(RIG_A, 0);
const PHI_SPILL = ((RIG_A.len - ZW_A) / RIG_A.pitch) * 2 * Math.PI;
const CRANK_START = 20.0;
const OMEGA = Math.PI * 1.15;
const RAMP = 1.2;
function crankPhi(t: number) {
  const u = t - CRANK_START;
  if (u <= 0) return 0;
  if (u < RAMP) return (OMEGA * u * u) / (2 * RAMP);
  return OMEGA * (RAMP / 2 + u - RAMP);
}

const RIG_MINI: Rig = { pos: [-1.6, 0.95, -2], tilt: 18, len: 2.8, R: 0.4, pitch: 0.85, crank: true, crankR: 0.3 };
const ZW_MINI = waterS(RIG_MINI, 0.82);
const RIG_OK: Rig = { pos: [9.6, 0.62, -2], tilt: 24, len: 3.4, R: 0.4, pitch: 0.9 };
const RIG_STEEP: Rig = { pos: [15.4, 0.62, -2], tilt: 62, len: 3.4, R: 0.4, pitch: 0.9 };
const RIG_E: Rig = { pos: [-4.0, -0.7, 0], tilt: 33, len: 6.2, R: 0.46, pitch: 1.2, crank: true, crankR: 0.35 };
const ZW_E = waterS(RIG_E, 0);

type ZoneId = 'S' | 'A' | 'W' | 'K' | 'E';
const ZP: Record<ZoneId, V3> = { S: [600, 0, 0], A: [0, 0, 0], W: [-600, 0, 0], K: [0, 0, 600], E: [0, 0, -600] };

type Ctx = {
  f: number;
  t: number;
  lf: number;
  lt: number;
  p: number;
  i: number;
  wet: number;
  phi: number;
  front: number;
  spill: number;
  speak: boolean;
};

/* ============================================================================================
   ZONA / LOKASI
   ========================================================================================== */
const ZoneS: React.FC<{ c: Ctx }> = ({ c }) => {
  const flow = smooth(38, 40.5, c.t);
  const level = 0.55;
  return (
    <group>
      <Backdrop pal={PAL.S} seed={11} t={c.t} />
      <Paddy x={0} z={8} w={46} d={10} wet={c.wet} seed={21} n={110} />
      <Paddy x={-3} z={-13} w={44} d={13} wet={c.wet} seed={22} n={130} />
      <Trough c={[0, 0.3, -3]} len={90} axis="x" w={1.0} h={level} flow={flow} dir={1} t={c.t} seed={7} />
      {[-10, 6].map((x, i) => (
        <group key={i}>
          <Box pos={[x, 0.45, -4.4]} size={[0.9, 0.5, 1.6]} color="#b57e4a" ink={0.05} />
          <Stream from={[x, 0.7, -4.2]} to={[x, 0.2, -6.4]} t={c.t + i} amt={c.wet * 0.9} n={12} r={0.07} />
        </group>
      ))}
      <Palm pos={[-16, 0, -20]} h={6} seed={3} />
      <Palm pos={[18, 0, -22]} h={7} seed={4} />
      <Palm pos={[26, 0, -9]} h={5.5} seed={5} />
      <Palm pos={[-26, 0, 2]} h={6.5} seed={6} />
    </group>
  );
};

const JETTY_Z0 = 1.45;
const ZoneA: React.FC<{ c: Ctx; rig: boolean; golden: boolean }> = ({ c, rig, golden }) => {
  const pal = golden ? PAL.G : PAL.A;
  const t = c.t;
  const spillT = c.spill;
  const ch = RIG_A;
  const sad = (s: number): V3 => {
    const a = (ch.tilt * Math.PI) / 180;
    return [ch.pos[0] + s * Math.cos(a) + (ch.R + 0.1) * Math.sin(a), ch.pos[1] + s * Math.sin(a) - (ch.R + 0.1) * Math.cos(a), 0];
  };
  return (
    <group>
      <Backdrop pal={pal} seed={31} t={t} groundY={-1.2} rings={[[5.2, 1.6], [9, 5], [15, 8]]} patches={false} />
      {/* sungai (lapis air) */}
      <mesh position={[-5.6, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[16.8, 170]} />
        <meshBasicMaterial color="#6ec0ec" transparent opacity={0.6} depthWrite={false} />
      </mesh>
      <Streaks cx={-5.6} cz={0} y={0.04} w={16.8} d={80} axis="z" speed={-2.0} t={t} n={44} seed={9} alpha={0.75} />
      <Slab x0={-95} x1={-14} top={0.5} grass={mix(pal.near, '#c9e69a', 0.3)} body="#cda46a" />
      <Slab x0={2.8} x1={85} top={2.4} grass={mix(pal.near, '#c9e69a', 0.3)} body="#cf9a62" />
      <PatchField x0={3} x1={60} z0={-60} z1={40} y={2.4} n={26} seed={41} cols={[mix(pal.near, '#ffffff', 0.25), mix(pal.near, '#3f8f4a', 0.3), mix(pal.near, '#e8d98a', 0.3)]} />
      <PatchField x0={-60} x1={-14} z0={-50} z1={50} y={0.5} n={18} seed={42} cols={[mix(pal.near, '#ffffff', 0.25), mix(pal.near, '#3f8f4a', 0.3)]} />
      <Palm pos={[-20, 0.5, -7]} h={6} seed={2} />
      <Palm pos={[-26, 0.5, 9]} h={7} seed={8} />
      <Palm pos={[14, 2.4, 6]} h={6.5} seed={12} />
      <Palm pos={[26, 2.4, -6]} h={7} seed={13} />
      {/* bak penampung + saluran irigasi + sawah di teras */}
      <Tank cx={3.9} cz={-1.2} y={2.4} w={1.8} d={2.1} h={0.42} level={0.3} amt={spillT} t={t} />
      <Trough c={[3.9, 2.4, -38.2]} len={74} axis="z" w={0.9} h={0.45} flow={spillT} dir={-1} t={t} seed={4} />
      <Paddy x={16} z={-15} w={22} d={12} wet={c.wet} seed={51} y={2.4} n={90} />
      <Paddy x={20} z={-34} w={30} d={13} wet={c.wet} seed={52} y={2.4} n={100} />
      <Box pos={[4.55, 2.85, -15]} size={[0.8, 0.4, 1.0]} color="#b57e4a" ink={0.05} />
      <Stream from={[4.8, 2.95, -15]} to={[6.0, 2.5, -15]} t={t} amt={c.wet * 0.9} n={10} r={0.07} />
      {/* dermaga bambu */}
      <Box pos={[-8.6, 0.2, 2.15]} size={[12.4, 0.18, 1.3]} color="#d4a95f" ink={0.04} />
      {[-4, -7, -10, -13].map((x) => (
        <group key={x}>
          <Seg a={[x, -1.2, JETTY_Z0 + 0.1]} b={[x, 1.25, JETTY_Z0 + 0.1]} r={0.08} color="#c9a45a" ink={0.5} />
          <Seg a={[x, -1.2, 2.75]} b={[x, 0.15, 2.75]} r={0.08} color="#c9a45a" ink={0.5} />
        </group>
      ))}
      <Seg a={[-13.2, 1.2, JETTY_Z0 + 0.1]} b={[-3.8, 1.2, JETTY_Z0 + 0.1]} r={0.07} color="#c9a45a" ink={0.5} />
      {/* sekrup & penyangga */}
      {rig && (
        <group>
          {[4.6, 7.0].map((s) => {
            const p = sad(s);
            return (
              <group key={s}>
                <Seg a={[p[0], -1.2, 1.15]} b={[p[0], p[1], 0.3]} r={0.09} color="#c9a45a" ink={0.5} />
                <Seg a={[p[0], -1.2, -1.15]} b={[p[0], p[1], -0.3]} r={0.09} color="#c9a45a" ink={0.5} />
                <Seg a={[p[0], p[1], -0.34]} b={[p[0], p[1], 0.34]} r={0.1} color="#a8793a" ink={0.5} />
              </group>
            );
          })}
          <Screw
            rig={RIG_A}
            phi={c.phi}
            t={t}
            zw={ZW_A}
            front={c.front}
            halo={c.i === 7}
            spill={{ to: [3.55, 2.66, -1.0], amt: spillT }}
          />
          <Ripple pos={[-2.56, 0.05, 0]} t={t} amt={c.phi > 0 ? 1 : 0.35} r={1.1} />
          <Ripple pos={[-3.6, 0.05, 0.4]} t={t + 0.3} amt={c.phi > 0 ? 0.8 : 0.3} r={0.9} />
        </group>
      )}
    </group>
  );
};

const ZoneW: React.FC<{ c: Ctx }> = ({ c }) => {
  const prog = smooth(0.2, 3.2, c.lt);
  const nOn = (n: number, k: number) => Math.floor(clamp(prog * 1.1 - k) * n);
  return (
    <group>
      <Backdrop pal={PAL.W} seed={51} t={c.t} />
      {/* papan gambar */}
      <group position={[-8, 0, -3]}>
        <Seg a={[-2.4, 0, 0]} b={[-2.4, 2.6, 0]} r={0.12} color="#9a6a3a" ink={0.4} />
        <Seg a={[2.4, 0, 0]} b={[2.4, 2.6, 0]} r={0.12} color="#9a6a3a" ink={0.4} />
        <Inked color="#9a6a3a" ink={0.03} pos={[0, 2.75, 0]}>
          <boxGeometry args={[5.7, 3.5, 0.16]} />
        </Inked>
        <mesh position={[0, 2.75, 0.1]}>
          <boxGeometry args={[5.25, 3.05, 0.04]} />
          <meshBasicMaterial color="#fff6df" />
        </mesh>
        <group position={[0, 2.75, 0.15]}>
          <group rotation={[0, 0, 0.45]}>
            {nOn(4, 0) > 0 && <Seg a={[-1.8, 0.42, 0]} b={[1.8, 0.42, 0]} r={0.04} />}
            {nOn(4, 0) > 1 && <Seg a={[-1.8, -0.42, 0]} b={[1.8, -0.42, 0]} r={0.04} />}
            {nOn(4, 0) > 2 && <Seg a={[-1.8, -0.42, 0]} b={[-1.8, 0.42, 0]} r={0.04} />}
            {nOn(4, 0) > 3 && <Seg a={[1.8, -0.42, 0]} b={[1.8, 0.42, 0]} r={0.04} />}
            {Array.from({ length: nOn(13, 0.2) }, (_, i) => (
              <Seg key={i} a={[-1.65 + i * 0.27, -0.42, 0.01]} b={[-1.4 + i * 0.27, 0.42, 0.01]} r={0.032} color="#a8561f" />
            ))}
          </group>
          {Array.from({ length: nOn(9, 0.5) }, (_, i) => (
            <Seg key={i} a={[-2.3 + i * 0.22, -1.05 + 0.08 * Math.sin(i * 1.7), 0.01]} b={[-2.15 + i * 0.22, -1.05 + 0.08 * Math.cos(i * 1.7), 0.01]} r={0.04} color="#2f8fd8" />
          ))}
          {prog > 0.85 && <Arrow3 a={[-0.8, 0.6, 0.02]} b={[1.4, 1.5, 0.02]} color="#d8402e" r={0.05} />}
        </group>
      </group>
      {/* meja kerja + model */}
      <Box pos={[0, 0.5, -2]} size={[6, 0.16, 2.2]} color="#d9b16c" ink={0.03} />
      {[-2.7, 2.7].map((x) =>
        [-2.9, -1.1].map((z) => <Seg key={`${x}${z}`} a={[x, 0, z]} b={[x, 0.45, z]} r={0.1} color="#a8723f" ink={0.4} />),
      )}
      <Inked color="#c97b4a" ink={0.05} pos={[-1.85, 0.7, -2]}>
        <cylinderGeometry args={[0.85, 0.7, 0.36, 20]} />
      </Inked>
      <mesh position={[-1.85, 0.86, -2]} rotation={[-Math.PI / 2, 0, 0]}>
        <circleGeometry args={[0.8, 20]} />
        <meshBasicMaterial color="#63bff0" />
      </mesh>
      <Seg a={[-0.2, 0.55, -1.4]} b={[-0.2, 1.3, -1.4]} r={0.07} color="#c9a45a" ink={0.5} />
      <Seg a={[-0.2, 0.55, -2.6]} b={[-0.2, 1.3, -2.6]} r={0.07} color="#c9a45a" ink={0.5} />
      <Seg a={[-0.2, 1.3, -2.7]} b={[-0.2, 1.3, -1.3]} r={0.08} color="#a8793a" ink={0.5} />
      <Screw rig={RIG_MINI} phi={c.lt * 2.9} t={c.t} zw={ZW_MINI} front={999} />
      {/* panggung demo */}
      <Box pos={[12.8, 0.12, -2]} size={[11.5, 0.24, 4.4]} color="#e6c88c" ink={0.03} />
      {[RIG_OK, RIG_STEEP].map((r, i) => (
        <group key={i}>
          <Inked color="#c97b4a" ink={0.05} pos={[r.pos[0] + 0.1, 0.38, -2]}>
            <cylinderGeometry args={[0.95, 0.8, 0.28, 20]} />
          </Inked>
          <mesh position={[r.pos[0] + 0.1, 0.53, -2]} rotation={[-Math.PI / 2, 0, 0]}>
            <circleGeometry args={[0.9, 20]} />
            <meshBasicMaterial color="#63bff0" />
          </mesh>
        </group>
      ))}
      <Screw rig={RIG_OK} phi={c.lt * 3.4} t={c.t} zw={waterS(RIG_OK, 0.52)} />
      <Screw rig={RIG_STEEP} phi={c.lt * 3.4} t={c.t} zw={waterS(RIG_STEEP, 0.52)} mode="steep" />
      {c.i === 8 && c.lt > 0.6 && (
        <group position={[12.2, 4.3 + 0.08 * Math.sin(c.t * 6), -2]}>
          <Seg a={[-0.55, 0, 0]} b={[-0.2, -0.45, 0]} r={0.14} color="#2fb457" ink={0.35} />
          <Seg a={[-0.2, -0.45, 0]} b={[0.6, 0.5, 0]} r={0.14} color="#2fb457" ink={0.35} />
        </group>
      )}
      {c.i === 8 && c.lt > 2.0 && (
        <group position={[17.4, 4.7 + 0.08 * Math.sin(c.t * 6), -2]}>
          <Seg a={[-0.5, 0.5, 0]} b={[0.5, -0.5, 0]} r={0.14} color="#e13a2e" ink={0.35} />
          <Seg a={[-0.5, -0.5, 0]} b={[0.5, 0.5, 0]} r={0.14} color="#e13a2e" ink={0.35} />
        </group>
      )}
      {/* beringin */}
      {[-24, 30].map((x, i) => (
        <group key={i} position={[x, 0, -22]}>
          <Seg a={[0, 0, 0]} b={[0, 6, 0]} r={0.9} color="#a8723f" ink={0.12} />
          {[[0, 8, 0, 4.6], [-3.3, 7.2, 0.4, 3.4], [3.4, 7.3, -0.4, 3.5]].map((b, j) => (
            <Inked key={j} color={j === 0 ? '#4a9e5c' : '#58ad66'} ink={0.04} pos={[b[0], b[1], b[2]]} scale={[1, 0.75, 0.8]}>
              <sphereGeometry args={[b[3], 16, 12]} />
            </Inked>
          ))}
        </group>
      ))}
    </group>
  );
};

const ZoneK: React.FC<{ c: Ctx }> = ({ c }) => {
  const psi = c.lt * 2.2;
  const ang = 0.35 + c.lt * 0.72;
  const cx = 9;
  const cz = -3;
  const beamEnd: V3 = [cx + 3.4 * Math.cos(ang), 1.55, cz + 3.4 * Math.sin(ang)];
  return (
    <group>
      <Backdrop pal={PAL.K} seed={71} t={c.t} />
      <Windmill pos={[-6, 0, -4]} psi={psi} />
      <Inked color="#63bff0" ink={0.02} pos={[-1.5, 0.03, -1.0]} rot={[-Math.PI / 2, 0, 0]} scale={[3.4, 2.0, 1]}>
        <circleGeometry args={[1, 28]} />
      </Inked>
      <Seg a={[cx, 0, cz]} b={[cx, 1.8, cz]} r={0.16} color="#8a5a32" ink={0.4} />
      <Seg a={[cx, 1.6, cz]} b={beamEnd} r={0.1} color="#b17a43" ink={0.45} />
      <Palm pos={[22, 0, -12]} h={6} seed={9} />
      <Palm pos={[-22, 0, -14]} h={6.5} seed={10} />
    </group>
  );
};

const ZoneE: React.FC<{ c: Ctx }> = ({ c }) => {
  const sail = ((c.t * 0.9) % 60) - 30;
  const t = c.t;
  const R = RIG_E;
  const a = (R.tilt * Math.PI) / 180;
  const sadE = (s: number): V3 => [R.pos[0] + s * Math.cos(a) + (R.R + 0.1) * Math.sin(a), R.pos[1] + s * Math.sin(a) - (R.R + 0.1) * Math.cos(a), 0];
  return (
    <group>
      <Backdrop pal={PAL.E} seed={91} t={c.t} groundY={-1.0} rings={[[5.2, 1.6], [9, 5], [15, 8]]} />
      <mesh position={[-19, 0, 0]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[40, 190]} />
        <meshBasicMaterial color="#58b6e6" transparent opacity={0.7} depthWrite={false} />
      </mesh>
      <Streaks cx={-19} cz={0} y={0.04} w={40} d={90} axis="z" speed={-1.6} t={t} n={40} seed={19} />
      <Slab x0={1.0} x1={90} top={1.4} bodyBottom={-1.0} grass="#f0d08c" body="#d8ad6a" />
      <PatchField x0={1} x1={60} z0={-60} z1={40} y={1.4} n={20} seed={44} cols={['#f7dca0', '#e6bd78', '#fbe6b4']} />
      <Pyramid pos={[12, 1.4, -95]} b={22} h={20} cols={['#f2cf8c', '#e2b56c', '#d9a85e', '#e8c07a']} />
      <Pyramid pos={[-26, 1.4, -115]} b={28} h={24} cols={['#f2cf8c', '#e2b56c', '#d9a85e', '#e8c07a']} />
      <Pyramid pos={[42, 1.4, -128]} b={13} h={11} cols={['#f2cf8c', '#e2b56c', '#d9a85e', '#e8c07a']} />
      <Palm pos={[10, 1.4, 8]} h={6} seed={21} />
      <Palm pos={[18, 1.4, -6]} h={7} seed={22} />
      <Palm pos={[28, 1.4, 12]} h={5.5} seed={23} />
      {/* perahu layar */}
      <group position={[sail - 6, 0, -14]}>
        <Inked color="#8a5a32" ink={0.06} pos={[0, 0.25, 0]} scale={[2.4, 0.4, 0.7]}>
          <boxGeometry args={[1, 1, 1]} />
        </Inked>
        <Seg a={[0, 0.4, 0]} b={[0, 3.6, 0]} r={0.07} color="#6a4222" ink={0.4} />
        <Inked color="#fff7e6" ink={0.04} pos={[0.8, 2.0, 0]}>
          <coneGeometry args={[1.5, 3.0, 3]} />
        </Inked>
      </group>
      {/* sekrup di tepi Nil */}
      {[4.6].map((s) => {
        const p = sadE(s);
        return (
          <group key={s}>
            <Seg a={[p[0], -1.0, 0.9]} b={[p[0], p[1], 0.3]} r={0.09} color="#c9a45a" ink={0.5} />
            <Seg a={[p[0], -1.0, -0.9]} b={[p[0], p[1], -0.3]} r={0.09} color="#c9a45a" ink={0.5} />
            <Seg a={[p[0], p[1], -0.34]} b={[p[0], p[1], 0.34]} r={0.1} color="#a8793a" ink={0.5} />
          </group>
        );
      })}
      <Screw rig={RIG_E} phi={c.lt * 3.6 + 2} t={t} zw={ZW_E} spill={{ to: [2.2, 1.66, -0.9], amt: 1 }} />
      <Tank cx={2.4} cz={-0.7} y={1.4} w={1.5} d={1.8} h={0.4} level={0.28} amt={1} t={t} />
      <Ripple pos={[-2.3, 0.05, 0]} t={t} amt={1} r={1.0} />
    </group>
  );
};

/* ============================================================================================
   TAKE (15 x 4 detik)
   ========================================================================================== */
type CamDef = { from: V3; to: V3; lookFrom: V3; lookTo: V3; fov: [number, number] };
type Line = { at: number; text: string };
type TakeDef = {
  label: string;
  zone: ZoneId;
  golden?: boolean;
  rig?: boolean;
  cam: CamDef;
  lines: [Line, Line];
  scene: (c: Ctx) => React.ReactNode;
};

const darmaA: V3 = [4.0, 2.4, 0.8]; // posisi Pak Darma di teras (memutar engkol)
const darmaYaw = -1.45;
const DS = 0.72;
const jettySekar: V3 = [-3.7, 0.29, 2.15];

const crankArm = (c: Ctx): V3 => crankGrip(RIG_A, c.phi);

const TAKES: TakeDef[] = [
  /* 1 — sawah kering */
  {
    label: 'SAWAH KERING',
    zone: 'S',
    cam: { from: [0, 5.5, 17], to: [0, 3.4, 11], lookFrom: [0, 1.4, 0], lookTo: [0, 1.5, -2], fov: [46, 46] },
    lines: [
      { at: 3, text: 'Sawah Pak Darma retak dan kering.' },
      { at: 63, text: 'Padi layu, tanah benar-benar haus air.' },
    ],
    scene: (c) => (
      <group>
        <Hero
          who="darma"
          pos={[-2.2, 0, 0.4]}
          yaw={0.5}
          s={0.8}
          t={c.t}
          emote="worry"
          talk={c.speak}
          look={[1, 0.5, 6]}
          rhL={[-0.62 + 0.12 * Math.sin(c.t * 5), 3.0 + 0.06 * Math.sin(c.t * 5), 0.95]}
          lhL={[0.78, 1.45, 0.55]}
          lProp={<Tangkai droop={0.7 + 0.1 * Math.sin(c.t * 2)} />}
        />
        <Hero
          who="sekar"
          pos={[2.4, 0, 0.2]}
          yaw={-0.5}
          s={0.72}
          t={c.t}
          emote="worry"
          look={[-1, 0.5, 6]}
          lhL={[0.95, 1.55, 0.75]}
          lProp={<Ember tilt={Math.PI * 0.92 + 0.22 * Math.sin(c.t * 6)} />}
          rhL={[-0.72, 1.3, 0.1]}
        />
      </group>
    ),
  },
  /* 2 — sungai di bawah, sawah di atas */
  {
    label: 'SUNGAI DI BAWAH',
    zone: 'A',
    cam: { from: [-13, 4.5, 15], to: [-7, 5.5, 13], lookFrom: [0, 1.8, 0], lookTo: [2, 2.4, 0], fov: [46, 44] },
    lines: [
      { at: 3, text: 'Padahal sungai mengalir deras di bawah.' },
      { at: 63, text: 'Sayang, sawah ada di tebing atas.' },
    ],
    scene: (c) => {
      const sp: V3 = [-6.6, 0.29, 2.15];
      return (
        <group>
          <Hero
            who="sekar"
            pos={sp}
            yaw={1.2}
            s={0.78}
            t={c.t}
            emote="wow"
            rh={pointAt(sp, 0.78, [1, -0.45, -1.1])}
            rPole={[-0.3, 1, 0]}
            lhL={[0.7, 1.4, 0.1]}
            look={[-2, 0.5, -2]}
          />
          <Hero
            who="darma"
            pos={[5.3, 2.4, 1.6]}
            yaw={-1.0}
            s={0.78}
            t={c.t}
            emote="worry"
            talk={c.speak}
            rhL={[-1.15, 2.5 + 0.1 * Math.sin(c.t * 3), 0.5]}
            lhL={[1.15, 2.5 + 0.1 * Math.sin(c.t * 3 + 1), 0.5]}
            rPole={[-1, -0.6, 0]}
            lPole={[1, -0.6, 0]}
            look={[-3, 1.5, 4]}
          />
          <Arrow3 a={[2.0, 0.1, 2.0]} b={[2.0, 2.3, 2.0]} color="#e13a2e" r={0.1} pulse={1 + 0.2 * Math.sin(c.t * 6)} />
        </group>
      );
    },
  },
  /* 3 — gambar kuno Archimedes */
  {
    label: 'GAMBAR KUNO',
    zone: 'W',
    cam: { from: [-3, 3.2, 10.5], to: [-6.5, 3.1, 8], lookFrom: [-8, 2.4, -3], lookTo: [-8, 2.5, -3], fov: [44, 42] },
    lines: [
      { at: 3, text: 'Sekar membawa gambar kuno Archimedes.' },
      { at: 63, text: 'Katanya, ada sekrup pengangkat air ajaib.' },
    ],
    scene: (c) => {
      const dp: V3 = [-10.9, 0, 0.0];
      const tip: V3 = [-7.4 + 1.2 * Math.sin(c.lt * 0.8), 2.9 + 0.35 * Math.sin(c.lt * 1.1), -2.78];
      const h = pointAt(dp, 0.78, [tip[0] - dp[0], tip[1] - dp[1] - 1.6, tip[2] - dp[2]], 1.1);
      const dirv = new THREE.Vector3(tip[0] - h[0], tip[1] - h[1], tip[2] - h[2]).normalize();
      return (
        <group>
          <Hero
            who="sekar"
            pos={[-5.6, 0, 0.4]}
            yaw={0.3}
            s={0.78}
            t={c.t}
            emote="grin"
            talk={c.speak}
            rhL={[-0.55, 3.1, 0.75]}
            rProp={<Gulungan />}
            lhL={[0.9, 1.3, 0.2]}
          />
          <Hero who="darma" pos={dp} yaw={0.55} s={0.78} t={c.t} emote="smile" rh={h} rPole={[0, 1, 0.3]} lhL={[0.8, 1.3, 0.2]} look={[-8, 2.5, -2]} />
          <Seg a={[h[0] - dirv.x * 0.35, h[1] - dirv.y * 0.35, h[2] - dirv.z * 0.35]} b={tip} r={0.05} color="#8b5a2b" ink={0.5} />
        </group>
      );
    },
  },
  /* 4 — ulir di dalam tabung (model di meja) */
  {
    label: 'ULIR DI DALAM TABUNG',
    zone: 'W',
    cam: { from: [-3.5, 2.8, 5.2], to: [1.2, 2.6, 4.6], lookFrom: [0, 1.6, -2], lookTo: [0.4, 1.6, -2], fov: [40, 40] },
    lines: [
      { at: 3, text: 'Di dalam tabung ada ulir spiral.' },
      { at: 63, text: 'Itulah jantung dari sekrup Archimedes.' },
    ],
    scene: (c) => {
      const ph = c.lt * 2.9;
      const grip = crankGrip(RIG_MINI, ph);
      const pk: V3 = [-0.2, 0, -4.6];
      const tip = rigPoint(RIG_MINI, [0, -0.1, 1.5], 0);
      tip[2] += 0.5;
      const h = pointAt(pk, 0.8, [tip[0] - pk[0], tip[1] - pk[1] - 1.6, tip[2] - pk[2]], 1.0);
      const dv = new THREE.Vector3(tip[0] - h[0], tip[1] - h[1], tip[2] - h[2]).normalize();
      return (
        <group>
          <Hero who="sekar" pos={[2.35, 0, -1.75]} yaw={-1.35} s={0.65} t={c.t} emote="grin" rh={grip} rPole={[0, -1, 0.3]} lhL={[0.8, 1.5, 0.2]} look={[0, 1.5, -2]} />
          <Hero who="darma" pos={pk} yaw={0.15} s={0.8} t={c.t} emote="smile" talk={c.speak} rh={h} rPole={[0, 1, 0.3]} lhL={[0.8, 1.3, 0.2]} />
          <Seg a={[h[0] - dv.x * 0.3, h[1] - dv.y * 0.3, h[2] - dv.z * 0.3]} b={tip} r={0.045} color="#8b5a2b" ink={0.5} />
        </group>
      );
    },
  },
  /* 5 — dipasang miring di tepi sungai */
  {
    label: 'DIPASANG MIRING',
    zone: 'A',
    rig: true,
    cam: { from: [-13, 3.2, 13.5], to: [-7.5, 3.6, 11], lookFrom: [-0.8, 1.8, 0], lookTo: [0.5, 2.2, 0], fov: [50, 46] },
    lines: [
      { at: 3, text: 'Tabung dimiringkan menuju ke arah sungai.' },
      { at: 63, text: 'Ujung atasnya sejajar dengan saluran sawah.' },
    ],
    scene: (c) => (
      <group>
        <Hero
          who="darma"
          pos={darmaA}
          yaw={darmaYaw}
          s={DS}
          t={c.t}
          emote="smile"
          rh={crankArm(c)}
          rPole={[0, -1, 0.2]}
          lhL={[0.72, 1.5, 0.15]}
          look={[-3, 3, 3]}
        />
        <Hero
          who="sekar"
          pos={jettySekar}
          yaw={0.6}
          s={0.75}
          t={c.t}
          emote="grin"
          rh={[-3.4, 1.2, JETTY_Z0 + 0.1]}
          rPole={[-0.5, -1, 0]}
          lhL={[0.9, 3.5 + 0.35 * Math.sin(c.t * 5), 0.3]}
          look={[2, 3, 0]}
        />
      </group>
    ),
  },
  /* 6 — Pak Darma memutar engkol */
  {
    label: 'MEMUTAR ENGKOL',
    zone: 'A',
    rig: true,
    cam: { from: [-2.0, 1.0, 2.8], to: [-0.5, 2.0, 4.6], lookFrom: [3.3, 4.1, 0], lookTo: [3.3, 4.1, 0], fov: [44, 40] },
    lines: [
      { at: 3, text: 'Pak Darma mulai memutar engkol itu.' },
      { at: 63, text: 'Seluruh sekrup ikut berputar pelan.' },
    ],
    scene: (c) => (
      <Hero
        who="darma"
        pos={darmaA}
        yaw={darmaYaw}
        s={DS}
        t={c.t}
        emote={c.lt > 0.6 ? 'grin' : 'smile'}
        talk={c.speak}
        rh={crankArm(c)}
        rPole={[0, -1, 0.2]}
        lhL={[0.72, 1.5, 0.15]}
        walk={undefined}
      />
    ),
  },
  /* 7 — di bawah, ulir menyendok air */
  {
    label: 'AIR MASUK DI BAWAH',
    zone: 'A',
    rig: true,
    cam: { from: [-7.5, 0.8, 6.5], to: [-5.5, 1.1, 4.6], lookFrom: [-2.8, 0.2, 0], lookTo: [-2.2, 0.4, 0], fov: [40, 40] },
    lines: [
      { at: 3, text: 'Di bawah, ulir menyendok air sungai.' },
      { at: 63, text: 'Air masuk ke dalam kantong pertama.' },
    ],
    scene: (c) => {
      const sp: V3 = [-5.4, 0.29, 2.15];
      return (
        <group>
          <Hero
            who="sekar"
            pos={sp}
            yaw={0.75}
            s={0.78}
            t={c.t}
            emote="wow"
            talk={c.speak}
            rh={pointAt(sp, 0.78, [2.6, -0.2, -1.8])}
            rPole={[0, 1, 0]}
            lhL={[0.75, 1.4, 0.15]}
            look={[-2.6, 0.2, 0]}
          />
          {[0, 1, 2].map((i) => {
            const k = fract(c.t * 0.9 + i / 3);
            const dx = RIG_A.pos[0] - 1.9 + k * 1.2;
            const dy = RIG_A.pos[1] - 1.4 * Math.sin((36 * Math.PI) / 180) + k * 0.7;
            return <Arrow3 key={i} a={[dx - 0.5, dy - 0.35, 0.35 * (i - 1)]} b={[dx + 0.5, dy + 0.35, 0.35 * (i - 1)]} color="#33c8ff" r={0.07} />;
          })}
        </group>
      );
    },
  },
  /* 8 — kantong air naik (irisan) */
  {
    label: 'KANTONG AIR NAIK',
    zone: 'A',
    rig: true,
    cam: { from: [-3.4, 2.0, 4.8], to: [-0.2, 3.0, 4.5], lookFrom: [-0.7, 1.4, 0], lookTo: [0.9, 2.2, 0], fov: [38, 38] },
    lines: [
      { at: 3, text: 'Air diam di titik terendah kantong.' },
      { at: 63, text: 'Putaran ulir menaikkan kantong itu.' },
    ],
    scene: (c) => {
      const a = (36 * Math.PI) / 180;
      const base = (s: number): V3 => [RIG_A.pos[0] + s * Math.cos(a), RIG_A.pos[1] + s * Math.sin(a), 1.2];
      const k = 0.5 + 0.5 * Math.sin(c.t * 4);
      return (
        <group>
          <Arrow3 a={base(2.9 + 0.3 * k)} b={base(4.6 + 0.3 * k)} color="#ffc21a" r={0.07} />
          <Hero
            who="darma"
            pos={darmaA}
            yaw={darmaYaw}
            s={DS}
            t={c.t}
            emote="grin"
            rh={crankArm(c)}
            rPole={[0, -1, 0.2]}
            lhL={[0.72, 1.5, 0.15]}
          />
        </group>
      );
    },
  },
  /* 9 — syarat kemiringan */
  {
    label: 'SYARAT KEMIRINGAN',
    zone: 'W',
    cam: { from: [6, 3.5, 8], to: [11, 3.2, 6.5], lookFrom: [13, 1.8, -2], lookTo: [13, 2.0, -2], fov: [44, 44] },
    lines: [
      { at: 3, text: 'Miring tabung tak boleh melebihi ulir.' },
      { at: 63, text: 'Kalau terlalu curam, air merosot turun.' },
    ],
    scene: (c) => {
      const pp: V3 = [12.9, 0, 0.6];
      const sp: V3 = [7.6, 0, 0.6];
      const early = c.lt < 2;
      return (
        <group>
          <Hero
            who="darma"
            pos={pp}
            yaw={-0.35}
            s={0.8}
            t={c.t}
            emote={early ? 'smile' : 'worry'}
            talk={c.speak}
            rh={pointAt(pp, 0.8, early ? [-3.2, 1.0, -2.6] : [2.6, 1.6, -2.6])}
            rPole={[0, 1, 0.2]}
            lhL={[0.8, 1.3, 0.2]}
            look={early ? [9.6, 2, -2] : [15.4, 2.5, -2]}
          />
          <Hero
            who="sekar"
            pos={sp}
            yaw={0.35}
            s={0.74}
            t={c.t}
            emote={early ? 'grin' : 'wow'}
            lhL={[0.9, 3.4 + 0.25 * Math.sin(c.t * 5), 0.2]}
            rhL={[-0.8, 1.4, 0.2]}
            look={[11, 2, -2]}
          />
        </group>
      );
    },
  },
  /* 10 — air tumpah ke bak saluran */
  {
    label: 'AIR TUMPAH DI ATAS',
    zone: 'A',
    rig: true,
    cam: { from: [-1.2, 1.7, 6.2], to: [1.8, 2.6, 5.6], lookFrom: [2.9, 3.1, -0.3], lookTo: [3.3, 3.0, -0.5], fov: [36, 36] },
    lines: [
      { at: 3, text: 'Di atas, air tumpah ke bak saluran.' },
      { at: 63, text: 'Satu putaran, satu tegukan air baru.' },
    ],
    scene: (c) => (
      <group>
        <Hero
          who="darma"
          pos={darmaA}
          yaw={darmaYaw}
          s={DS}
          t={c.t}
          emote="grin"
          rh={crankArm(c)}
          rPole={[0, -1, 0.2]}
          lhL={[0.72, 1.5, 0.15]}
        />
        <Hero
          who="sekar"
          pos={[5.9, 2.4, -1.6]}
          yaw={-0.9}
          s={0.7}
          t={c.t}
          emote="grin"
          lift={Math.abs(Math.sin(c.t * 5)) * 0.25}
          lhL={[0.9, 3.6, 0.2]}
          rhL={[-0.9, 3.6, 0.2]}
          rPole={[-1, 0.2, 0]}
          lPole={[1, 0.2, 0]}
        />
      </group>
    ),
  },
  /* 11 — saluran irigasi mengalir */
  {
    label: 'SALURAN IRIGASI',
    zone: 'S',
    cam: { from: [-14, 2.4, 3.6], to: [-2, 2.4, 3.6], lookFrom: [-7, 0.8, -3], lookTo: [5, 0.8, -3], fov: [40, 40] },
    lines: [
      { at: 3, text: 'Air mengalir menyusuri saluran irigasi.' },
      { at: 63, text: 'Tanpa pompa, tanpa listrik sama sekali.' },
    ],
    scene: (c) => {
      const x = lerp(-8, 3, c.p);
      const wk = c.lt * 9;
      return (
        <group>
          <Hero
            who="sekar"
            pos={[x, 0, -1.5]}
            yaw={Math.PI / 2}
            s={0.72}
            t={c.t}
            walk={wk}
            emote="grin"
            lhL={[0.5, 2.9, 0.4]}
            lift={0}
          />
          <Hero
            who="darma"
            pos={[7, 0, -1.4]}
            yaw={-0.6}
            s={0.8}
            t={c.t}
            emote="grin"
            lift={Math.abs(Math.sin(c.t * 5)) * 0.2}
            lhL={[0.9, 3.4, 0.2]}
            rhL={[-0.9, 3.4, 0.2]}
            rPole={[-1, 0.2, 0]}
            lPole={[1, 0.2, 0]}
          />
        </group>
      );
    },
  },
  /* 12 — sawah tergenang, padi tegak */
  {
    label: 'SAWAH BASAH',
    zone: 'S',
    cam: { from: [5, 2.5, 13], to: [-1, 6.5, 17], lookFrom: [0, 1.0, -3], lookTo: [0, 1.2, -4], fov: [46, 50] },
    lines: [
      { at: 3, text: 'Petak demi petak sawah mulai tergenang.' },
      { at: 63, text: 'Padi yang layu berdiri tegak lagi.' },
    ],
    scene: (c) => (
      <group>
        <Hero
          who="sekar"
          pos={[-2.6, 0, 1.2]}
          yaw={0.3}
          s={0.78}
          t={c.t}
          emote="grin"
          lift={Math.abs(Math.sin(c.t * 5.5)) * 0.35}
          lhL={[0.9, 3.7, 0.2]}
          rhL={[-0.9, 3.7, 0.2]}
          rPole={[-1, 0.2, 0]}
          lPole={[1, 0.2, 0]}
        />
        <Hero
          who="darma"
          pos={[2.2, 0, 0.8]}
          yaw={-0.3}
          s={0.85}
          t={c.t}
          emote="grin"
          talk={c.speak}
          lift={Math.abs(Math.sin(c.t * 5.5 + 1)) * 0.3}
          lhL={[0.9, 3.7, 0.2]}
          rhL={[-0.9, 3.7, 0.2]}
          rPole={[-1, 0.2, 0]}
          lPole={[1, 0.2, 0]}
        />
      </group>
    ),
  },
  /* 13 — kincir angin & kerbau */
  {
    label: 'TENAGA LAIN',
    zone: 'K',
    cam: { from: [-12, 3.0, 10], to: [11, 3.0, 9], lookFrom: [-6, 4, -4], lookTo: [9, 1.4, -3], fov: [46, 46] },
    lines: [
      { at: 3, text: 'Engkolnya bisa diganti dengan kincir angin.' },
      { at: 63, text: 'Atau kerbau yang berjalan memutar palang.' },
    ],
    scene: (c) => {
      const cx = 9;
      const cz = -3;
      const ang = 0.35 + c.lt * 0.72;
      const kr = 2.7;
      const kpos: V3 = [cx + kr * Math.cos(ang), 0, cz + kr * Math.sin(ang)];
      const yawK = Math.atan2(-Math.cos(ang), -Math.sin(ang));
      const sa = ang - 0.55;
      const spos: V3 = [cx + 2.3 * Math.cos(sa), 0, cz + 2.3 * Math.sin(sa)];
      const yawS = Math.atan2(-Math.cos(sa), -Math.sin(sa));
      // tangan Sekar memegang palang (pada jari-jari 2.3, sudut sa+0.3)
      const hand: V3 = [cx + 2.1 * Math.cos(sa + 0.4), 1.55, cz + 2.1 * Math.sin(sa + 0.4)];
      const pp: V3 = [-3.4, 0, 1.4];
      return (
        <group>
          <Kerbau pos={kpos} yawY={yawK} walk={c.lt * 5.5} />
          <Hero who="sekar" pos={spos} yaw={yawS} s={0.72} t={c.t} walk={c.lt * 5.5 + 1} emote="grin" rh={hand} rPole={[0, -1, 0]} />
          <Hero
            who="darma"
            pos={pp}
            yaw={0.3}
            s={0.82}
            t={c.t}
            emote="wow"
            talk={c.speak}
            rh={pointAt(pp, 0.82, [-2.6, 5.2, -5.4])}
            rPole={[-0.3, 1, 0]}
            lhL={[0.8, 1.3, 0.2]}
            look={[-6, 7, -4]}
          />
        </group>
      );
    },
  },
  /* 14 — Lembah Sungai Nil */
  {
    label: 'DARI LEMBAH NIL',
    zone: 'E',
    cam: { from: [-6, 3.4, 9], to: [3, 3.8, 9.5], lookFrom: [0, 2.4, -6], lookTo: [1, 3.0, -10], fov: [44, 44] },
    lines: [
      { at: 3, text: 'Petani sungai Nil memakainya berabad-abad.' },
      { at: 63, text: 'Konon ditemukan Archimedes di Yunani kuno.' },
    ],
    scene: (c) => {
      const ph = c.lt * 3.6 + 2;
      const grip = crankGrip(RIG_E, ph);
      const pp: V3 = [6.5, 1.4, 2.4];
      return (
        <group>
          <Hero who="sekar" pos={[2.8, 1.4, 0.8]} yaw={-1.45} s={0.66} t={c.t} emote="grin" rh={grip} rPole={[0, -1, 0.3]} lhL={[0.75, 1.5, 0.15]} />
          <Hero
            who="darma"
            pos={pp}
            yaw={-0.2}
            s={0.8}
            t={c.t}
            emote="wow"
            talk={c.speak}
            rh={pointAt(pp, 0.8, [-0.5, 0.35, -1])}
            rPole={[-0.3, 1, 0]}
            lhL={[0.8, 1.3, 0.2]}
            look={[0, 8, -60]}
          />
        </group>
      );
    },
  },
  /* 15 — penutup, emas sore */
  {
    label: 'AIR NAIK!',
    zone: 'A',
    golden: true,
    rig: true,
    cam: { from: [-4, 3.6, 12.5], to: [-13, 8.5, 24], lookFrom: [2.2, 3.2, 0], lookTo: [3, 3.0, -4], fov: [46, 44] },
    lines: [
      { at: 3, text: 'Satu putaran ulir, satu kantong air.' },
      { at: 63, text: 'Begitulah sekrup mengangkat air ke atas.' },
    ],
    scene: (c) => (
      <group>
        <Hero
          who="darma"
          pos={darmaA}
          yaw={darmaYaw}
          s={DS}
          t={c.t}
          emote="grin"
          talk={c.speak}
          lift={Math.abs(Math.sin(c.t * 3)) * 0.06}
          rh={crankArm(c)}
          rPole={[0, -1, 0.2]}
          lhL={[0.9, 3.7, 0.2]}
        />
        <Hero
          who="sekar"
          pos={[6.2, 2.4, -0.6]}
          yaw={-0.7}
          s={0.7}
          t={c.t}
          emote="grin"
          lift={Math.abs(Math.sin(c.t * 5.5)) * 0.4}
          lhL={[0.9, 3.7, 0.2]}
          rhL={[-0.9, 3.7, 0.2]}
          rPole={[-1, 0.2, 0]}
          lPole={[1, 0.2, 0]}
        />
      </group>
    ),
  },
];

/* ============================================================================================
   KAMERA, KONTEKS, OVERLAY
   ========================================================================================== */
const CamRig: React.FC<{ pos: V3; target: V3; fov: number }> = ({ pos, target, fov }) => {
  const { camera } = useThree();
  useLayoutEffect(() => {
    camera.position.set(pos[0], pos[1], pos[2]);
    camera.lookAt(target[0], target[1], target[2]);
    const c = camera as THREE.PerspectiveCamera;
    c.fov = fov;
    c.near = 0.3;
    c.far = 900;
    c.updateProjectionMatrix();
    camera.updateMatrixWorld();
  });
  return null;
};

function makeCtx(f: number): Ctx {
  const i = Math.min(N_TAKES - 1, Math.floor(f / TAKE_FRAMES));
  const lf = f - i * TAKE_FRAMES;
  const t = f / FPS;
  const phi = crankPhi(t);
  const lines = TAKES[i].lines;
  const speak = lines.some((l) => lf >= l.at && lf < l.at + 54);
  return {
    f,
    t,
    lf,
    lt: lf / FPS,
    p: lf / (TAKE_FRAMES - 1),
    i,
    wet: smooth(42, 47.5, t),
    phi,
    front: ZW_A + (phi * RIG_A.pitch) / (2 * Math.PI),
    spill: smooth(PHI_SPILL, PHI_SPILL + 3, phi),
    speak,
  };
}

const FONT = '"Arial Black","Arial","Liberation Sans","Helvetica Neue",Helvetica,sans-serif';
let _cv: CanvasRenderingContext2D | null = null;
function fitFont(text: string, maxW: number, maxPx: number, weight = 900): number {
  const per = text.length * 0.7; // cadangan konservatif (em)
  if (typeof document === 'undefined') return Math.min(maxPx, maxW / per);
  if (!_cv) _cv = document.createElement('canvas').getContext('2d');
  if (!_cv) return Math.min(maxPx, maxW / per);
  _cv.font = `${weight} 100px ${FONT}`;
  const w100 = _cv.measureText(text).width;
  return Math.min(maxPx, (100 * maxW) / Math.max(w100, 1));
}

const Overlay: React.FC<{ take: TakeDef; lf: number; i: number }> = ({ take, lf, i }) => {
  let cur = -1;
  take.lines.forEach((l, k) => {
    if (lf >= l.at) cur = k;
  });
  const line = cur >= 0 ? take.lines[cur] : null;
  const local = line ? lf - line.at : 0;
  const k = clamp(local / 6);
  const pop = 0.9 + 0.1 * (1 - Math.pow(1 - k, 3)) + 0.03 * Math.sin(k * Math.PI);
  const capFs = line ? fitFont(line.text, 900, 58) : 40;
  const chipFs = fitFont(take.label, 560, 36);
  return (
    <AbsoluteFill style={{ pointerEvents: 'none' }}>
      <div style={{ position: 'absolute', left: 0, right: 0, top: 190, display: 'flex', justifyContent: 'center' }}>
        <div
          style={{
            background: '#ffe14d',
            border: '6px solid #111',
            borderRadius: 999,
            padding: '12px 34px',
            boxShadow: '0 7px 0 #111',
            fontFamily: FONT,
            fontWeight: 900,
            fontSize: chipFs,
            color: '#111',
            whiteSpace: 'nowrap',
          }}
        >
          {`${i + 1}/15 · ${take.label}`}
        </div>
      </div>
      {line && (
        <div style={{ position: 'absolute', left: 0, right: 0, top: 1300, display: 'flex', justifyContent: 'center' }}>
          <div
            style={{
              background: '#fffbe8',
              border: '8px solid #111',
              borderRadius: 40,
              padding: '22px 36px',
              boxShadow: '0 10px 0 #111',
              transform: `scale(${pop})`,
              opacity: clamp(local / 3),
              fontFamily: FONT,
              fontWeight: 900,
              fontSize: capFs,
              lineHeight: 1.1,
              color: '#111',
              whiteSpace: 'nowrap',
              maxWidth: 1040,
            }}
          >
            {line.text}
          </div>
        </div>
      )}
    </AbsoluteFill>
  );
};

/* ============================================================================================
   KOMPOSISI
   ========================================================================================== */
const Short: React.FC = () => {
  const frame = useCurrentFrame();
  const c = makeCtx(frame);
  const take = TAKES[c.i];
  const off = ZP[take.zone];
  const e = easeIO(c.p);
  const cp = lerp3(take.cam.from, take.cam.to, e);
  const ct = lerp3(take.cam.lookFrom, take.cam.lookTo, e);
  const fov = lerp(take.cam.fov[0], take.cam.fov[1], e);
  const sway = 0.03;
  const camPos: V3 = [cp[0] + off[0] + sway * Math.sin(c.t * 1.7), cp[1] + off[1] + sway * Math.sin(c.t * 2.3), cp[2] + off[2]];
  const camTgt: V3 = [ct[0] + off[0], ct[1] + off[1], ct[2] + off[2]];

  return (
    <AbsoluteFill style={{ backgroundColor: '#cfe8fb' }}>
      <ThreeCanvas width={W} height={H} flat camera={{ fov: 45, near: 0.3, far: 900, position: [0, 3, 10] }}>
        <CamRig pos={camPos} target={camTgt} fov={fov} />
        <group position={off}>
          {take.zone === 'S' && <ZoneS c={c} />}
          {take.zone === 'A' && <ZoneA c={c} rig={!!take.rig} golden={!!take.golden} />}
          {take.zone === 'W' && <ZoneW c={c} />}
          {take.zone === 'K' && <ZoneK c={c} />}
          {take.zone === 'E' && <ZoneE c={c} />}
          {take.scene(c)}
        </group>
      </ThreeCanvas>
      <Overlay take={take} lf={c.lf} i={c.i} />
    </AbsoluteFill>
  );
};

export const RemotionRoot: React.FC = () => (
  <Composition id="Short" component={Short} durationInFrames={TOTAL} fps={FPS} width={W} height={H} />
);

registerRoot(RemotionRoot);
export default Short;
