// Hospital REST API — pure dispatch() core shared by Vite dev middleware and
// the Vercel catch-all function. All authorization is enforced here, on the
// server, from the signed token's role — never from client-sent role fields.
import { loadDb, persist, newId, publicDoctor, availabilityOn, nextPatientId, nextAppointmentId } from './db.mjs';
import { verifyPassword, verifyToken, signToken, bearerToken, publicUser } from './security.mjs';
import { buildXlsx, rowsFromObjects } from './excel.mjs';
import { answerChat, MCQ_TOPICS } from './hospitalAi.mjs';
import { appendPatientToSheet, sheetsConfig } from './googleSheets.mjs';

const ok = (json, status = 200) => ({ status, json });
const err = (status, error, fields) => ({ status, json: fields ? { error, fields } : { error } });

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const STATUSES = ['Pending', 'Confirmed', 'Completed', 'Cancelled'];

function audit(db, user, action, detail) {
  db.auditLogs.unshift({ id: newId('audit'), actorId: user?.id || 'anonymous', actorRole: user?.role || 'guest', action, detail: String(detail || '').slice(0, 300), at: Date.now() });
  if (db.auditLogs.length > 500) db.auditLogs.length = 500;
}

function authUser(db, headers) {
  const payload = verifyToken(headers.authorization ? bearerToken({ headers }) : null);
  if (!payload?.sub) return null;
  const user = db.users.find((u) => u.id === payload.sub);
  if (!user) return null;
  // Fresh role from DB (a demoted user loses access immediately).
  return { ...user, role: user.role };
}

function userKeyFor(user, headers) {
  if (user) return `user:${user.id}`;
  const g = headers['x-guest-id'];
  return `guest:${typeof g === 'string' && g ? g.slice(0, 64) : 'anon'}`;
}

function paginate(items, query) {
  const page = Math.max(1, parseInt(query.page || '1', 10) || 1);
  const limit = Math.min(100, Math.max(1, parseInt(query.limit || '20', 10) || 20));
  const total = items.length;
  const pages = Math.max(1, Math.ceil(total / limit));
  return { items: items.slice((page - 1) * limit, page * limit), total, page, limit, pages };
}

const byNewest = (a, b) => (b.createdAt || b.at || 0) - (a.createdAt || a.at || 0);

function cleanPhone(v) {
  return String(v || '').replace(/[\s\-()]/g, '').replace(/^\+91/, '').replace(/^91(?=\d{10}$)/, '');
}

function validateRegistration(body) {
  const fields = {};
  const str = (k, label, { required = true, max = 200 } = {}) => {
    const v = String(body?.[k] ?? '').trim();
    if (required && !v) fields[k] = `${label} is required`;
    if (v.length > max) fields[k] = `${label} is too long`;
    return v;
  };
  const out = {
    name: str('name', 'Full name'),
    age: body?.age === '' || body?.age == null ? null : Number(body.age),
    gender: str('gender', 'Gender', { max: 20 }),
    email: str('email', 'Email address', { max: 120 }),
    phone: cleanPhone(body?.phone),
    disease: str('disease', 'Disease / health problem'),
    bloodGroup: str('bloodGroup', 'Blood group', { required: false, max: 10 }),
    address: str('address', 'Address'),
    message: str('message', 'Additional message', { required: false, max: 600 }),
  };
  if (out.age != null && (!Number.isInteger(out.age) || out.age < 1 || out.age > 120)) fields.age = 'Age must be between 1 and 120';
  if (!EMAIL_RE.test(out.email)) fields.email = 'Enter a valid email address';
  if (!/^\d{10}$/.test(out.phone)) fields.phone = 'Enter a valid 10-digit contact number';
  if (!['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'].includes(out.bloodGroup)) fields.bloodGroup = 'Select a valid blood group';
  return { out, fields: Object.keys(fields).length ? fields : null };
}

function validateAppointment(db, body) {
  const fields = {};
  const out = {
    patientName: String(body?.patientName || '').trim(),
    phone: cleanPhone(body?.phone),
    email: String(body?.email || '').trim(),
    departmentId: String(body?.departmentId || ''),
    doctorId: String(body?.doctorId || ''),
    date: String(body?.date || ''),
    timeSlot: String(body?.timeSlot || ''),
    reason: String(body?.reason || '').trim(),
    message: String(body?.message || '').trim(),
  };
  if (!out.patientName) fields.patientName = 'Patient name is required';
  if (!/^\d{10}$/.test(out.phone)) fields.phone = 'Enter a valid 10-digit contact number';
  if (!EMAIL_RE.test(out.email)) fields.email = 'Enter a valid email address';
  const doctor = db.doctors.find((d) => d.id === out.doctorId);
  if (!doctor) fields.doctorId = 'Select a doctor';
  if (doctor && out.departmentId && doctor.departmentId !== out.departmentId) fields.departmentId = 'Doctor does not belong to this department';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date)) fields.date = 'Select a valid date';
  else if (out.date < new Date().toISOString().slice(0, 10)) fields.date = 'Appointment date cannot be in the past';
  if (doctor && out.timeSlot && !doctor.slots.includes(out.timeSlot)) fields.timeSlot = 'Select an available time slot';
  if (!out.reason) fields.reason = 'Reason for appointment is required';
  return { out, doctor, fields: Object.keys(fields).length ? fields : null };
}

function scopedAppointments(db, user) {
  if (!user) return [];
  if (user.role === 'admin') return db.appointments;
  if (user.role === 'doctor') return db.appointments.filter((a) => a.doctorId === user.doctorId);
  return db.appointments.filter((a) => a.userId === user.id || (user.patientId && a.patientId === user.patientId));
}

function scopedPatients(db, user) {
  if (!user) return [];
  if (user.role === 'admin') return db.patients;
  if (user.role === 'doctor') {
    const ids = new Set(db.appointments.filter((a) => a.doctorId === user.doctorId).map((a) => a.patientId).filter(Boolean));
    return db.patients.filter((p) => ids.has(p.id) || p.userId === user.id);
  }
  return db.patients.filter((p) => p.id === user.patientId || p.userId === user.id);
}

