import type { ReactNode } from 'react';
import { motion } from 'framer-motion';
import { fadeUp } from '../components/ui';
import type { UserRole } from './types';

export type HospSection =
  | 'chat' | 'login' | 'register' | 'book-appointment' | 'doctors' | 'hospital-info' | 'pharmacy'
  | 'my-appointments' | 'patient-dashboard' | 'doctor-dashboard' | 'admin-dashboard' | 'analytics';

export function StatCard({ label, value, sub }: { label: string; value: ReactNode; sub?: string }) {
  return (
    <div className="h-stat">
      <span className="h-stat-value">{value}</span>
      <span className="h-stat-label">{label}</span>
      {sub && <span className="h-stat-sub">{sub}</span>}
    </div>
  );
}

const STATUS_CLASS: Record<string, string> = {
  Confirmed: 'h-status--ok',
  Completed: 'h-status--done',
  Pending: 'h-status--warn',
  Cancelled: 'h-status--bad',
};

export function StatusPill({ status }: { status: string }) {
  return <span className={`h-status ${STATUS_CLASS[status] || ''}`}>{status}</span>;
}

export function Pager({ page, pages, onPage }: { page: number; pages: number; onPage: (p: number) => void }) {
  if (pages <= 1) return null;
  return (
    <div className="h-pager">
      <button type="button" className="btn btn--secondary btn--sm" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {pages}</span>
      <button type="button" className="btn btn--secondary btn--sm" disabled={page >= pages} onClick={() => onPage(page + 1)}>Next</button>
    </div>
  );
}

export function FieldError({ msg }: { msg?: string }) {
  if (!msg) return null;
  return <p className="h-field-error" role="alert">{msg}</p>;
}

export function GateNotice({ title, body, actionLabel, onAction }: { title: string; body: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <motion.section {...fadeUp} className="h-gate glass-panel">
      <h2>{title}</h2>
      <p>{body}</p>
      {actionLabel && onAction && (
        <button type="button" className="btn btn--primary" onClick={onAction}>{actionLabel}</button>
      )}
    </motion.section>
  );
}

export const roleLabel = (r: UserRole | 'guest' | null | undefined) =>
  r === 'admin' ? 'Administrator' : r === 'doctor' ? 'Doctor' : r === 'patient' ? 'Patient' : 'Guest';

export const initials = (name: string) =>
  name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]?.toUpperCase()).join('') || '?';

export const fmtDate = (iso: string) => {
  const d = new Date(`${iso}T00:00:00`);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
};
export const fmtDateTime = (ts: number) => new Date(ts).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
