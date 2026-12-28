import { useEffect, useMemo, useState } from 'react';
import { motion } from 'framer-motion';
import { CalendarCheck2, CheckCircle2, ClipboardList, Loader2, Lock, Mail, MapPin, Phone, ShieldCheck, UserRound } from 'lucide-react';
import { fadeUp } from '../components/ui';
import { ApiError, hospitalApi } from './api';
import type { useHospitalSession } from './useHospitalSession';
import type { HospSection } from './shared';
import { inr, todayISO, weekdayOf } from './types';

const BLOOD_GROUPS = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
type Fields = Record<string, string>;
const emailOk = (v: string) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);
const phoneOk = (v: string) => /^\d{10}$/.test(v.replace(/[\s\-()]/g, '').replace(/^\+91/, ''));
const Err = ({ msg }: { msg?: string }) => (msg ? <p className="p-err" role="alert">{msg}</p> : null);

/* --------------------------- Patient Registration --------------------------- */

export function PatientRegistrationForm({ hosp, onNavigate }: {
  hosp: ReturnType<typeof useHospitalSession>;
  onNavigate: (s: HospSection) => void;
}) {
  const [v, setV] = useState({
    name: hosp.user?.name || '', age: '', gender: 'Female', email: hosp.user?.email || '',
    phone: hosp.user?.phone || '', disease: '', bloodGroup: 'O+', address: '', message: '',
  });
  const set = (k: string, val: string) => { setV((s) => ({ ...s, [k]: val })); setErrors((s) => (s[k] ? { ...s, [k]: '' } : s)); };
  const [errors, setErrors] = useState<Fields>({});
  const [busy, setBusy] = useState(false);
  const [doneId, setDoneId] = useState<{ id: string; sync?: string } | null>(null);
  const [formError, setFormError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Fields = {};
    if (!v.name.trim()) errs.name = 'Name needed';
    const age = Number(v.age);
    if (!v.age || !Number.isInteger(age) || age < 1 || age > 120) errs.age = 'Age 1–120';
    if (!emailOk(v.email)) errs.email = 'Valid email needed';
    if (!phoneOk(v.phone)) errs.phone = '10-digit number needed';
    if (!v.disease.trim()) errs.disease = 'Tell us briefly';
    if (!BLOOD_GROUPS.includes(v.bloodGroup)) errs.bloodGroup = 'Pick one';
    if (!v.address.trim()) errs.address = 'Address needed';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setFormError(null);
    try {
      const r = await hospitalApi.registerPatient({ ...v, age });
      setDoneId({ id: r.patient.id, sync: r.patient.sheetSyncStatus });
      void hosp.refreshSnapshot();
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(err instanceof ApiError ? err.message : 'Could not register. Try again.');
    } finally { setBusy(false); }
  };

  if (doneId) {
    return (
      <motion.div {...fadeUp} className="p-shell theme-register">
        <section className="p-card">
          <div className="p-success">
            <span className="p-success-ic"><CheckCircle2 size={36} aria-hidden /></span>
            <h2>You&apos;re registered!</h2>
            <span className="p-success-id">{doneId.id}</span>
            <p className="field-hint">Show this ID at the desk. Saved for {v.phone}.</p>
            {doneId.sync === 'Synced' && <p className="p-note" style={{ marginTop: 0 }}>✓ Also saved to Google Sheets</p>}
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="p-cta" onClick={() => onNavigate('book-appointment')}>Book a visit</button>
              <button type="button" className="p-cta-soft" onClick={() => setDoneId(null)}>Add another</button>
            </div>
          </div>
        </section>
      </motion.div>
    );
  }

  return (
    <motion.div {...fadeUp} className="p-shell theme-register">
      <header className="p-hero p-hero--register">
        <span className="p-hero-ic"><ClipboardList size={26} aria-hidden /></span>
        <h2>New patient</h2>
        <p>Register once — book visits faster forever.</p>
        <div className="p-hero-chips"><span className="p-hero-chip"><ShieldCheck size={13} aria-hidden /> Saved securely</span></div>
      </header>

      <div className="p-steps" aria-hidden="true">
        <span className="p-step"><span className="p-step-n">1</span> Basics</span><i className="p-step-line" />
        <span className="p-step"><span className="p-step-n">2</span> Contact</span><i className="p-step-line" />
        <span className="p-step"><span className="p-step-n">3</span> Problem</span>
      </div>

      <section className="p-card">
        <form onSubmit={(e) => void submit(e)} noValidate>
          <div className="p-fields">
            <div className="p-field">
              <label htmlFor="reg-name"><UserRound size={14} aria-hidden /> Name</label>
              <input id="reg-name" value={v.name} onChange={(e) => set('name', e.target.value)} placeholder="Full name" autoComplete="name" />
              <Err msg={errors.name} />
            </div>
            <div className="p-field">
              <label htmlFor="reg-age">Age</label>
              <input id="reg-age" type="number" min={1} max={120} value={v.age} onChange={(e) => set('age', e.target.value)} placeholder="29" />
              <Err msg={errors.age} />
            </div>
            <div className="p-field">
              <label htmlFor="reg-gender">Gender</label>
              <select id="reg-gender" value={v.gender} onChange={(e) => set('gender', e.target.value)}>
                <option>Female</option><option>Male</option><option>Other</option>
              </select>
            </div>
            <div className="p-field">
              <label htmlFor="reg-blood">Blood group</label>
              <select id="reg-blood" value={v.bloodGroup} onChange={(e) => set('bloodGroup', e.target.value)}>
                {BLOOD_GROUPS.map((g) => <option key={g}>{g}</option>)}
              </select>
              <Err msg={errors.bloodGroup} />
            </div>
            <div className="p-field">
              <label htmlFor="reg-email"><Mail size={14} aria-hidden /> Email</label>
              <input id="reg-email" type="email" value={v.email} onChange={(e) => set('email', e.target.value)} placeholder="you@example.in" autoComplete="email" />
              <Err msg={errors.email} />
            </div>
            <div className="p-field">
              <label htmlFor="reg-phone"><Phone size={14} aria-hidden /> Phone</label>
              <input id="reg-phone" type="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} placeholder="10-digit mobile" autoComplete="tel" />
              <Err msg={errors.phone} />
            </div>
          </div>
          <div className="p-field">
            <label htmlFor="reg-disease">What&apos;s troubling you?</label>
            <input id="reg-disease" value={v.disease} onChange={(e) => set('disease', e.target.value)} placeholder="e.g. Stomach pain, 2 days" />
            <Err msg={errors.disease} />
          </div>
          <div className="p-field">
            <label htmlFor="reg-address"><MapPin size={14} aria-hidden /> Address</label>
            <input id="reg-address" value={v.address} onChange={(e) => set('address', e.target.value)} placeholder="Area, city" autoComplete="street-address" />
            <Err msg={errors.address} />
          </div>
          <div className="p-field">
            <label htmlFor="reg-message">Notes <span className="field-hint">(optional)</span></label>
            <textarea id="reg-message" rows={2} value={v.message} onChange={(e) => set('message', e.target.value)} placeholder="Anything we should know" />
          </div>
          {formError && <p className="error-text" role="alert">{formError}</p>}
          <button type="submit" className="p-cta" disabled={busy} style={{ width: '100%' }}>
            {busy ? <Loader2 size={16} className="spin" aria-hidden /> : <ClipboardList size={16} aria-hidden />}
            Register
          </button>
        </form>
      </section>
    </motion.div>
  );
}

