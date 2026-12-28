import { useState } from 'react';
import { motion } from 'framer-motion';
import { HeartPulse, Loader2, Lock, Mail, ShieldCheck } from 'lucide-react';
import { fadeUp } from '../components/ui';
import { ApiError } from './api';
import type { useHospitalSession } from './useHospitalSession';
import type { HospSection } from './shared';
import { roleLabel } from './shared';

export const DEMO_ACCOUNTS = [
  { label: 'Admin', email: 'admin@aarogyacare.in', password: 'Admin@123', blurb: 'Full hospital management, analytics & Excel exports' },
  { label: 'Doctor', email: 'dr.sharma@aarogyacare.in', password: 'Doctor@123', blurb: 'Dr. Rajesh Sharma — Cardiology (own appointments & availability)' },
  { label: 'Patient', email: 'patient@demo.in', password: 'Patient@123', blurb: 'Priya Verma — my appointments, prescriptions & bills' },
];

export default function AuthView({ hosp, onNavigate }: {
  hosp: ReturnType<typeof useHospitalSession>;
  onNavigate: (s: HospSection) => void;
}) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  if (hosp.user) {
    return (
      <motion.section {...fadeUp} className="h-gate glass-panel">
        <span className="h-login-mark" aria-hidden><ShieldCheck size={26} /></span>
        <h2>Welcome, {hosp.user.name}</h2>
        <p>Signed in as {roleLabel(hosp.user.role)} ({hosp.user.email}). Your role controls exactly what data you can see — enforced on the server for every request.</p>
        <div className="btn-row">
          <button type="button" className="btn btn--primary" onClick={() => onNavigate(hosp.user!.role === 'admin' ? 'admin-dashboard' : hosp.user!.role === 'doctor' ? 'doctor-dashboard' : 'patient-dashboard')}>
            Open my dashboard
          </button>
          <button type="button" className="btn btn--secondary" onClick={() => { void hosp.logout(); }}>Sign out</button>
        </div>
      </motion.section>
    );
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      const user = await hosp.login(email.trim(), password);
      onNavigate(user.role === 'admin' ? 'admin-dashboard' : user.role === 'doctor' ? 'doctor-dashboard' : 'patient-dashboard');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <motion.div {...fadeUp} className="h-login-wrap">
      <section className="glass-panel h-login-card">
        <span className="h-login-mark" aria-hidden><HeartPulse size={26} /></span>
        <h2>Sign in to AarogyaCare</h2>
        <p className="field-hint">Patients, doctors and administrators each see only what their role allows. The chatbot follows the same rules.</p>
        <form onSubmit={(e) => void submit(e)} noValidate>
          <div className="field">
            <label htmlFor="login-email"><Mail size={13} aria-hidden /> Email address</label>
            <input id="login-email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="you@example.in" />
          </div>
          <div className="field">
            <label htmlFor="login-password"><Lock size={13} aria-hidden /> Password</label>
            <input id="login-password" type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="••••••••" />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button type="submit" className="btn btn--primary h-login-btn" disabled={busy || !email.trim() || !password}>
            {busy ? <Loader2 size={15} className="spin" aria-hidden /> : null} Sign in
          </button>
        </form>
        <div className="h-demo-box">
          <h3>Demo accounts (one-tap fill)</h3>
          {DEMO_ACCOUNTS.map((a) => (
            <button
              key={a.email} type="button" className="h-demo-row"
              onClick={() => { setEmail(a.email); setPassword(a.password); setError(null); }}
              aria-label={`Fill ${a.label} demo credentials`}
            >
              <span className="badge badge--accent">{a.label}</span>
              <span className="h-demo-text"><strong>{a.email}</strong><small>{a.blurb} · Password: {a.password}</small></span>
            </button>
          ))}
        </div>
        <p className="field-hint">No account yet? You can still chat as a guest, register as a patient, or book an appointment — personal records (prescriptions, bills) require sign-in.</p>
      </section>
    </motion.div>
  );
}
