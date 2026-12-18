import { useEffect, useRef } from 'react';

export type VoiceBarsMode = 'listening' | 'speaking' | 'idle';

/* Beautiful voice visualizer.
   - Listening: REAL microphone level via WebAudio AnalyserNode (echo/noise
     processed stream), so bars dance to your actual voice and room sound.
   - Speaking: gentle synthetic wave (TTS output can't be analysed).
   - Idle: calm low dots.
   The rAF draw loop runs only while mounted; the mic stream/context are
   created only in listening mode and fully released on stop/unmount.
   Falls back to the synthetic wave if mic analysis is unavailable. */
export default function VoiceBars({ mode, large = false }: { mode: VoiceBarsMode; large?: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const analyserRef = useRef<AnalyserNode | null>(null);
  const isListening = mode === 'listening';

  /* Mic analyser lifecycle — only while listening. */
  useEffect(() => {
    if (!isListening) return;
    let cancelled = false;
    let stream: MediaStream | null = null;
    let ctx: AudioContext | null = null;
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (cancelled) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        ctx = new AudioContext();
        const analyser = ctx.createAnalyser();
        analyser.fftSize = 256;
        analyser.smoothingTimeConstant = 0.72;
        ctx.createMediaStreamSource(stream).connect(analyser);
        analyserRef.current = analyser;
      } catch { /* synthetic fallback in the draw loop */ }
    })();
    return () => {
      cancelled = true;
      analyserRef.current = null;
      stream?.getTracks().forEach((tr) => tr.stop());
      void ctx?.close().catch(() => undefined);
    };
  }, [isListening]);

  /* Draw loop — mounted only, stops on unmount. */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx2d = canvas.getContext('2d');
    if (!ctx2d) return;
    let raf = 0;
    let cancelled = false;
    const W = large ? 280 : 112;
    const H = large ? 72 : 30;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = W * dpr;
    canvas.height = H * dpr;
    const n = large ? 28 : 9;
    const levels = new Array<number>(n).fill(0.08);
    const draw = (t: number) => {
      if (cancelled) return;
      raf = requestAnimationFrame(draw);
      if (document.hidden) return;
      const m = modeRef.current;
      let targets: number[] | null = null;
      const analyser = analyserRef.current;
      if (m === 'listening' && analyser) {
        const data = new Uint8Array(analyser.frequencyBinCount);
        analyser.getByteFrequencyData(data);
        targets = levels.map((_, i) => {
          const v = data[Math.floor(Math.pow(i / n, 1.6) * data.length * 0.72)] / 255;
          return 0.06 + v * 0.94;
        });
      } else if (m === 'speaking') {
        targets = levels.map((_, i) => 0.25 + 0.55 * Math.abs(Math.sin(t / 280 + i * 0.7) * Math.cos(t / 470 + i * 0.35)));
      } else if (m === 'listening') {
        targets = levels.map((_, i) => 0.18 + 0.3 * Math.abs(Math.sin(t / 600 + i * 0.8)));
      }
      if (targets) {
        for (let i = 0; i < n; i++) levels[i] += (targets[i] - levels[i]) * 0.35;
      }
      ctx2d.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx2d.clearRect(0, 0, W, H);
      const gap = large ? 4 : 3;
      const bw = (W - gap * (n - 1)) / n;
      const grad = ctx2d.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, '#4f46e5');
      grad.addColorStop(0.55, '#38bdf8');
      grad.addColorStop(1, '#a78bfa');
      ctx2d.fillStyle = grad;
      levels.forEach((lv, i) => {
        const h = Math.max(3, lv * (H - 6));
        const x = i * (bw + gap);
        const y = (H - h) / 2;
        ctx2d.beginPath();
        if (typeof ctx2d.roundRect === 'function') ctx2d.roundRect(x, y, bw, h, bw / 2);
        else ctx2d.rect(x, y, bw, h);
        ctx2d.fill();
      });
    };
    raf = requestAnimationFrame(draw);
    return () => { cancelled = true; cancelAnimationFrame(raf); };
  }, [large]);

  return (
    <canvas
      ref={canvasRef}
      className={`voice-bars${large ? ' voice-bars--large' : ''}`}
      style={{ width: large ? 280 : 112, height: large ? 72 : 30 }}
      role="img"
      aria-label="Voice activity visualizer"
    />
  );
}
