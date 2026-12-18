import { useState } from 'react';
import { motion } from 'framer-motion';
import { BookOpen, Sparkles, PlugZap, Trash2, Wrench, FileText } from 'lucide-react';
import type { GraphNode, LibraryItem, Memory, Settings } from '../types';
import { uid } from '../store';
import { Badge, Panel, fadeUp } from './ui';

/* -------------------------------- Library --------------------------------- */
/* Documents the user actually attached (persisted locally). */

export function LibraryView({ items, onDelete, onAsk }: {
  items: LibraryItem[]; onDelete: (id: string) => void; onAsk: (item: LibraryItem) => void;
}) {
  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Library" sub="Attached documents, stored on this device.">
        {items.length === 0 ? (
          <p className="empty-state">
            <FileText size={18} aria-hidden /> Nothing here yet. Attach a file in chat.
          </p>
        ) : (
          <ul className="section-list">
            {items.map((it) => (
              <li key={it.id} className="section-item">
                <span className="tool-icon" aria-hidden><BookOpen size={17} /></span>
                <div className="section-item-main">
                  <strong>{it.name}</strong>
                  <p className="doc-excerpt">{it.content.slice(0, 220).replace(/\s+/g, ' ')}…</p>
                  <span className="field-hint">{Math.round(it.content.length / 1024)} KB extracted · added {new Date(it.addedAt).toLocaleDateString()}</span>
                </div>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => onAsk(it)}>Ask about it</button>
                <button type="button" className="icon-btn icon-btn--danger" aria-label={`Remove ${it.name} from library`} onClick={() => onDelete(it.id)}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        )}
      </Panel>
    </motion.div>
  );
}

/* --------------------------------- Profile --------------------------------- */

export function ProfileView({ memories, onOpenMemory }: {
  memories: Memory[]; onOpenMemory: () => void;
}) {
  const profile = memories.filter((m) => m.category === 'profile');
  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Profile">
        <div className="profile-head">
          <span className="profile-avatar" aria-hidden>RV</span>
          <div>
            <h3>Rahul Vaishnav</h3>
            <p className="field-hint">{profile.length} saved {profile.length === 1 ? 'detail' : 'details'}</p>
          </div>
          <button type="button" className="btn btn--secondary btn--sm profile-edit-btn" onClick={onOpenMemory}>Edit</button>
        </div>
        {profile.length ? (
          <ul className="section-list profile-list">
            {profile.map((m) => (
              <li key={m.id} className="section-item profile-item">
                <div className="section-item-main">
                  <strong>{m.title}</strong>
                  <p className="profile-detail">{m.detail}</p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="empty-state">Nothing saved yet. Say “Remember …” in chat.</p>
        )}
      </Panel>
    </motion.div>
  );
}

/* --------------------------------- Skills --------------------------------- */
/* Honest registry: design/development skills installed on the machine where
   VICTUS was built and actually followed during implementation. These guide
   the build; they are not runtime chat tools, and VICTUS says so. */

const SKILLS: { name: string; source: string; description: string }[] = [
  { name: 'threejs-react-three-fiber', source: 'ui-skills · cloudai-x', description: 'Building the 3D AI core scene graph with React Three Fiber: Canvas setup, frame loop, pointer events and adaptive performance.' },
  { name: 'webgl-components', source: 'ui-skills · flornkm', description: 'Always-on WebGL orbs inside product UI: single context discipline, DPR budgeting, context-loss handling and production DOM fallbacks.' },
  { name: 'better-ui', source: 'ui-skills · jakubkrehel', description: 'Interface polish: exact radii/shadow/icon values, hover gating for touch, optical alignment and focus rings.' },
  { name: 'build-design-system', source: 'Orbit skills', description: 'Three-level design tokens (primitive → semantic → component), seven-state component specs and contrast gates. See tokens.json.' },
  { name: 'style-ui', source: 'Orbit skills', description: 'Accessible React UI assembled on design tokens: labels, focus traps, keyboard support, mobile-first responsive layout.' },
  { name: 'craft-frontend', source: 'Orbit skills', description: 'Expressive, non-template frontend composition: typography scale, single-accent hierarchy, meaningful motion, desktop+mobile verification.' },
  { name: 'build-mcp', source: 'Orbit skills', description: 'MCP server/tool design: agent-task-shaped tools, least-privilege permissions, confirmation-gated writes, actionable errors.' },
];

export function SkillsView() {
  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Skills" sub="Installed while building VICTUS.">
        <ul className="section-list">
          {SKILLS.map((s) => (
            <li key={s.name} className="section-item">
              <span className="tool-icon" aria-hidden><Sparkles size={17} /></span>
              <div className="section-item-main">
                <strong className="mono">{s.name}</strong>
                <p>{s.description}</p>
                <span className="field-hint">Source: {s.source}</span>
              </div>
              <Badge tone="ok">installed at build</Badge>
            </li>
          ))}
        </ul>
      </Panel>
    </motion.div>
  );
}

/* ------------------------------- MCP Servers ------------------------------ */

export function McpView({ settings, onSettings }: { settings: Settings; onSettings: (s: Settings) => void }) {
  const [name, setName] = useState('');
  const [url, setUrl] = useState('');
  const [status, setStatus] = useState<Record<string, string>>({});

  const probe = async (srv: { id: string; name: string; url: string }) => {
    setStatus((s) => ({ ...s, [srv.id]: 'probing…' }));
    try {
      const res = await fetch(srv.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      setStatus((s) => ({ ...s, [srv.id]: `HTTP ${res.status} — ${text.slice(0, 260)}` }));
    } catch (e) {
      setStatus((s) => ({ ...s, [srv.id]: `Unreachable: ${e instanceof Error ? e.message : 'network/CORS error'}` }));
    }
  };

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="MCP Servers" sub="Your registered MCP endpoints.">
        {settings.mcpServers.length === 0 ? (
          <p className="empty-state"><PlugZap size={17} aria-hidden /> No servers yet. Register one below.</p>
        ) : (
          <ul className="section-list">
            {settings.mcpServers.map((srv) => (
              <li key={srv.id} className="section-item">
                <span className="tool-icon" aria-hidden><PlugZap size={17} /></span>
                <div className="section-item-main">
                  <strong>{srv.name}</strong>
                  <p className="mono">{srv.url}</p>
                  {status[srv.id] && <p className="tool-result">{status[srv.id]}</p>}
                </div>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => void probe(srv)}><Wrench size={14} /> Probe</button>
                <button type="button" className="icon-btn icon-btn--danger" aria-label={`Remove MCP server ${srv.name}`}
                  onClick={() => onSettings({ ...settings, mcpServers: settings.mcpServers.filter((x) => x.id !== srv.id) })}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        )}
        <form className="edge-form edge-form--inline" onSubmit={(e) => {
          e.preventDefault();
          if (!url.trim()) return;
          onSettings({ ...settings, mcpServers: [...settings.mcpServers, { id: uid(), name: name.trim() || 'MCP server', url: url.trim() }] });
          setName(''); setUrl('');
        }}>
          <div className="field"><label htmlFor="mcp-name">Server name</label><input id="mcp-name" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. local-tools" /></div>
          <div className="field grow"><label htmlFor="mcp-url">Endpoint URL</label><input id="mcp-url" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="https://…/mcp" required /></div>
          <button type="submit" className="btn btn--secondary">Register</button>
        </form>
      </Panel>
    </motion.div>
  );
}
