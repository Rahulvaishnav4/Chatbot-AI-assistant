import { useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, Plus, Trash2, ZoomIn, ZoomOut, Maximize2 } from 'lucide-react';
import type { GraphEdge, GraphNode, MemoryCategory } from '../types';
import { uid } from '../store';
import { Badge, Modal, Panel, fadeUp } from './ui';

const CATEGORIES: { id: string; label: string; color: string }[] = [
  { id: 'personal', label: 'Personal Profile', color: '#22d3ee' },
  { id: 'education', label: 'Education', color: '#a78bfa' },
  { id: 'skill', label: 'Technical Skills', color: '#34d399' },
  { id: 'project', label: 'Projects', color: '#fbbf24' },
  { id: 'internship', label: 'Internships', color: '#f472b6' },
  { id: 'business', label: 'WEBADDICTED.IN / Business', color: '#fb923c' },
  { id: 'creator', label: 'Social / Creator', color: '#38bdf8' },
  { id: 'goal', label: 'Career Goals', color: '#e879f9' },
  { id: 'interest', label: 'Interests', color: '#facc15' },
  { id: 'preference', label: 'Preferences', color: '#2dd4bf' },
  { id: 'activity', label: 'Ongoing Activities', color: '#94a3b8' },
  { id: 'general', label: 'General', color: '#64748b' },
];
const colorOf = (c: string) => CATEGORIES.find((x) => x.id === c)?.color ?? '#64748b';

