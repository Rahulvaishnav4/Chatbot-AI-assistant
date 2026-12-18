import { useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Calculator, FileText, Globe, Brain, Wrench, PlugZap, Trash2, Plus } from 'lucide-react';
import type { Settings } from '../types';
import { evaluateExpression } from '../engine';
import { readDocument } from '../voice';
import { uid } from '../store';
import { Badge, Field, Panel, fadeUp } from './ui';

interface ToolRow {
  id: string; name: string; description: string; permission: string; available: boolean; status: string; icon: React.ReactNode;
}

export default function ToolsView({
  settings, onSettings, onDocumentAnalysed,
}: {
  settings: Settings;
  onSettings: (s: Settings) => void;
  onDocumentAnalysed: (name: string, content: string) => void;
}) {
  const [calcInput, setCalcInput] = useState('234 * 17 + 9');
  const [calcOut, setCalcOut] = useState<string | null>(null);
  const [docName, setDocName] = useState<string | null>(null);
  const [docPreview, setDocPreview] = useState<string | null>(null);
  const [docErr, setDocErr] = useState<string | null>(null);
  const [mcpName, setMcpName] = useState('');
  const [mcpUrl, setMcpUrl] = useState('');
  const [mcpStatus, setMcpStatus] = useState<Record<string, string>>({});
  const fileRef = useRef<HTMLInputElement>(null);

  const tools: ToolRow[] = [
    { id: 'calculator', name: 'Calculator', description: 'Safe arithmetic evaluator (no eval). Try “Calculate 234 * 17 + 9” in chat.', permission: 'read · local', available: true, status: 'ready', icon: <Calculator size={17} /> },
    { id: 'knowledge', name: 'Knowledge retrieval', description: 'Retrieves relevant saved memories + knowledge-graph nodes for each answer.', permission: 'read · local', available: true, status: 'ready', icon: <Brain size={17} /> },
    { id: 'memory-write', name: 'Long-term memory write', description: '“Remember …” saves a confirmed memory. Deletion always needs your confirmation.', permission: 'write · confirmation for delete', available: true, status: 'ready', icon: <FileText size={17} /> },
    { id: 'web', name: 'Web search', description: settings.searchProvider === 'duckduckgo' ? 'DuckDuckGo Instant Answers (no key). Add a Tavily/Brave key below for full results.' : `${settings.searchProvider} API (${settings.searchKey ? 'key saved' : 'key missing'}).`, permission: 'external · read', available: settings.searchProvider === 'duckduckgo' ? true : !!settings.searchKey, status: settings.searchProvider === 'duckduckgo' ? 'ready (no key needed)' : settings.searchKey ? 'key saved' : 'unavailable — no key', icon: <Globe size={17} /> },
    { id: 'document', name: 'Document analysis', description: 'Reads .pdf (first 30 pages), .txt, .md, .json, .csv and code files on this device, then VICTUS can answer about the content.', permission: 'read · local file', available: true, status: 'ready', icon: <FileText size={17} /> },
    { id: 'mcp', name: 'MCP-compatible servers', description: 'Register a remote MCP-style JSON-RPC endpoint (tools/list, tools/call). VICTUS reports only real probe results.', permission: 'external · confirmation for writes', available: settings.mcpServers.length > 0, status: settings.mcpServers.length ? `${settings.mcpServers.length} registered` : 'none connected in this workspace', icon: <PlugZap size={17} /> },
  ];

  const runCalc = () => {
    try { setCalcOut(`${calcInput} = ${evaluateExpression(calcInput)}`); }
    catch (e) { setCalcOut(`Error: ${e instanceof Error ? e.message : 'invalid'}`); }
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setDocErr(null); setDocPreview(null); setDocName(f.name);
    try {
      const content = await readDocument(f);
      setDocPreview(content.slice(0, 900));
      onDocumentAnalysed(f.name, content.slice(0, 60000));
    } catch (e) { setDocErr(e instanceof Error ? e.message : 'Could not read file.'); }
  };

  const probeMcp = async (srv: { id: string; name: string; url: string }) => {
    setMcpStatus((s) => ({ ...s, [srv.id]: 'probing…' }));
    try {
      const res = await fetch(srv.url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }),
        signal: AbortSignal.timeout(15000),
      });
      const text = await res.text();
      setMcpStatus((s) => ({ ...s, [srv.id]: `HTTP ${res.status} — ${text.slice(0, 220)}` }));
    } catch (e) {
      setMcpStatus((s) => ({ ...s, [srv.id]: `Unreachable: ${e instanceof Error ? e.message : 'network/CORS error'}` }));
    }
  };

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Tools" sub="Tools VICTUS can use, with real status.">
        <ul className="tool-list">
          {tools.map((t) => (
            <li key={t.id} className="tool-item">
              <span className="tool-icon" aria-hidden>{t.icon}</span>
              <div className="tool-main">
                <strong>{t.name}</strong>
                <p>{t.description}</p>
                <span className="field-hint">Permission: {t.permission}</span>
              </div>
              <Badge tone={t.available ? 'ok' : 'warn'}>{t.status}</Badge>
            </li>
          ))}
        </ul>
      </Panel>

      <div className="two-col">
        <Panel title="Try the calculator" sub="Runs the same code path as chat.">
          <div className="field">
            <label htmlFor="calc-input">Expression</label>
            <input id="calc-input" value={calcInput} onChange={(e) => setCalcInput(e.target.value)} />
          </div>
          <button type="button" className="btn btn--primary" onClick={runCalc}><Calculator size={15} /> Evaluate</button>
          {calcOut && <p className="tool-result" role="status">{calcOut}</p>}
        </Panel>

        <Panel title="Document analysis" sub="Text extracted on your device.">
          <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.html,.css" className="visually-hidden" aria-label="Choose document to analyse" onChange={(e) => void onFile(e.target.files?.[0])} />
          <button type="button" className="btn btn--secondary" onClick={() => fileRef.current?.click()}><FileText size={15} /> Choose file</button>
          {docName && <p className="field-hint">Loaded: {docName} — ask about it in chat.</p>}
          {docErr && <p className="error-text" role="alert">{docErr}</p>}
          {docPreview && <pre className="doc-preview" tabIndex={0} aria-label="Document preview">{docPreview}…</pre>}
        </Panel>
      </div>

      <Panel title="Web search" sub="Search keys stay in this browser.">
        <div className="field-row">
          <Field label="Search provider" htmlFor="search-provider">
            <select id="search-provider" value={settings.searchProvider} onChange={(e) => onSettings({ ...settings, searchProvider: e.target.value as Settings['searchProvider'] })}>
              <option value="duckduckgo">DuckDuckGo (no key)</option>
              <option value="tavily">Tavily (key required)</option>
              <option value="brave">Brave Search (key required)</option>
            </select>
          </Field>
          <Field label="API key (Tavily / Brave)" htmlFor="search-key" hint="Stored locally in this browser only.">
            <input id="search-key" type="password" value={settings.searchKey} onChange={(e) => onSettings({ ...settings, searchKey: e.target.value })} placeholder={settings.searchKey ? '•••• saved' : 'Paste key'} autoComplete="off" />
          </Field>
        </div>
      </Panel>

      <Panel title="MCP servers" sub="Registered MCP endpoints.">
        {settings.mcpServers.length === 0 ? (
          <p className="empty-state">No servers registered.</p>
        ) : (
          <ul className="tool-list">
            {settings.mcpServers.map((srv) => (
              <li key={srv.id} className="tool-item">
                <span className="tool-icon" aria-hidden><PlugZap size={17} /></span>
                <div className="tool-main"><strong>{srv.name}</strong><p className="mono">{srv.url}</p>
                  {mcpStatus[srv.id] && <p className="tool-result">{mcpStatus[srv.id]}</p>}</div>
                <button type="button" className="btn btn--secondary btn--sm" onClick={() => void probeMcp(srv)}><Wrench size={14} /> Probe</button>
                <button type="button" className="icon-btn icon-btn--danger" aria-label={`Remove MCP server ${srv.name}`} onClick={() => onSettings({ ...settings, mcpServers: settings.mcpServers.filter((x) => x.id !== srv.id) })}><Trash2 size={16} /></button>
              </li>
            ))}
          </ul>
        )}
        <form className="edge-form edge-form--inline" onSubmit={(e) => {
          e.preventDefault();
          if (!mcpUrl.trim()) return;
          onSettings({ ...settings, mcpServers: [...settings.mcpServers, { id: uid(), name: mcpName.trim() || 'MCP server', url: mcpUrl.trim() }] });
          setMcpName(''); setMcpUrl('');
        }}>
          <div className="field"><label htmlFor="mcp-name">Server name</label><input id="mcp-name" value={mcpName} onChange={(e) => setMcpName(e.target.value)} placeholder="e.g. local-tools" /></div>
          <div className="field grow"><label htmlFor="mcp-url">Endpoint URL</label><input id="mcp-url" value={mcpUrl} onChange={(e) => setMcpUrl(e.target.value)} placeholder="https://…/mcp" required /></div>
          <button type="submit" className="btn btn--secondary"><Plus size={15} /> Register</button>
        </form>
      </Panel>
    </motion.div>
  );
}
