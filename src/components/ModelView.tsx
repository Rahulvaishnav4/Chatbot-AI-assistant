import { useEffect, useState, type ReactNode } from 'react';
import { motion } from 'framer-motion';
import {
  Cpu, Palette, MessageSquare, Shield, Info, Eye, EyeOff, FlaskConical, Loader2,
  ChevronRight, Brain, Network, BookOpen, Wrench, PlugZap, GraduationCap, Trash2,
} from 'lucide-react';
import type { RuntimeStats, Settings } from '../types';
import type { MainSection } from './Sidebar';
import { PROVIDER_PRESETS } from '../store';
import { fadeUp } from './ui';
import pkg from '../../package.json';

type Category = 'model' | 'appearance' | 'chat' | 'privacy' | 'about';

const CATEGORIES: { id: Category; label: string; icon: ReactNode }[] = [
  { id: 'model', label: 'AI & Model', icon: <Cpu size={17} /> },
  { id: 'appearance', label: 'Appearance', icon: <Palette size={17} /> },
  { id: 'chat', label: 'Chat Preferences', icon: <MessageSquare size={17} /> },
  { id: 'privacy', label: 'Privacy & Data', icon: <Shield size={17} /> },
  { id: 'about', label: 'About VICTUS', icon: <Info size={17} /> },
];

const ACCENTS = [
  { name: 'Silver', value: '#e5e5e5' },
  { name: 'White', value: '#ffffff' },
  { name: 'Zinc', value: '#a1a1aa' },
  { name: 'Steel', value: '#94a3b8' },
  { name: 'Muted Blue', value: '#93c5fd' },
  { name: 'Muted Violet', value: '#c4b5fd' },
];

const MODEL_SUGGESTIONS: Record<string, string[]> = {
  OpenAI: ['gpt-4o-mini', 'gpt-4o', 'gpt-4.1-mini'],
  'OpenRouter': ['openai/gpt-4o-mini', 'anthropic/claude-sonnet-4'],
  'Groq': ['llama-3.3-70b-versatile', 'llama-3.1-8b-instant'],
  'Google Gemini (OpenAI-compatible)': ['gemini-2.0-flash', 'gemini-2.5-flash'],
  'Ollama (local)': ['llama3.2', 'gemma3:4b', 'qwen2.5-coder:7b'],
};

function Row({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="setting-row">
      <div className="setting-row-text">
        <span className="setting-row-label">{label}</span>
        {hint && <span className="setting-row-hint">{hint}</span>}
      </div>
      <div className="setting-row-control">{children}</div>
    </div>
  );
}

