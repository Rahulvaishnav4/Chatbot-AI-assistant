import { useEffect, useState } from 'react';
import type { GraphEdge, GraphNode, Memory, Settings } from './types';

export const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

const PREFIX = 'victus.v1.';

export function load<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(PREFIX + key);
    if (raw == null) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function save(key: string, value: unknown) {
  try {
    localStorage.setItem(PREFIX + key, JSON.stringify(value));
  } catch {
    /* storage full/blocked — memory still lives in-session */
  }
}

export function useStoredState<T>(key: string, initial: T | (() => T)) {
  const [value, setValue] = useState<T>(() =>
    typeof initial === 'function' ? load(key, (initial as () => T)()) : load(key, initial),
  );
  useEffect(() => save(key, value), [key, value]);
  return [value, setValue] as const;
}

/* ------------------------------------------------------------------ */
/* Seed data — only facts Rahul stated in the VICTUS specification.   */
/* Everything else is an empty, editable node — never fabricated.     */
/* ------------------------------------------------------------------ */

const now = Date.now();

export const SEED_MEMORIES: Memory[] = [
  {
    id: 'seed-profile', title: 'Rahul Vaishnav — personal profile',
    detail: "Rahul Vaishnav is the person VICTUS assists. Add education, skills and experience details in the Memory Dashboard — VICTUS has not assumed anything beyond this.",
    category: 'profile', kind: 'confirmed', temporal: 'current', confidence: 1,
    source: 'seed profile (from VICTUS specification)', createdAt: now, updatedAt: now,
  },
  {
    id: 'seed-webaddicted', title: 'WEBADDICTED.IN',
    detail: 'WEBADDICTED.IN — Rahul’s creator business / brand. Record goals, content and milestones in the Memory Dashboard to enrich this.',
    category: 'business', kind: 'confirmed', temporal: 'current', confidence: 1,
    source: 'seed profile (from VICTUS specification)', createdAt: now, updatedAt: now,
  },
  {
    id: 'seed-style', title: 'Preferred explanation style: simple Hinglish',
    detail: 'Rahul prefers explanations in simple Hinglish (easy Hindi-English mix) when he asks to explain something “in my preferred style”. Editable/deletable anytime.',
    category: 'preference', kind: 'confirmed', temporal: 'current', confidence: 0.9,
    source: 'seed profile (from VICTUS specification)', createdAt: now, updatedAt: now,
  },
];

const N = (id: string, label: string, category: GraphNode['category'], detail: string, x: number, y: number): GraphNode =>
  ({ id, label, category, detail, x, y, seed: true });

export const SEED_NODES: GraphNode[] = [
  N('personal', 'Rahul Vaishnav', 'personal', 'Personal profile. VICTUS assists Rahul with personal, educational, technical and professional activities.', 0, 0),
  N('education', 'Education', 'education', 'No confirmed education details saved yet. Add them in this panel or say “Remember …”.', -260, -150),
  N('skills', 'Technical Skills', 'skill', 'No confirmed skill list saved yet. Add skills via Memory or chat (“Remember that I know React”).', 250, -160),
  N('projects', 'Projects', 'project', 'Known current project: WEBADDICTED.IN. Other projects appear here automatically when you save them as memories.', -280, 60),
  N('internships', 'Internships', 'internship', 'No internship details saved yet.', 270, 40),
  N('webaddicted', 'WEBADDICTED.IN', 'business', 'Rahul’s creator business / brand (from the VICTUS specification). Connect goals and content to it here.', -60, -260),
  N('social', 'Social Media', 'creator', 'Creator presence. Handles and content plans: none saved yet — add them to personalise help.', 120, -250),
  N('creator-business', 'Creator Business', 'business', 'Content creation and related business activity around WEBADDICTED.IN.', 300, 190),
  N('goals', 'Career Goals', 'goal', 'No career goals saved yet. Tell VICTUS “Remember my goal is …” to record one.', -300, 220),
  N('interests', 'Interests', 'interest', 'No interests saved yet.', -120, 260),
  N('preferences', 'Preferences', 'preference', 'Saved preference: simple Hinglish explanations when asked. Add more preferences anytime.', 140, 260),
  N('activities', 'Ongoing Activities', 'activity', 'Activities you mention (with auto-memory on) or save explicitly will appear here.', 380, -40),
];

export const SEED_EDGES: GraphEdge[] = [
  { id: 'e1', from: 'personal', to: 'education', label: 'studied at' },
  { id: 'e2', from: 'personal', to: 'skills', label: 'skilled in' },
  { id: 'e3', from: 'personal', to: 'projects', label: 'works on' },
  { id: 'e4', from: 'personal', to: 'internships', label: 'interned at' },
  { id: 'e5', from: 'projects', to: 'webaddicted', label: 'includes' },
  { id: 'e6', from: 'webaddicted', to: 'creator-business', label: 'part of' },
  { id: 'e7', from: 'webaddicted', to: 'social', label: 'published via' },
  { id: 'e8', from: 'personal', to: 'goals', label: ' aims for' },
  { id: 'e9', from: 'personal', to: 'interests', label: 'interested in' },
  { id: 'e10', from: 'personal', to: 'preferences', label: 'prefers' },
  { id: 'e11', from: 'personal', to: 'activities', label: 'doing' },
  { id: 'e12', from: 'skills', to: 'projects', label: 'applied in' },
];

