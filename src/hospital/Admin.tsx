import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Activity, BarChart3, BedDouble, CalendarCheck2, CheckCircle2, Clock3, Coins, Download, ExternalLink, FileSpreadsheet, Loader2, MessageSquareText, MessagesSquare, Pill, Plus, RefreshCw, Sheet, ShieldCheck, Stethoscope, ThumbsDown, Trash2, Users } from 'lucide-react';
import { fadeUp, Panel } from '../components/ui';
import { ApiError, hospitalApi } from './api';
import type { useHospitalSession } from './useHospitalSession';
import type { HospSection } from './shared';
import { fmtDateTime, GateNotice, Pager, StatCard, StatusPill } from './shared';
import { inr } from './types';
import type { AnalyticsData, AnalyticsEvent, Appointment, Doctor, Page, PatientRecord } from './types';

type Hosp = ReturnType<typeof useHospitalSession>;
const WEEK = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const STATUSES = ['Pending', 'Confirmed', 'Completed', 'Cancelled'];

/* ------------------------------- Admin Dashboard ------------------------------- */

type AdminTab = 'overview' | 'doctors' | 'departments' | 'medicines' | 'patients' | 'appointments' | 'users' | 'billing' | 'audit' | 'sheets';

export function AdminDashboard({ hosp, onNavigate }: { hosp: Hosp; onNavigate: (s: HospSection) => void }) {
  const user = hosp.user;
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<{ counts: Record<string, number>; recentAppointments: Appointment[] } | null>(null);
  const [exportBusy, setExportBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const loadOverview = useCallback(async () => {
    try { setOverview(await hospitalApi.adminOverview()); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load overview'); }
  }, []);

  useEffect(() => { if (user?.role === 'admin') void loadOverview(); }, [user, loadOverview]);

  if (!user) return <GateNotice title="Admins only" body="Sign in as admin to manage the hospital." actionLabel="Sign in" onAction={() => onNavigate('login')} />;
  if (user.role !== 'admin') return <GateNotice title="Admins only" body="Patients & doctors can't open this space." actionLabel="Open my panel" onAction={() => onNavigate(user.role === 'doctor' ? 'doctor-dashboard' : 'patient-dashboard')} />;

  const download = async (sheet: 'patients' | 'appointments' | 'feedback' | 'contact' | 'all') => {
    setExportBusy(sheet);
    setError(null);
    try { await hospitalApi.downloadExport(sheet); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Download failed'); }
    finally { setExportBusy(null); }
  };

  const tabs: { id: AdminTab; label: string }[] = [
    { id: 'overview', label: 'Overview' }, { id: 'doctors', label: 'Doctors' }, { id: 'departments', label: 'Departments' },
    { id: 'medicines', label: 'Medicines' }, { id: 'patients', label: 'Patients' }, { id: 'appointments', label: 'Appointments' },
    { id: 'users', label: 'Users & Roles' }, { id: 'billing', label: 'Billing' }, { id: 'audit', label: 'Audit Log' }, { id: 'sheets', label: 'Google Sheets' },
  ];

  return (
    <motion.div {...fadeUp} className="p-shell theme-admin">
      <header className="p-hero p-hero--admin">
        <span className="p-hero-ic"><ShieldCheck size={26} aria-hidden /></span>
        <h2>Control room</h2>
        <p>Doctors, visits, pharmacy &amp; records — one place.</p>
        <div className="p-hero-chips"><span className="p-hero-chip">Admin</span><span className="p-hero-chip">All actions logged</span></div>
      </header>
      <section className="p-card">
        <div className="p-tabs" role="tablist" aria-label="Admin sections">
          {tabs.map((t) => (
            <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`p-tab ${tab === t.id ? 'p-tab--active' : ''}`} onClick={() => setTab(t.id)}>{t.label}</button>
          ))}
        </div>
        {error && <p className="error-text" role="alert">{error}</p>}

        {tab === 'overview' && (
          <>
            <div className="p-stats">
              <div className="p-stat p-stat--teal"><span className="p-stat-ic"><Users size={17} aria-hidden /></span><span className="p-stat-val">{overview?.counts.patients ?? '—'}</span><span className="p-stat-lab">Patients</span></div>
              <div className="p-stat p-stat--sky"><span className="p-stat-ic"><Stethoscope size={17} aria-hidden /></span><span className="p-stat-val">{overview?.counts.doctors ?? '—'}</span><span className="p-stat-lab">Doctors</span><span className="p-stat-sub">{overview?.counts.departments ?? '—'} departments</span></div>
              <div className="p-stat p-stat--violet"><span className="p-stat-ic"><CalendarCheck2 size={17} aria-hidden /></span><span className="p-stat-val">{overview?.counts.appointmentsToday ?? '—'}</span><span className="p-stat-lab">Visits today</span><span className="p-stat-sub">{overview?.counts.pendingAppointments ?? '—'} waiting</span></div>
              <div className="p-stat p-stat--amber"><span className="p-stat-ic"><BedDouble size={17} aria-hidden /></span><span className="p-stat-val">{overview?.counts.freeBeds ?? '—'}</span><span className="p-stat-lab">Free beds</span><span className="p-stat-sub">of {overview?.counts.totalBeds ?? '—'}</span></div>
              <div className="p-stat p-stat--teal"><span className="p-stat-ic"><Pill size={17} aria-hidden /></span><span className="p-stat-val">{overview?.counts.lowStockMedicines ?? '—'}</span><span className="p-stat-lab">Low stock</span></div>
              <div className="p-stat p-stat--sky"><span className="p-stat-ic"><MessageSquareText size={17} aria-hidden /></span><span className="p-stat-val">{overview?.counts.conversations ?? '—'}</span><span className="p-stat-lab">Chats saved</span><span className="p-stat-sub">{overview?.counts.feedback ?? '—'} feedback</span></div>
            </div>
            <h3 style={{ margin: '18px 0 8px' }}>Excel downloads</h3>
            <div className="p-chiprow">
              {([['patients', 'Registrations'], ['appointments', 'Appointments'], ['feedback', 'Feedback'], ['contact', 'Contact requests'], ['all', 'All records']] as const).map(([sheet, label]) => (
                <button key={sheet} type="button" className="p-cta-soft p-cta--sm" disabled={exportBusy !== null} onClick={() => void download(sheet)}>
                  {exportBusy === sheet ? <Loader2 size={13} className="spin" aria-hidden /> : <FileSpreadsheet size={13} aria-hidden />} {label} (.xlsx)
                </button>
              ))}
            </div>
            <p className="p-note">Auto-saved from every form. Admin only · downloads logged.</p>
            <h3 style={{ margin: '18px 0 8px' }}>Latest bookings</h3>
            {overview?.recentAppointments.length ? (
              <ul className="h-appt-list">
                {overview.recentAppointments.map((a) => (
                  <li key={a.id} className="h-appt-row">
                    <div><strong>{a.id}</strong><span className="field-hint">{a.patientName} · {a.doctorName} · {a.date} {a.timeSlot}</span></div>
                    <StatusPill status={a.status} />
                  </li>
                ))}
              </ul>
            ) : <p className="empty-state">No appointments yet.</p>}
          </>
        )}

        {tab === 'doctors' && <DoctorsAdmin hosp={hosp} onChanged={() => { void loadOverview(); void hosp.refreshSnapshot(); }} />}
        {tab === 'departments' && <DepartmentsAdmin hosp={hosp} onChanged={() => { void hosp.refreshSnapshot(); }} />}
        {tab === 'medicines' && <MedicinesAdmin hosp={hosp} onChanged={() => { void hosp.refreshSnapshot(); }} />}
        {tab === 'patients' && <PatientsAdmin />}
        {tab === 'appointments' && <AppointmentsAdmin hosp={hosp} />}
        {tab === 'users' && <UsersAdmin currentUserId={user.id} />}
        {tab === 'billing' && <BillingAdmin />}
        {tab === 'audit' && <AuditAdmin />}
        {tab === 'sheets' && <SheetsAdmin />}
      </section>
    </motion.div>
  );
}

function DoctorsAdmin({ hosp, onChanged }: { hosp: Hosp; onChanged: () => void }) {
  const snap = hosp.snapshot;
  const [editing, setEditing] = useState<Doctor | null>(null);
  const [showForm, setShowForm] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});

  const openNew = () => {
    setEditing(null);
    setForm({
      name: '', specialization: '', departmentId: snap?.departments[0]?.id || '', qualification: '', experienceYears: '5', fee: '600',
      roomNo: '', joiningDate: new Date().toISOString().slice(0, 10), leaveFrom: '', leaveTo: '', email: '', phone: '', rating: '4.5',
      salaryMonthly: '100000', bio: '', slots: '9:00 AM, 9:30 AM, 10:00 AM, 10:30 AM',
      ...Object.fromEntries(WEEK.map((d) => [`sch-${d}`, d === 'Sun' ? 'Off' : '9:00 AM – 1:00 PM'])),
    });
    setShowForm(true);
    setError(null);
  };
  const openEdit = (d: Doctor) => {
    setEditing(d);
    setForm({
      name: d.name, specialization: d.specialization, departmentId: d.departmentId, qualification: d.qualification,
      experienceYears: String(d.experienceYears), fee: String(d.fee), roomNo: d.roomNo, joiningDate: d.joiningDate,
      leaveFrom: d.leaveFrom || '', leaveTo: d.leaveTo || '', email: d.email, phone: d.phone, rating: String(d.rating),
      salaryMonthly: String(d.salaryMonthly ?? 0), bio: d.bio, slots: d.slots.join(', '), available: d.available === false ? '' : 'yes',
      ...Object.fromEntries(WEEK.map((day) => [`sch-${day}`, d.schedule[day] || 'Off'])),
    });
    setShowForm(true);
    setError(null);
  };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name?.trim()) { setError('Doctor name is required'); return; }
    setBusy(true);
    setError(null);
    const payload: Record<string, unknown> = {
      name: form.name.trim(), specialization: form.specialization, departmentId: form.departmentId,
      qualification: form.qualification, experienceYears: Number(form.experienceYears) || 0, fee: Number(form.fee) || 0,
      roomNo: form.roomNo, joiningDate: form.joiningDate, leaveFrom: form.leaveFrom || null, leaveTo: form.leaveTo || null,
      email: form.email, phone: form.phone, rating: Number(form.rating) || 4.5, salaryMonthly: Number(form.salaryMonthly) || 0,
      bio: form.bio, slots: form.slots.split(',').map((s) => s.trim()).filter(Boolean),
      available: form.available !== '',
      schedule: Object.fromEntries(WEEK.map((d) => [d, form[`sch-${d}`] || 'Off'])),
    };
    try {
      if (editing) await hospitalApi.updateDoctor(editing.id, payload);
      else await hospitalApi.createDoctor(payload);
      setShowForm(false);
      setEditing(null);
      setNote(editing ? 'Doctor updated.' : 'Doctor added to the hospital database.');
      onChanged();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (d: Doctor) => {
    if (!window.confirm(`Remove ${d.name} from the hospital? This cannot be undone.`)) return;
    try { await hospitalApi.deleteDoctor(d.id); setNote(`${d.name} removed.`); onChanged(); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Delete failed'); }
  };

  const set = (k: string, v: string) => setForm((s) => ({ ...s, [k]: v }));

  return (
    <div>
      <div className="h-toolbar-row">
        <h3>Doctors ({snap?.doctors.length ?? 0})</h3>
        <button type="button" className="btn btn--primary btn--sm" onClick={openNew}><Plus size={14} aria-hidden /> Add doctor</button>
      </div>
      {note && <p className="h-note-ok" role="status">{note}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      {showForm && (
        <form onSubmit={(e) => void save(e)} className="h-admin-form">
          <div className="h-form-grid">
            <div className="field"><label htmlFor="ad-name">Name *</label><input id="ad-name" value={form.name || ''} onChange={(e) => set('name', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-spec">Specialization</label><input id="ad-spec" value={form.specialization || ''} onChange={(e) => set('specialization', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-dept">Department</label>
              <select id="ad-dept" value={form.departmentId || ''} onChange={(e) => set('departmentId', e.target.value)}>
                {(snap?.departments || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
            </div>
            <div className="field"><label htmlFor="ad-qual">Qualification</label><input id="ad-qual" value={form.qualification || ''} onChange={(e) => set('qualification', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-exp">Experience (years)</label><input id="ad-exp" type="number" min={0} value={form.experienceYears || ''} onChange={(e) => set('experienceYears', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-fee">Consultation fee (₹)</label><input id="ad-fee" type="number" min={0} value={form.fee || ''} onChange={(e) => set('fee', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-salary">Monthly salary (₹, admin-only)</label><input id="ad-salary" type="number" min={0} value={form.salaryMonthly || ''} onChange={(e) => set('salaryMonthly', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-room">Room / location</label><input id="ad-room" value={form.roomNo || ''} onChange={(e) => set('roomNo', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-join">Joining date</label><input id="ad-join" type="date" value={form.joiningDate || ''} onChange={(e) => set('joiningDate', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-lf">Leave from</label><input id="ad-lf" type="date" value={form.leaveFrom || ''} onChange={(e) => set('leaveFrom', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-lt">Leave to</label><input id="ad-lt" type="date" value={form.leaveTo || ''} onChange={(e) => set('leaveTo', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-email">Email</label><input id="ad-email" type="email" value={form.email || ''} onChange={(e) => set('email', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-phone">Phone</label><input id="ad-phone" value={form.phone || ''} onChange={(e) => set('phone', e.target.value)} /></div>
            <div className="field"><label htmlFor="ad-rating">Rating (0–5)</label><input id="ad-rating" type="number" step="0.1" min={0} max={5} value={form.rating || ''} onChange={(e) => set('rating', e.target.value)} /></div>
          </div>
          <div className="field">
            <label htmlFor="ad-bio">Bio</label>
            <textarea id="ad-bio" rows={2} value={form.bio || ''} onChange={(e) => set('bio', e.target.value)} />
          </div>
          <div className="field">
            <label htmlFor="ad-slots">Appointment slots (comma-separated, e.g. 9:00 AM, 9:30 AM)</label>
            <input id="ad-slots" value={form.slots || ''} onChange={(e) => set('slots', e.target.value)} />
          </div>
          <h4>Weekly schedule</h4>
          <div className="h-schedule-grid">
            {WEEK.map((d) => (
              <div className="field" key={d}>
                <label htmlFor={`ad-sch-${d}`}>{d}</label>
                <input id={`ad-sch-${d}`} value={form[`sch-${d}`] || ''} onChange={(e) => set(`sch-${d}`, e.target.value)} />
              </div>
            ))}
          </div>
          <div className="btn-row">
            <button type="submit" className="btn btn--primary btn--sm" disabled={busy}>{busy ? <Loader2 size={13} className="spin" aria-hidden /> : null} {editing ? 'Save changes' : 'Add doctor'}</button>
            <button type="button" className="btn btn--secondary btn--sm" onClick={() => { setShowForm(false); setEditing(null); }}>Cancel</button>
          </div>
        </form>
      )}
      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>Doctor</th><th>Department</th><th>Fee</th><th>Salary (admin)</th><th>Joined</th><th>Leave</th><th>Status</th><th>Actions</th></tr></thead>
          <tbody>
            {(snap?.doctors || []).map((d) => (
              <tr key={d.id}>
                <td><strong>{d.name}</strong><small className="h-cell-sub">{d.specialization} · {d.roomNo}</small></td>
                <td>{snap?.departments.find((x) => x.id === d.departmentId)?.name || d.departmentId}</td>
                <td>{inr(d.fee)}</td>
                <td>{inr(d.salaryMonthly)}</td>
                <td>{d.joiningDate}</td>
                <td>{d.leaveFrom ? `${d.leaveFrom} → ${d.leaveTo}` : '—'}</td>
                <td><span className={`badge ${d.available === false ? 'badge--warn' : 'badge--ok'}`}>{d.available === false ? 'Bookings closed' : 'Booking open'}</span></td>
                <td>
                  <span className="h-row-actions">
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => openEdit(d)}>Edit</button>
                    <button type="button" className="btn btn--danger btn--sm" onClick={() => void remove(d)} aria-label={`Remove ${d.name}`}><Trash2 size={13} /></button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="field-hint">Salary is stored in the database and returned only to admin accounts. The chatbot refuses salary queries for patient/doctor/guest roles.</p>
    </div>
  );
}

function DepartmentsAdmin({ hosp, onChanged }: { hosp: Hosp; onChanged: () => void }) {
  const snap = hosp.snapshot;
  const [form, setForm] = useState({ name: '', location: '', floor: '', phone: '', description: '' });
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string) => setForm((s) => ({ ...s, [k]: v }));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try { await hospitalApi.createDepartment(form); setForm({ name: '', location: '', floor: '', phone: '', description: '' }); onChanged(); }
    catch (err) { setError(err instanceof ApiError ? err.message : 'Could not add department'); }
  };
  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Remove department ${name}? Doctors in it will keep a dangling reference — reassign them first.`)) return;
    await hospitalApi.deleteDepartment(id).catch(() => null);
    onChanged();
  };

  return (
    <div>
      <form onSubmit={(e) => void add(e)} className="h-admin-form">
        <div className="h-form-grid">
          <div className="field"><label htmlFor="dep-name">Name *</label><input id="dep-name" value={form.name} onChange={(e) => set('name', e.target.value)} required /></div>
          <div className="field"><label htmlFor="dep-loc">Location</label><input id="dep-loc" value={form.location} onChange={(e) => set('location', e.target.value)} /></div>
          <div className="field"><label htmlFor="dep-floor">Floor</label><input id="dep-floor" value={form.floor} onChange={(e) => set('floor', e.target.value)} /></div>
          <div className="field"><label htmlFor="dep-phone">Phone</label><input id="dep-phone" value={form.phone} onChange={(e) => set('phone', e.target.value)} /></div>
        </div>
        <div className="field"><label htmlFor="dep-desc">Description</label><input id="dep-desc" value={form.description} onChange={(e) => set('description', e.target.value)} /></div>
        {error && <p className="error-text" role="alert">{error}</p>}
        <button type="submit" className="btn btn--primary btn--sm"><Plus size={13} aria-hidden /> Add department</button>
      </form>
      <ul className="h-simple-list">
        {(snap?.departments || []).map((d) => (
          <li key={d.id}>
            <span>{d.name}<small>{d.location}, {d.floor} · {d.phone}</small></span>
            <button type="button" className="mini-btn mini-btn--danger" aria-label={`Remove ${d.name}`} onClick={() => void remove(d.id, d.name)}><Trash2 size={14} /></button>
          </li>
        ))}
      </ul>
    </div>
  );
}

function MedicinesAdmin({ hosp, onChanged }: { hosp: Hosp; onChanged: () => void }) {
  const snap = hosp.snapshot;
  const [form, setForm] = useState({ name: '', generic: '', strength: '', category: 'General', price: '100', stock: '100', location: 'Pharmacy Counter A', expiry: '' });
  const [rx, setRx] = useState(false);
  const [edits, setEdits] = useState<Record<string, { price?: string; stock?: string }>>({});
  const [error, setError] = useState<string | null>(null);
  const set = (k: string, v: string) => setForm((s) => ({ ...s, [k]: v }));

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    try {
      await hospitalApi.createMedicine({ ...form, price: Number(form.price) || 0, stock: Number(form.stock) || 0, rxRequired: rx });
      setForm({ name: '', generic: '', strength: '', category: 'General', price: '100', stock: '100', location: 'Pharmacy Counter A', expiry: '' });
      setRx(false);
      onChanged();
    } catch (err) { setError(err instanceof ApiError ? err.message : 'Could not add medicine'); }
  };
  const saveRow = async (id: string) => {
    const ed = edits[id];
    if (!ed) return;
    await hospitalApi.updateMedicine(id, { ...(ed.price !== undefined ? { price: Number(ed.price) || 0 } : {}), ...(ed.stock !== undefined ? { stock: Number(ed.stock) || 0 } : {}) }).catch(() => null);
    onChanged();
  };
  const remove = async (id: string, name: string) => {
    if (!window.confirm(`Remove ${name} from inventory?`)) return;
    await hospitalApi.deleteMedicine(id).catch(() => null);
    onChanged();
  };

  return (
    <div>
      <form onSubmit={(e) => void add(e)} className="h-admin-form">
        <div className="h-form-grid">
          <div className="field"><label htmlFor="med-name">Name *</label><input id="med-name" value={form.name} onChange={(e) => set('name', e.target.value)} required /></div>
          <div className="field"><label htmlFor="med-gen">Generic</label><input id="med-gen" value={form.generic} onChange={(e) => set('generic', e.target.value)} /></div>
          <div className="field"><label htmlFor="med-str">Strength</label><input id="med-str" value={form.strength} onChange={(e) => set('strength', e.target.value)} /></div>
          <div className="field"><label htmlFor="med-cat2">Category</label><input id="med-cat2" value={form.category} onChange={(e) => set('category', e.target.value)} /></div>
          <div className="field"><label htmlFor="med-price">Price (₹)</label><input id="med-price" type="number" min={0} value={form.price} onChange={(e) => set('price', e.target.value)} /></div>
          <div className="field"><label htmlFor="med-stock">Stock</label><input id="med-stock" type="number" min={0} value={form.stock} onChange={(e) => set('stock', e.target.value)} /></div>
          <div className="field"><label htmlFor="med-loc">Pharmacy location</label><input id="med-loc" value={form.location} onChange={(e) => set('location', e.target.value)} /></div>
          <div className="field"><label htmlFor="med-exp">Expiry</label><input id="med-exp" type="date" value={form.expiry} onChange={(e) => set('expiry', e.target.value)} /></div>
        </div>
        <label className="switch-row" style={{ marginBottom: 8 }}>
          <input type="checkbox" checked={rx} onChange={(e) => setRx(e.target.checked)} aria-label="Prescription required" />
          <span>Prescription required (Rx)</span>
        </label>
        {error && <p className="error-text" role="alert">{error}</p>}
        <div><button type="submit" className="btn btn--primary btn--sm"><Plus size={13} aria-hidden /> Add medicine</button></div>
      </form>
      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>Medicine</th><th>Price ₹ (edit → save)</th><th>Stock (edit → save)</th><th>Rx</th><th>Location</th><th /></tr></thead>
          <tbody>
            {(snap?.medicines || []).map((m) => (
              <tr key={m.id}>
                <td><strong>{m.name}</strong><small className="h-cell-sub">{m.generic} · {m.strength} · {m.category}</small></td>
                <td><input className="h-inline-input" type="number" min={0} aria-label={`Price for ${m.name}`} value={edits[m.id]?.price ?? String(m.price)} onChange={(e) => setEdits((s) => ({ ...s, [m.id]: { ...s[m.id], price: e.target.value } }))} /></td>
                <td><input className="h-inline-input" type="number" min={0} aria-label={`Stock for ${m.name}`} value={edits[m.id]?.stock ?? String(m.stock)} onChange={(e) => setEdits((s) => ({ ...s, [m.id]: { ...s[m.id], stock: e.target.value } }))} /></td>
                <td>{m.rxRequired ? <span className="badge badge--warn">Rx</span> : '—'}</td>
                <td>{m.location}</td>
                <td>
                  <span className="h-row-actions">
                    <button type="button" className="btn btn--secondary btn--sm" onClick={() => void saveRow(m.id)}>Save</button>
                    <button type="button" className="btn btn--danger btn--sm" onClick={() => void remove(m.id, m.name)} aria-label={`Remove ${m.name}`}><Trash2 size={13} /></button>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function SheetsAdmin() {
  const [data, setData] = useState<Awaited<ReturnType<typeof hospitalApi.adminSheetsSync>> | null>(null);
  const [page, setPage] = useState(1);
  const [busy, setBusy] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await hospitalApi.adminSheetsSync({ page, limit: 20 })); }
    catch (e) { setNote(e instanceof ApiError ? e.message : 'Could not load sync status'); }
  }, [page]);
  useEffect(() => { void load(); }, [load]);

  const retry = async (patientId?: string) => {
    setBusy(patientId || 'all');
    setNote(null);
    try {
      const r = await hospitalApi.retrySheetsSync(patientId);
      if (!r.configured) setNote(r.error || 'Not configured yet.');
      else setNote(`Done — ${r.results.filter((x) => x.status === 'Synced').length} of ${r.retried} synced.`);
      await load();
    } catch (e) {
      setNote(e instanceof ApiError ? e.message : 'Retry failed');
    } finally {
      setBusy(null);
    }
  };

  const t = data?.totals;
  const unsynced = (t?.pending ?? 0) + (t?.failed ?? 0);
  const statusBadge = (s: string) =>
    s === 'Synced' ? <span className="badge badge--ok">Synced</span>
      : s === 'Failed' ? <span className="badge badge--danger">Failed</span>
        : <span className="badge badge--warn">Pending</span>;

  return (
    <div>
      <div className="h-toolbar-row">
        <h3>Google Sheets sync</h3>
        <span className="btn-row">
          {data?.spreadsheetId && (
            <a className="p-cta-soft p-cta--sm" href={`https://docs.google.com/spreadsheets/d/${data.spreadsheetId}`} target="_blank" rel="noreferrer noopener">
              <ExternalLink size={13} aria-hidden /> Open sheet
            </a>
          )}
          <button type="button" className="p-cta p-cta--sm" disabled={busy !== null || !data?.configured || unsynced === 0} onClick={() => void retry()}>
            {busy === 'all' ? <Loader2 size={13} className="spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Retry sync{unsynced ? ` (${unsynced})` : ''}
          </button>
        </span>
      </div>

      <div className="p-stats" style={{ marginBottom: 12 }}>
        <div className="p-stat p-stat--teal"><span className="p-stat-ic"><Users size={17} aria-hidden /></span><span className="p-stat-val">{t?.patients ?? '—'}</span><span className="p-stat-lab">Patients</span></div>
        <div className="p-stat p-stat--sky"><span className="p-stat-ic"><CheckCircle2 size={17} aria-hidden /></span><span className="p-stat-val">{t?.synced ?? '—'}</span><span className="p-stat-lab">Synced</span></div>
        <div className="p-stat p-stat--violet"><span className="p-stat-ic"><Clock3 size={17} aria-hidden /></span><span className="p-stat-val">{t?.pending ?? '—'}</span><span className="p-stat-lab">Pending</span></div>
        <div className="p-stat p-stat--amber"><span className="p-stat-ic"><ThumbsDown size={17} aria-hidden /></span><span className="p-stat-val">{t?.failed ?? '—'}</span><span className="p-stat-lab">Failed</span></div>
      </div>

      <p className="field-hint" style={{ marginBottom: 10 }}>
        {data?.configured ? (
          <>Connected via {data.mode === 'apps-script' ? 'Apps Script web app' : 'Google Sheets API'} · Last synced {data.lastSyncedAt ? fmtDateTime(data.lastSyncedAt) : '— yet'}</>
        ) : (
          <>Not connected yet — set <span className="mono">GOOGLE_APPS_SCRIPT_URL</span> in Vercel env (setup below), then redeploy. Registrations are safe in the database meanwhile.</>
        )}
      </p>
      {note && <p className="h-note-ok" role="status">{note}</p>}

      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>Registration ID</th><th>Patient</th><th>Registered</th><th>Sync</th><th>Synced at</th><th /></tr></thead>
          <tbody>
            {(data?.records.items || []).map((p) => (
              <tr key={p.id}>
                <td><strong>{p.id}</strong>{p.sheetRow ? <small className="h-cell-sub">Sheet row {p.sheetRow}</small> : null}</td>
                <td>{p.name}<small className="h-cell-sub">{p.phone}</small></td>
                <td>{fmtDateTime(p.createdAt)}</td>
                <td>
                  {statusBadge(p.sheetSyncStatus || 'Pending')}
                  {p.sheetSyncError && p.sheetSyncStatus !== 'Synced' ? <small className="h-cell-sub" title={p.sheetSyncError}>{p.sheetSyncError.slice(0, 44)}…</small> : null}
                </td>
                <td>{p.sheetSyncedAt ? fmtDateTime(p.sheetSyncedAt) : '—'}</td>
                <td>
                  {p.sheetSyncStatus !== 'Synced' && (
                    <button type="button" className="p-cta-soft p-cta--sm" disabled={busy !== null || !data?.configured} onClick={() => void retry(p.id)}>
                      {busy === p.id ? <Loader2 size={13} className="spin" aria-hidden /> : <RefreshCw size={13} aria-hidden />} Retry
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && <Pager page={data.records.page} pages={data.records.pages} onPage={setPage} />}

      <details className="p-details" style={{ marginTop: 14 }}>
        <summary><Sheet size={16} aria-hidden /> One-time setup</summary>
        <p>1. Open your sheet → <strong>Extensions → Apps Script</strong> → paste <span className="mono">google-apps-script/Code.gs</span> → <strong>Deploy → New deployment → Web app</strong> (Execute as: Me · Who has access: Anyone) → copy the URL.</p>
        <p>2. Vercel → Settings → Environment Variables → add <span className="mono">GOOGLE_APPS_SCRIPT_URL</span> → Redeploy.</p>
        <p>Retries never duplicate rows — sync is deduped by Registration ID.</p>
      </details>
    </div>
  );
}

function PatientsAdmin() {
  const [data, setData] = useState<Page<PatientRecord> | null>(null);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await hospitalApi.patients({ q, page, limit: 20 })); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load patients'); }
  }, [q, page]);
  useEffect(() => { void load(); }, [load]);

  return (
    <div>
      <div className="toolbar">
        <span className="search-box">
          <label className="visually-hidden" htmlFor="admin-patient-search">Search patients</label>
          <input id="admin-patient-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search name, Patient ID, phone, email…" />
        </span>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>Patient ID</th><th>Name</th><th>Age / Gender</th><th>Contact</th><th>Problem</th><th>Blood</th><th>Registered</th></tr></thead>
          <tbody>
            {(data?.items || []).map((p) => (
              <tr key={p.id}>
                <td><strong>{p.id}</strong></td><td>{p.name}</td><td>{p.age ?? '—'} / {p.gender}</td>
                <td>{p.phone}<small className="h-cell-sub">{p.email}</small></td><td>{p.disease}</td><td>{p.bloodGroup}</td>
                <td>{fmtDateTime(p.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && <Pager page={data.page} pages={data.pages} onPage={setPage} />}
    </div>
  );
}

function AppointmentsAdmin({ hosp }: { hosp: Hosp }) {
  const [data, setData] = useState<Page<Appointment> | null>(null);
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    try { setData(await hospitalApi.appointments({ q, status: status || undefined, page, limit: 20 })); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load appointments'); }
  }, [q, status, page]);
  useEffect(() => { void load(); }, [load]);

  const change = async (id: string, next: string) => {
    try { await hospitalApi.setAppointmentStatus(id, next); void load(); }
    catch (e) { setError(e instanceof ApiError ? e.message : 'Update failed'); }
  };

  return (
    <div>
      <div className="toolbar">
        <span className="search-box">
          <label className="visually-hidden" htmlFor="admin-apt-search">Search appointments</label>
          <input id="admin-apt-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search ID, patient, phone…" />
        </span>
        <label className="visually-hidden" htmlFor="admin-apt-status">Status</label>
        <select id="admin-apt-status" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
          <option value="">All statuses</option>
          {STATUSES.map((s) => <option key={s}>{s}</option>)}
        </select>
      </div>
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>ID</th><th>Patient</th><th>Doctor</th><th>When</th><th>Reason</th><th>Status</th></tr></thead>
          <tbody>
            {(data?.items || []).map((a) => (
              <tr key={a.id}>
                <td><strong>{a.id}</strong></td>
                <td>{a.patientName}<small className="h-cell-sub">{a.phone}</small></td>
                <td>{hosp.snapshot?.doctors.find((d) => d.id === a.doctorId)?.name || a.doctorId}</td>
                <td>{a.date}<small className="h-cell-sub">{a.timeSlot}</small></td>
                <td>{a.reason}</td>
                <td>
                  <span className="h-row-actions">
                    <StatusPill status={a.status} />
                    <select aria-label={`Set status for ${a.id}`} value={a.status} onChange={(e) => void change(a.id, e.target.value)}>
                      {STATUSES.map((s) => <option key={s}>{s}</option>)}
                    </select>
                  </span>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && <Pager page={data.page} pages={data.pages} onPage={setPage} />}
    </div>
  );
}

function UsersAdmin({ currentUserId }: { currentUserId: string }) {
  const [users, setUsers] = useState<Awaited<ReturnType<typeof hospitalApi.adminUsers>>['items']>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => { hospitalApi.adminUsers().then((r) => setUsers(r.items)).catch(() => null); }, []);
  const change = async (id: string, role: string) => {
    setError(null); setNote(null);
    try {
      const r = await hospitalApi.setUserRole(id, role);
      setUsers((s) => s.map((u) => (u.id === id ? r.user : u)));
      setNote('Role updated (takes effect immediately — server tokens re-read the role from the database).');
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Role update failed'); }
  };

  return (
    <div>
      {note && <p className="h-note-ok" role="status">{note}</p>}
      {error && <p className="error-text" role="alert">{error}</p>}
      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>User</th><th>Role</th><th>Linked record</th><th>Change role</th></tr></thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id}>
                <td><strong>{u.name}</strong><small className="h-cell-sub">{u.email}</small></td>
                <td><span className="badge badge--accent">{u.role}</span></td>
                <td>{u.doctorId || u.patientId || '—'}</td>
                <td>
                  <select aria-label={`Role for ${u.name}`} value={u.role} disabled={u.id === currentUserId} onChange={(e) => void change(u.id, e.target.value)}>
                    <option value="patient">Patient</option><option value="doctor">Doctor</option><option value="admin">Admin</option>
                  </select>
                  {u.id === currentUserId && <small className="h-cell-sub">own account locked</small>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function BillingAdmin() {
  const [data, setData] = useState<Page<{ id: string; patientId: string; description: string; amount: number; status: string; date: string }> | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => { hospitalApi.adminBilling({ page, limit: 30 }).then(setData).catch(() => null); }, [page]);
  const total = data?.items.reduce((s, b) => s + b.amount, 0) || 0;
  return (
    <div>
      <p className="field-hint">Page total: <strong>{inr(total)}</strong> across {data?.total ?? 0} billing entries (admin-only).</p>
      <div className="h-table-wrap">
        <table className="h-table">
          <thead><tr><th>Date</th><th>Patient</th><th>Description</th><th>Amount</th><th>Status</th></tr></thead>
          <tbody>
            {(data?.items || []).map((b) => (
              <tr key={b.id}><td>{b.date}</td><td>{b.patientId}</td><td>{b.description}</td><td>{inr(b.amount)}</td><td><span className={`badge ${b.status === 'Paid' ? 'badge--ok' : 'badge--warn'}`}>{b.status}</span></td></tr>
            ))}
          </tbody>
        </table>
      </div>
      {data && <Pager page={data.page} pages={data.pages} onPage={setPage} />}
    </div>
  );
}

function AuditAdmin() {
  const [data, setData] = useState<Page<{ id: string; actorId: string; actorRole: string; action: string; detail: string; at: number }> | null>(null);
  const [page, setPage] = useState(1);
  useEffect(() => { hospitalApi.auditLogs({ page, limit: 30 }).then(setData).catch(() => null); }, [page]);
  return (
    <div>
      <p className="field-hint">Administrative activity log (sign-ins, status changes, CRUD, reviews, exports). Newest first.</p>
      <ul className="h-simple-list">
        {(data?.items || []).map((l) => (
          <li key={l.id}>
            <span><strong>{l.action}</strong> — {l.detail}<small>{l.actorRole} · {l.actorId} · {fmtDateTime(l.at)}</small></span>
          </li>
        ))}
      </ul>
      {data && <Pager page={data.page} pages={data.pages} onPage={setPage} />}
    </div>
  );
}

/* ------------------------------ Analytics + Review ------------------------------ */

export function AnalyticsView({ hosp, onNavigate }: { hosp: Hosp; onNavigate: (s: HospSection) => void }) {
  const user = hosp.user;
  const [data, setData] = useState<AnalyticsData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [feedbackFilter, setFeedbackFilter] = useState('');
  const [verdictFilter, setVerdictFilter] = useState('');
  const [unansweredOnly, setUnansweredOnly] = useState(false);
  const [q, setQ] = useState('');
  const [page, setPage] = useState(1);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await hospitalApi.adminAnalytics({
        feedback: feedbackFilter || undefined, verdict: verdictFilter || undefined,
        unanswered: unansweredOnly ? '1' : undefined, q: q || undefined, page, limit: 15,
      }));
    } catch (e) { setError(e instanceof ApiError ? e.message : 'Could not load analytics'); }
  }, [feedbackFilter, verdictFilter, unansweredOnly, q, page]);

  useEffect(() => { if (user?.role === 'admin') void load(); }, [user, load]);

  if (!user) return <GateNotice title="Insights" body="Sign in as admin to see insights." actionLabel="Sign in" onAction={() => onNavigate('login')} />;
  if (user.role !== 'admin') return <GateNotice title="Insights" body="Admins only." actionLabel="Open my panel" onAction={() => onNavigate(user.role === 'doctor' ? 'doctor-dashboard' : 'patient-dashboard')} />;

  const review = async (ev: AnalyticsEvent, verdict: 'verified' | 'incorrect') => {
    setBusyId(ev.id);
    setNote(null);
    try {
      await hospitalApi.reviewEvent(ev.id, verdict, drafts[ev.id]?.trim() || undefined);
      setNote(verdict === 'verified' ? 'Verified.' : drafts[ev.id]?.trim() ? 'Incorrect — fix saved to knowledge base.' : 'Marked incorrect.');
      void load();
    } catch (e) { setNote(e instanceof ApiError ? e.message : 'Review save failed'); }
    finally { setBusyId(null); }
  };

  const m = data?.metrics;
  const maxPrompts = Math.max(1, ...((data?.series || []).map((s) => s.prompts)));

  return (
    <motion.div {...fadeUp} className="p-shell theme-analytics">
      <header className="p-hero p-hero--analytics">
        <span className="p-hero-ic"><BarChart3 size={26} aria-hidden /></span>
        <h2>Chatbot insights</h2>
        <p>User 👍 and admin verdicts stay separate.</p>
      </header>
      <section className="p-card">
        {error && <p className="error-text" role="alert">{error}</p>}
        {note && <p className="h-note-ok" role="status">{note}</p>}
        <div className="p-stats">
          <div className="p-stat p-stat--teal"><span className="p-stat-ic"><MessagesSquare size={17} aria-hidden /></span><span className="p-stat-val">{m?.totalConversations ?? '—'}</span><span className="p-stat-lab">Chats</span></div>
          <div className="p-stat p-stat--sky"><span className="p-stat-ic"><Activity size={17} aria-hidden /></span><span className="p-stat-val">{m?.totalPrompts ?? '—'}</span><span className="p-stat-lab">Prompts</span><span className="p-stat-sub">{m?.answered ?? 0} answered</span></div>
          <div className="p-stat p-stat--violet"><span className="p-stat-ic"><CheckCircle2 size={17} aria-hidden /></span><span className="p-stat-val">{m && m.totalPrompts ? `${Math.round((m.answered / m.totalPrompts) * 100)}%` : '—'}</span><span className="p-stat-lab">Answered</span><span className="p-stat-sub">{m?.failed ?? 0} failed</span></div>
          <div className="p-stat p-stat--amber"><span className="p-stat-ic"><ThumbsDown size={17} aria-hidden /></span><span className="p-stat-val">{m?.negativeFeedback ?? '—'}</span><span className="p-stat-lab">Not helpful</span><span className="p-stat-sub">{m?.positiveFeedback ?? 0} liked it</span></div>
          <div className="p-stat p-stat--teal"><span className="p-stat-ic"><Clock3 size={17} aria-hidden /></span><span className="p-stat-val">{m?.avgLatencyMs != null ? `${m.avgLatencyMs} ms` : '—'}</span><span className="p-stat-lab">Avg time</span></div>
          <div className="p-stat p-stat--sky"><span className="p-stat-ic"><Coins size={17} aria-hidden /></span><span className="p-stat-val">{m ? m.tokens.total.toLocaleString('en-IN') : '—'}</span><span className="p-stat-lab">Tokens</span><span className="p-stat-sub">{m?.estimatedCostUsd != null ? `$${m.estimatedCostUsd.toFixed(4)}` : 'cost n/a'}</span></div>
        </div>

        <h3 style={{ margin: '18px 0 6px' }}>Last 14 days</h3>
        {data ? (
          <svg className="h-chart" viewBox="0 0 560 170" role="img" aria-label="Prompts per day bar chart">
            {data.series.map((s, i) => {
              const totalH = (s.prompts / maxPrompts) * 120;
              const okH = (s.answered / maxPrompts) * 120;
              const x = 24 + i * 38;
              return (
                <g key={s.date}>
                  <rect x={x} y={140 - totalH} width={24} height={totalH} rx={3} className="h-chart-total"><title>{`${s.date}: ${s.prompts} prompts, ${s.answered} answered, ${s.failed} failed`}</title></rect>
                  <rect x={x} y={140 - okH} width={24} height={okH} rx={3} className="h-chart-ok" />
                  <text x={x + 12} y={158} textAnchor="middle" className="h-chart-label">{s.date.slice(5)}</text>
                  <text x={x + 12} y={132 - totalH} textAnchor="middle" className="h-chart-value">{s.prompts || ''}</text>
                </g>
              );
            })}
          </svg>
        ) : <p className="empty-state">Loading chart…</p>}
        <p className="p-note">Hover bars for counts.</p>

        <h3 style={{ margin: '18px 0 8px' }}>Most asked</h3>
        {data?.topQuestions.length ? (
          <ol className="h-top-q">
            {data.topQuestions.map((tq) => <li key={tq.question}><span>{tq.question}</span><strong>× {tq.count}</strong></li>)}
          </ol>
        ) : <p className="empty-state">No questions yet.</p>}
      </section>

      <section className="p-card">
        <div className="h-toolbar-row">
          <h3 className="p-card-title" style={{ margin: 0 }}>Response review</h3>
          <button type="button" className="p-cta-soft p-cta--sm" onClick={() => void load()}><Download size={13} aria-hidden /> Refresh</button>
        </div>
        <div className="toolbar">
          <span className="search-box">
            <label className="visually-hidden" htmlFor="review-search">Search responses</label>
            <input id="review-search" value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} placeholder="Search…" />
          </span>
          <label className="visually-hidden" htmlFor="review-feedback">User feedback</label>
          <select id="review-feedback" value={feedbackFilter} onChange={(e) => { setFeedbackFilter(e.target.value); setPage(1); }}>
            <option value="">Feedback: all</option><option value="positive">👍 Good</option><option value="negative">👎 Bad</option>
          </select>
          <label className="visually-hidden" htmlFor="review-verdict">Admin verdict</label>
          <select id="review-verdict" value={verdictFilter} onChange={(e) => { setVerdictFilter(e.target.value); setPage(1); }}>
            <option value="">Verdict: all</option><option value="verified">Verified</option><option value="incorrect">Incorrect</option>
          </select>
          <label className="switch-row">
            <input type="checkbox" checked={unansweredOnly} onChange={(e) => { setUnansweredOnly(e.target.checked); setPage(1); }} aria-label="Only unanswered or failed" />
            <span>Needs attention</span>
          </label>
        </div>

        {!data || data.review.items.length === 0 ? (
          <p className="empty-state">No recorded responses match these filters yet.</p>
        ) : (
          <div className="h-review-list">
            {data.review.items.map((ev) => (
              <article key={ev.id} className="h-review-row">
                <div className="h-review-main">
                  <p><strong>{ev.question}</strong></p>
                  <p className="h-review-answer">{expanded === ev.id ? ev.answer : `${ev.answer.slice(0, 160)}${ev.answer.length > 160 ? '…' : ''}`}</p>
                  <p className="h-review-meta">
                    <span className={`badge ${ev.status === 'answered' ? 'badge--ok' : ev.status === 'blocked' ? 'badge--warn' : 'badge--danger'}`}>{ev.status}</span>
                    <span className="badge">{ev.feedback === 'positive' ? '👍 user' : ev.feedback === 'negative' ? '👎 user' : 'user: —'}</span>
                    {ev.adminVerdict && <span className={`badge ${ev.adminVerdict === 'verified' ? 'badge--ok' : 'badge--danger'}`}>admin: {ev.adminVerdict}</span>}
                    {ev.model && <span className="badge">{ev.model}</span>}
                    {ev.usage && <span className="badge">{ev.usage.totalTokens ?? '—'} tok</span>}
                    <span className="field-hint">{fmtDateTime(ev.at)}</span>
                  </p>
                  {ev.error && <p className="error-text" style={{ fontSize: '0.82rem' }}>Error: {ev.error}</p>}
                  {ev.mcqAnswers && <p className="field-hint">MCQ: {Object.entries(ev.mcqAnswers).filter(([k]) => k !== 'flowId').map(([k, val]) => `${k}=${val}`).join(', ')}</p>}
                  {ev.correctedAnswer && <p className="h-corrected">Fixed: {ev.correctedAnswer}</p>}
                </div>
                <div className="h-review-actions">
                  <div className="p-chiprow">
                    <button type="button" className="p-cta-soft p-cta--sm" onClick={() => setExpanded(expanded === ev.id ? null : ev.id)}>{expanded === ev.id ? 'Less' : 'More'}</button>
                    <button type="button" className="p-cta-soft p-cta--sm" disabled={busyId === ev.id} onClick={() => void review(ev, 'verified')}>Verify</button>
                    <button type="button" className="p-cta-danger" disabled={busyId === ev.id} onClick={() => void review(ev, 'incorrect')}>
                      {busyId === ev.id ? <Loader2 size={13} className="spin" aria-hidden /> : null} Incorrect
                    </button>
                  </div>
                  <label className="visually-hidden" htmlFor={`corr-${ev.id}`}>Corrected answer</label>
                  <textarea id={`corr-${ev.id}`} rows={2} placeholder="Fix it (optional) — saved to knowledge base" value={drafts[ev.id] || ''} onChange={(e) => setDrafts((s) => ({ ...s, [ev.id]: e.target.value }))} />
                </div>
              </article>
            ))}
          </div>
        )}
        {data && <Pager page={data.review.page} pages={data.review.pages} onPage={setPage} />}
      </section>
    </motion.div>
  );
}
