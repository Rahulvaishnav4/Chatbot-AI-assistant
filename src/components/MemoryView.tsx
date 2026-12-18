import { useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { Search, Plus, Pencil, Trash2, Download } from 'lucide-react';
import type { Memory, MemoryCategory, MemoryKind } from '../types';
import { uid } from '../store';
import { makeMemory } from '../engine';
import { Modal, Panel, fadeUp } from './ui';

const KINDS: { id: MemoryKind; label: string }[] = [
  { id: 'confirmed', label: 'Confirmed' },
  { id: 'historical', label: 'Historical' },
  { id: 'temporary', label: 'Temporary' },
  { id: 'assumption', label: 'Assumption' },
];
const kindOf = (k: MemoryKind) => KINDS.find((x) => x.id === k) ?? KINDS[0];

const CATS: MemoryCategory[] = ['profile', 'education', 'skill', 'project', 'internship', 'business', 'creator', 'goal', 'interest', 'preference', 'activity', 'general'];

export default function MemoryView({
  memories, onChange, autoMemory, onAutoMemoryChange, onDeleteRequest,
}: {
  memories: Memory[];
  onChange: (m: Memory[]) => void;
  autoMemory: boolean;
  onAutoMemoryChange: (v: boolean) => void;
  onDeleteRequest: (m: Memory) => void;
}) {
  const [query, setQuery] = useState('');
  const [catFilter, setCatFilter] = useState<string>('all');
  const [kindFilter, setKindFilter] = useState<string>('all');
  const [editing, setEditing] = useState<Memory | null>(null);
  const [adding, setAdding] = useState(false);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return memories
      .filter((m) => (catFilter === 'all' || m.category === catFilter) && (kindFilter === 'all' || m.kind === kindFilter))
      .filter((m) => !q || `${m.title} ${m.detail} ${m.category}`.toLowerCase().includes(q))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [memories, query, catFilter, kindFilter]);

  const confirmedCount = memories.filter((m) => m.kind === 'confirmed').length;
  const assumptionCount = memories.filter((m) => m.kind === 'assumption').length;

  const exportJson = () => {
    const blob = new Blob([JSON.stringify(memories, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = `victus-memories-${new Date().toISOString().slice(0, 10)}.json`;
    a.click(); URL.revokeObjectURL(url);
  };

  const patch = (id: string, p: Partial<Memory>) => onChange(memories.map((m) => (m.id === id ? { ...m, ...p, updatedAt: Date.now() } : m)));

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Memory"
        right={<><button type="button" className="btn btn--secondary" onClick={exportJson}><Download size={15} /> Export</button>
          <button type="button" className="btn btn--primary" onClick={() => setAdding(true)}><Plus size={15} /> Add memory</button></>}>
        <p className="memory-summary">
          {memories.length} saved · {confirmedCount} confirmed{assumptionCount ? ` · ${assumptionCount} to verify` : ''}
        </p>

        <div className="toolbar">
          <div className="search-box"><Search size={16} aria-hidden />
            <label className="visually-hidden" htmlFor="mem-search">Search memories</label>
            <input id="mem-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search memories…" /></div>
          <label className="visually-hidden" htmlFor="mem-cat">Filter by category</label>
          <select id="mem-cat" value={catFilter} onChange={(e) => setCatFilter(e.target.value)}>
            <option value="all">All categories</option>{CATS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <label className="visually-hidden" htmlFor="mem-kind">Filter by kind</label>
          <select id="mem-kind" value={kindFilter} onChange={(e) => setKindFilter(e.target.value)}>
            <option value="all">All kinds</option>{KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select>
          <label className="switch-row">
            <input type="checkbox" checked={autoMemory} onChange={(e) => onAutoMemoryChange(e.target.checked)} />
            <span>Auto-save from chat</span>
          </label>
        </div>
        <p className="field-hint memory-autohint">
          {autoMemory ? 'Chat facts are saved as assumptions for your review.' : 'Only “Remember …” messages are saved.'}
        </p>

        {filtered.length === 0 ? (
          <p className="empty-state">No memories match.</p>
        ) : (
          <ul className="memory-list">
            {filtered.map((m) => (
              <li key={m.id} className="memory-item">
                <div className="memory-main">
                  <strong>{m.title}</strong>
                  <p>{m.detail}</p>
                  <div className="memory-meta" title={`Source: ${m.source}`}>
                    <span>{kindOf(m.kind).label}</span>
                    <span>{m.category}</span>
                    <span>{Math.round(m.confidence * 100)}%</span>
                    <span className="conf-bar" aria-hidden><i style={{ width: `${Math.round(m.confidence * 100)}%` }} /></span>
                    <span>{new Date(m.updatedAt).toLocaleDateString([], { day: 'numeric', month: 'short' })}</span>
                  </div>
                </div>
                <div className="memory-actions">
                  <button type="button" className="icon-btn" aria-label={`Edit memory ${m.title}`} onClick={() => setEditing(m)}><Pencil size={16} /></button>
                  <button type="button" className="icon-btn icon-btn--danger" aria-label={`Delete memory ${m.title}`} onClick={() => onDeleteRequest(m)}><Trash2 size={16} /></button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Modal open={!!editing} title="Edit memory" onClose={() => setEditing(null)}>
        {editing && (
          <form className="form-stack" onSubmit={(e) => { e.preventDefault(); setEditing(null); }}>
            <div className="field"><label htmlFor="edit-title">Title</label><input id="edit-title" value={editing.title} onChange={(e) => { const v = { ...editing, title: e.target.value }; setEditing(v); patch(editing.id, { title: e.target.value }); }} /></div>
            <div className="field"><label htmlFor="edit-detail">Detail</label><textarea id="edit-detail" rows={3} value={editing.detail} onChange={(e) => { setEditing({ ...editing, detail: e.target.value }); patch(editing.id, { detail: e.target.value }); }} /></div>
            <div className="field-row">
              <div className="field"><label htmlFor="edit-cat">Category</label>
                <select id="edit-cat" value={editing.category} onChange={(e) => { setEditing({ ...editing, category: e.target.value as MemoryCategory }); patch(editing.id, { category: e.target.value as MemoryCategory }); }}>
                  {CATS.map((c) => <option key={c} value={c}>{c}</option>)}
                </select></div>
              <div className="field"><label htmlFor="edit-kind">Kind</label>
                <select id="edit-kind" value={editing.kind} onChange={(e) => { const k = e.target.value as MemoryKind; setEditing({ ...editing, kind: k, temporal: k === 'historical' ? 'historical' : k === 'temporary' ? 'temporary' : 'current' }); patch(editing.id, { kind: k, temporal: k === 'historical' ? 'historical' : k === 'temporary' ? 'temporary' : 'current' }); }}>
                  {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
                </select></div>
            </div>
            <div className="field"><label htmlFor="edit-conf">Confidence: {Math.round(editing.confidence * 100)}%</label>
              <input id="edit-conf" type="range" min={5} max={100} value={Math.round(editing.confidence * 100)} onChange={(e) => { const c = Number(e.target.value) / 100; setEditing({ ...editing, confidence: c }); patch(editing.id, { confidence: c }); }} /></div>
            <p className="field-hint">{editing.source}</p>
            <button type="submit" className="btn btn--primary">Done</button>
          </form>
        )}
      </Modal>

      <Modal open={adding} title="Add memory" onClose={() => setAdding(false)}>
        <AddMemoryForm onCancel={() => setAdding(false)} onAdd={(m) => { onChange([m, ...memories]); setAdding(false); }} />
      </Modal>
    </motion.div>
  );
}

function AddMemoryForm({ onAdd, onCancel }: { onAdd: (m: Memory) => void; onCancel: () => void }) {
  const [text, setText] = useState('');
  const [category, setCategory] = useState<MemoryCategory>('general');
  const [kind, setKind] = useState<MemoryKind>('confirmed');
  return (
    <form className="form-stack" onSubmit={(e) => {
      e.preventDefault();
      if (!text.trim()) return;
      const m = makeMemory(text, 'manual entry', kind, kind === 'confirmed' ? 1 : 0.7, category);
      m.id = uid(); onAdd(m);
    }}>
      <div className="field"><label htmlFor="add-mem">Memory</label><textarea id="add-mem" rows={3} value={text} onChange={(e) => setText(e.target.value)} placeholder="What should VICTUS remember?" required autoFocus /></div>
      <div className="field-row">
        <div className="field"><label htmlFor="add-mem-cat">Category</label>
          <select id="add-mem-cat" value={category} onChange={(e) => setCategory(e.target.value as MemoryCategory)}>
            {CATS.map((c) => <option key={c} value={c}>{c}</option>)}
          </select></div>
        <div className="field"><label htmlFor="add-mem-kind">Kind</label>
          <select id="add-mem-kind" value={kind} onChange={(e) => setKind(e.target.value as MemoryKind)}>
            {KINDS.map((k) => <option key={k.id} value={k.id}>{k.label}</option>)}
          </select></div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="btn btn--secondary" onClick={onCancel}>Cancel</button>
        <button type="submit" className="btn btn--primary"><Plus size={15} /> Save</button>
      </div>
    </form>
  );
}
