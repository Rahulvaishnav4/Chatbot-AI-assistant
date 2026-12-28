import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import {
  BedDouble, CalendarCheck2, CalendarDays, Clock3, FlaskConical, HeartPulse, MapPin,
  Phone, Pill, Search, Star, Stethoscope, Siren, Wallet,
} from 'lucide-react';
import { fadeUp } from '../components/ui';
import { ApiError, hospitalApi } from './api';
import type { useHospitalSession } from './useHospitalSession';
import type { HospSection } from './shared';
import { StatusPill, initials } from './shared';
import { inr, todayISO, weekdayOf } from './types';
import type { Appointment } from './types';

type Hosp = ReturnType<typeof useHospitalSession>;
const avClass = (i: number) => `p-av p-av--${i % 4}`;
const medClass = (i: number) => `p-med-ic p-med-ic--${i % 4}`;

function bookDoctor(doctorId: string, onNavigate: (s: HospSection) => void) {
  try { localStorage.setItem('hospital.prefillDoctor', doctorId); } catch { /* noop */ }
  onNavigate('book-appointment');
}

const Connecting = () => <section className="p-card"><p className="h-empty-center">Connecting to the hospital…</p></section>;

/* ------------------------------ Doctor Directory ------------------------------ */

export function DoctorDirectory({ hosp, onNavigate }: { hosp: Hosp; onNavigate: (s: HospSection) => void }) {
  const [q, setQ] = useState('');
  const [dept, setDept] = useState('');
  const [onlyAvailable, setOnlyAvailable] = useState(false);
  const snap = hosp.snapshot;

  const doctors = useMemo(() => {
    let list = snap?.doctors || [];
    if (dept) list = list.filter((d) => d.departmentId === dept);
    if (q.trim()) {
      const needle = q.trim().toLowerCase();
      list = list.filter((d) => `${d.name} ${d.specialization}`.toLowerCase().includes(needle));
    }
    if (onlyAvailable) list = list.filter((d) => d.todayAvailable);
    return list;
  }, [snap, q, dept, onlyAvailable]);

  return (
    <motion.div {...fadeUp} className="p-shell theme-doctors">
      <header className="p-hero p-hero--doctors">
        <span className="p-hero-ic"><Stethoscope size={26} aria-hidden /></span>
        <h2>Find a doctor</h2>
        <p>Real timings &amp; fees — straight from hospital records.</p>
      </header>

      <div className="p-searchrow">
        <span className="p-search">
          <Search size={16} aria-hidden />
          <label className="visually-hidden" htmlFor="doc-search">Search doctors</label>
          <input id="doc-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search name or specialist…" />
        </span>
        <label className="visually-hidden" htmlFor="doc-dept">Department</label>
        <select id="doc-dept" className="p-select" value={dept} onChange={(e) => setDept(e.target.value)}>
          <option value="">All departments</option>
          {(snap?.departments || []).map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        <button type="button" className="p-chip p-chip--toggle" aria-pressed={onlyAvailable} onClick={() => setOnlyAvailable((s) => !s)}>
          Free today
        </button>
      </div>

      {!snap ? <Connecting /> : doctors.length === 0 ? (
        <section className="p-card"><p className="h-empty-center">No match. Try another name.</p></section>
      ) : (
        <div className="p-grid">
          {doctors.map((d, i) => {
            const deptObj = snap.departments.find((x) => x.id === d.departmentId);
            const todayHours = d.schedule[weekdayOf(todayISO())];
            const isFree = !!d.todayAvailable;
            return (
              <article key={d.id} className="p-card p-doc">
                <div className="p-doc-top">
                  <span className={avClass(i)} aria-hidden>{initials(d.name.replace(/^Dr\.\s*/, ''))}</span>
                  <div>
                    <h3 className="p-doc-name">{d.name}</h3>
                    <span className="p-spec-pill">{d.specialization}</span>
                  </div>
                </div>
                <ul className="p-doc-meta">
                  <li>
                    <span className={`p-dot ${isFree ? 'p-dot--on' : 'p-dot--off'}`} aria-hidden />
                    {isFree ? <span>Today · <strong>{todayHours}</strong></span> : <span>Off today{todayHours && todayHours !== 'Off' ? '' : ''}</span>}
                    <span className="p-rate"><Star size={12} aria-hidden />{d.rating.toFixed(1)}</span>
                  </li>
                  <li><MapPin size={14} aria-hidden /> {d.roomNo}{deptObj ? ` · ${deptObj.floor}` : ''}</li>
                  <li><CalendarDays size={14} aria-hidden /> Since {new Date(d.joiningDate).getFullYear()} · {d.experienceYears} yrs exp</li>
                  {d.leaveFrom && (
                    <li><span className="badge badge--warn">Leave {d.leaveFrom} → {d.leaveTo}</span></li>
                  )}
                </ul>
                <div className="p-doc-foot">
                  <span className="p-fee">{inr(d.fee)} <small>visit</small></span>
                  <button type="button" className="p-cta p-cta--sm" onClick={() => bookDoctor(d.id, onNavigate)}>
                    <CalendarCheck2 size={14} aria-hidden /> Book
                  </button>
                </div>
              </article>
            );
          })}
        </div>
      )}
    </motion.div>
  );
}

/* ------------------------------ Hospital Information ------------------------------ */

export function HospitalInfoView({ hosp }: { hosp: Hosp }) {
  const snap = hosp.snapshot;
  if (!snap) return <Connecting />;
  const h = snap.hospital;
  return (
    <motion.div {...fadeUp} className="p-shell theme-info">
      <header className="p-hero p-hero--info">
        <span className="p-hero-ic"><HeartPulse size={26} aria-hidden /></span>
        <h2>{h.name.replace(' Multi-Speciality Hospital', '')}</h2>
        <p>{h.tagline} · Since {h.established}</p>
        <div className="p-hero-chips">
          <span className="p-hero-chip"><Phone size={13} aria-hidden /> {h.phone}</span>
          <span className="p-hero-chip"><Siren size={13} aria-hidden /> Emergency {h.emergencyPhone}</span>
          <span className="p-hero-chip"><Clock3 size={13} aria-hidden /> {h.opdTimings}</span>
        </div>
      </header>

      <div className="p-grid">
        {snap.departments.map((d, i) => {
          const head = snap.doctors.find((x) => x.id === d.headDoctorId);
          return (
            <article key={d.id} className="p-card p-info-card">
              <span className={medClass(i)}><Stethoscope size={20} aria-hidden /></span>
              <h3>{d.name}</h3>
              <p>{d.description}</p>
              <p><MapPin size={13} aria-hidden /> {d.location}, {d.floor}</p>
              {head && <p className="field-hint">Head · {head.name}</p>}
            </article>
          );
        })}
      </div>

      <div className="p-two">
        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><BedDouble size={17} aria-hidden /></span> Beds right now</h3>
          {snap.rooms.map((r) => {
            const free = r.totalBeds - r.occupiedBeds;
            const pct = Math.round((r.occupiedBeds / r.totalBeds) * 100);
            return (
              <div key={r.id} className="p-bedrow">
                <div className="p-bed-main">
                  <strong>{r.type} <span className="field-hint">· {inr(r.chargePerDay)}/day</span></strong>
                  <span className="p-occ" role="img" aria-label={`${r.occupiedBeds} of ${r.totalBeds} beds occupied`}><i style={{ width: `${pct}%` }} /></span>
                </div>
                <span className={`badge ${free === 0 ? 'badge--danger' : free <= 3 ? 'badge--warn' : 'badge--ok'}`}>{free} free</span>
              </div>
            );
          })}
        </section>

        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><Clock3 size={17} aria-hidden /></span> Visiting hours</h3>
          <p style={{ color: 'var(--color-text-muted)', lineHeight: 1.6 }}>{h.visitingHours}</p>
          <h3 className="p-card-title" style={{ marginTop: 18 }}><span className="p-title-ic"><Phone size={17} aria-hidden /></span> Reach us</h3>
          <ul className="p-mini">
            <li><span>Hospital<small>{h.address}</small></span><strong>{h.phone}</strong></li>
            <li><span>Ambulance</span><strong>{h.ambulancePhone}</strong></li>
            <li><span>Email</span><strong>{h.email}</strong></li>
          </ul>
        </section>
      </div>

      <div className="p-two">
        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><FlaskConical size={17} aria-hidden /></span> Lab tests</h3>
          <ul className="p-mini">
            {snap.labTests.map((l) => (
              <li key={l.id}><span>{l.name}<small>· ~{l.reportHours}h{l.fasting ? ' · fasting' : ''}</small></span><strong>{inr(l.price)}</strong></li>
            ))}
          </ul>
        </section>
        <section className="p-card">
          <h3 className="p-card-title"><span className="p-title-ic"><Wallet size={17} aria-hidden /></span> Charges</h3>
          <ul className="p-mini">
            {snap.charges.map((c) => (
              <li key={c.service}><span>{c.service}{c.note && <small>{c.note}</small>}</span><strong>{inr(c.price)}</strong></li>
            ))}
          </ul>
        </section>
      </div>

      <div className="p-two">
        <details className="p-details"><summary><ClipboardIcon /> Registration</summary><p>{h.registrationProcedure}</p></details>
        <details className="p-details"><summary><BedDouble size={16} aria-hidden /> Admission &amp; billing</summary><p>{h.admissionProcedure}</p><p>{h.billingInfo}</p></details>
      </div>
    </motion.div>
  );
}

function ClipboardIcon() {
  return <CalendarCheck2 size={16} aria-hidden />;
}

/* ---------------------------------- Pharmacy ---------------------------------- */

export function PharmacyView({ hosp }: { hosp: Hosp }) {
  const [q, setQ] = useState('');
  const [category, setCategory] = useState('');
  const snap = hosp.snapshot;

  const cats = useMemo(() => [...new Set((snap?.medicines || []).map((m) => m.category))], [snap]);
  const meds = useMemo(() => {
    let list = snap?.medicines || [];
    if (category) list = list.filter((m) => m.category === category);
    if (q.trim()) {
      const n = q.trim().toLowerCase();
      list = list.filter((m) => `${m.name} ${m.generic} ${m.category}`.toLowerCase().includes(n));
    }
    return list;
  }, [snap, q, category]);

  return (
    <motion.div {...fadeUp} className="p-shell theme-pharmacy">
      <header className="p-hero p-hero--pharmacy">
        <span className="p-hero-ic"><Pill size={26} aria-hidden /></span>
        <h2>Pharmacy</h2>
        <p>Open 24×7 · Ground floor counters A &amp; B.</p>
      </header>

      <div className="p-searchrow">
        <span className="p-search">
          <Search size={16} aria-hidden />
          <label className="visually-hidden" htmlFor="med-search">Search medicines</label>
          <input id="med-search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search medicine…" />
        </span>
      </div>
      <div className="p-chiprow" role="group" aria-label="Medicine categories">
        <button type="button" className={`p-chip ${category === '' ? 'p-chip--active' : ''}`} onClick={() => setCategory('')}>All</button>
        {cats.map((c) => (
          <button key={c} type="button" className={`p-chip ${category === c ? 'p-chip--active' : ''}`} onClick={() => setCategory(c)}>{c}</button>
        ))}
      </div>

      {!snap ? <Connecting /> : meds.length === 0 ? (
        <section className="p-card"><p className="h-empty-center">Not in stock list — call {snap.hospital.phone}.</p></section>
      ) : (
        <div className="p-grid">
          {meds.map((m, i) => (
            <article key={m.id} className={`p-card p-med p-med--${i % 4}`}>
              <span className={medClass(i)}><Pill size={20} aria-hidden /></span>
              <div>
                <h3 className="p-med-name">{m.name}</h3>
                <p className="p-med-sub">{m.generic} · {m.strength}</p>
              </div>
              <div className="p-med-foot">
                <span className="p-fee">{inr(m.price)}</span>
                <span className={`p-stock ${m.stock === 0 ? 'p-stock--out' : m.stock <= 25 ? 'p-stock--low' : 'p-stock--ok'}`}>
                  <span className={`p-dot ${m.stock > 0 ? 'p-dot--on' : 'p-dot--off'}`} aria-hidden />
                  {m.stock === 0 ? 'Out of stock' : m.stock <= 25 ? `Only ${m.stock} left` : `${m.stock} in stock`}
                </span>
              </div>
              {m.rxRequired && <span className="badge badge--warn">Rx required</span>}
              <p className="p-med-sub">{m.location}</p>
            </article>
          ))}
        </div>
      )}
      <p className="p-note">Rx medicines need a valid prescription. Dosage comes from your doctor&apos;s prescription only — never stop prescribed medicine without asking.</p>
    </motion.div>
  );
}

/* ------------------------------ My Appointments ------------------------------ */

export function MyAppointmentsView({ hosp, onNavigate }: { hosp: Hosp; onNavigate: (s: HospSection) => void }) {
  const [trackId, setTrackId] = useState('');
  const [trackPhone, setTrackPhone] = useState('');
  const [trackResult, setTrackResult] = useState<string | null>(null);
  const [trackError, setTrackError] = useState<string | null>(null);
  const [mine, setMine] = useState<Appointment[] | null>(null);
  const [mineError, setMineError] = useState<string | null>(null);

  useEffect(() => {
    if (!hosp.user) return;
    hospitalApi.appointments({ limit: 50 })
      .then((r) => setMine(r.items))
      .catch((e) => setMineError(e instanceof ApiError ? e.message : 'Could not load appointments'));
  }, [hosp.user]);

  const track = async (e: React.FormEvent) => {
    e.preventDefault();
    setTrackError(null);
    setTrackResult(null);
    try {
      const r = await hospitalApi.track(trackId.trim(), trackPhone.trim());
      const a = r.appointment;
      setTrackResult(`${a.id} · ${a.status} · ${a.doctorName} · ${a.date} ${a.timeSlot}`);
    } catch (err) {
      setTrackError(err instanceof ApiError ? err.message : 'Not found. Check ID & phone.');
    }
  };

  const VisitRow = ({ a }: { a: Appointment }) => {
    const d = new Date(`${a.date}T00:00:00`);
    return (
      <li className="p-visit p-tl-item">
        <span className="p-dateblock" aria-hidden>
          <strong>{Number.isNaN(d.getTime()) ? '—' : d.getDate()}</strong>
          <span>{Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('en-IN', { month: 'short' })}</span>
        </span>
        <div className="p-visit-main">
          <strong>{hosp.snapshot?.doctors.find((x) => x.id === a.doctorId)?.name || 'Doctor'}</strong>
          <span className="field-hint">{a.id} · {a.timeSlot} · {a.reason}</span>
        </div>
        <StatusPill status={a.status} />
      </li>
    );
  };

  return (
    <motion.div {...fadeUp} className="p-shell theme-visits">
      <header className="p-hero p-hero--visits">
        <span className="p-hero-ic"><CalendarDays size={26} aria-hidden /></span>
        <h2>My visits</h2>
        <p>Track a booking, or sign in for all of yours.</p>
      </header>

      <section className="p-card">
        <h3 className="p-card-title"><span className="p-title-ic"><Search size={17} aria-hidden /></span> Track a visit</h3>
        <form onSubmit={(e) => void track(e)} className="p-searchrow">
          <span className="p-search">
            <label className="visually-hidden" htmlFor="track-id">Appointment ID</label>
            <input id="track-id" value={trackId} onChange={(e) => setTrackId(e.target.value)} placeholder="APT-2026-1001" />
          </span>
          <span className="p-search">
            <label className="visually-hidden" htmlFor="track-phone">Contact number</label>
            <input id="track-phone" type="tel" value={trackPhone} onChange={(e) => setTrackPhone(e.target.value)} placeholder="Phone used to book" />
          </span>
          <button type="submit" className="p-cta" disabled={!trackId.trim() || !trackPhone.trim()}>Track</button>
        </form>
        {trackResult && <p className="h-track-result" role="status">{trackResult}</p>}
        {trackError && <p className="error-text" role="alert">{trackError}</p>}
      </section>

      <section className="p-card">
        <h3 className="p-card-title"><span className="p-title-ic"><CalendarCheck2 size={17} aria-hidden /></span> Your appointments</h3>
        {!hosp.user ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
            <p className="field-hint">Sign in to see every booked visit in one place.</p>
            <button type="button" className="p-cta p-cta--sm" onClick={() => onNavigate('login')}>Sign in</button>
          </div>
        ) : mineError ? (
          <p className="error-text" role="alert">{mineError}</p>
        ) : mine === null ? (
          <p className="h-empty-center">Loading…</p>
        ) : mine.length === 0 ? (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10, alignItems: 'flex-start' }}>
            <p className="field-hint">Nothing booked yet.</p>
            <button type="button" className="p-cta p-cta--sm" onClick={() => onNavigate('book-appointment')}>Book a visit</button>
          </div>
        ) : (
          <ul className="h-appt-list p-timeline">{mine.map((a) => <VisitRow key={a.id} a={a} />)}</ul>
        )}
      </section>
    </motion.div>
  );
}
