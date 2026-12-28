import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Sparkles, SquarePen, Search, Mic, ImagePlus, Clapperboard,
  Settings as SettingsIcon, Trash2, Pencil, Check, X, PanelLeft,
  HeartPulse, ClipboardList, CalendarCheck2, Stethoscope, Building2, Pill, CalendarDays,
  LayoutDashboard, BarChart3, LogIn, LogOut, ShieldCheck,
} from 'lucide-react';
import type { Conversation } from '../types';
import type { HospitalUser } from '../hospital/types';

/* Navigation: hospital services first (chat, registration, appointments,
   doctors, info, pharmacy), then role-based account panels, then the legacy
   VICTUS tools (voice/image/video) and conversation history. Backend routes
   enforce roles; this sidebar only mirrors them for display. */
export type MainSection =
  | 'chat' | 'library' | 'skills' | 'mcp' | 'tools' | 'memory' | 'graph' | 'settings' | 'profile'
  | 'voice' | 'image' | 'video'
  | 'login' | 'register' | 'book-appointment' | 'doctors' | 'hospital-info' | 'pharmacy'
  | 'my-appointments' | 'patient-dashboard' | 'doctor-dashboard' | 'admin-dashboard' | 'analytics';

function groupLabel(at: number): string {
  const now = new Date();
  const d = new Date(at);
  const startOf = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const day = 86400000;
  const diff = Math.round((startOf(now) - startOf(d)) / day);
  if (diff <= 0) return 'Today';
  if (diff === 1) return 'Yesterday';
  if (diff <= 7) return 'Previous 7 Days';
  return 'Older';
}
const GROUP_ORDER = ['Today', 'Yesterday', 'Previous 7 Days', 'Older'];