function Seg<T extends string>({ value, options, onChange, ariaLabel }: {
  value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; ariaLabel: string;
}) {
  return (
    <div className="seg-control" role="group" aria-label={ariaLabel}>
      {options.map((o) => (
        <button key={o.value} type="button" className={`seg-btn ${value === o.value ? 'seg-btn--active' : ''}`}
          aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function ModelView({ settings, onSettings, stats, onClearConversations, onOpenSection }: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  stats: RuntimeStats;
  onClearConversations: () => void;
  onOpenSection: (s: MainSection) => void;
}) {
  const [category, setCategory] = useState<Category>('model');
  const patch = (p: Partial<Settings>) => onSettings({ ...settings, ...p });

  /* staged AI & Model form (Save/Cancel), synced from settings until edited */
  const matchPreset = (s: Settings): string => {
    if (!s.configured && !s.baseUrl) return 'none';
    const hit = PROVIDER_PRESETS.find((p) => p.baseUrl === s.baseUrl && p.name === s.providerName);
    return hit ? hit.id : 'custom';
  };
  const [presetId, setPresetId] = useState(() => matchPreset(settings));
  const [apiKey, setApiKey] = useState(settings.apiKey);
  const [model, setModel] = useState(settings.model);
  const [baseUrl, setBaseUrl] = useState(settings.baseUrl);
  const [contextWindow, setContextWindow] = useState(settings.contextWindow);
  const [providerName, setProviderName] = useState(settings.providerName);
  const [showKey, setShowKey] = useState(false);
  const [showBase, setShowBase] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<string | null>(null);

  useEffect(() => {
    if (dirty) return;
    setPresetId(matchPreset(settings));
    setApiKey(settings.apiKey);
    setModel(settings.model);
    setBaseUrl(settings.baseUrl);
    setContextWindow(settings.contextWindow);
    setProviderName(settings.providerName);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.providerName, settings.baseUrl, settings.model, settings.apiKey, settings.configured, dirty]);

  const edit = (fn: () => void) => { fn(); setDirty(true); };

  const applyPreset = (id: string) => {
    setPresetId(id);
    setTestResult(null);
    if (id !== 'custom') setShowBase(false);
    if (id === 'none') { setDirty(true); return; }
    const p = PROVIDER_PRESETS.find((x) => x.id === id);
    if (!p) return;
    edit(() => {
      setProviderName(p.name); setBaseUrl(p.baseUrl); setModel(p.defaultModel); setContextWindow(p.contextWindow);
    });
  };

  const saveModel = () => {
    const configured = presetId !== 'none' && !!baseUrl.trim() && !!model.trim();
    onSettings({
      ...settings, configured, providerName: presetId === 'none' ? 'Not configured' : providerName,
      baseUrl: baseUrl.trim(), model: model.trim(), apiKey, contextWindow: Number(contextWindow) || 0,
    });
    setDirty(false);
  };

  const cancelModel = () => {
    setPresetId(matchPreset(settings));
    setApiKey(settings.apiKey); setModel(settings.model); setBaseUrl(settings.baseUrl);
    setContextWindow(settings.contextWindow); setProviderName(settings.providerName);
    setTestResult(null); setDirty(false);
  };

  const testConnection = async () => {
    setTesting(true); setTestResult(null);
    try {
      const url = `${baseUrl.replace(/\/$/, '')}/chat/completions`;
      const headers: Record<string, string> = { 'Content-Type': 'application/json' };
      if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
      const t0 = performance.now();
      const res = await fetch(url, {
        method: 'POST', headers,
        body: JSON.stringify({ model, messages: [{ role: 'user', content: 'Reply with: OK' }], max_tokens: 8, stream: false }),
        signal: AbortSignal.timeout(30000),
      });
      const ms = Math.round(performance.now() - t0);
      const body = await res.text();
      setTestResult(res.ok ? `Connected ✓ HTTP ${res.status} · ${ms} ms` : `HTTP ${res.status} — ${body.slice(0, 200)}`);
    } catch (e) {
      setTestResult(`Unreachable: ${e instanceof Error ? e.message : 'network error'}`);
    } finally { setTesting(false); }
  };

  const suggestions = MODEL_SUGGESTIONS[providerName] ?? [];
  const baseVisible = presetId === 'custom' || showBase;

  return (
    <motion.div {...fadeUp} className="settings-shell">
      <nav className="settings-nav" aria-label="Settings categories">
        {CATEGORIES.map((c) => (
          <button key={c.id} type="button" className={`settings-nav-item ${category === c.id ? 'settings-nav-item--active' : ''}`}
            aria-current={category === c.id ? 'page' : undefined} onClick={() => setCategory(c.id)}>
            {c.icon}<span>{c.label}</span>
          </button>
        ))}
      </nav>

      <div className="settings-panel">
        {category === 'model' && (
          <>
            <h2 className="settings-heading">AI &amp; Model</h2>
            <p className="settings-status" role="status">
              {settings.configured
                ? `Active: ${settings.providerName} · ${settings.model}${stats.lastStatus === 'error' ? ' · last request failed' : stats.lastLatencyMs != null ? ` · last reply ${stats.lastLatencyMs} ms` : ''}`
                : 'Local mode — no provider configured.'}
            </p>

            <Row label="AI Provider">
              <select id="settings-provider" className="setting-input" value={presetId} onChange={(e) => applyPreset(e.target.value)} aria-label="AI provider">
                <option value="none">Local mode (no provider)</option>
                {PROVIDER_PRESETS.filter((p) => p.id !== 'custom').map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
                <option value="custom">Custom endpoint</option>
              </select>
            </Row>

            <Row label="API Key" hint="Stored locally. Empty for local models.">
              <span className="key-field">
                <input id="settings-api-key" type={showKey ? 'text' : 'password'} className="setting-input" value={apiKey}
                  onChange={(e) => edit(() => setApiKey(e.target.value))} placeholder={apiKey ? '•••• saved' : 'Paste API key'} autoComplete="off" aria-label="API key" />
                <button type="button" className="icon-btn key-eye" onClick={() => setShowKey((v) => !v)}
                  aria-label={showKey ? 'Hide API key' : 'Show API key'}>{showKey ? <EyeOff size={16} /> : <Eye size={16} />}</button>
              </span>
            </Row>

            <Row label="Model">
              <span className="key-field">
                <input id="settings-model" className="setting-input" value={model} list="model-suggestions"
                  onChange={(e) => edit(() => setModel(e.target.value))} placeholder="e.g. gpt-4o-mini" aria-label="Model" autoComplete="off" />
                <datalist id="model-suggestions">
                  {suggestions.map((m) => <option key={m} value={m} />)}
                </datalist>
              </span>
            </Row>

            {baseVisible ? (
              <Row label="Base URL" hint="OpenAI-compatible endpoint.">
                <input id="settings-base-url" className="setting-input" value={baseUrl}
                  onChange={(e) => edit(() => setBaseUrl(e.target.value))} placeholder="https://api.openai.com/v1" aria-label="Base URL" autoComplete="off" />
              </Row>
            ) : (
              <Row label="Base URL">
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => setShowBase(true)}>Show</button>
              </Row>
            )}

            {presetId === 'custom' && (
              <>
                <Row label="Provider name">
                  <input id="settings-provider-name" className="setting-input" value={providerName}
                    onChange={(e) => edit(() => setProviderName(e.target.value))} placeholder="Custom" aria-label="Provider name" />
                </Row>
                <Row label="Context window" hint="0 = Not available.">
                  <input id="settings-context" type="number" min={0} step={1000} className="setting-input setting-input--narrow" value={contextWindow}
                    onChange={(e) => edit(() => setContextWindow(Number(e.target.value) || 0))} aria-label="Context window in tokens" />
                </Row>
              </>
            )}

            <Row label="Connection">
              <span className="btn-row">
                <button type="button" className="btn btn--secondary btn--sm" id="settings-test" onClick={() => void testConnection()}
                  disabled={testing || !baseUrl.trim() || !model.trim()}>
                  {testing ? <Loader2 size={14} className="spin" /> : <FlaskConical size={14} />} Test Connection
                </button>
              </span>
            </Row>
            {testResult && <p className="tool-result" role="status">{testResult}</p>}

            <div className="settings-actions">
              <button type="button" className="btn btn--secondary" onClick={cancelModel} disabled={!dirty}>Cancel</button>
              <button type="button" className="btn btn--primary" id="settings-save" onClick={saveModel}>Save Configuration</button>
            </div>
            {dirty && <p className="field-hint">Unsaved changes above.</p>}
          </>
        )}

        {category === 'appearance' && (
          <>
            <h2 className="settings-heading">Appearance</h2>
            <Row label="Theme">
              <Seg ariaLabel="Theme" value={settings.theme} onChange={(theme) => patch({ theme })}
                options={[{ value: 'dark', label: 'Dark Mode' }, { value: 'light', label: 'Light Mode' }]} />
            </Row>
            <Row label="Accent Color">
              <span className="accent-swatches" role="group" aria-label="Accent color">
                {ACCENTS.map((a) => (
                  <button key={a.value} type="button" className={`accent-swatch ${settings.accent === a.value ? 'accent-swatch--active' : ''}`}
                    style={{ background: a.value }} aria-label={`Accent ${a.name}`} aria-pressed={settings.accent === a.value}
                    onClick={() => patch({ accent: a.value })} />
                ))}
              </span>
            </Row>
            <h3 className="settings-subhead">Interface Preferences</h3>
            <Row label="Reduce motion" hint="Minimises animation.">
              <label className="switch-row"><input type="checkbox" checked={!!settings.reduceMotion}
                onChange={(e) => patch({ reduceMotion: e.target.checked })} aria-label="Reduce motion" /><span /></label>
            </Row>
            <Row label="3D orb animation" hint="Off uses the lightweight 2D orb.">
              <label className="switch-row"><input type="checkbox" checked={!settings.forceFallbackCore}
                onChange={(e) => patch({ forceFallbackCore: !e.target.checked })} aria-label="3D orb animation" /><span /></label>
            </Row>
            <Row label="Start with sidebar collapsed">
              <label className="switch-row"><input type="checkbox" checked={!!settings.startCollapsed}
                onChange={(e) => patch({ startCollapsed: e.target.checked })} aria-label="Start with sidebar collapsed" /><span /></label>
            </Row>
          </>
        )}

        {category === 'chat' && (
          <>
            <h2 className="settings-heading">Chat Preferences</h2>
            <Row label="Response Style">
              <Seg ariaLabel="Response style" value={settings.responseStyle ?? 'concise'} onChange={(responseStyle) => patch({ responseStyle })}
                options={[{ value: 'concise', label: 'Concise' }, { value: 'balanced', label: 'Balanced' }, { value: 'detailed', label: 'Detailed' }]} />
            </Row>
            <Row label="Streaming Responses" hint="Replies appear word-by-word.">
              <label className="switch-row"><input type="checkbox" checked={settings.streaming}
                onChange={(e) => patch({ streaming: e.target.checked })} aria-label="Streaming responses" /><span /></label>
            </Row>
            <Row label="Enter to Send" hint="Off: Enter adds a new line, Ctrl+Enter sends.">
              <label className="switch-row"><input type="checkbox" checked={settings.enterToSend !== false}
                onChange={(e) => patch({ enterToSend: e.target.checked })} aria-label="Enter to send" /><span /></label>
            </Row>
            <Row label="Auto Scroll" hint="Follow new messages automatically.">
              <label className="switch-row"><input type="checkbox" checked={settings.autoScroll !== false}
                onChange={(e) => patch({ autoScroll: e.target.checked })} aria-label="Auto scroll" /><span /></label>
            </Row>
            <p className="field-hint">Voice language, voice, speed and replies live in the Voice Assistant page (sidebar).</p>
          </>
        )}

        {category === 'privacy' && (
          <>
            <h2 className="settings-heading">Privacy &amp; Data</h2>
            <Row label="Save Conversation History" hint="Off keeps chats only for this session.">
              <label className="switch-row"><input type="checkbox" checked={settings.saveHistory !== false}
                onChange={(e) => patch({ saveHistory: e.target.checked })} aria-label="Save conversation history" /><span /></label>
            </Row>
            <Row label="Clear All Conversations" hint="Deletes every saved chat on this device.">
              <button type="button" className="btn btn--danger btn--sm" id="settings-clear-all" onClick={onClearConversations}>
                <Trash2 size={14} /> Clear All
              </button>
            </Row>
            <h3 className="settings-subhead">Data Management</h3>
            {([
              { id: 'memory', label: 'Memory', icon: <Brain size={16} />, hint: 'Saved memories, export & auto-extraction' },
              { id: 'graph', label: 'Knowledge Graph', icon: <Network size={16} />, hint: 'Your personal knowledge graph' },
              { id: 'library', label: 'Library', icon: <BookOpen size={16} />, hint: 'Attached documents' },
              { id: 'tools', label: 'Tools', icon: <Wrench size={16} />, hint: 'Search provider, calculator & document tools' },
              { id: 'mcp', label: 'MCP Servers', icon: <PlugZap size={16} />, hint: 'Registered MCP endpoints & status' },
              { id: 'skills', label: 'Skills', icon: <GraduationCap size={16} />, hint: 'Installed design/development skills' },
            ] as const).map((r) => (
              <button key={r.id} type="button" className="data-link-row" onClick={() => onOpenSection(r.id)}>
                <span className="data-link-icon" aria-hidden>{r.icon}</span>
                <span className="data-link-text"><strong>{r.label}</strong><small>{r.hint}</small></span>
                <ChevronRight size={16} aria-hidden />
              </button>
            ))}
          </>
        )}

        {category === 'about' && (
          <>
            <h2 className="settings-heading">About VICTUS</h2>
            <Row label="Version"><span className="mono">v{pkg.version}</span></Row>
            <Row label="About">
              <span className="about-text">Your personal AI — memory, voice and tools. Data stays in this browser.</span>
            </Row>
            <Row label="Credits">
              <span className="about-text">Built for Rahul Vaishnav.</span>
            </Row>
          </>
        )}
      </div>
    </motion.div>
  );
}
