import { useCallback, useEffect, useRef } from 'react';

/* Real Web Speech API wrappers — no simulated voice. */

type Recognition = {
  lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
  start: () => void; stop: () => void; abort: () => void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string; confidence: number }> & { isFinal: boolean }> }) => void) | null;
  onend: (() => void) | null; onerror: ((e: { error: string }) => void) | null; onspeechstart: (() => void) | null; onspeechend: (() => void) | null;
};

export function getRecognitionCtor(): (new () => Recognition) | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = (w.SpeechRecognition ?? w.webkitSpeechRecognition) as (new () => Recognition) | undefined;
  return ctor ?? null;
}

export const recognitionSupported = () => typeof window !== 'undefined' && getRecognitionCtor() !== null;
export const synthesisSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;

export interface VoiceHandlers {
  onFinal: (text: string) => void;
  onInterim?: (text: string) => void;
  onListeningChange: (listening: boolean) => void;
  onSpeakingChange: (speaking: boolean) => void;
  onError: (msg: string) => void;
}

/* -------- voice selection: best available natural MALE voice per language -------- */
const MALE_HINTS = ['male', 'david', 'daniel', 'hemant', 'ravi', 'aarav', 'aditya', 'karan', 'arjun', 'george', 'james', 'ryan', 'christopher', 'eric', 'guy', 'roger', 'oliver', 'arthur', 'brian', 'william', 'thomas', 'charlie', 'fred', 'aaron'];
const FEMALE_HINTS = ['female', 'zira', 'samantha', 'priya', 'heera', 'kalpana', 'swara', 'neerja', 'pooja', 'isha', 'veena', 'aarti', 'kajal', 'madhuri'];

export function listVoices(): SpeechSynthesisVoice[] {
  if (!synthesisSupported()) return [];
  try { return window.speechSynthesis.getVoices(); } catch { return []; }
}

export function pickVoice(lang: string, preferredName = ''): SpeechSynthesisVoice | null {
  if (!synthesisSupported()) return null;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return null;
  if (preferredName) {
    const chosen = voices.find((v) => v.name === preferredName);
    if (chosen) return chosen;
  }
  const primary = lang.slice(0, 2).toLowerCase();
  const scored = voices.map((v) => {
    const name = v.name.toLowerCase();
    const vl = (v.lang ?? '').toLowerCase();
    let s = 0;
    if (vl === lang.toLowerCase()) s += 50;
    else if (vl.startsWith(primary)) s += 30;
    else if (vl.startsWith('en')) s += 6;
    const isFemale = FEMALE_HINTS.some((h) => name.includes(h));
    if (isFemale) s -= 45;
    else if (MALE_HINTS.some((h) => name.includes(h))) s += 42;
    if (/natural|neural|premium|online/.test(name)) s += 10;
    if (/google/.test(name)) s += 8;
    if (/microsoft/.test(name)) s += 6;
    if (v.default) s += 2;
    return { v, s };
  }).sort((a, b) => b.s - a.s);
  return scored[0] && scored[0].s > 0 ? scored[0].v : null;
}

/* Speech-friendly text: skip code blocks, strip markdown/links, keep prose natural. */
function cleanForSpeech(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, ' Code shown in the chat. ')
    .replace(/`([^`]*)`/g, '$1')
    .replace(/\[([^\]]+)\]\(https?:[^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/[*_`#>•]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 1800);
}