/* ---------------------------- Doctor Appointment ---------------------------- */

export function AppointmentForm({ hosp, onNavigate }: {
  hosp: ReturnType<typeof useHospitalSession>;
  onNavigate: (s: HospSection) => void;
}) {
  const snap = hosp.snapshot;
  const [v, setV] = useState({
    patientName: hosp.user?.name || '', phone: hosp.user?.phone || '', email: hosp.user?.email || '',
    departmentId: '', doctorId: '', date: todayISO(), timeSlot: '', reason: '', message: '',
  });
  const set = (k: string, val: string) => { setV((s) => ({ ...s, [k]: val })); setErrors((s) => (s[k] ? { ...s, [k]: '' } : s)); };
  const [errors, setErrors] = useState<Fields>({});
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [done, setDone] = useState<{ id: string; status: string } | null>(null);
  const [slotInfo, setSlotInfo] = useState<{ available: boolean; reason: string | null; booked: string[] } | null>(null);

  useEffect(() => {
    try {
      const prefilled = localStorage.getItem('hospital.prefillDoctor');
      if (prefilled && snap) {
        localStorage.removeItem('hospital.prefillDoctor');
        const doc = snap.doctors.find((d) => d.id === prefilled);
        if (doc) setV((s) => ({ ...s, departmentId: doc.departmentId, doctorId: doc.id }));
      }
    } catch { /* storage unavailable */ }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snap]);

  const doctorsInDept = useMemo(
    () => (snap?.doctors || []).filter((d) => !v.departmentId || d.departmentId === v.departmentId),
    [snap, v.departmentId],
  );
  const selectedDoctor = snap?.doctors.find((d) => d.id === v.doctorId);

  useEffect(() => {
    if (!v.doctorId || !v.date) { setSlotInfo(null); return; }
    let cancelled = false;
    hospitalApi.slots(v.doctorId, v.date)
      .then((r) => { if (!cancelled) setSlotInfo({ available: r.available, reason: r.reason, booked: r.slots.filter((s) => s.booked).map((s) => s.time) }); })
      .catch(() => { if (!cancelled) setSlotInfo(null); });
    return () => { cancelled = true; };
  }, [v.doctorId, v.date]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Fields = {};
    if (!v.patientName.trim()) errs.patientName = 'Name needed';
    if (!phoneOk(v.phone)) errs.phone = '10-digit number needed';
    if (!emailOk(v.email)) errs.email = 'Valid email needed';
    if (!v.departmentId) errs.departmentId = 'Pick a department';
    if (!v.doctorId) errs.doctorId = 'Pick a doctor';
    if (!v.date || v.date < todayISO()) errs.date = 'Pick a future date';
    if (!v.timeSlot) errs.timeSlot = 'Pick a time';
    if (!v.reason.trim()) errs.reason = 'One-line reason helps';
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setFormError(null);
    try {
      const r = await hospitalApi.bookAppointment(v);
      setDone({ id: r.appointment.id, status: r.appointment.status });
    } catch (err) {
      if (err instanceof ApiError && err.fields) setErrors(err.fields);
      setFormError(err instanceof ApiError ? err.message : 'Booking failed. Try again.');
    } finally { setBusy(false); }
  };

  if (done) {
    return (
      <motion.div {...fadeUp} className="p-shell theme-book">
        <section className="p-card">
          <div className="p-success">
            <span className="p-success-ic"><CalendarCheck2 size={36} aria-hidden /></span>
            <h2>Request sent!</h2>
            <span className="p-success-id">{done.id} · {done.status}</span>
            <p className="field-hint">We confirm during OPD hours. Arrive 15 min early.</p>
            <div className="btn-row" style={{ justifyContent: 'center' }}>
              <button type="button" className="p-cta" onClick={() => onNavigate('my-appointments')}>Track it</button>
              <button type="button" className="p-cta-soft" onClick={() => { setDone(null); setV((s) => ({ ...s, timeSlot: '' })); }}>Book another</button>
            </div>
          </div>
        </section>
      </motion.div>
    );
  }

  if (!hosp.user) {
    return (
      <motion.div {...fadeUp} className="p-shell theme-book">
        <section className="p-card">
          <div className="p-success">
            <span className="p-success-ic"><Lock size={32} aria-hidden /></span>
            <h2>Sign in to book</h2>
            <p className="field-hint">Your visits stay saved in your account.</p>
            <button type="button" className="p-cta" onClick={() => onNavigate('login')}>Sign in</button>
            <p className="p-note">Demo patient — patient@demo.in · Patient@123</p>
          </div>
        </section>
      </motion.div>
    );
  }

  if (!snap) {
    return (
      <section className="p-card"><p className="h-empty-center">Connecting to the hospital…</p></section>
    );
  }

  return (
    <motion.div {...fadeUp} className="p-shell theme-book">
      <header className="p-hero p-hero--book">
        <span className="p-hero-ic"><CalendarCheck2 size={26} aria-hidden /></span>
        <h2>Book a visit</h2>
        <p>Pick a doctor. Choose a time. Done.</p>
        <div className="p-hero-chips"><span className="p-hero-chip">OPD · Mon–Sat</span><span className="p-hero-chip">Emergency · 24×7</span></div>
      </header>

      <section className="p-card">
        <form onSubmit={(e) => void submit(e)} noValidate>
          <div className="p-fields">
            <div className="p-field">
              <label htmlFor="apt-name"><UserRound size={14} aria-hidden /> Your name</label>
              <input id="apt-name" value={v.patientName} onChange={(e) => set('patientName', e.target.value)} autoComplete="name" />
              <Err msg={errors.patientName} />
            </div>
            <div className="p-field">
              <label htmlFor="apt-phone"><Phone size={14} aria-hidden /> Phone</label>
              <input id="apt-phone" type="tel" value={v.phone} onChange={(e) => set('phone', e.target.value)} autoComplete="tel" />
              <Err msg={errors.phone} />
            </div>
            <div className="p-field">
              <label htmlFor="apt-email"><Mail size={14} aria-hidden /> Email</label>
              <input id="apt-email" type="email" value={v.email} onChange={(e) => set('email', e.target.value)} autoComplete="email" />
              <Err msg={errors.email} />
            </div>
            <div className="p-field">
              <label htmlFor="apt-reason">Reason</label>
              <input id="apt-reason" value={v.reason} onChange={(e) => set('reason', e.target.value)} placeholder="e.g. Stomach pain" />
              <Err msg={errors.reason} />
            </div>
            <div className="p-field">
              <label htmlFor="apt-dept">Department</label>
              <select id="apt-dept" value={v.departmentId} onChange={(e) => { set('departmentId', e.target.value); set('doctorId', ''); set('timeSlot', ''); }}>
                <option value="">Choose…</option>
                {snap.departments.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}
              </select>
              <Err msg={errors.departmentId} />
            </div>
            <div className="p-field">
              <label htmlFor="apt-doctor">Doctor</label>
              <select id="apt-doctor" value={v.doctorId} onChange={(e) => { set('doctorId', e.target.value); set('timeSlot', ''); }} disabled={!v.departmentId}>
                <option value="">{v.departmentId ? 'Choose…' : 'Department first'}</option>
                {doctorsInDept.map((d) => <option key={d.id} value={d.id}>{d.name} · {inr(d.fee)}</option>)}
              </select>
              <Err msg={errors.doctorId} />
            </div>
            <div className="p-field">
              <label htmlFor="apt-date">Date</label>
              <input id="apt-date" type="date" min={todayISO()} value={v.date} onChange={(e) => { set('date', e.target.value); set('timeSlot', ''); }} />
              <Err msg={errors.date} />
            </div>
            <div className="p-field">
              <label id="apt-slot-label">Time — tap a slot</label>
              <div className="p-slotgrid" role="group" aria-labelledby="apt-slot-label">
                {!v.doctorId ? (
                  <span className="p-hint">Pick a doctor first</span>
                ) : slotInfo && !slotInfo.available ? (
                  <span className="p-hint">Off{slotInfo.reason || ' that day'}</span>
                ) : (selectedDoctor?.slots || []).length === 0 ? (
                  <span className="p-hint">Loading slots…</span>
                ) : (selectedDoctor?.slots || []).map((s) => {
                  const booked = slotInfo?.booked.includes(s);
                  return (
                    <button
                      key={s} type="button"
                      className={`p-slot ${v.timeSlot === s ? 'p-slot--sel' : ''}`}
                      disabled={booked} aria-pressed={v.timeSlot === s}
                      onClick={() => set('timeSlot', s)}
                    >
                      {s}{booked ? ' · taken' : ''}
                    </button>
                  );
                })}
              </div>
              <Err msg={errors.timeSlot} />
              {selectedDoctor && <span className="p-hint">{selectedDoctor.roomNo} · {selectedDoctor.schedule[weekdayOf(v.date)] || 'Off'} · {inr(selectedDoctor.fee)}</span>}
            </div>
          </div>
          <div className="p-field">
            <label htmlFor="apt-message">Notes <span className="field-hint">(optional)</span></label>
            <textarea id="apt-message" rows={2} value={v.message} onChange={(e) => set('message', e.target.value)} placeholder="Reports you'll carry, symptoms…" />
          </div>
          {formError && <p className="error-text" role="alert">{formError}</p>}
          <button type="submit" className="p-cta" disabled={busy} style={{ width: '100%' }}>
            {busy ? <Loader2 size={16} className="spin" aria-hidden /> : <CalendarCheck2 size={16} aria-hidden />}
            Book appointment
          </button>
        </form>
      </section>
    </motion.div>
  );
}
