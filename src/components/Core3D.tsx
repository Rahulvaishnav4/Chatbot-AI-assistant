import { Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { Canvas, useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import gsap from 'gsap';
import type { CoreState } from '../types';
import { DomFallbackOrb } from './CoreFallback';

/* VICTUS 3D AI companion — a glossy gradient "head" (deep blue -> violet ->
   sky) with a dark glass visor, expressive glowing eyes and mouth, a star
   emblem on its forehead, floating hands, an antenna and a satellite
   buddy orb. All core logic stays in App/engine/voice; this component is
   purely presentational and driven by the existing CoreState + hero /
   attentive flags.
   Behaviour, all state-driven and smoothly lerped:
     idle       — GSAP roaming: glides around the whole stage, leans into
                  travel, blinks, looks at the pointer, periodic tricks
     listening  — drifts upstage, eyes widen and track you, hands cup up
     thinking   — glides aside, eyes glance up-left and narrow, hand to chin
     responding — centres, mouth talks in speech rhythm, happy bounce
     error      — sinks, dims to a rose tint, flat mouth
   GSAP animates plain proxy objects (roam position / lean / blink / tap
   hop) and useFrame applies them to the 3D groups — no React re-renders,
   comp-friendly. One context, capped DPR, DOM fallback. */

const STATE_STYLE: Record<CoreState, { label: string; energy: number; glow: number; hue: number; spin: number; rose: number }> = {
  idle: { label: 'Idle — calm', energy: 0.25, glow: 0.85, hue: 0, spin: 0.15, rose: 0 },
  listening: { label: 'Listening', energy: 1.0, glow: 1.35, hue: 0.25, spin: 0.4, rose: 0 },
  thinking: { label: 'Thinking', energy: 1.35, glow: 1.2, hue: 0.75, spin: 1.6, rose: 0 },
  responding: { label: 'Responding', energy: 0.9, glow: 1.3, hue: 0.4, spin: 0.5, rose: 0 },
  error: { label: 'Error', energy: 0.15, glow: 0.45, hue: 0.1, spin: 0.05, rose: 1 },
};

type WanderMode = 'idle' | 'flip' | 'spin' | 'bobble' | 'twirl';

const ORB_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uEnergy;
  varying vec3 vPos;
  varying vec3 vNormalW;
  varying vec3 vViewW;
  void main(){
    vPos = position;
    float ripple = sin(position.x * 9.0 + uTime * 5.0)
                 + sin(position.y * 8.0 - uTime * 4.0)
                 + sin(position.z * 9.0 + uTime * 4.2);
    vec3 p = position + normal * ripple * 0.006 * uEnergy;
    vec4 wp = modelMatrix * vec4(p, 1.0);
    vNormalW = normalize(mat3(modelMatrix) * normal);
    vViewW = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const ORB_FRAG = /* glsl */ `
  uniform float uTime;
  uniform float uGlow;
  uniform float uHue;
  uniform float uRose;
  varying vec3 vPos;
  varying vec3 vNormalW;
  varying vec3 vViewW;
  void main(){
    vec3 dir = normalize(vPos);
    vec3 n = normalize(vNormalW);
    vec3 v = normalize(vViewW);
    float g = dir.y * 0.5 + 0.5;
    float band = 0.5 + 0.5 * sin(dir.x * 2.2 + dir.y * 3.0 - uTime * 0.7);
    vec3 deep = vec3(0.10, 0.16, 0.55);
    vec3 mid = vec3(0.32, 0.36, 0.95);
    vec3 top = vec3(0.55, 0.78, 1.0);
    vec3 col = mix(deep, mid, smoothstep(0.05, 0.55, g));
    col = mix(col, top, smoothstep(0.55, 0.95, g));
    col += vec3(0.45, 0.35, 0.9) * band * 0.18 * (0.5 + uHue);
    col = mix(col, vec3(col.b, col.r, col.g), uHue * 0.30);
    /* inner core glow toward the camera + a slow diagonal glass streak */
    float coreGlow = pow(max(dot(n, v), 0.0), 2.0);
    col += vec3(0.35, 0.5, 1.0) * coreGlow * 0.16 * uGlow;
    float streak = pow(max(0.0, 1.0 - abs(dir.x * 0.8 + dir.y * 0.6 - sin(uTime * 0.5) * 0.35)), 6.0);
    col += vec3(0.55, 0.65, 1.0) * streak * 0.07;
    vec3 lightDir = normalize(vec3(-0.45, 0.65, 0.75));
    float spec = pow(max(dot(n, lightDir), 0.0), 140.0) * 0.75;
    float fres = pow(1.0 - abs(dot(n, v)), 2.6);
    col += vec3(1.0) * spec;
    col += mix(vec3(0.62, 0.78, 1.0), vec3(0.78, 0.68, 1.0), uHue) * fres * (0.55 * uGlow);
    float lum = dot(col, vec3(0.333));
    col = mix(col, vec3(lum * 1.05, lum * 0.55, lum * 0.68), uRose * 0.75);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const SHELL_VERT = /* glsl */ `
  varying vec3 vNormal;
  varying vec3 vView;
  void main(){
    vec4 mv = modelViewMatrix * vec4(position, 1.0);
    vNormal = normalize(normalMatrix * normal);
    vView = normalize(-mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const SHELL_FRAG = /* glsl */ `
  uniform float uGlow;
  uniform float uTime;
  varying vec3 vNormal;
  varying vec3 vView;
  void main(){
    float fres = pow(1.0 - abs(dot(normalize(vNormal), normalize(vView))), 3.0);
    float shimmer = 0.92 + 0.08 * sin(uTime * 0.7 + vNormal.y * 6.0);
    gl_FragColor = vec4(vec3(0.55, 0.72, 1.0), fres * 0.4 * uGlow * shimmer);
  }
`;

/* Four-point star sparkle shape (✦) as flat geometry. */
function makeStarGeometry(): THREE.ShapeGeometry {
  const shape = new THREE.Shape();
  const R = 0.3;
  const r = 0.075;
  for (let i = 0; i < 8; i++) {
    const angle = (i / 8) * Math.PI * 2 - Math.PI / 2;
    const radius = i % 2 === 0 ? R : r;
    const x = Math.cos(angle) * radius;
    const y = Math.sin(angle) * radius;
    if (i === 0) shape.moveTo(x, y);
    else {
      const prevAngle = ((i - 1) / 8) * Math.PI * 2 - Math.PI / 2;
      const prevRadius = (i - 1) % 2 === 0 ? R : r;
      const midAngle = (prevAngle + angle) / 2;
      const midRadius = prevRadius * 0.45 + radius * 0.45;
      shape.quadraticCurveTo(Math.cos(midAngle) * midRadius, Math.sin(midAngle) * midRadius, x, y);
    }
  }
  shape.closePath();
  return new THREE.ShapeGeometry(shape, 24);
}

function webglAvailable(): boolean {
  try {
    const c = document.createElement('canvas');
    const gl = c.getContext('webgl2', { failIfMajorPerformanceCaveat: true }) ?? c.getContext('webgl', { failIfMajorPerformanceCaveat: true });
    return !!gl;
  } catch { return false; }
}

function Orb({ state, reduced, hero, attentive }: { state: CoreState; reduced: boolean; hero: boolean; attentive: boolean }) {
  const root = useRef<THREE.Group>(null!);
  const orbMesh = useRef<THREE.Mesh>(null!);
  const ring1 = useRef<THREE.Group>(null!);
  const ring2 = useRef<THREE.Group>(null!);
  const ringMat1 = useRef<THREE.MeshBasicMaterial>(null!);
  const ringMat2 = useRef<THREE.MeshBasicMaterial>(null!);
  const star = useRef<THREE.Mesh>(null!);
  const face = useRef<THREE.Group>(null!);
  const eyeL = useRef<THREE.Mesh>(null!);
  const eyeR = useRef<THREE.Mesh>(null!);
  const eyeMatL = useRef<THREE.MeshBasicMaterial>(null!);
  const eyeMatR = useRef<THREE.MeshBasicMaterial>(null!);
  const mouth = useRef<THREE.Mesh>(null!);
  const mouthMat = useRef<THREE.MeshBasicMaterial>(null!);
  const cheekL = useRef<THREE.Mesh>(null!);
  const cheekR = useRef<THREE.Mesh>(null!);
  const handL = useRef<THREE.Mesh>(null!);
  const handR = useRef<THREE.Mesh>(null!);
  const satellite = useRef<THREE.Group>(null!);
  const antenna = useRef<THREE.Group>(null!);
  const coreMat = useRef<THREE.ShaderMaterial>(null!);
  const shellMat = useRef<THREE.ShaderMaterial>(null!);
  const farStarsRef = useRef<THREE.Points>(null!);
  const flow = useRef(0);
  const cur = useRef({ energy: STATE_STYLE.idle.energy, glow: STATE_STYLE.idle.glow, hue: 0, spin: STATE_STYLE.idle.spin, rose: 0 });
  const wander = useRef<{ targetX: number; targetY: number; nextAt: number; mode: WanderMode; modeStart: number; modeDur: number; peekDir: number; flipDir: number; spinDir: number }>({
    targetX: 0, targetY: -0.15, nextAt: 4, mode: 'idle', modeStart: 0, modeDur: 1.6, peekDir: 1, flipDir: 1, spinDir: 1,
  });
  const wanderX = useRef(0);
  const wanderY = useRef(-0.15);
  /* GSAP-driven proxies (tweened, then applied in useFrame) */
  const roamPos = useRef({ x: 0, y: -0.15 });
  const roamVel = useRef({ x: 0, y: 0 });
  const blink = useRef({ v: 0 });
  const tapHop = useRef({ v: 0 });
  const roamTween = useRef<gsap.core.Tween | null>(null);
  const roamCall = useRef<gsap.core.Tween | null>(null);
  const roamRun = useRef(0);
  const boundsRef = useRef({ w: 5, h: 3.4 });
  const mouthCur = useRef({ x: 1, y: 0.8 });
  const leanCur = useRef(0);
  const eyeLook = useRef({ x: 0, y: 0 });
  const yawCur = useRef(0);
  const tapPending = useRef(false);
  const tapStart = useRef(-10);
  const attentiveCur = useRef(0);
  const tmpQ = useRef(new THREE.Quaternion());
  const tmpQ2 = useRef(new THREE.Quaternion());
  const Z_AXIS = useRef(new THREE.Vector3(0, 0, 1));

  const uniforms = useMemo(() => ({
    uTime: { value: 0 },
    uEnergy: { value: STATE_STYLE.idle.energy },
    uGlow: { value: STATE_STYLE.idle.glow },
    uHue: { value: 0 },
    uRose: { value: 0 },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  const shellUniforms = useMemo(() => ({
    uTime: { value: 0 },
    uGlow: { value: STATE_STYLE.idle.glow },
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), []);

  const starGeometry = useMemo(() => makeStarGeometry(), []);

  const softTex = useMemo(() => {
    const c = document.createElement('canvas');
    c.width = c.height = 64;
    const ctx = c.getContext('2d')!;
    const grad = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
    grad.addColorStop(0, 'rgba(255,255,255,1)');
    grad.addColorStop(0.4, 'rgba(255,255,255,0.6)');
    grad.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 64);
    return new THREE.CanvasTexture(c);
  }, []);

  const dust = useMemo(() => {
    const count = 200;
    const pos = new Float32Array(count * 3);
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      v.randomDirection().multiplyScalar(1.6 + Math.random() * 1.2);
      pos.set([v.x, v.y, v.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    return g;
  }, []);

  const farStars = useMemo(() => {
    const count = 500;
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const palette = ['#93c5fd', '#c4b5fd', '#ffffff', '#7dd3fc'].map((c) => new THREE.Color(c));
    const v = new THREE.Vector3();
    for (let i = 0; i < count; i++) {
      do { v.randomDirection(); } while (v.z > 0.55);
      v.multiplyScalar(3.2 + Math.random() * 3.0);
      pos.set([v.x, v.y, v.z], i * 3);
      const c = palette[(Math.random() * palette.length) | 0];
      col.set([c.r, c.g, c.b], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return g;
  }, []);

  /* Dispose manually-created GPU resources on unmount (threejs skill). */
  useEffect(() => () => {
    starGeometry.dispose();
    softTex.dispose();
    dust.dispose();
    farStars.dispose();
    uniforms.uTime.value = 0;
  }, [starGeometry, softTex, dust, farStars, uniforms]);

  /* ---- GSAP: blink loop (drives blink.v, applied to eyes in useFrame) ---- */
  useEffect(() => {
    if (reduced) { blink.current.v = 0; return; }
    let alive = true;
    let call: gsap.core.Tween;
    const cycle = () => {
      if (!alive) return;
      gsap.to(blink.current, {
        v: 1, duration: 0.07, ease: 'power1.in', yoyo: true, repeat: 1,
        onComplete: () => { if (alive) call = gsap.delayedCall(2.1 + Math.random() * 3.2, cycle); },
      });
    };
    call = gsap.delayedCall(1.4 + Math.random() * 2, cycle);
    return () => { alive = false; call?.kill(); gsap.killTweensOf(blink.current); };
  }, [reduced]);

  /* ---- GSAP: roaming + state anchors. Tweens roamPos; useFrame reads it.
     Idle (not typing): endless glide to random points across the visible
     stage, leaning into travel. Typing/listening/thinking/responding/
     error: tween to a state anchor and stay purposeful. ---- */
  useEffect(() => {
    const run = ++roamRun.current;
    roamTween.current?.kill();
    roamCall.current?.kill();
    const BASE_Y = -0.15;
    const bounds = () => {
      const { w, h } = boundsRef.current;
      return {
        xMax: Math.max(0, w / 2 - 1.45),
        yMax: Math.max(0.12, h / 2 - 1.3),
      };
    };
    const glideTo = (x: number, y: number, dur: number, ease = 'power2.inOut', onDone?: () => void) => {
      const from = { x: roamPos.current.x, y: roamPos.current.y };
      roamTween.current = gsap.to(roamPos.current, {
        x, y, duration: dur, ease,
        onUpdate: () => {
          roamVel.current.x = roamPos.current.x - from.x;
          roamVel.current.y = roamPos.current.y - from.y;
          from.x = roamPos.current.x; from.y = roamPos.current.y;
        },
        onComplete: () => { roamVel.current.x = 0; roamVel.current.y = 0; onDone?.(); },
      });
      return roamTween.current;
    };
    if (reduced) { glideTo(0, BASE_Y, 0.01); return; }
    if (state !== 'idle' || attentive) {
      const { xMax } = bounds();
      const anchor = state === 'listening'
        ? { x: xMax * 0.12, y: BASE_Y + 0.22 }
        : state === 'thinking'
          ? { x: -xMax * 0.38, y: BASE_Y + 0.3 }
          : state === 'responding'
            ? { x: 0, y: BASE_Y + 0.1 }
            : state === 'error'
              ? { x: 0, y: BASE_Y - 0.28 }
              : { x: xMax * 0.15, y: BASE_Y + 0.34 }; // attentive idle: perk upstage
      glideTo(anchor.x, anchor.y, state === 'error' ? 0.55 : 0.95, 'power3.out');
      return;
    }
    const step = () => {
      if (roamRun.current !== run) return;
      const { xMax, yMax } = bounds();
      const tx = (Math.random() * 2 - 1) * xMax;
      const ty = BASE_Y + (Math.random() * 2 - 1) * yMax * (hero ? 1 : 0.72);
      const dist = Math.hypot(tx - roamPos.current.x, ty - roamPos.current.y);
      glideTo(tx, ty, Math.min(3.4, Math.max(1.5, dist * 0.85)), 'power2.inOut', () => {
        if (roamRun.current !== run) return;
        roamCall.current = gsap.delayedCall(0.7 + Math.random() * 2.4, step);
      });
    };
    roamCall.current = gsap.delayedCall(0.25, step);
    return () => { roamTween.current?.kill(); roamCall.current?.kill(); };
  }, [state, hero, attentive, reduced]);

  useFrame((st, delta) => {
    if (document.visibilityState !== 'visible') return;
    boundsRef.current = { w: st.viewport.width, h: st.viewport.height };
    const t = st.clock.elapsedTime;
    if (!reduced) flow.current += delta * (0.35 + cur.current.spin * 0.35);
    const ft = flow.current;
    const target = STATE_STYLE[state];
    const k = reduced ? 1 : Math.min(1, delta * 3.2);
    const c = cur.current;
    c.energy += (target.energy - c.energy) * k;
    c.glow += (target.glow - c.glow) * k;
    c.hue += (target.hue - c.hue) * k;
    c.spin += (target.spin - c.spin) * k;
    c.rose += (target.rose - c.rose) * k;
    attentiveCur.current += ((attentive ? 1 : 0) - attentiveCur.current) * Math.min(1, delta * 6);
    if (tapPending.current) { tapPending.current = false; tapStart.current = t; }
    const tapP = reduced ? 1 : Math.min(1, Math.max(0, (t - tapStart.current) / 1.1));
    const tapEnv = tapP < 1 ? Math.sin(tapP * Math.PI) : 0;

    /* --- in-place tricks (idle only): flip / spin / bobble / star twirl,
       layered on top of the GSAP roam position (glide + trick = alive). --- */
    const w = wander.current;
    const BASE_Y = -0.15;
    if (!reduced && state === 'idle' && t >= w.nextAt) {
      const r = Math.random();
      w.modeStart = t;
      if (r < 0.3) { w.mode = 'flip'; w.modeDur = 0.95; w.flipDir = Math.random() < 0.5 ? -1 : 1; }
      else if (r < 0.55) { w.mode = 'spin'; w.modeDur = 1.15; w.spinDir = Math.random() < 0.5 ? -1 : 1; }
      else if (r < 0.8) { w.mode = 'bobble'; w.modeDur = 1.1; }
      else { w.mode = 'twirl'; w.modeDur = 1.4; }
      w.nextAt = t + w.modeDur + 4 + Math.random() * 6;
    }
    /* GSAP owns the roam position; copy it in (already smoothly tweened). */
    wanderX.current = roamPos.current.x;
    wanderY.current = roamPos.current.y;
    let hopY = 0; let flipZ = 0; let spinExtra = 0; let peekEnv = 0; let twirlExtra = 0; let ringFlare = 0;
    if (!reduced && w.mode !== 'idle') {
      const p = Math.min(1, (t - w.modeStart) / w.modeDur);
      if (w.mode === 'flip') {
        const e = 1 - Math.pow(1 - p, 3);
        flipZ = e * Math.PI * 2 * w.flipDir;
        hopY = Math.sin(p * Math.PI) * 0.13;
      } else if (w.mode === 'spin') {
        const e = p < 0.5 ? 2 * p * p : 1 - Math.pow(-2 * p + 2, 2) / 2;
        spinExtra = e * Math.PI * 2 * w.spinDir;
      } else if (w.mode === 'twirl') {
        const e = 1 - Math.pow(1 - p, 3);
        twirlExtra = e * Math.PI * 2;
        ringFlare = Math.sin(p * Math.PI) * 0.16;
      } else if (w.mode === 'bobble') {
        hopY = Math.abs(Math.sin(p * Math.PI * 2)) * 0.06 * (1 - p * 0.4);
      }
      if (p >= 1) w.mode = 'idle';
    }

    /* --- orb motion: float, breathe, speech pulse --- */
    const breathe = 1 + Math.sin(ft * 2.2) * (state === 'thinking' ? 0.028 : 0.016);
    const speakPulse = state === 'responding' && !reduced ? Math.sin(ft * 15) * 0.012 + Math.sin(ft * 7.3) * 0.01 : 0;
    orbMesh.current.scale.setScalar(breathe + speakPulse + tapEnv * 0.05);
    orbMesh.current.rotation.y = ft * 0.35;
    star.current.rotation.z = 0; // billboarded below; slow spin applied via quaternion
    const starPulse = 1 + (reduced ? 0 : Math.sin(ft * 3) * 0.07) + tapEnv * 0.35 + (state === 'listening' ? Math.sin(ft * 6) * 0.06 : 0);
    star.current.scale.setScalar(starPulse * 0.62);

    /* rings: slow counter-rotation with gentle tilt sway, listening pulse, twirl flare */
    const ringPulse = (state === 'listening' && !reduced ? 1 + Math.sin(ft * 5) * 0.045 : 1 + (reduced ? 0 : Math.sin(ft * 1.4) * 0.015)) + ringFlare;
    ring1.current.rotation.z = ft * 0.18 * (0.4 + c.spin);
    ring1.current.rotation.x = 0.1 + (reduced ? 0 : Math.sin(ft * 0.6) * 0.07);
    ring1.current.rotation.y = -0.06 + (reduced ? 0 : Math.cos(ft * 0.45) * 0.05);
    ring1.current.scale.setScalar(ringPulse);
    ring2.current.rotation.z = -ft * 0.12 * (0.4 + c.spin);
    ring2.current.rotation.x = 0.16 + (reduced ? 0 : Math.sin(ft * 0.5 + 1) * 0.06);
    ring2.current.scale.setScalar(1 + (ringPulse - 1) * 0.6);
    if (ringMat1.current) ringMat1.current.opacity = 0.22 + c.glow * 0.14 + tapEnv * 0.2;
    if (ringMat2.current) ringMat2.current.opacity = 0.1 + c.glow * 0.08 + tapEnv * 0.12;

    /* shader uniforms */
    if (coreMat.current) {
      const u = coreMat.current.uniforms;
      u.uTime.value = ft;
      u.uEnergy.value = c.energy;
      u.uGlow.value = c.glow + tapEnv * 0.7;
      u.uHue.value = c.hue;
      u.uRose.value = c.rose;
    }
    if (shellMat.current) {
      shellMat.current.uniforms.uTime.value = ft;
      shellMat.current.uniforms.uGlow.value = c.glow;
    }

    /* star billboards to camera (parent-compensated) + slow spin + tap twirl */
    root.current.getWorldQuaternion(tmpQ.current).invert();
    tmpQ2.current.setFromAxisAngle(Z_AXIS.current, ft * 0.25 + twirlExtra + tapEnv * 2.2);
    star.current.quaternion.copy(tmpQ.current).multiply(st.camera.quaternion).multiply(tmpQ2.current);

    /* --- face: eyes look/track/blink, mouth talks, cheeks blush --- */
    {
      const lookTx = state === 'thinking'
        ? -0.055 + Math.sin(ft * 0.9) * 0.02
        : state === 'listening' || state === 'idle'
          ? st.pointer.x * 0.07
          : 0;
      const lookTy = state === 'thinking'
        ? 0.055
        : state === 'listening' || state === 'idle'
          ? -st.pointer.y * 0.045
          : 0.01;
      const lk = Math.min(1, delta * 7);
      eyeLook.current.x += (lookTx - eyeLook.current.x) * lk;
      eyeLook.current.y += (lookTy - eyeLook.current.y) * lk;
      if (face.current) face.current.position.set(eyeLook.current.x, 0.02 + eyeLook.current.y, 0);
      const blinkF = 1 - blink.current.v * 0.92;
      const widen = state === 'listening' ? 1.28 : state === 'thinking' ? 0.72 : state === 'responding' ? 0.85 : 1;
      const eyeSY = 1.5 * widen * blinkF;
      if (eyeL.current) eyeL.current.scale.set(0.72 * widen, eyeSY, 0.4);
      if (eyeR.current) eyeR.current.scale.set(0.72 * widen, eyeSY, 0.4);
      const eyeCol = new THREE.Color('#e0f2fe').lerp(new THREE.Color('#fda4af'), c.rose);
      if (eyeMatL.current) eyeMatL.current.color.copy(eyeCol);
      if (eyeMatR.current) eyeMatR.current.color.copy(eyeCol);
      /* mouth: smile idle, talk when responding, small o listening, flat thinking/error */
      let mTx = 1; let mTy = 0.8;
      if (state === 'responding' && !reduced) {
        const talk = 0.5 + 0.5 * Math.sin(ft * 13) * Math.sin(ft * 3.7 + 1);
        mTy = 0.35 + talk * 1.05; mTx = 1 + talk * 0.12;
      } else if (state === 'listening') { mTx = 0.55; mTy = 0.55; }
      else if (state === 'thinking' || state === 'error') { mTx = 0.72; mTy = 0.22; }
      const mk = Math.min(1, delta * 10);
      mouthCur.current.x += (mTx - mouthCur.current.x) * mk;
      mouthCur.current.y += (mTy - mouthCur.current.y) * mk;
      if (mouth.current) mouth.current.scale.set(mouthCur.current.x, mouthCur.current.y, 1);
      if (mouthMat.current) mouthMat.current.color.copy(eyeCol);
      const blush = state === 'responding' ? 1 + Math.sin(ft * 6) * 0.18 : 1;
      if (cheekL.current) cheekL.current.scale.setScalar(blush);
      if (cheekR.current) cheekR.current.scale.setScalar(blush);
    }

    /* --- body language: floating hands, antenna sway, satellite buddy --- */
    {
      const bobSpeed = state === 'responding' ? 3.2 : 2;
      const waveY = Math.sin(Math.min(1, tapHop.current.v) * Math.PI) * 0.55;
      const thinkX = state === 'thinking' ? 0.42 : 0; // right hand to chin
      const cupY = state === 'listening' ? 0.34 : 0;
      const lTarget = { x: -1.22, y: -0.42 + Math.sin(ft * bobSpeed) * 0.07 + cupY * 0.6, z: 0.18 };
      const rTarget = {
        x: 1.22 - thinkX - waveY * 0.15,
        y: -0.42 + Math.sin(ft * bobSpeed + 2.1) * 0.07 + cupY + (state === 'thinking' ? 0.52 : 0) + waveY,
        z: 0.28 + waveY * 0.2,
      };
      const hk = Math.min(1, delta * 6);
      if (handL.current) handL.current.position.lerp(new THREE.Vector3(lTarget.x, lTarget.y, lTarget.z), hk);
      if (handR.current) handR.current.position.lerp(new THREE.Vector3(rTarget.x, rTarget.y, rTarget.z), hk);
      if (antenna.current) antenna.current.rotation.z = -0.32 + (reduced ? 0 : Math.sin(ft * 1.7) * 0.1) + Math.max(-0.2, Math.min(0.2, roamVel.current.x * -3));
      if (satellite.current) {
        const a = ft * (0.5 + c.energy * 0.35);
        satellite.current.position.set(Math.cos(a) * 1.62, 0.52 + Math.sin(a * 1.6) * 0.3, Math.sin(a) * 0.55);
        satellite.current.rotation.y = -a;
      }
    }

    /* root: GSAP roam x/y + hop/flip tricks + lean into travel + parallax */
    const tapHopY = Math.sin(Math.min(1, tapHop.current.v) * Math.PI) * 0.32;
    leanCur.current += ((reduced ? 0 : Math.max(-0.2, Math.min(0.2, roamVel.current.x * -4))) - leanCur.current) * Math.min(1, delta * 5);
    root.current.position.x = wanderX.current;
    root.current.position.y = wanderY.current + hopY + tapEnv * 0.16 + tapHopY + (reduced ? 0 : Math.sin(ft * 1.3) * 0.02);
    root.current.rotation.z = flipZ + peekEnv * w.peekDir * 0.05 + leanCur.current;
    yawCur.current += ((reduced ? 0 : st.pointer.x * 0.06) - yawCur.current) * Math.min(1, delta * 3);
    root.current.rotation.y = yawCur.current + spinExtra;
    const lean = state === 'listening' ? 0.045 : state === 'thinking' ? 0.02 : 0;
    const targetLeanX = (reduced ? 0 : -st.pointer.y * 0.03) + lean + attentiveCur.current * 0.1;
    root.current.rotation.x += (targetLeanX - root.current.rotation.x) * Math.min(1, delta * 3);

    farStarsRef.current.rotation.y -= delta * 0.01;
  });

  return (
    <group ref={root} position={[0, -0.15, 0]} onPointerDown={(e) => {
      e.stopPropagation();
      tapPending.current = true;
      /* GSAP tap hop — the satellite buddy does a delighted loop too */
      gsap.killTweensOf(tapHop.current);
      tapHop.current.v = 0;
      gsap.to(tapHop.current, { v: 1, duration: 0.85, ease: 'power2.out' });
    }}>
      {/* soft ground shadow disc */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, -1.06, 0]}>
        <circleGeometry args={[0.62, 48]} />
        <meshBasicMaterial color="#312e81" transparent opacity={0.35} depthWrite={false} />
      </mesh>

      {/* concentric halo rings (reference-style ripples) */}
      <group ref={ring1} rotation={[0.1, -0.06, 0]} position={[0, 0, -0.05]}>
        <mesh>
          <torusGeometry args={[1.22, 0.012, 8, 120]} />
          <meshBasicMaterial ref={ringMat1} color="#a5b4fc" transparent opacity={0.4} depthWrite={false} />
        </mesh>
      </group>
      <group ref={ring2} rotation={[0.16, 0.08, 0]} position={[0, 0, -0.08]}>
        <mesh>
          <torusGeometry args={[1.38, 0.02, 8, 120]} />
          <meshBasicMaterial ref={ringMat2} color="#7dd3fc" transparent opacity={0.18} depthWrite={false} />
        </mesh>
      </group>

      {/* glossy gradient orb */}
      <mesh ref={orbMesh}>
        <sphereGeometry args={[1, 64, 64]} />
        <shaderMaterial ref={coreMat} vertexShader={ORB_VERT} fragmentShader={ORB_FRAG} uniforms={uniforms} />
      </mesh>
      {/* fresnel glow shell */}
      <mesh scale={1.07}>
        <sphereGeometry args={[1, 48, 48]} />
        <shaderMaterial ref={shellMat} vertexShader={SHELL_VERT} fragmentShader={SHELL_FRAG} uniforms={shellUniforms}
          transparent depthWrite={false} blending={THREE.AdditiveBlending} side={THREE.FrontSide} />
      </mesh>

      {/* glass visor + expressive face (eyes look/blink, mouth talks) */}
      <mesh position={[0, 0.02, 0.72]} scale={[0.68, 0.54, 0.36]}>
        <sphereGeometry args={[1, 48, 48]} />
        <meshStandardMaterial color="#040613" metalness={0.35} roughness={0.14} transparent opacity={0.88} />
      </mesh>
      <group ref={face} position={[0, 0.02, 0]}>
        <mesh ref={eyeL} position={[-0.27, 0.16, 1.06]}>
          <sphereGeometry args={[0.095, 24, 24]} />
          <meshBasicMaterial ref={eyeMatL} color="#e0f2fe" transparent opacity={0.98} depthWrite={false} />
        </mesh>
        <mesh ref={eyeR} position={[0.27, 0.16, 1.06]}>
          <sphereGeometry args={[0.095, 24, 24]} />
          <meshBasicMaterial ref={eyeMatR} color="#e0f2fe" transparent opacity={0.98} depthWrite={false} />
        </mesh>
        <mesh ref={mouth} position={[0, -0.1, 1.1]} rotation={[0, 0, Math.PI]}>
          <torusGeometry args={[0.17, 0.03, 8, 28, Math.PI]} />
          <meshBasicMaterial ref={mouthMat} color="#e0f2fe" transparent opacity={0.95} depthWrite={false} />
        </mesh>
        <mesh ref={cheekL} position={[-0.45, -0.04, 1.0]} scale={[1, 0.65, 0.3]}>
          <sphereGeometry args={[0.075, 20, 20]} />
          <meshBasicMaterial color="#f9a8d4" transparent opacity={0.5} depthWrite={false} />
        </mesh>
        <mesh ref={cheekR} position={[0.45, -0.04, 1.0]} scale={[1, 0.65, 0.3]}>
          <sphereGeometry args={[0.075, 20, 20]} />
          <meshBasicMaterial color="#f9a8d4" transparent opacity={0.5} depthWrite={false} />
        </mesh>
      </group>

      {/* white star emblem between the eyes (billboarded to camera) */}
      <mesh ref={star} geometry={starGeometry} position={[0, 0.4, 1.14]}>
        <meshBasicMaterial color="#ffffff" transparent opacity={0.96} depthWrite={false} />
      </mesh>

      {/* antenna with glowing tip */}
      <group ref={antenna} position={[0.38, 0.92, 0]} rotation={[0, 0, -0.32]}>
        <mesh position={[0, 0.16, 0]}>
          <cylinderGeometry args={[0.022, 0.03, 0.34, 12]} />
          <meshStandardMaterial color="#a5b4fc" metalness={0.6} roughness={0.3} />
        </mesh>
        <mesh position={[0, 0.38, 0]}>
          <sphereGeometry args={[0.07, 20, 20]} />
          <meshBasicMaterial color="#7dd3fc" />
        </mesh>
      </group>

      {/* floating hands — body language lives here */}
      <mesh ref={handL} position={[-1.22, -0.42, 0.18]}>
        <sphereGeometry args={[0.17, 28, 28]} />
        <meshStandardMaterial color="#312e81" emissive="#6366f1" emissiveIntensity={0.55} roughness={0.25} metalness={0.2} />
      </mesh>
      <mesh ref={handR} position={[1.22, -0.42, 0.28]}>
        <sphereGeometry args={[0.17, 28, 28]} />
        <meshStandardMaterial color="#312e81" emissive="#6366f1" emissiveIntensity={0.55} roughness={0.25} metalness={0.2} />
      </mesh>

      {/* satellite buddy mini-orb with its own halo ring */}
      <group ref={satellite} position={[1.62, 0.52, 0]}>
        <mesh>
          <sphereGeometry args={[0.11, 24, 24]} />
          <meshStandardMaterial color="#1e1b4b" emissive="#818cf8" emissiveIntensity={0.9} roughness={0.2} />
        </mesh>
        <mesh rotation={[Math.PI / 2.4, 0.4, 0]}>
          <torusGeometry args={[0.19, 0.016, 8, 40]} />
          <meshBasicMaterial color="#93c5fd" transparent opacity={0.75} depthWrite={false} />
        </mesh>
      </group>

      <points geometry={dust}>
        <pointsMaterial color="#93c5fd" size={0.022} map={softTex} transparent opacity={0.35} sizeAttenuation depthWrite={false} />
      </points>
      <points ref={farStarsRef} geometry={farStars}>
        <pointsMaterial vertexColors size={0.055} map={softTex} transparent opacity={0.7} sizeAttenuation depthWrite={false} />
      </points>
    </group>
  );
}

export { DomFallbackOrb } from './CoreFallback';

export default function Core3D({ state, forceFallback, hero = false, attentive = false }: { state: CoreState; forceFallback: boolean; hero?: boolean; attentive?: boolean }) {
  const [useFallback, setUseFallback] = useState(false);
  const [reduced, setReduced] = useState(false);

  useEffect(() => {
    setUseFallback(forceFallback || !webglAvailable());
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    setReduced(mq.matches);
    const on = () => setReduced(mq.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, [forceFallback]);

  if (useFallback) return <DomFallbackOrb state={state} />;

  return (
    <div className="core3d-wrap" role="img" aria-label={`VICTUS 3D orb — ${STATE_STYLE[state].label}`} style={{ isolation: 'isolate' }}>
      <Canvas
        dpr={[1, 1.75]}
        camera={{ position: [0, 0.45, 4.7], fov: 40 }}
        gl={{ powerPreference: 'high-performance', antialias: true, alpha: true, failIfMajorPerformanceCaveat: true }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener('webglcontextlost', (e) => { e.preventDefault(); setUseFallback(true); });
        }}
      >
        <hemisphereLight args={['#dbeafe', '#312e81', 0.5]} />
        <ambientLight intensity={0.35} />
        <directionalLight position={[3, 4, 4]} intensity={1.6} color="#fff1e0" />
        <pointLight position={[-4, 2, -3]} intensity={26} color="#6366f1" />
        <pointLight position={[4, -1, 2]} intensity={8} color="#60a5fa" />
        <Suspense fallback={null}>
          <Orb state={state} reduced={reduced} hero={hero} attentive={attentive} />
        </Suspense>
      </Canvas>
    </div>
  );
}
