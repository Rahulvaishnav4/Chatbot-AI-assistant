import { useCallback, useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import {
  CalendarCheck2, Clock3, Eye, Lock, MessageSquareText, Pill, ReceiptText, Stethoscope, Trash2,
} from 'lucide-react';
import { fadeUp } from '../components/ui';
import { ApiError, hospitalApi } from './api';
import type { useHospitalSession } from './useHospitalSession';
import type { HospSection } from './shared';
import { fmtDateTime, initials, StatusPill } from './shared';
import { inr } from './types';
import type { Appointment, BillingRecord, PatientRecord, Prescription } from './types';

type Hosp = ReturnType<typeof useHospitalSession>;

function Gate({ title, body, actionLabel, onAction }: { title: string; body: string; actionLabel: string; onAction: () => void }) {
  return (
    <motion.section {...fadeUp} className="p-shell">
      <div className="p-card" style={{ textAlign: 'center', padding: '34px 22px', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 12 }}>
        <span className="p-success-ic" style={{ width: 62, height: 62 }}><Lock size={26} aria-hidden /></span>
        <h2>{title}</h2>
        <p className="field-hint" style={{ maxWidth: '44ch' }}>{body}</p>
        <button type="button" className="p-cta" onClick={onAction}>{actionLabel}</button>
      </div>
    </motion.section>
  );
}

function VisitRow({ a, doctorName }: { a: Appointment; doctorName: string }) {
  const d = new Date(`${a.date}T00:00:00`);
  return (
    <li className="p-visit p-tl-item">
      <span className="p-dateblock" aria-hidden>
        <strong>{Number.isNaN(d.getTime()) ? '—' : d.getDate()}</strong>
        <span>{Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { month: 'short' })}</span>
      </span>
      <div className="p-visit-main">
        <strong>{doctorName}</strong>
        <span className="field-hint">{a.id} · {a.timeSlot} · {a.reason}</span>
      </div>
      <StatusPill status={a.status} />
    </li>
  );
}

/* ------------------------------ Patient Dashboard ------------------------------ */