export default function GraphView({
  nodes, edges, onChange,
}: {
  nodes: GraphNode[]; edges: GraphEdge[];
  onChange: (nodes: GraphNode[], edges: GraphEdge[]) => void;
}) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState<string>('all');
  const [selectedId, setSelectedId] = useState<string | null>('personal');
  const [view, setView] = useState({ x: 460, y: 330, k: 0.82 });
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState(false);
  const [edgeTarget, setEdgeTarget] = useState('');
  const [edgeLabel, setEdgeLabel] = useState('related to');
  const drag = useRef<{ mode: 'pan' | 'node'; id?: string; startX: number; startY: number; vx: number; vy: number } | null>(null);
  const svgRef = useRef<SVGSVGElement>(null);

  const selected = nodes.find((n) => n.id === selectedId) ?? null;
  const relEdges = selected ? edges.filter((e) => e.from === selected.id || e.to === selected.id) : [];

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return nodes.filter((n) =>
      (filter === 'all' || n.category === filter) &&
      (!q || `${n.label} ${n.detail}`.toLowerCase().includes(q)));
  }, [nodes, query, filter]);
  const visibleIds = useMemo(() => new Set(visible.map((n) => n.id)), [visible]);

  const toWorld = (cx: number, cy: number) => {
    const rect = svgRef.current?.getBoundingClientRect();
    if (!rect) return { x: 0, y: 0 };
    return { x: (cx - rect.left - view.x) / view.k, y: (cy - rect.top - view.y) / view.k };
  };

  const onPointerDown = (e: React.PointerEvent, nodeId?: string) => {
    (e.currentTarget as Element).setPointerCapture?.(e.pointerId);
    drag.current = nodeId
      ? { mode: 'node', id: nodeId, startX: e.clientX, startY: e.clientY, vx: 0, vy: 0 }
      : { mode: 'pan', startX: e.clientX, startY: e.clientY, vx: view.x, vy: view.y };
  };
  const onPointerMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    if (d.mode === 'pan') setView((v) => ({ ...v, x: d.vx + (e.clientX - d.startX), y: d.vy + (e.clientY - d.startY) }));
    else if (d.id) {
      const w = toWorld(e.clientX, e.clientY);
      onChange(nodes.map((n) => (n.id === d.id ? { ...n, x: Math.round(w.x), y: Math.round(w.y) } : n)), edges);
    }
  };
  const onWheel = (e: React.WheelEvent) => {
    const f = e.deltaY < 0 ? 1.12 : 0.89;
    setView((v) => {
      const k = Math.max(0.25, Math.min(2.6, v.k * f));
      return { ...v, k };
    });
  };

  const patchNode = (id: string, patch: Partial<GraphNode>) => onChange(nodes.map((n) => (n.id === id ? { ...n, ...patch } : n)), edges);
  const deleteNode = (id: string) => {
    onChange(nodes.filter((n) => n.id !== id), edges.filter((e) => e.from !== id && e.to !== id));
    setSelectedId('personal');
  };

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Knowledge Graph" sub="Drag to explore · scroll to zoom"
        right={<button type="button" className="btn btn--secondary" onClick={() => setAdding(true)}><Plus size={16} /> Add node</button>}>
        <div className="toolbar">
          <div className="search-box">
            <Search size={16} aria-hidden />
            <label className="visually-hidden" htmlFor="graph-search">Search nodes</label>
            <input id="graph-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search nodes…" />
          </div>
          <label className="visually-hidden" htmlFor="graph-filter">Filter by category</label>
          <select id="graph-filter" value={filter} onChange={(e) => setFilter(e.target.value)}>
            <option value="all">All categories</option>
            {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
          </select>
          <div className="zoom-btns" role="group" aria-label="Zoom controls">
            <button type="button" className="icon-btn" aria-label="Zoom in" onClick={() => setView((v) => ({ ...v, k: Math.min(2.6, v.k * 1.2) }))}><ZoomIn size={16} /></button>
            <button type="button" className="icon-btn" aria-label="Zoom out" onClick={() => setView((v) => ({ ...v, k: Math.max(0.25, v.k / 1.2) }))}><ZoomOut size={16} /></button>
            <button type="button" className="icon-btn" aria-label="Reset view" onClick={() => setView({ x: 460, y: 330, k: 0.82 })}><Maximize2 size={15} /></button>
          </div>
          <span className="field-hint">{visible.length} of {nodes.length} nodes · {edges.length} relationships</span>
        </div>

        <div className="graph-layout">
          <div className="graph-canvas-wrap">
            <svg ref={svgRef} className="graph-svg" role="application" aria-label="Interactive knowledge graph. Use the node list beside it for keyboard navigation."
              onPointerDown={(e) => onPointerDown(e)} onPointerMove={onPointerMove} onPointerUp={() => (drag.current = null)} onPointerLeave={() => (drag.current = null)}
              onWheel={onWheel} viewBox="0 0 920 660" preserveAspectRatio="xMidYMid meet" style={{ touchAction: 'none' }}>
              <g transform={`translate(${view.x} ${view.y}) scale(${view.k})`}>
                {edges.filter((e) => visibleIds.has(e.from) && visibleIds.has(e.to)).map((e) => {
                  const a = nodes.find((n) => n.id === e.from)!;
                  const b = nodes.find((n) => n.id === e.to)!;
                  return (
                    <g key={e.id}>
                      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="rgba(148,197,255,0.28)" strokeWidth={1.4 / view.k} />
                      <text x={(a.x + b.x) / 2} y={(a.y + b.y) / 2 - 6 / view.k} fill="#8fa1ba" fontSize={11 / view.k} textAnchor="middle">{e.label}</text>
                    </g>
                  );
                })}
                {visible.map((n) => (
                  <g key={n.id} transform={`translate(${n.x} ${n.y})`} className="graph-node"
                    onPointerDown={(e) => { e.stopPropagation(); onPointerDown(e, n.id); setSelectedId(n.id); }} tabIndex={0} role="button"
                    aria-label={`${n.label}, ${n.category}. Press Enter to inspect.`}
                    onKeyDown={(e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); setSelectedId(n.id); } }}>
                    <circle r={n.id === 'personal' ? 30 : 22} fill={`${colorOf(n.category)}22`} stroke={colorOf(n.category)} strokeWidth={selectedId === n.id ? 3 : 1.6} />
                    <text y={4} textAnchor="middle" fill={colorOf(n.category)} fontSize={n.id === 'personal' ? 15 : 12} fontWeight={700}>
                      {n.label.split(' ').map((w) => w[0]).slice(0, 2).join('').toUpperCase()}
                    </text>
                    <text y={-34} textAnchor="middle" fill="#e8eef7" fontSize={13} fontWeight={600}>{n.label}</text>
                  </g>
                ))}
              </g>
            </svg>
            <ul className="visually-hidden">
              {nodes.map((n) => <li key={n.id}><button type="button" onClick={() => setSelectedId(n.id)}>{n.label}</button></li>)}
            </ul>
          </div>

          <aside className="graph-inspector" aria-label="Node details">
            {selected ? (
              <>
                <div className="panel-head">
                  <div><h3>{selected.label}</h3><p>{CATEGORIES.find((c) => c.id === selected.category)?.label ?? selected.category}{selected.seed ? ' · seed node (editable)' : ' · added by you'}</p></div>
                  <button type="button" className="icon-btn" aria-label={`Delete node ${selected.label}`} onClick={() => deleteNode(selected.id)}><Trash2 size={16} /></button>
                </div>
                <p className="node-detail">{selected.detail}</p>
                <button type="button" className="btn btn--secondary" onClick={() => setEditing(true)}>Edit node</button>

                <h4>Relationships ({relEdges.length})</h4>
                {relEdges.length ? (
                  <ul className="rel-list">
                    {relEdges.map((e) => {
                      const other = nodes.find((n) => n.id === (e.from === selected.id ? e.to : e.from));
                      return (
                        <li key={e.id}>
                          <button type="button" className="link-btn" onClick={() => other && setSelectedId(other.id)}>
                            {e.from === selected.id ? `${e.label} → ${other?.label}` : `${other?.label} → ${e.label}`}
                          </button>
                          <button type="button" className="mini-btn" aria-label={`Remove relationship ${e.label}`} onClick={() => onChange(nodes, edges.filter((x) => x.id !== e.id))}><Trash2 size={13} /></button>
                        </li>
                      );
                    })}
                  </ul>
                ) : <p className="field-hint">No relationships yet.</p>}

                <form className="edge-form" onSubmit={(ev) => {
                  ev.preventDefault();
                  if (!edgeTarget || edgeTarget === selected.id) return;
                  onChange(nodes, [...edges, { id: uid(), from: selected.id, to: edgeTarget, label: edgeLabel.trim() || 'related to' }]);
                  setEdgeTarget('');
                }}>
                  <label htmlFor="edge-target">Connect to</label>
                  <select id="edge-target" value={edgeTarget} onChange={(e) => setEdgeTarget(e.target.value)} required>
                    <option value="">Choose a node…</option>
                    {nodes.filter((n) => n.id !== selected.id).map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
                  </select>
                  <label htmlFor="edge-label">Relationship</label>
                  <input id="edge-label" value={edgeLabel} onChange={(e) => setEdgeLabel(e.target.value)} />
                  <button type="submit" className="btn btn--secondary btn--sm">Add relationship</button>
                </form>
                <div className="legend">
                  {CATEGORIES.map((c) => <span key={c.id}><i style={{ background: c.color }} />{c.label}</span>)}
                </div>
              </>
            ) : <p className="field-hint">Select a node to inspect it.</p>}
          </aside>
        </div>
      </Panel>

      <Modal open={editing && !!selected} title={selected ? `Edit — ${selected.label}` : 'Edit node'} onClose={() => setEditing(false)}>
        {selected && (
          <form className="form-stack" onSubmit={(e) => { e.preventDefault(); setEditing(false); }}>
            <div className="field"><label htmlFor="node-label">Label</label><input id="node-label" value={selected.label} onChange={(e) => patchNode(selected.id, { label: e.target.value, seed: false })} required /></div>
            <div className="field"><label htmlFor="node-cat">Category</label>
              <select id="node-cat" value={selected.category} onChange={(e) => patchNode(selected.id, { category: e.target.value as MemoryCategory, seed: false })}>
                {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
              </select></div>
            <div className="field"><label htmlFor="node-detail">Details</label>
              <textarea id="node-detail" rows={4} value={selected.detail} onChange={(e) => patchNode(selected.id, { detail: e.target.value, seed: false })} /></div>
            <button type="submit" className="btn btn--primary">Save node</button>
          </form>
        )}
      </Modal>

      <Modal open={adding} title="Add graph node" onClose={() => setAdding(false)}>
        <AddNodeForm onCancel={() => setAdding(false)} onAdd={(n) => {
          onChange([...nodes, n], edges);
          setSelectedId(n.id); setAdding(false);
        }} />
      </Modal>
    </motion.div>
  );
}

function AddNodeForm({ onAdd, onCancel }: { onAdd: (n: GraphNode) => void; onCancel: () => void }) {
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('general');
  const [detail, setDetail] = useState('');
  return (
    <form className="form-stack" onSubmit={(e) => {
      e.preventDefault();
      onAdd({ id: uid(), label: label.trim(), category, detail: detail.trim() || 'No details yet.', x: (Math.random() - 0.5) * 400, y: (Math.random() - 0.5) * 300 });
    }}>
      <div className="field"><label htmlFor="add-label">Label</label><input id="add-label" value={label} onChange={(e) => setLabel(e.target.value)} required autoFocus /></div>
      <div className="field"><label htmlFor="add-cat">Category</label>
        <select id="add-cat" value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
          {CATEGORIES.map((c) => <option key={c.id} value={c.id}>{c.label}</option>)}
        </select></div>
      <div className="field"><label htmlFor="add-detail">Details</label><textarea id="add-detail" rows={3} value={detail} onChange={(e) => setDetail(e.target.value)} /></div>
      <div className="dialog-actions">
        <button type="button" className="btn btn--secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn--primary"><Plus size={15} /> Add node</button>
      </div>
    </form>
  );
}