function withAvailability(db, d) {
  const a = availabilityOn(d, new Date().toISOString().slice(0, 10));
  return { ...publicDoctor(d), todayAvailable: a.available, todayReason: a.reason, todayHours: a.hours || null };
}

function exportSheets(db) {
  const deptName = (id) => db.departments.find((x) => x.id === id)?.name || id || '';
  const docName = (id) => db.doctors.find((x) => x.id === id)?.name || id || '';
  return {
    patients: {
      name: 'Patient Registrations',
      rows: rowsFromObjects([...db.patients].sort(byNewest), [
        { key: 'id', label: 'Patient ID' }, { key: 'name', label: 'Full Name' }, { key: 'age', label: 'Age' },
        { key: 'gender', label: 'Gender' }, { key: 'email', label: 'Email' }, { key: 'phone', label: 'Contact' },
        { key: 'disease', label: 'Disease / Health Problem' }, { key: 'bloodGroup', label: 'Blood Group' },
        { key: 'address', label: 'Address' }, { key: 'message', label: 'Additional Message' },
        { key: (p) => new Date(p.createdAt).toISOString(), label: 'Registered At' },
        { key: (p) => p.sheetSyncStatus || 'Pending', label: 'Google Sheets Sync' },
        { key: (p) => (p.sheetSyncedAt ? new Date(p.sheetSyncedAt).toISOString() : ''), label: 'Synced At' },
      ]),
    },
    appointments: {
      name: 'Doctor Appointments',
      rows: rowsFromObjects([...db.appointments].sort(byNewest), [
        { key: 'id', label: 'Appointment ID' }, { key: 'patientId', label: 'Patient ID' }, { key: 'patientName', label: 'Patient Name' },
        { key: 'phone', label: 'Contact' }, { key: 'email', label: 'Email' },
        { key: (a) => deptName(a.departmentId), label: 'Department' }, { key: (a) => docName(a.doctorId), label: 'Doctor' },
        { key: 'date', label: 'Date' }, { key: 'timeSlot', label: 'Time Slot' }, { key: 'reason', label: 'Reason' },
        { key: 'status', label: 'Status' }, { key: (a) => new Date(a.createdAt).toISOString(), label: 'Booked At' },
      ]),
    },
    feedback: {
      name: 'Patient Feedback',
      rows: rowsFromObjects([...db.feedback].sort(byNewest), [
        { key: 'id', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' },
        { key: 'rating', label: 'Rating (1-5)' }, { key: 'message', label: 'Feedback' },
        { key: (f) => new Date(f.createdAt).toISOString(), label: 'Submitted At' },
      ]),
    },
    contact: {
      name: 'Contact Requests',
      rows: rowsFromObjects([...db.contactRequests].sort(byNewest), [
        { key: 'id', label: 'ID' }, { key: 'name', label: 'Name' }, { key: 'email', label: 'Email' },
        { key: 'phone', label: 'Contact' }, { key: 'topic', label: 'Topic' }, { key: 'message', label: 'Message' },
        { key: (c) => new Date(c.createdAt).toISOString(), label: 'Submitted At' },
      ]),
    },
  };
}

export async function dispatch(method, rawPath, { query = {}, body = null, headers = {} } = {}) {
  const db = loadDb();
  const path = rawPath.split('?')[0].replace(/\/+$/, '') || '/';
  const user = authUser(db, headers);
  const userKey = userKeyFor(user, headers);
  const t0 = Date.now();
  let result;

  try {
    // ------------------------------------------------------------- health
    if (method === 'GET' && path === '/api/health') {
      result = ok({ ok: true, service: 'aarogyacare-hospital-api', time: new Date().toISOString() });
    }
    // ------------------------------------------------------------- auth
    else if (method === 'POST' && path === '/api/auth/login') {
      const email = String(body?.email || '').trim().toLowerCase();
      const password = String(body?.password || '');
      const found = db.users.find((u) => u.email.toLowerCase() === email);
      if (!found || !verifyPassword(password, found.passwordHash)) {
        result = err(401, 'Invalid email or password');
      } else {
        const token = signToken({ sub: found.id, name: found.name, email: found.email, role: found.role, doctorId: found.doctorId || null, patientId: found.patientId || null });
        audit(db, found, 'auth.login', `Signed in as ${found.role}`);
        result = ok({ token, user: publicUser(found) });
      }
    } else if (method === 'GET' && path === '/api/auth/me') {
      result = user ? ok({ user: publicUser(user) }) : err(401, 'Not signed in');
    } else if (method === 'POST' && path === '/api/auth/logout') {
      audit(db, user, 'auth.logout', 'Signed out');
      result = ok({ ok: true });
    }
    // ------------------------------------------------------------- public snapshot / directory
    else if (method === 'GET' && path === '/api/public/snapshot') {
      result = ok({
        hospital: db.hospital,
        departments: db.departments,
        doctors: db.doctors.map((d) => withAvailability(db, d)),
        medicines: db.medicines,
        labTests: db.labTests,
        charges: db.charges,
        rooms: db.rooms,
      });
    } else if (method === 'GET' && path === '/api/departments') {
      result = ok({ items: db.departments });
    } else if (method === 'GET' && path === '/api/doctors') {
      const q = String(query.q || '').toLowerCase();
      let items = db.doctors.map((d) => withAvailability(db, d));
      if (query.departmentId) items = items.filter((d) => d.departmentId === query.departmentId);
      if (q) items = items.filter((d) => `${d.name} ${d.specialization}`.toLowerCase().includes(q));
      if (query.available === '1') items = items.filter((d) => d.todayAvailable);
      result = ok(paginate(items, query));
    } else if (method === 'GET' && /^\/api\/doctors\/[^/]+$/.test(path)) {
      const d = db.doctors.find((x) => x.id === path.split('/').pop());
      result = d ? ok({ doctor: withAvailability(db, d) }) : err(404, 'Doctor not found');
    } else if (method === 'GET' && path === '/api/medicines') {
      const q = String(query.q || '').toLowerCase();
      let items = db.medicines;
      if (q) items = items.filter((m) => `${m.name} ${m.generic} ${m.category}`.toLowerCase().includes(q));
      result = ok(paginate(items, query));
    } else if (method === 'GET' && path === '/api/labs') {
      result = ok({ items: db.labTests });
    } else if (method === 'GET' && path === '/api/rooms') {
      result = ok({ items: db.rooms.map((r) => ({ ...r, freeBeds: r.totalBeds - r.occupiedBeds })) });
    } else if (method === 'GET' && path === '/api/hospital') {
      result = ok({ hospital: db.hospital, charges: db.charges });
    }
    // ------------------------------------------------------------- patient registration
    else if (method === 'POST' && path === '/api/patients/register') {
      const { out, fields } = validateRegistration(body || {});
      if (fields) result = err(422, 'Please fix the highlighted fields', fields);
      else {
        const dup = db.patients.find((p) => p.phone === out.phone && p.name.toLowerCase() === out.name.toLowerCase());
        if (dup) result = err(409, `A patient with this name and contact number is already registered (${dup.id})`, { phone: 'Already registered' });
        else {
          const patient = { id: nextPatientId(db), ...out, age: out.age, userId: user && user.role === 'patient' && user.email === out.email ? user.id : null, source: 'form', createdAt: Date.now(), sheetSyncStatus: 'Pending', sheetSyncedAt: null, sheetSyncError: null, sheetRow: null };
          db.patients.push(patient);
          // Google Sheets sync: the DB record above is already safe. A Sheets
          // failure only marks this record Pending/Failed for admin retry —
          // the registration itself never fails because of Sheets.
          const sync = await appendPatientToSheet(patient);
          patient.sheetSyncStatus = sync.ok ? 'Synced' : sync.notConfigured ? 'Pending' : 'Failed';
          patient.sheetSyncError = sync.ok ? null : (sync.error || 'Sync failed');
          patient.sheetSyncedAt = sync.ok ? Date.now() : null;
          patient.sheetRow = sync.row ?? null;
          result = ok({ patient }, 201);
        }
      }
    } else if (method === 'GET' && path === '/api/patients') {
      if (!user) result = err(401, 'Sign in to view patient records');
      else {
        const q = String(query.q || '').toLowerCase();
        let items = scopedPatients(db, user);
        if (q) items = items.filter((p) => `${p.name} ${p.id} ${p.phone} ${p.email}`.toLowerCase().includes(q));
        result = ok(paginate([...items].sort(byNewest), query));
      }
    } else if (method === 'GET' && /^\/api\/patients\/[^/]+\/prescriptions$/.test(path)) {
      const pid = path.split('/')[3];
      const allowed = user && (user.role === 'admin' || user.patientId === pid || (user.role === 'doctor' && db.appointments.some((a) => a.doctorId === user.doctorId && a.patientId === pid)));
      result = allowed ? ok({ items: db.prescriptions.filter((p) => p.patientId === pid).sort(byNewest) }) : err(403, 'You do not have access to this patient record');
    } else if (method === 'GET' && /^\/api\/patients\/[^/]+$/.test(path)) {
      const pid = path.split('/').pop();
      const found = scopedPatients(db, user).find((p) => p.id === pid);
      result = user ? (found ? ok({ patient: found }) : err(404, 'Patient not found or not accessible')) : err(401, 'Sign in required');
    }
    // ------------------------------------------------------------- appointments
    else if (method === 'POST' && path === '/api/appointments') {
      if (!user) result = err(401, 'Please sign in to book an appointment');
      else {
      const { out, doctor, fields } = validateAppointment(db, body || {});
      if (fields) result = err(422, 'Please fix the highlighted fields', fields);
      else {
        const avail = availabilityOn(doctor, out.date);
        if (!avail.available) result = err(409, `Dr. is not available on ${out.date}${avail.reason}`, { date: 'Doctor not available on this date' });
        else {
          const clash = db.appointments.some((a) => a.doctorId === out.doctorId && a.date === out.date && a.timeSlot === out.timeSlot && a.status !== 'Cancelled');
          if (clash) result = err(409, 'This time slot was just booked by another patient. Please pick another slot.', { timeSlot: 'Slot already booked' });
          else {
            const linked = db.patients.find((p) => p.phone === out.phone && p.name.toLowerCase() === out.patientName.toLowerCase());
            const apt = {
              id: nextAppointmentId(db), patientId: linked?.id || null,
              userId: user?.id || null, ...out, departmentId: doctor.departmentId,
              status: 'Pending', createdAt: Date.now(),
            };
            db.appointments.push(apt);
            result = ok({ appointment: apt }, 201);
          }
        }
      }
      }
    } else if (method === 'GET' && path === '/api/appointments/slots') {
      const doctor = db.doctors.find((d) => d.id === query.doctorId);
      const date = String(query.date || new Date().toISOString().slice(0, 10));
      if (!doctor) result = err(404, 'Doctor not found');
      else {
        const avail = availabilityOn(doctor, date);
        const booked = new Set(db.appointments.filter((a) => a.doctorId === doctor.id && a.date === date && a.status !== 'Cancelled').map((a) => a.timeSlot));
        result = ok({ doctorId: doctor.id, date, available: avail.available, reason: avail.reason || null, slots: doctor.slots.map((s) => ({ time: s, booked: booked.has(s) })) });
      }
    } else if (method === 'GET' && path === '/api/appointments/track') {
      const id = String(query.id || '').toUpperCase();
      const phone = cleanPhone(String(query.phone || ''));
      const apt = db.appointments.find((a) => a.id === id);
      if (!apt || cleanPhone(apt.phone) !== phone) result = err(404, 'No appointment found with that ID and contact number');
      else {
        const doc = db.doctors.find((d) => d.id === apt.doctorId);
        result = ok({ appointment: { id: apt.id, status: apt.status, date: apt.date, timeSlot: apt.timeSlot, doctorName: doc?.name || '', department: db.departments.find((x) => x.id === apt.departmentId)?.name || '' } });
      }
    } else if (method === 'GET' && path === '/api/appointments') {
      if (!user) result = err(401, 'Sign in to view appointments, or use Track Appointment with your ID');
      else {
        let items = scopedAppointments(db, user);
        if (query.status) items = items.filter((a) => a.status === query.status);
        if (query.date) items = items.filter((a) => a.date === query.date);
        const q = String(query.q || '').toLowerCase();
        if (q) items = items.filter((a) => `${a.id} ${a.patientName} ${a.phone}`.toLowerCase().includes(q));
        result = ok(paginate([...items].sort(byNewest), query));
      }
    } else if (method === 'PATCH' && /^\/api\/appointments\/[^/]+\/status$/.test(path)) {
      const id = path.split('/')[3];
      const apt = db.appointments.find((a) => a.id === id);
      const status = String(body?.status || '');
      if (!apt) result = err(404, 'Appointment not found');
      else if (!user || (user.role !== 'admin' && !(user.role === 'doctor' && user.doctorId === apt.doctorId))) result = err(403, 'Only the assigned doctor or an admin can update this appointment');
      else if (!STATUSES.includes(status)) result = err(422, `Status must be one of ${STATUSES.join(', ')}`);
      else { apt.status = status; audit(db, user, 'appointment.status', `${apt.id} -> ${status}`); result = ok({ appointment: apt }); }
    }
    // ------------------------------------------------------------- prescriptions & billing (own)
    else if (method === 'GET' && path === '/api/prescriptions/mine') {
      if (!user) result = err(401, 'Sign in required');
      else {
        let items = user.role === 'admin' ? db.prescriptions : user.role === 'doctor' ? db.prescriptions.filter((p) => p.doctorId === user.doctorId) : db.prescriptions.filter((p) => p.patientId === user.patientId || p.userId === user.id);
        result = ok(paginate([...items].sort(byNewest), query));
      }
    } else if (method === 'GET' && path === '/api/billing/mine') {
      if (!user) result = err(401, 'Sign in required');
      else if (user.role === 'doctor') result = err(403, 'Billing records are not available to doctor accounts');
      else {
        const items = user.role === 'admin' ? db.billing : db.billing.filter((b) => b.patientId === user.patientId);
        result = ok(paginate([...items].sort(byNewest), query));
      }
    }
    // ------------------------------------------------------------- doctor self-service
    else if (method === 'PATCH' && path === '/api/doctor/me/availability') {
      if (!user || user.role !== 'doctor') result = err(403, 'Doctor sign-in required');
      else {
        const doc = db.doctors.find((d) => d.id === user.doctorId);
        if (!doc) result = err(404, 'Doctor profile not found');
        else {
          if (typeof body?.available === 'boolean') doc.available = body.available;
          if (body?.schedule && typeof body.schedule === 'object') doc.schedule = { ...doc.schedule, ...body.schedule };
          if (body?.leaveFrom !== undefined) doc.leaveFrom = body.leaveFrom || null;
          if (body?.leaveTo !== undefined) doc.leaveTo = body.leaveTo || null;
          audit(db, user, 'doctor.availability', `Updated availability for ${doc.name}`);
          result = ok({ doctor: publicDoctor(doc) });
        }
      }
    }
    // ------------------------------------------------------------- feedback & contact
    else if (method === 'POST' && path === '/api/feedback') {
      const message = String(body?.message || '').trim();
      if (!message) result = err(422, 'Feedback message is required', { message: 'Please write your feedback' });
      else {
        const fb = { id: newId('fb'), name: String(body?.name || user?.name || '').trim(), email: String(body?.email || user?.email || '').trim(), rating: body?.rating ? Math.min(5, Math.max(1, Number(body.rating))) : null, message: message.slice(0, 2000), category: 'feedback', createdAt: Date.now() };
        db.feedback.push(fb);
        result = ok({ feedback: fb }, 201);
      }
    } else if (method === 'POST' && path === '/api/contact') {
      const fields = {};
      const name = String(body?.name || '').trim();
      const email = String(body?.email || '').trim();
      const message = String(body?.message || '').trim();
      if (!name) fields.name = 'Name is required';
      if (!EMAIL_RE.test(email)) fields.email = 'Enter a valid email address';
      if (!message) fields.message = 'Message is required';
      if (Object.keys(fields).length) result = err(422, 'Please fix the highlighted fields', fields);
      else {
        const ct = { id: newId('ct'), name, email, phone: cleanPhone(body?.phone || ''), topic: String(body?.topic || 'General').trim(), message: message.slice(0, 2000), createdAt: Date.now() };
        db.contactRequests.push(ct);
        result = ok({ contact: ct }, 201);
      }
    } else if (method === 'POST' && path === '/api/feedback/response') {
      const ev = db.analyticsEvents.find((e) => e.id === body?.eventId);
      const sentiment = body?.sentiment;
      if (!ev) result = err(404, 'Response not found');
      else if (!['positive', 'negative'].includes(sentiment)) result = err(422, 'Sentiment must be positive or negative');
      else { ev.feedback = sentiment; result = ok({ eventId: ev.id, feedback: sentiment }); }
    }
    // ------------------------------------------------------------- chat + conversations
    else if (method === 'POST' && path === '/api/chat') {
      const message = String(body?.message || '').trim();
      const mcqAction = body?.mcqAction && typeof body.mcqAction === 'object' ? body.mcqAction : null;
      if (!message && !mcqAction) {
        result = err(422, 'Message is required', { message: 'Type a message' });
      } else {
        let convId = String(body?.conversationId || '');
        let conv = db.conversations.find((c) => c.id === convId && c.userKey === userKey);
        if (!conv) {
          conv = { id: convId || newId('conv'), userKey, userId: user?.id || null, title: 'New conversation', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
          db.conversations.push(conv);
        }
        // Materialize the user turn (MCQ clicks become readable selected labels).
        let userText = message;
        if (mcqAction?.optionId) {
          const sess = db.mcqSessions[mcqAction.flowId];
          const topic = sess ? MCQ_TOPICS[sess.topic] : null;
          const label = topic?.steps?.flatMap((s) => s.options).find((o) => o.id === mcqAction.optionId)?.label
            || (sess?.topic === 'generic' ? mcqAction.optionId : mcqAction.optionId);
          userText = `Selected: ${label || mcqAction.optionId}`;
        }
        if (userText) conv.messages.push({ id: newId('msg'), role: 'user', text: userText, at: Date.now() });
        if (conv.title === 'New conversation' && message) conv.title = message.replace(/\s+/g, ' ').slice(0, 42);
        conv.updatedAt = Date.now();

        const chatRes = await answerChat(db, { user, userKey, conversationId: conv.id, message, mcqAction });
        if (chatRes.fallthrough) {
          result = ok({ fallthrough: true, conversationId: conv.id, source: chatRes.source || 'none', error: chatRes.error || null });
        } else {
          const latencyMs = Date.now() - t0;
          conv.messages.push({
            id: newId('msg'), role: 'assistant', text: chatRes.text, at: Date.now(),
            ...(chatRes.mcq ? { mcq: chatRes.mcq } : {}),
            ...(chatRes.emergency ? { emergency: true } : {}),
          });
          const ev = {
            id: newId('ev'), conversationId: conv.id, userKey, userId: user?.id || null, userRole: user?.role || 'guest',
            question: message || userText, answer: chatRes.text,
            source: chatRes.source || 'db', status: chatRes.status || 'answered',
            model: chatRes.model || null,
            usage: chatRes.usage || null,
            latencyMs, error: chatRes.error || null,
            mcqAnswers: chatRes.mcqDone ? chatRes.mcqDone.answers : (mcqAction ? { flowId: mcqAction.flowId, optionId: mcqAction.optionId } : null),
            feedback: null, adminVerdict: null, correctedAnswer: null,
            at: Date.now(),
          };
          db.analyticsEvents.push(ev);
          result = ok({
            conversationId: conv.id,
            reply: { text: chatRes.text, ...(chatRes.mcq ? { mcq: chatRes.mcq } : {}), ...(chatRes.emergency ? { emergency: true } : {}), ...(chatRes.departmentId ? { departmentId: chatRes.departmentId } : {}), ...(chatRes.doctorId ? { doctorId: chatRes.doctorId } : {}), ...(chatRes.actions ? { actions: chatRes.actions } : {}) },
            source: chatRes.source, status: chatRes.status, eventId: ev.id,
          });
        }
      }
    } else if (method === 'GET' && path === '/api/conversations') {
      const mine = db.conversations.filter((c) => c.userKey === userKey).sort((a, b) => b.updatedAt - a.updatedAt);
      result = ok({ items: mine.map((c) => ({ id: c.id, title: c.title, createdAt: c.createdAt, updatedAt: c.updatedAt, messageCount: c.messages.length })) });
    } else if (method === 'GET' && /^\/api\/conversations\/[^/]+$/.test(path)) {
      const id = path.split('/').pop();
      const conv = db.conversations.find((c) => c.id === id && (c.userKey === userKey || user?.role === 'admin'));
      result = conv ? ok({ conversation: conv }) : err(404, 'Conversation not found');
    } else if (method === 'DELETE' && /^\/api\/conversations\/[^/]+$/.test(path)) {
      const id = path.split('/').pop();
      const idx = db.conversations.findIndex((c) => c.id === id && c.userKey === userKey);
      if (idx < 0) result = err(404, 'Conversation not found');
      else { db.conversations.splice(idx, 1); result = ok({ deleted: id }); }
    } else if (method === 'DELETE' && path === '/api/conversations') {
      const before = db.conversations.length;
      db.conversations = db.conversations.filter((c) => c.userKey !== userKey);
      result = ok({ deleted: before - db.conversations.length });
    } else if (method === 'POST' && path === '/api/conversations/import') {
      const incoming = Array.isArray(body?.conversations) ? body.conversations : [];
      let added = 0;
      for (const c of incoming.slice(0, 50)) {
        if (!c?.id || db.conversations.some((x) => x.id === c.id)) continue;
        db.conversations.push({
          id: String(c.id).slice(0, 80), userKey, userId: user?.id || null,
          title: String(c.title || 'Imported conversation').slice(0, 120),
          messages: (Array.isArray(c.messages) ? c.messages : []).slice(-200).map((m) => ({ id: String(m.id || newId('msg')), role: m.role === 'assistant' ? 'assistant' : 'user', text: String(m.text || '').slice(0, 8000), at: Number(m.at) || Date.now() })),
          createdAt: Number(c.createdAt) || Date.now(), updatedAt: Number(c.updatedAt) || Date.now(),
        });
        added += 1;
      }
      result = ok({ imported: added });
    }
    // ------------------------------------------------------------- admin
    else if (path.startsWith('/api/admin/')) {
      if (!user) result = err(401, 'Admin sign-in required');
      else if (user.role !== 'admin') result = err(403, 'This section is available to admin accounts only');
      else if (method === 'GET' && path === '/api/admin/overview') {
        const today = new Date().toISOString().slice(0, 10);
        result = ok({
          counts: {
            patients: db.patients.length,
            doctors: db.doctors.length,
            departments: db.departments.length,
            medicines: db.medicines.length,
            lowStockMedicines: db.medicines.filter((m) => m.stock <= 25).length,
            appointmentsToday: db.appointments.filter((a) => a.date === today).length,
            pendingAppointments: db.appointments.filter((a) => a.status === 'Pending').length,
            freeBeds: db.rooms.reduce((s, r) => s + (r.totalBeds - r.occupiedBeds), 0),
            totalBeds: db.rooms.reduce((s, r) => s + r.totalBeds, 0),
            feedback: db.feedback.length,
            conversations: db.conversations.length,
          },
          recentAppointments: [...db.appointments].sort(byNewest).slice(0, 8).map((a) => ({ ...a, doctorName: db.doctors.find((d) => d.id === a.doctorId)?.name || '' })),
        });
      } else if (method === 'GET' && path === '/api/admin/doctors') {
        result = ok(paginate(db.doctors.map((d) => ({ ...d })), query));
      } else if (method === 'POST' && path === '/api/admin/doctors') {
        const fields = {};
        const name = String(body?.name || '').trim();
        if (!name) fields.name = 'Name is required';
        if (!body?.departmentId) fields.departmentId = 'Department is required';
        if (Object.keys(fields).length) result = err(422, 'Please fix the highlighted fields', fields);
        else {
          const doc = {
            id: newId('doc'), name, specialization: String(body?.specialization || '').trim(),
            departmentId: String(body.departmentId), qualification: String(body?.qualification || '').trim(),
            experienceYears: Number(body?.experienceYears) || 0, fee: Number(body?.fee) || 0,
            roomNo: String(body?.roomNo || '').trim(), joiningDate: String(body?.joiningDate || new Date().toISOString().slice(0, 10)),
            leaveFrom: body?.leaveFrom || null, leaveTo: body?.leaveTo || null,
            schedule: body?.schedule && typeof body.schedule === 'object' ? body.schedule : { Mon: '9:00 AM – 1:00 PM', Tue: '9:00 AM – 1:00 PM', Wed: '9:00 AM – 1:00 PM', Thu: '9:00 AM – 1:00 PM', Fri: '9:00 AM – 1:00 PM', Sat: '9:00 AM – 1:00 PM', Sun: 'Off' },
            slots: Array.isArray(body?.slots) && body.slots.length ? body.slots : ['9:00 AM', '9:30 AM', '10:00 AM', '10:30 AM'],
            available: body?.available !== false, email: String(body?.email || '').trim(), phone: String(body?.phone || '').trim(),
            rating: Number(body?.rating) || 4.5, bio: String(body?.bio || '').trim(), salaryMonthly: Number(body?.salaryMonthly) || 0,
          };
          db.doctors.push(doc);
          audit(db, user, 'doctor.create', `Added ${doc.name}`);
          result = ok({ doctor: doc }, 201);
        }
      } else if (method === 'PATCH' && /^\/api\/admin\/doctors\/[^/]+$/.test(path)) {
        const doc = db.doctors.find((d) => d.id === path.split('/').pop());
        if (!doc) result = err(404, 'Doctor not found');
        else {
          for (const k of ['name', 'specialization', 'departmentId', 'qualification', 'roomNo', 'joiningDate', 'leaveFrom', 'leaveTo', 'email', 'phone', 'bio']) {
            if (body?.[k] !== undefined) doc[k] = body[k] === '' && k.startsWith('leave') ? null : body[k];
          }
          for (const k of ['experienceYears', 'fee', 'rating', 'salaryMonthly']) if (body?.[k] !== undefined) doc[k] = Number(body[k]) || 0;
          if (body?.available !== undefined) doc.available = body.available !== false;
          if (body?.schedule && typeof body.schedule === 'object') doc.schedule = { ...doc.schedule, ...body.schedule };
          if (Array.isArray(body?.slots) && body.slots.length) doc.slots = body.slots;
          audit(db, user, 'doctor.update', `Updated ${doc.name}`);
          result = ok({ doctor: doc });
        }
      } else if (method === 'DELETE' && /^\/api\/admin\/doctors\/[^/]+$/.test(path)) {
        const id = path.split('/').pop();
        const idx = db.doctors.findIndex((d) => d.id === id);
        if (idx < 0) result = err(404, 'Doctor not found');
        else { const [gone] = db.doctors.splice(idx, 1); audit(db, user, 'doctor.delete', `Removed ${gone.name}`); result = ok({ deleted: id }); }
      } else if (method === 'POST' && path === '/api/admin/departments') {
        const name = String(body?.name || '').trim();
        if (!name) result = err(422, 'Department name is required', { name: 'Name is required' });
        else {
          const dep = { id: newId('dept'), name, location: String(body?.location || '').trim(), floor: String(body?.floor || '').trim(), phone: String(body?.phone || '').trim(), description: String(body?.description || '').trim(), headDoctorId: body?.headDoctorId || null };
          db.departments.push(dep);
          audit(db, user, 'department.create', `Added ${name}`);
          result = ok({ department: dep }, 201);
        }
      } else if (method === 'PATCH' && /^\/api\/admin\/departments\/[^/]+$/.test(path)) {
        const dep = db.departments.find((d) => d.id === path.split('/').pop());
        if (!dep) result = err(404, 'Department not found');
        else { for (const k of ['name', 'location', 'floor', 'phone', 'description', 'headDoctorId']) if (body?.[k] !== undefined) dep[k] = body[k]; audit(db, user, 'department.update', `Updated ${dep.name}`); result = ok({ department: dep }); }
      } else if (method === 'DELETE' && /^\/api\/admin\/departments\/[^/]+$/.test(path)) {
        const id = path.split('/').pop();
        const idx = db.departments.findIndex((d) => d.id === id);
        if (idx < 0) result = err(404, 'Department not found');
        else { const [gone] = db.departments.splice(idx, 1); audit(db, user, 'department.delete', `Removed ${gone.name}`); result = ok({ deleted: id }); }
      } else if (method === 'POST' && path === '/api/admin/medicines') {
        const name = String(body?.name || '').trim();
        if (!name) result = err(422, 'Medicine name is required', { name: 'Name is required' });
        else {
          const med = { id: newId('med'), name, generic: String(body?.generic || name).trim(), strength: String(body?.strength || '').trim(), category: String(body?.category || 'General').trim(), price: Number(body?.price) || 0, stock: Number(body?.stock) || 0, rxRequired: !!body?.rxRequired, location: String(body?.location || 'Pharmacy Counter A').trim(), expiry: String(body?.expiry || '').trim() };
          db.medicines.push(med);
          audit(db, user, 'medicine.create', `Added ${name}`);
          result = ok({ medicine: med }, 201);
        }
      } else if (method === 'PATCH' && /^\/api\/admin\/medicines\/[^/]+$/.test(path)) {
        const med = db.medicines.find((m) => m.id === path.split('/').pop());
        if (!med) result = err(404, 'Medicine not found');
        else {
          for (const k of ['name', 'generic', 'strength', 'category', 'location', 'expiry']) if (body?.[k] !== undefined) med[k] = body[k];
          if (body?.price !== undefined) med.price = Number(body.price) || 0;
          if (body?.stock !== undefined) med.stock = Number(body.stock) || 0;
          if (body?.rxRequired !== undefined) med.rxRequired = !!body.rxRequired;
          audit(db, user, 'medicine.update', `Updated ${med.name}`);
          result = ok({ medicine: med });
        }
      } else if (method === 'DELETE' && /^\/api\/admin\/medicines\/[^/]+$/.test(path)) {
        const id = path.split('/').pop();
        const idx = db.medicines.findIndex((m) => m.id === id);
        if (idx < 0) result = err(404, 'Medicine not found');
        else { const [gone] = db.medicines.splice(idx, 1); audit(db, user, 'medicine.delete', `Removed ${gone.name}`); result = ok({ deleted: id }); }
      } else if (method === 'GET' && path === '/api/admin/users') {
        result = ok({ items: db.users.map((u) => publicUser(u)) });
      } else if (method === 'PATCH' && /^\/api\/admin\/users\/[^/]+$/.test(path)) {
        const target = db.users.find((u) => u.id === path.split('/').pop());
        const role = String(body?.role || '');
        if (!target) result = err(404, 'User not found');
        else if (!['admin', 'doctor', 'patient'].includes(role)) result = err(422, 'Role must be admin, doctor or patient');
        else if (target.id === user.id && role !== 'admin') result = err(422, 'You cannot demote your own admin account');
        else { target.role = role; audit(db, user, 'user.role', `${target.email} -> ${role}`); result = ok({ user: publicUser(target) }); }
      } else if (method === 'GET' && path === '/api/admin/audit-logs') {
        result = ok(paginate(db.auditLogs, query));
      } else if (method === 'GET' && path === '/api/admin/sheets-sync') {
        const cfg = sheetsConfig();
        const syncedList = db.patients.filter((p) => p.sheetSyncStatus === 'Synced');
        const lastSyncedAt = syncedList.reduce((m, p) => Math.max(m, p.sheetSyncedAt || 0), 0) || null;
        const records = [...db.patients].sort(byNewest).map((p) => ({
          id: p.id, name: p.name, email: p.email, phone: p.phone, createdAt: p.createdAt,
          sheetSyncStatus: p.sheetSyncStatus || 'Pending', sheetSyncedAt: p.sheetSyncedAt || null,
          sheetSyncError: p.sheetSyncError || null, sheetRow: p.sheetRow || null,
        }));
        result = ok({
          configured: cfg.configured, mode: cfg.mode, spreadsheetId: cfg.spreadsheetId,
          totals: {
            patients: db.patients.length, synced: syncedList.length,
            pending: db.patients.filter((p) => (p.sheetSyncStatus || 'Pending') === 'Pending').length,
            failed: db.patients.filter((p) => p.sheetSyncStatus === 'Failed').length,
          },
          lastSyncedAt,
          records: paginate(records, query),
        });
      } else if (method === 'POST' && path === '/api/admin/sheets-sync/retry') {
        const cfg = sheetsConfig();
        if (!cfg.configured) {
          result = ok({ configured: false, retried: 0, results: [], error: 'Google Sheets is not configured yet — set GOOGLE_APPS_SCRIPT_URL (or the service-account env vars) in Vercel and redeploy.' });
        } else {
          const onlyId = String(body?.patientId || '');
          const targets = db.patients.filter((p) => p.sheetSyncStatus !== 'Synced' && (!onlyId || p.id === onlyId)).slice(0, 25);
          const results = [];
          for (const p of targets) {
            // Idempotent: the sheet dedupes by Registration ID, so retries
            // can never create duplicate rows.
            const sync = await appendPatientToSheet(p);
            p.sheetSyncStatus = sync.ok ? 'Synced' : 'Failed';
            p.sheetSyncError = sync.ok ? null : (sync.error || 'Sync failed');
            if (sync.ok) p.sheetSyncedAt = Date.now();
            p.sheetRow = sync.row ?? p.sheetRow;
            results.push({ id: p.id, status: p.sheetSyncStatus, duplicate: !!sync.duplicate, error: p.sheetSyncError });
          }
          audit(db, user, 'sheets.retry', `Retried ${results.length} record(s): ${results.filter((r) => r.status === 'Synced').length} synced`);
          result = ok({ configured: true, retried: results.length, results });
        }
      } else if (method === 'GET' && path === '/api/admin/billing') {
        result = ok(paginate([...db.billing].sort(byNewest), query));
      } else if (method === 'GET' && path === '/api/admin/analytics') {
        const events = db.analyticsEvents;
        const answered = events.filter((e) => e.status === 'answered').length;
        const unanswered = events.filter((e) => e.status === 'unanswered').length;
        const failed = events.filter((e) => e.status === 'failed' || e.error).length;
        const lat = events.filter((e) => typeof e.latencyMs === 'number');
        const tokens = events.reduce((s, e) => ({
          prompt: s.prompt + (e.usage?.promptTokens || 0),
          completion: s.completion + (e.usage?.completionTokens || 0),
          total: s.total + (e.usage?.totalTokens || 0),
          cost: s.cost + (typeof e.usage?.cost === 'number' ? e.usage.cost : 0),
          costKnown: s.costKnown || typeof e.usage?.cost === 'number',
        }), { prompt: 0, completion: 0, total: 0, cost: 0, costKnown: false });
        const qCounts = new Map();
        for (const e of events) {
          const key = String(e.question || '').trim().toLowerCase().slice(0, 90);
          if (key) qCounts.set(key, (qCounts.get(key) || 0) + 1);
        }
        const topQuestions = [...qCounts.entries()].map(([question, count]) => ({ question, count })).sort((a, b) => b.count - a.count).slice(0, 10);
        const series = [];
        for (let i = 13; i >= 0; i--) {
          const d = new Date(Date.now() - i * 86400000);
          const key = d.toISOString().slice(0, 10);
          const dayEv = events.filter((e) => new Date(e.at).toISOString().slice(0, 10) === key);
          series.push({ date: key, prompts: dayEv.length, answered: dayEv.filter((e) => e.status === 'answered').length, failed: dayEv.filter((e) => e.status === 'failed').length });
        }
        let review = [...events].sort((a, b) => b.at - a.at);
        if (query.feedback) review = review.filter((e) => e.feedback === query.feedback);
        if (query.verdict) review = review.filter((e) => e.adminVerdict === query.verdict);
        if (query.unanswered === '1') review = review.filter((e) => e.status === 'unanswered' || e.status === 'failed');
        const q = String(query.q || '').toLowerCase();
        if (q) review = review.filter((e) => `${e.question} ${e.answer}`.toLowerCase().includes(q));
        result = ok({
          metrics: {
            totalConversations: db.conversations.length,
            totalPrompts: events.length,
            answered, unanswered, failed,
            blocked: events.filter((e) => e.status === 'blocked').length,
            positiveFeedback: events.filter((e) => e.feedback === 'positive').length,
            negativeFeedback: events.filter((e) => e.feedback === 'negative').length,
            avgLatencyMs: lat.length ? Math.round(lat.reduce((s, e) => s + e.latencyMs, 0) / lat.length) : null,
            tokens,
            estimatedCostUsd: tokens.costKnown ? tokens.cost : null,
          },
          series, topQuestions,
          review: paginate(review, query),
        });
      } else if (method === 'PATCH' && /^\/api\/admin\/analytics\/[^/]+\/review$/.test(path)) {
        const ev = db.analyticsEvents.find((e) => e.id === path.split('/')[4]);
        const verdict = String(body?.verdict || '');
        if (!ev) result = err(404, 'Response record not found');
        else if (!['verified', 'incorrect'].includes(verdict)) result = err(422, 'Verdict must be verified or incorrect');
        else {
          ev.adminVerdict = verdict;
          const corrected = String(body?.correctedAnswer || '').trim();
          if (corrected) {
            ev.correctedAnswer = corrected;
            const existing = db.knowledgeBase.find((k) => k.question.toLowerCase() === String(ev.question).trim().toLowerCase());
            if (existing) { existing.answer = corrected; existing.source = 'admin-correction'; existing.createdAt = Date.now(); }
            else db.knowledgeBase.push({ id: newId('kb'), question: String(ev.question).trim(), answer: corrected, createdAt: Date.now(), source: 'admin-correction' });
          }
          audit(db, user, 'chatbot.review', `Event ${ev.id} marked ${verdict}${corrected ? ' + corrected answer added to knowledge base' : ''}`);
          result = ok({ event: ev });
        }
      } else if (method === 'GET' && /^\/api\/admin\/export\/[^/]+$/.test(path)) {
        const sheetKey = path.split('/').pop().replace(/\.xlsx$/, '');
        const sheets = exportSheets(db);
        let outSheets;
        let filename;
        if (sheetKey === 'all') { outSheets = Object.values(sheets); filename = 'aarogyacare-records.xlsx'; }
        else if (sheets[sheetKey]) { outSheets = [sheets[sheetKey]]; filename = `aarogyacare-${sheetKey}.xlsx`; }
        else result = err(404, 'Unknown export sheet');
        if (!result) {
          audit(db, user, 'export.download', `Downloaded ${filename}`);
          result = { status: 200, buffer: buildXlsx(outSheets), contentType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', filename };
        }
      } else {
        result = err(404, 'Admin endpoint not found');
      }
    } else {
      result = err(404, 'API route not found');
    }
  } catch (e) {
    console.error('[hospital-api]', e);
    result = err(500, 'Internal server error');
  }

  if (method !== 'GET' && result.status < 400) persist();
  return result;
}

/** Node http adapter (Vite middleware + Vercel function share this). */
export async function handleHttp(req, res) {
  const method = (req.method || 'GET').toUpperCase();
  if (method === 'OPTIONS') {
    res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET,POST,PATCH,DELETE,OPTIONS', 'Access-Control-Allow-Headers': 'Content-Type,Authorization,X-Guest-Id' });
    res.end();
    return;
  }
  // Vite connect mount strips the /api prefix; Vercel passes the full path.
  let urlPath = req.url || '/';
  if (!urlPath.startsWith('/api')) urlPath = `/api${urlPath.startsWith('/') ? '' : '/'}${urlPath}`;
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 2 * 1024 * 1024) break;
    chunks.push(chunk);
  }
  let body = null;
  const raw = Buffer.concat(chunks).toString('utf8');
  if (raw) { try { body = JSON.parse(raw); } catch { body = null; } }
  const url = new URL(urlPath, 'http://localhost');
  const query = Object.fromEntries(url.searchParams.entries());
  const headers = {};
  for (const [k, v] of Object.entries(req.headers || {})) headers[k.toLowerCase()] = v;
  const result = await dispatch(method, url.pathname, { query, body, headers });
  const cors = { 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' };
  if (result.buffer) {
    res.writeHead(result.status, { ...cors, 'Content-Type': result.contentType, 'Content-Disposition': `attachment; filename="${result.filename}"` });
    res.end(result.buffer);
    return;
  }
  const payload = JSON.stringify(result.json ?? {});
  res.writeHead(result.status, { ...cors, 'Content-Type': 'application/json; charset=utf-8' });
  res.end(payload);
}