export function PatientDashboard({ hosp, onNavigate }: { hosp: Hosp; onNavigate: (s: HospSection) => void }) {
  const user = hosp.user;
  const [profile, setProfile] = useState<PatientRecord | null>(null);
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [billing, setBilling] = useState<BillingRecord[]>([]);
  const [conversations, setConversations] = useState<{ id: string; title: string; updatedAt: number; messageCount: number }[]>([]);
  const [openConv, setOpenConv] = useState<{ title: string; messages: { role: string; text: string }[] } | null>(null);
  const [rating, setRating] = useState(5);
  const [feedbackMsg, setFeedbackMsg] = useState('');
  const [feedbackNote, setFeedbackNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!user) return;
    const [pts, apts, rxs, bills, convs] = await Promise.allSettled([
      hospitalApi.patients({ limit: 5 }),
      hospitalApi.appointments({ limit: 50 }),
      hospitalApi.myPrescriptions({ limit: 20 }),
      hospitalApi.myBilling({ limit: 20 }),
      hospitalApi.conversations(),
    ]);
    if (pts.status === 'fulfilled') setProfile(pts.value.items.find((p) => p.id === user.patientId) || pts.value.items[0] || null);
    if (apts.status === 'fulfilled') setAppointments(apts.value.items);
    if (rxs.status === 'fulfilled') setPrescriptions(rxs.value.items);
    if (bills.status === 'fulfilled') setBilling(bills.value.items);
    if (convs.status === 'fulfilled') setConversations(convs.value.items);
  }, [user]);

  useEffect(() => { void load(); }, [load]);

  if (!user) return <Gate title="Your health space" body="Sign in to see your visits, prescriptions, bills and chats — only yours." actionLabel="Sign in" onAction={() => onNavigate('login')} />;
  if (user.role !== 'patient') {
    return <Gate title="Patients only" body="This space is private to patient accounts." actionLabel="Open my panel" onAction={() => onNavigate(user.role === 'admin' ? 'admin-dashboard' : 'doctor-dashboard')} />;
  }

  const upcoming = appointments.filter((a) => ['Pending', 'Confirmed'].includes(a.status) && a.date >= new Date().toISOString().slice(0, 10)).length;
  const billedTotal = billing.reduce((s, b) => s + b.amount, 0);

  const submitFeedback = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedbackNote(null);
    try {
      await hospitalApi.sendFeedback({ name: user.name, email: user.email, rating, message: feedbackMsg.trim() });
      setFeedbackMsg('');
      setFeedbackNote('Thanks! Saved.');
    } catch {
      setFeedbackNote('Could not save. Try again.');
    }
  };
  const viewConv = async (id: string) => {
    try {
      const r = await hospitalApi.conversation(id);
      setOpenConv({ title: r.conversation.title, messages: r.conversation.messages });
    } catch { /* keep list */ }
  };
  const deleteConv = async (id: string) => {
    await hospitalApi.deleteConversation(id).catch(() => null);
    setConversations((s) => s.filter((c) => c.id !== id));
  };

  return (
    <motion.div {...fadeUp} className="p-shell theme-patient">
      <header className="p-hero p-hero--patient">
        <div className="p-hero-row">
          <span className="p-avatar" aria-hidden>{initials(user.name)}</span>
          <div>
            <h2>Hello, {user.name.split(' ')[0]}!</h2>
            <p>{profile ? `${profile.age ?? '—'} yrs · ${profile.bloodGroup} · ${profile.address}` : user.email}</p>
          </div>
        </div>
        <div className="p-hero-chips">
          {user.patientId && <span className="p-hero-chip">{user.patientId}</span>}
          <span className="p-hero-chip">Patient</span>
        </div>
      </header>

      <div className="p-stats">
        <div className="p-stat p-stat--teal"><span className="p-stat-ic"><CalendarCheck2 size={17} aria-hidden /></span><span className="p-stat-val">{appointments.length}</span><span className="p-stat-lab">Visits</span></div>
        <div className="p-stat p-stat--sky"><span className="p-stat-ic"><Clock3 size={17} aria-hidden /></span><span className="p-stat-val">{upcoming}</span><span className="p-stat-lab">Upcoming</span></div>
        <div className="p-stat p-stat--violet"><span className="p-stat-ic"><Pill size={17} aria-hidden /></span><span className="p-stat-val">{prescriptions.length}</span><span className="p-stat-lab">Prescriptions</span></div>
        <div className="p-stat p-stat--amber"><span className="p-stat-ic"><ReceiptText size={17} aria-hidden /></span><span className="p-stat-val">{inr(billedTotal)}</span><span className="p-stat-lab">Billed so far</span></div>
      </div>

      <section className="p-card">
        <h3 className="p-card-title"><span className="p-title-ic"><CalendarCheck2 size={17} aria-hidden /></span> My visits
          <button type="button" className="p-cta p-cta--sm" style={{ marginLeft: 'auto' }} onClick={() => onNavigate('book-appointment')}>+ Book</button>
        </h3>
        {appointments.length === 0 ? <p className="field-hint">No visits yet.</p> : (
          <ul className="h-appt-list p-timeline">
            {appointments.map((a) => <VisitRow key={a.id} a={a} doctorName={hosp.snapshot?.doctors.find((d) => d.id === a.doctorId)?.name || 'Doctor'} />)}
          </ul>
        )}
      </section>

      <section className="p-card">
        <h3 className="p-card-title"><span className="p-title-ic"><Pill size={17} aria-hidden /></span> My medicines</h3>
        {prescriptions.length === 0 ? <p className="field-hint">No prescription on record yet.</p> : prescriptions.map((rx) => (
          <article key={rx.id} className="p-rx">
            <div className="p-rx-head">
              <strong>{rx.id}</strong>
              <span className="field-hint">{rx.date} · {hosp.snapshot?.doctors.find((d) => d.id === rx.doctorId)?.name || 'Doctor'}</span>
            </div>
            <ul className="p-mini">
              {rx.medicines.map((m, i) => (
                <li key={i}><span>{m.name}<small>{m.dosage} · {m.timing}{m.duration ? ` · ${m.duration}` : ''}</small></span></li>
              ))}
            </ul>
            <p className="p-note">{rx.advice}</p>
          </article>
        ))}
        <p className="p-note">Exactly as prescribed. Don&apos;t stop without asking your doctor.</p>
      </section>

      <div className="p-two">
        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><ReceiptText size={17} aria-hidden /></span> Bills</h3>
          {billing.length === 0 ? <p className="field-hint">No bills yet.</p> : (
            <ul className="p-mini">
              {billing.map((b) => (
                <li key={b.id}><span>{b.description}<small>{b.date}</small></span><strong>{inr(b.amount)}</strong><span className={`badge ${b.status === 'Paid' ? 'badge--ok' : 'badge--warn'}`}>{b.status}</span></li>
              ))}
            </ul>
          )}
        </section>

        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><MessageSquareText size={17} aria-hidden /></span> Feedback</h3>
          <form onSubmit={(e) => void submitFeedback(e)}>
            <div className="p-field">
              <label htmlFor="fb-rating">Rating</label>
              <select id="fb-rating" value={rating} onChange={(e) => setRating(Number(e.target.value))}>
                {[5, 4, 3, 2, 1].map((n) => <option key={n} value={n}>{n} star{n === 1 ? '' : 's'}</option>)}
              </select>
            </div>
            <div className="p-field">
              <label htmlFor="fb-msg">How was it?</label>
              <textarea id="fb-msg" rows={2} value={feedbackMsg} onChange={(e) => setFeedbackMsg(e.target.value)} required placeholder="Quick line is enough…" />
            </div>
            {feedbackNote && <p className="h-note-ok" role="status">{feedbackNote}</p>}
            <button type="submit" className="p-cta p-cta--sm" disabled={!feedbackMsg.trim()}>Send</button>
          </form>
        </section>
      </div>

      <section className="p-card">
        <h3 className="p-card-title"><span className="p-title-ic"><MessageSquareText size={17} aria-hidden /></span> My chats
          {conversations.length > 0 && (
            <button type="button" className="p-cta-danger" style={{ marginLeft: 'auto' }} onClick={() => { void hospitalApi.deleteAllConversations().then(() => setConversations([])); }}>Delete all</button>
          )}
        </h3>
        {conversations.length === 0 ? <p className="field-hint">No saved chats. Say hello to Aarogya!</p> : (
          <ul style={{ listStyle: 'none', margin: 0, padding: 0 }}>
            {conversations.map((c) => (
              <li key={c.id} className="p-rowline">
                <span style={{ flex: 1, minWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{c.title}</span>
                <span className="field-hint">{fmtDateTime(c.updatedAt)}</span>
                <button type="button" className="mini-btn" aria-label={`View ${c.title}`} onClick={() => void viewConv(c.id)}><Eye size={15} /></button>
                <button type="button" className="mini-btn mini-btn--danger" aria-label={`Delete ${c.title}`} onClick={() => void deleteConv(c.id)}><Trash2 size={15} /></button>
              </li>
            ))}
          </ul>
        )}
        {openConv && (
          <div style={{ marginTop: 14, display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <strong>{openConv.title}</strong>
              <button type="button" className="p-cta-soft p-cta--sm" onClick={() => setOpenConv(null)}>Close</button>
            </div>
            {openConv.messages.map((m, i) => (
              <p key={i} className={`h-conv-msg h-conv-msg--${m.role}`}><strong>{m.role === 'user' ? 'You' : 'Aarogya'}:</strong> {m.text}</p>
            ))}
          </div>
        )}
      </section>
    </motion.div>
  );
}

/* ------------------------------- Doctor Dashboard ------------------------------- */

export function DoctorDashboard({ hosp, onNavigate }: { hosp: Hosp; onNavigate: (s: HospSection) => void }) {
  const user = hosp.user;
  const [appointments, setAppointments] = useState<Appointment[]>([]);
  const [prescriptions, setPrescriptions] = useState<Prescription[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [available, setAvailable] = useState(true);
  const [leaveFrom, setLeaveFrom] = useState('');
  const [leaveTo, setLeaveTo] = useState('');
  const [loading, setLoading] = useState(true);

  const doctor = hosp.snapshot?.doctors.find((d) => d.id === user?.doctorId);

  const load = useCallback(async () => {
    if (!user) return;
    setLoading(true);
    const [a, r] = await Promise.allSettled([hospitalApi.appointments({ limit: 100 }), hospitalApi.myPrescriptions({ limit: 50 })]);
    if (a.status === 'fulfilled') setAppointments(a.value.items);
    if (r.status === 'fulfilled') setPrescriptions(r.value.items);
    setLoading(false);
  }, [user]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    if (doctor) {
      setAvailable(doctor.available !== false);
      setLeaveFrom(doctor.leaveFrom || '');
      setLeaveTo(doctor.leaveTo || '');
    }
  }, [doctor?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!user) return <Gate title="Doctors' corner" body="Sign in to manage your appointments and timings." actionLabel="Sign in" onAction={() => onNavigate('login')} />;
  if (user.role !== 'doctor') return <Gate title="Doctors only" body="This space shows only your own patients." actionLabel="Open my panel" onAction={() => onNavigate(user.role === 'admin' ? 'admin-dashboard' : 'patient-dashboard')} />;

  const setStatus = async (id: string, status: string) => {
    setError(null);
    try {
      await hospitalApi.setAppointmentStatus(id, status);
      setAppointments((s) => s.map((a) => (a.id === id ? { ...a, status } : a)));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not update');
    }
  };

  const saveAvailability = async () => {
    setError(null); setNote(null);
    try {
      await hospitalApi.doctorAvailability({ available, leaveFrom: leaveFrom || null, leaveTo: leaveTo || null });
      setNote('Saved! Patients will see it instantly.');
      void hosp.refreshSnapshot();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save');
    }
  };

  const today = new Date().toISOString().slice(0, 10);

  return (
    <motion.div {...fadeUp} className="p-shell theme-doctor">
      <header className="p-hero p-hero--doctor">
        <div className="p-hero-row">
          <span className="p-avatar" aria-hidden>{initials(user.name)}</span>
          <div>
            <h2>{user.name}</h2>
            <p>{doctor ? `${doctor.specialization} · ${doctor.roomNo}` : user.email}</p>
          </div>
        </div>
        <div className="p-hero-chips">
          <span className="p-hero-chip"><Stethoscope size={13} aria-hidden /> Doctor</span>
          {doctor && <span className="p-hero-chip">{inr(doctor.fee)} / visit</span>}
        </div>
      </header>

      <div className="p-stats">
        <div className="p-stat p-stat--teal"><span className="p-stat-ic"><CalendarCheck2 size={17} aria-hidden /></span><span className="p-stat-val">{appointments.length}</span><span className="p-stat-lab">Assigned visits</span></div>
        <div className="p-stat p-stat--sky"><span className="p-stat-ic"><Clock3 size={17} aria-hidden /></span><span className="p-stat-val">{appointments.filter((a) => a.date === today).length}</span><span className="p-stat-lab">Today</span></div>
        <div className="p-stat p-stat--violet"><span className="p-stat-ic"><Clock3 size={17} aria-hidden /></span><span className="p-stat-val">{appointments.filter((a) => a.status === 'Pending').length}</span><span className="p-stat-lab">Waiting</span></div>
        <div className="p-stat p-stat--amber"><span className="p-stat-ic"><Pill size={17} aria-hidden /></span><span className="p-stat-val">{prescriptions.length}</span><span className="p-stat-lab">Prescriptions</span></div>
      </div>

      <div className="p-two">
        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><Clock3 size={17} aria-hidden /></span> My timings</h3>
          <label className="switch-row switch-row--field">
            <input type="checkbox" checked={available} onChange={(e) => setAvailable(e.target.checked)} aria-label="Open for booking" />
            <span>Open for booking</span>
          </label>
          <div className="p-fields" style={{ gridTemplateColumns: '1fr 1fr' }}>
            <div className="p-field">
              <label htmlFor="doc-leave-from">Leave from</label>
              <input id="doc-leave-from" type="date" value={leaveFrom} onChange={(e) => setLeaveFrom(e.target.value)} />
            </div>
            <div className="p-field">
              <label htmlFor="doc-leave-to">Leave to</label>
              <input id="doc-leave-to" type="date" value={leaveTo} onChange={(e) => setLeaveTo(e.target.value)} />
            </div>
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          {note && <p className="h-note-ok" role="status">{note}</p>}
          <button type="button" className="p-cta p-cta--sm" onClick={() => void saveAvailability()}>Save timings</button>
          {doctor && <p className="p-note">{Object.entries(doctor.schedule).map(([d, h]) => `${d} ${h}`).join(' · ')}</p>}
        </section>

        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><Pill size={17} aria-hidden /></span> Recent prescriptions</h3>
          {prescriptions.length === 0 ? <p className="field-hint">None yet in this demo.</p> : (
            <ul className="p-mini">
              {prescriptions.slice(0, 6).map((rx) => (
                <li key={rx.id}><span>{rx.patientId}<small>{rx.date} · {rx.medicines.map((m) => m.name).join(', ')}</small></span><strong>{rx.id}</strong></li>
              ))}
            </ul>
          )}
        </section>
      </div>

      <section className="p-card">
        <h3 className="p-card-title"><span className="p-title-ic"><CalendarCheck2 size={17} aria-hidden /></span> Appointments</h3>
        {error && <p className="error-text" role="alert">{error}</p>}
        {loading ? <p className="h-empty-center">Loading…</p> : appointments.length === 0 ? (
          <p className="field-hint">No visits assigned yet.</p>
        ) : (
          <ul className="h-appt-list">
            {appointments.map((a) => {
              const d = new Date(`${a.date}T00:00:00`);
              return (
                <li key={a.id} className="p-visit">
                  <span className="p-dateblock" aria-hidden>
                    <strong>{Number.isNaN(d.getTime()) ? '—' : d.getDate()}</strong>
                    <span>{Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { month: 'short' })}</span>
                  </span>
                  <div className="p-visit-main">
                    <strong>{a.patientName}</strong>
                    <span className="field-hint">{a.id} · {a.timeSlot} · {a.reason}</span>
                    <span className="field-hint">{a.phone}</span>
                  </div>
                  <StatusPill status={a.status} />
                  <span className="p-visit-actions">
                    {a.status === 'Pending' && <button type="button" className="p-cta p-cta--sm" onClick={() => void setStatus(a.id, 'Confirmed')}>Confirm</button>}
                    {a.status === 'Confirmed' && <button type="button" className="p-cta-soft p-cta--sm" onClick={() => void setStatus(a.id, 'Completed')}>Done</button>}
                    {a.status !== 'Cancelled' && a.status !== 'Completed' && <button type="button" className="p-cta-danger" onClick={() => void setStatus(a.id, 'Cancelled')}>Cancel</button>}
                  </span>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </motion.div>
  );
}