export const DEFAULT_SETTINGS: Settings = {
  theme: 'dark',
  providerName: 'Not configured',
  baseUrl: '',
  apiKey: '',
  model: '',
  contextWindow: 0,
  streaming: true,
  configured: false,
  autoMemory: true,
  voiceLang: 'en-IN',
  voiceName: '',
  speechRate: 1,
  speakReplies: false,
  searchKey: '',
  searchProvider: 'duckduckgo',
  imageModel: '',
  videoModel: '',
  mcpServers: [],
  forceFallbackCore: false,
  accent: '#e5e5e5',
  responseStyle: 'concise',
  enterToSend: true,
  autoScroll: true,
  saveHistory: true,
  reduceMotion: false,
  startCollapsed: false,
};

/** Auto-title a conversation from its first user message (ChatGPT-style). */
export function conversationTitle(messages: { role: string; text: string }[]): string {
  const first = messages.find((m) => m.role === 'user')?.text.trim();
  if (!first) return 'New conversation';
  const clean = first.replace(/\s+/g, ' ');
  return clean.length > 42 ? clean.slice(0, 42) + '…' : clean;
}

/**
 * Zero-config provider bootstrap.
 * 1) Environment defaults from VITE_VICTUS_* variables (see .env.example) —
 *    useful when you keep your key in a local .env.local instead of the UI.
 * 2) Auto-detection of a local Ollama / LM Studio server, so installing a
 *    local model is enough — no key, no settings form.
 * Returns null when nothing is available (VICTUS stays in honest local mode).
 */
export function envProviderDefaults(): Partial<Settings> | null {
  const env = import.meta.env as Record<string, string | undefined>;
  const baseUrl = env.VITE_VICTUS_BASE_URL?.trim();
  const model = env.VITE_VICTUS_MODEL?.trim();
  if (!baseUrl || !model) return null;
  return {
    configured: true,
    baseUrl,
    model,
    apiKey: env.VITE_VICTUS_API_KEY ?? '',
    providerName: env.VITE_VICTUS_PROVIDER_NAME?.trim() || 'Custom',
    contextWindow: Number(env.VITE_VICTUS_CONTEXT) || 0,
  };
}

export async function detectLocalModel(): Promise<Partial<Settings> | null> {
  try {
    const r = await fetch('http://localhost:11434/api/tags', { signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      const j = (await r.json()) as { models?: { name: string }[] };
      const name = j?.models?.[0]?.name;
      if (name) return { configured: true, providerName: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', model: name, apiKey: '', contextWindow: 0 };
    }
  } catch { /* Ollama not running */ }
  try {
    const r = await fetch('http://localhost:1234/v1/models', { signal: AbortSignal.timeout(2500) });
    if (r.ok) {
      const j = (await r.json()) as { data?: { id: string }[] };
      const id = j?.data?.[0]?.id;
      if (id) return { configured: true, providerName: 'LM Studio (local)', baseUrl: 'http://localhost:1234/v1', model: id, apiKey: '', contextWindow: 0 };
    }
  } catch { /* LM Studio not running */ }
  return null;
}

export const PROVIDER_PRESETS: { id: string; name: string; baseUrl: string; defaultModel: string; contextWindow: number; note: string }[] = [
  { id: 'openai', name: 'OpenAI', baseUrl: 'https://api.openai.com/v1', defaultModel: 'gpt-4o-mini', contextWindow: 128000, note: 'OpenAI API (chat completions).' },
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', defaultModel: 'openai/gpt-4o-mini', contextWindow: 128000, note: 'Depends on the routed model — verify its window on OpenRouter.' },
  { id: 'groq', name: 'Groq', baseUrl: 'https://api.groq.com/openai/v1', defaultModel: 'llama-3.3-70b-versatile', contextWindow: 131072, note: 'Groq OpenAI-compatible API.' },
  { id: 'gemini', name: 'Google Gemini (OpenAI-compatible)', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai/', defaultModel: 'gemini-2.0-flash', contextWindow: 1048576, note: 'Gemini OpenAI-compatible endpoint.' },
  { id: 'ollama', name: 'Ollama (local)', baseUrl: 'http://localhost:11434/v1', defaultModel: 'llama3.1', contextWindow: 0, note: 'Local Ollama server. Context window depends on your local setup — VICTUS shows “Not available” until you set it.' },
  { id: 'custom', name: 'Custom OpenAI-compatible', baseUrl: '', defaultModel: '', contextWindow: 0, note: 'Any endpoint exposing POST /chat/completions.' },
];