/* Split into short sentence chunks — long single utterances sound robotic and stall in Chrome. */
function speechChunks(clean: string): string[] {
  const sentences = clean.match(/[^.!?]+[.!?]+["')\]]*\s*|[^.!?]+$/g) ?? [clean];
  const chunks: string[] = [];
  let cur = '';
  for (const s of sentences) {
    if ((cur + s).length > 200 && cur) { chunks.push(cur.trim()); cur = s; }
    else cur += s;
  }
  if (cur.trim()) chunks.push(cur.trim());
  return chunks.length ? chunks : [clean];
}

export function useVoice(lang: string, voiceName: string, speechRate: number, h: VoiceHandlers) {
  const recRef = useRef<Recognition | null>(null);
  const startingRef = useRef(false);
  const handlersRef = useRef(h);
  handlersRef.current = h;
  const langRef = useRef(lang);
  langRef.current = lang;
  const voiceNameRef = useRef(voiceName);
  voiceNameRef.current = voiceName;
  const speechRateRef = useRef(speechRate);
  speechRateRef.current = speechRate;

  const stopSpeaking = useCallback(() => {
    if (synthesisSupported()) window.speechSynthesis.cancel();
    handlersRef.current.onSpeakingChange(false);
  }, []);

  const speak = useCallback((text: string) => {
    if (!synthesisSupported()) return;
    const clean = cleanForSpeech(text);
    if (!clean) return;
    window.speechSynthesis.cancel();
    const lang = langRef.current;
    const voice = pickVoice(lang, voiceNameRef.current);
    const chunks = speechChunks(clean);
    chunks.forEach((chunk, i) => {
      const utter = new SpeechSynthesisUtterance(chunk);
      utter.lang = voice?.lang ?? lang;
      if (voice) utter.voice = voice;
      /* calm, confident (Jarvis-like) delivery: lowered pitch, measured pace */
      utter.pitch = 0.85;
      const baseRate = lang.startsWith('hi') ? 0.95 : 0.98;
      utter.rate = Math.min(1.4, Math.max(0.6, baseRate * (speechRateRef.current || 1)));
      utter.volume = 1;
      const last = i === chunks.length - 1;
      utter.onstart = () => handlersRef.current.onSpeakingChange(true);
      utter.onend = () => { if (last) handlersRef.current.onSpeakingChange(false); };
      utter.onerror = () => { if (last) handlersRef.current.onSpeakingChange(false); };
      window.speechSynthesis.speak(utter);
    });
  }, []);

  /* Warm the voice list early (Chrome populates it asynchronously). */
  useEffect(() => {
    if (!synthesisSupported()) return;
    const warm = () => { window.speechSynthesis.getVoices(); };
    warm();
    window.speechSynthesis.addEventListener('voiceschanged', warm);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', warm);
  }, []);

  /* Dedupe repeated recognition errors (loop restarts would otherwise spam chat). */
  const lastErrorRef = useRef<{ msg: string; at: number }>({ msg: '', at: 0 });
  const reportError = useCallback((msg: string) => {
    const now = Date.now();
    if (lastErrorRef.current.msg === msg && now - lastErrorRef.current.at < 6000) return;
    lastErrorRef.current = { msg, at: now };
    handlersRef.current.onError(msg);
  }, []);

  const ensureMic = useCallback(async (): Promise<boolean> => {
    const constraints: MediaStreamConstraints = {
      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
    };
    try {
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      stream.getTracks().forEach((tr) => tr.stop());
      return true;
    } catch {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach((tr) => tr.stop());
        return true;
      } catch {
        reportError('Microphone permission was denied or no microphone is available. Voice stays off until you allow it.');
        return false;
      }
    }
  }, [reportError]);

  const stopListening = useCallback(() => {
    try { recRef.current?.abort(); } catch { /* noop */ }
    recRef.current = null;
    startingRef.current = false;
    handlersRef.current.onListeningChange(false);
  }, []);

  const startListening = useCallback(async (): Promise<boolean> => {
    const Ctor = getRecognitionCtor();
    if (!Ctor) {
      reportError('Speech recognition is not supported in this browser. Chrome/Edge on desktop support it; Firefox does not. Text chat still works fully.');
      return false;
    }
    /* Never run two microphone sessions at once. */
    if (startingRef.current) return true;
    startingRef.current = true;
    if (!(await ensureMic())) { startingRef.current = false; return false; }
    stopSpeaking();
    try { recRef.current?.stop(); } catch { /* noop */ }
    const rec = new Ctor();
    rec.lang = langRef.current;
    rec.continuous = false;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onspeechstart = () => handlersRef.current.onListeningChange(true);
    rec.onresult = (e) => {
      let interim = ''; let fin = '';
      for (let i = 0; i < e.results.length; i++) {
        const r = e.results[i] as ArrayLike<{ transcript: string }> & { isFinal: boolean };
        if (r.isFinal) fin += r[0].transcript;
        else interim += r[0].transcript;
      }
      if (interim) handlersRef.current.onInterim?.(interim);
      if (fin.trim()) handlersRef.current.onFinal(fin.trim());
    };
    rec.onend = () => { recRef.current = null; handlersRef.current.onListeningChange(false); };
    rec.onerror = (e) => {
      if (e.error === 'not-allowed') reportError('Microphone blocked by the browser. Allow microphone access to use voice.');
      else if (e.error === 'audio-capture') reportError('No microphone found. Connect one to use voice.');
      else if (e.error !== 'aborted' && e.error !== 'no-speech') reportError(`Voice recognition error: ${e.error}`);
    };
    recRef.current = rec;
    try { rec.start(); handlersRef.current.onListeningChange(true); startingRef.current = false; return true; }
    catch { handlersRef.current.onListeningChange(false); startingRef.current = false; return false; }
  }, [ensureMic, stopSpeaking, reportError]);

  useEffect(() => () => { stopListening(); stopSpeaking(); }, [stopListening, stopSpeaking]);

  return { startListening, stopListening, speak, stopSpeaking, ensureMic };
}

/* File analysis tool: .txt/.md direct, .pdf via pdf.js (lazy). */
export async function readDocument(file: File): Promise<string> {
  const lower = file.name.toLowerCase();
  if (lower.endsWith('.pdf')) {
    const pdfjs = await import('pdfjs-dist');
    const workerUrl = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
    pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
    const buf = await file.arrayBuffer();
    const doc = await pdfjs.getDocument({ data: buf }).promise;
    const pages: string[] = [];
    for (let i = 1; i <= Math.min(doc.numPages, 30); i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      pages.push(tc.items.map((it) => ('str' in it ? it.str : '')).join(' '));
    }
    return pages.join('\n\n');
  }
  if (/\.(txt|md|json|csv|ts|tsx|js|jsx|py|html|css)$/i.test(lower)) {
    return await file.text();
  }
  throw new Error(`Unsupported file type “${file.name}”. Supported: .pdf, .txt, .md, .json, .csv and common code files.`);
}