export default function Sidebar({
  section, onSection, conversations, activeId, onSelect, onNewChat, onRename, onDeleteRequest,
  collapsed, onToggleCollapse, mobileOpen, onCloseMobile, user, onLogout,
}: {
  section: MainSection;
  onSection: (s: MainSection) => void;
  conversations: Conversation[];
  activeId: string | null;
  onSelect: (id: string) => void;
  onNewChat: () => void;
  onRename: (id: string, title: string) => void;
  onDeleteRequest: (c: Conversation) => void;
  collapsed: boolean;
  onToggleCollapse: () => void;
  mobileOpen: boolean;
  onCloseMobile: () => void;
  user?: HospitalUser | null;
  onLogout?: () => void;
}) {
  const [query, setQuery] = useState('');
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => { if (renamingId) renameInputRef.current?.select(); }, [renamingId]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    const sorted = conversations.filter((c) => c.messages.length > 0).sort((a, b) => b.updatedAt - a.updatedAt);
    if (!q) return sorted;
    return sorted.filter((c) =>
      c.title.toLowerCase().includes(q) || c.messages.some((m) => m.text.toLowerCase().includes(q)));
  }, [conversations, query]);

  const groups = useMemo(() => {
    const map = new Map<string, Conversation[]>();
    filtered.forEach((c) => {
      const g = groupLabel(c.updatedAt);
      map.set(g, [...(map.get(g) ?? []), c]);
    });
    return GROUP_ORDER.filter((g) => map.has(g)).map((g) => ({ label: g, items: map.get(g)! }));
  }, [filtered]);

  const commitRename = (id: string) => {
    const t = renameDraft.trim();
    if (t) onRename(id, t.slice(0, 80));
    setRenamingId(null);
  };

  const pick = (s: MainSection) => { onSection(s); onCloseMobile(); };
  const selectConv = (id: string) => { onSelect(id); onCloseMobile(); };

  const NavItem = ({ id, icon, label }: { id: MainSection; icon: ReactNode; label: string }) => (
    <button type="button" className={`sidebar-nav-item ${section === id ? 'sidebar-nav-item--active' : ''}`}
      onClick={() => pick(id)} aria-current={section === id ? 'page' : undefined} title={label}>
      {icon}<span className="sidebar-label">{label}</span>
    </button>
  );

  const GroupLabel = ({ children }: { children: ReactNode }) =>
    collapsed ? null : <p className="sidebar-group-label" style={{ marginTop: 10 }}>{children}</p>;

  return (
    <>
      <AnimatePresence>
        {mobileOpen && (
          <motion.div className="sidebar-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }} onClick={onCloseMobile} aria-hidden />
        )}
      </AnimatePresence>
      <aside
        className={`sidebar ${collapsed ? 'sidebar--collapsed' : ''} ${mobileOpen ? 'sidebar--mobile-open' : ''}`}
        aria-label="AarogyaCare navigation"
      >
        <div className="sidebar-brand">
          <span className="brand-mark brand-mark--sm" aria-hidden><HeartPulse size={16} /></span>
          <span className="sidebar-brand-name">AarogyaCare</span>
          <button type="button" className="icon-btn sidebar-collapse-btn" onClick={onToggleCollapse}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={collapsed ? 'Expand' : 'Collapse'}>
            <PanelLeft size={16} />
          </button>
          <button type="button" className="icon-btn sidebar-close-mobile" onClick={onCloseMobile} aria-label="Close navigation">
            <X size={17} />
          </button>
        </div>

        <div className="sidebar-body">
          <button type="button" className="sidebar-newchat" onClick={() => { onNewChat(); onCloseMobile(); }}>
            <SquarePen size={17} aria-hidden />
            <span className="sidebar-label">New Chat</span>
            <kbd className="sidebar-kbd" aria-hidden>Ctrl+Shift+O</kbd>
          </button>

          <nav className="sidebar-nav" aria-label="Hospital services">
            <GroupLabel>Hospital</GroupLabel>
            <NavItem id="book-appointment" icon={<CalendarCheck2 size={17} aria-hidden />} label="Book Appointment" />
            <NavItem id="register" icon={<ClipboardList size={17} aria-hidden />} label="Patient Registration" />
            <NavItem id="doctors" icon={<Stethoscope size={17} aria-hidden />} label="Doctor Directory" />
            <NavItem id="hospital-info" icon={<Building2 size={17} aria-hidden />} label="Hospital Information" />
            <NavItem id="pharmacy" icon={<Pill size={17} aria-hidden />} label="Pharmacy & Medicines" />
            <NavItem id="my-appointments" icon={<CalendarDays size={17} aria-hidden />} label="My Appointments" />

            <GroupLabel>Assistant tools</GroupLabel>
            <NavItem id="voice" icon={<Mic size={17} aria-hidden />} label="Voice Assistant" />
            <NavItem id="image" icon={<ImagePlus size={17} aria-hidden />} label="Image Studio" />
            <NavItem id="video" icon={<Clapperboard size={17} aria-hidden />} label="Video Studio" />

            <GroupLabel>Account</GroupLabel>
            {!user && <NavItem id="login" icon={<LogIn size={17} aria-hidden />} label="Sign in" />}
            {user?.role === 'patient' && <NavItem id="patient-dashboard" icon={<LayoutDashboard size={17} aria-hidden />} label="Patient Dashboard" />}
            {user?.role === 'doctor' && <NavItem id="doctor-dashboard" icon={<LayoutDashboard size={17} aria-hidden />} label="Doctor Dashboard" />}
            {user?.role === 'admin' && (
              <>
                <NavItem id="admin-dashboard" icon={<ShieldCheck size={17} aria-hidden />} label="Admin Dashboard" />
                <NavItem id="analytics" icon={<BarChart3 size={17} aria-hidden />} label="Chatbot Analytics" />
              </>
            )}
          </nav>

          {!collapsed && (
            <div className="sidebar-search">
              <Search size={15} aria-hidden />
              <label className="visually-hidden" htmlFor="conv-search">Search chats</label>
              <input id="conv-search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats" />
              {query && (
                <button type="button" className="mini-btn" onClick={() => setQuery('')} aria-label="Clear search"><X size={13} /></button>
              )}
            </div>
          )}

          {!collapsed && (
            <div className="sidebar-convs" aria-label="Recent conversations">
              {filtered.length === 0 ? (
                <p className="sidebar-empty">{query ? 'No conversations match your search.' : 'No conversations yet — start a new chat.'}</p>
              ) : groups.map((g) => (
                <div key={g.label} className="sidebar-group">
                  <p className="sidebar-group-label">{g.label}</p>
                  <ul className="sidebar-conv-list">
                    {g.items.map((c) => (
                      <li key={c.id} className={`sidebar-conv ${c.id === activeId && section === 'chat' ? 'sidebar-conv--active' : ''}`}>
                        {renamingId === c.id ? (
                          <form className="conv-rename-form" onSubmit={(e) => { e.preventDefault(); commitRename(c.id); }}>
                            <label className="visually-hidden" htmlFor={`rename-${c.id}`}>Rename conversation</label>
                            <input id={`rename-${c.id}`} ref={renameInputRef} value={renameDraft} onChange={(e) => setRenameDraft(e.target.value)}
                              onBlur={() => commitRename(c.id)} autoFocus />
                            <button type="submit" className="mini-btn" aria-label="Save title"><Check size={14} /></button>
                          </form>
                        ) : (
                          <>
                            <button type="button" className="sidebar-conv-main" onClick={() => selectConv(c.id)}
                              aria-current={c.id === activeId && section === 'chat' ? 'true' : undefined} title={c.title}>
                              <Sparkles size={12} aria-hidden style={{ flex: 'none', opacity: 0.55 }} />
                              <span className="sidebar-conv-title">{c.title}</span>
                            </button>
                            <span className="sidebar-conv-actions">
                              <button type="button" className="mini-btn" aria-label={`Rename conversation ${c.title}`}
                                onClick={() => { setRenamingId(c.id); setRenameDraft(c.title); }}>
                                <Pencil size={13} />
                              </button>
                              <button type="button" className="mini-btn mini-btn--danger" aria-label={`Delete conversation ${c.title}`}
                                onClick={() => onDeleteRequest(c)}>
                                <Trash2 size={13} />
                              </button>
                            </span>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="sidebar-foot">
          {user ? (
            <div className="sidebar-user-row">
              <span className="sidebar-avatar" aria-hidden>{user.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('')}</span>
              {!collapsed && (
                <span className="sidebar-user-text">
                  <strong>{user.name}</strong>
                  <small>{user.role === 'admin' ? 'Administrator' : user.role === 'doctor' ? 'Doctor' : 'Patient'}</small>
                </span>
              )}
              {onLogout && (
                <button type="button" className="icon-btn" onClick={onLogout} aria-label="Sign out" title={`Sign out (${user.email})`}>
                  <LogOut size={15} />
                </button>
              )}
            </div>
          ) : null}
          <button type="button" className={`sidebar-nav-item ${section === 'profile' ? 'sidebar-nav-item--active' : ''}`}
            onClick={() => pick('profile')} aria-current={section === 'profile' ? 'page' : undefined} title="Profile">
            <span className="sidebar-avatar" aria-hidden>RV</span><span className="sidebar-label">Profile</span>
          </button>
          <button type="button" className={`sidebar-nav-item ${section === 'settings' ? 'sidebar-nav-item--active' : ''}`}
            onClick={() => pick('settings')} aria-current={section === 'settings' ? 'page' : undefined} title="Settings">
            <SettingsIcon size={17} /><span className="sidebar-label">Settings</span>
          </button>
        </div>
      </aside>
    </>
  );
}
