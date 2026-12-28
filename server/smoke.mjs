// Hospital API smoke tests — run with `npm run test:api`.
// Uses a throwaway DB file so seed data is deterministic.
import { mkdtempSync, rmSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const dir = mkdtempSync(join(tmpdir(), 'hospital-api-test-'));
process.env.HOSPITAL_DB_PATH = join(dir, 'db.json');
process.env.HOSPITAL_AUTH_SECRET = 'smoke-test-secret';

const { dispatch } = await import('./router.mjs');

let passed = 0;
let failed = 0;
function check(name, cond, extra = '') {
  if (cond) { passed++; console.log(`  ✓ ${name}`); }
  else { failed++; console.log(`  ✗ ${name} ${extra}`); }
}

async function call(method, path, opts = {}) {
  const url = new URL(path, 'http://localhost');
  return dispatch(method, url.pathname, {
    query: Object.fromEntries(url.searchParams.entries()),
    body: opts.body ?? null,
    headers: opts.headers || {},
  });
}
const bearer = (token) => ({ authorization: `Bearer ${token}` });
const guest = { 'x-guest-id': 'smoke-guest-1' };

function nextWeekday() {
  const d = new Date();
  do { d.setDate(d.getDate() + 1); } while ([0, 6].includes(d.getDay()));
  return d.toISOString().slice(0, 10);
}

console.log('Hospital API smoke tests');
let fakeServer = null;
try {
  // health
  let r = await call('GET', '/api/health');
  check('health ok', r.status === 200 && r.json.ok === true);

  // auth
  r = await call('POST', '/api/auth/login', { body: { email: 'admin@aarogyacare.in', password: 'wrong' } });
  check('login rejects wrong password', r.status === 401);
  r = await call('POST', '/api/auth/login', { body: { email: 'admin@aarogyacare.in', password: 'Admin@123' } });
  const adminToken = r.json.token;
  check('admin login', r.status === 200 && r.json.user.role === 'admin' && !!adminToken);
  r = await call('POST', '/api/auth/login', { body: { email: 'patient@demo.in', password: 'Patient@123' } });
  const patientToken = r.json.token;
  check('patient login', r.status === 200 && r.json.user.role === 'patient');
  r = await call('POST', '/api/auth/login', { body: { email: 'dr.mehta@aarogyacare.in', password: 'Doctor@123' } });
  check('unknown doctor email rejected', r.status === 401);
  r = await call('POST', '/api/auth/login', { body: { email: 'dr.sharma@aarogyacare.in', password: 'Doctor@123' } });
  const doctorToken = r.json.token;
  check('doctor login', r.status === 200 && r.json.user.doctorId === 'doc-sharma');

  // snapshot contains no salaries
  r = await call('GET', '/api/public/snapshot');
  check('snapshot has no salary fields', r.status === 200 && !JSON.stringify(r.json).includes('salaryMonthly'));
  check('snapshot doctors >= 10', r.json.doctors.length >= 10);

  // Fake Google Apps Script endpoint: records rows, dedupes by Registration ID.
  const fakeSheet = { rows: [['Registration ID', 'Patient Name'], ['PAT-SEED-EXISTING', 'Existing Person']] };
  let fakeFail = false;
  fakeServer = createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (fakeFail) { res.writeHead(500); res.end(JSON.stringify({ ok: false, error: 'fake failure' })); return; }
      let parsed = {};
      try { parsed = JSON.parse(raw || '{}'); } catch { /* keep {} */ }
      const existingIdx = fakeSheet.rows.findIndex((row, i) => i > 0 && row[0] === parsed.registrationId);
      if (existingIdx >= 0) { res.end(JSON.stringify({ ok: true, duplicate: true, row: existingIdx + 1 })); return; }
      fakeSheet.rows.push([parsed.registrationId, parsed.patientName, parsed.age, parsed.gender, parsed.email, parsed.phone, parsed.bloodGroup, parsed.disease, parsed.address, parsed.message, parsed.registrationDate, parsed.registrationTime, parsed.syncStatus]);
      res.end(JSON.stringify({ ok: true, duplicate: false, row: fakeSheet.rows.length }));
    });
  });
  await new Promise((resolve) => fakeServer.listen(0, '127.0.0.1', resolve));
  const fakePort = fakeServer.address().port;

  // registration
  const patientBody = { name: 'Test Person', age: 33, gender: 'Male', email: 'test.person@example.in', phone: '9811112233', disease: 'Fever', bloodGroup: 'O+', address: 'Pune', message: '' };
  r = await call('POST', '/api/patients/register', { body: patientBody });
  check('register patient (Pending before Sheets config)', r.status === 201 && /^PAT-/.test(r.json.patient.id) && r.json.patient.sheetSyncStatus === 'Pending', JSON.stringify(r.json));
  r = await call('POST', '/api/patients/register', { body: patientBody });
  check('duplicate registration rejected 409', r.status === 409);
  r = await call('POST', '/api/patients/register', { body: { ...patientBody, email: 'nope' } });
  check('invalid registration 422 fields', r.status === 422 && !!r.json.fields?.email);

  // Google Sheets sync via the fake Apps Script endpoint
  process.env.GOOGLE_APPS_SCRIPT_URL = `http://127.0.0.1:${fakePort}/exec`;
  const okBody = { ...patientBody, name: 'Sheet Person', phone: '9811112244', email: 'sheet.person@example.in' };
  r = await call('POST', '/api/patients/register', { body: okBody });
  check('register syncs to Google Sheets', r.status === 201 && r.json.patient.sheetSyncStatus === 'Synced', JSON.stringify(r.json.patient));
  check('sheet row appended, existing rows untouched', fakeSheet.rows.length === 3 && fakeSheet.rows[1][0] === 'PAT-SEED-EXISTING' && fakeSheet.rows[2][0] === r.json.patient.id && fakeSheet.rows[2][1] === 'Sheet Person' && fakeSheet.rows[2].length === 13 && /^\d{4}-\d{2}-\d{2}$/.test(fakeSheet.rows[2][10]));
  fakeFail = true;
  const failBody = { ...patientBody, name: 'Fail Person', phone: '9811112255', email: 'fail.person@example.in' };
  r = await call('POST', '/api/patients/register', { body: failBody });
  const failId = r.json.patient.id;
  check('failed sync keeps registration as Failed', r.status === 201 && r.json.patient.sheetSyncStatus === 'Failed');
  fakeFail = false;
  r = await call('GET', '/api/admin/sheets-sync?limit=100', { headers: bearer(adminToken) });
  check('admin sheets-sync overview', r.status === 200 && r.json.configured === true && r.json.mode === 'apps-script' && r.json.totals.failed >= 1 && r.json.totals.synced >= 1, JSON.stringify(r.json.totals));
  r = await call('POST', '/api/admin/sheets-sync/retry', { headers: bearer(patientToken), body: {} });
  check('sheets retry is admin-only', r.status === 403);
  r = await call('POST', '/api/admin/sheets-sync/retry', { headers: bearer(adminToken), body: { patientId: failId } });
  check('retry syncs failed record', r.status === 200 && r.json.results[0]?.status === 'Synced');
  check('retry created exactly one sheet row', fakeSheet.rows.filter((x) => x[0] === failId).length === 1);
  r = await call('POST', '/api/admin/sheets-sync/retry', { headers: bearer(adminToken), body: {} });
  check('second retry adds no duplicate rows', fakeSheet.rows.filter((x) => x[0] === failId).length === 1 && fakeSheet.rows[1][0] === 'PAT-SEED-EXISTING');
  delete process.env.GOOGLE_APPS_SCRIPT_URL;

  // role enforcement on patients
  r = await call('GET', '/api/patients');
  check('patients are auth-gated', r.status === 401);
  r = await call('GET', '/api/patients', { headers: bearer(adminToken) });
  check('admin lists patients', r.status === 200 && r.json.total >= 7);
  r = await call('GET', '/api/admin/analytics', { headers: bearer(patientToken) });
  check('analytics forbidden for patient', r.status === 403);
  r = await call('GET', '/api/admin/analytics', { headers: bearer(adminToken) });
  check('analytics ok for admin', r.status === 200 && typeof r.json.metrics.totalPrompts === 'number');

  // appointments
  const date = nextWeekday();
  const aptBody = { patientName: 'Test Person', phone: '9811112233', email: 'test.person@example.in', departmentId: 'dept-gastro', doctorId: 'doc-mehta', date, timeSlot: '9:00 AM', reason: 'Stomach pain', message: '' };
  r = await call('POST', '/api/appointments', { headers: guest, body: aptBody });
  check('booking requires sign-in (401)', r.status === 401);
  r = await call('POST', '/api/appointments', { headers: bearer(patientToken), body: aptBody });
  check('book appointment', r.status === 201 && r.json.appointment.status === 'Pending' && /^APT-/.test(r.json.appointment.id), JSON.stringify(r.json));
  const aptId = r.json.appointment.id;
  r = await call('POST', '/api/appointments', { headers: bearer(patientToken), body: aptBody });
  check('duplicate slot rejected', r.status === 409);
  r = await call('POST', '/api/appointments', { headers: bearer(patientToken), body: { ...aptBody, date: '2020-01-01' } });
  check('past date rejected', r.status === 422);
  r = await call('GET', `/api/appointments/track?id=${aptId}&phone=9811112233`);
  check('track appointment by id+phone', r.status === 200 && r.json.appointment.status === 'Pending');
  r = await call('GET', `/api/appointments/track?id=${aptId}&phone=9000000000`);
  check('track with wrong phone hidden', r.status === 404);
  r = await call('GET', `/api/appointments/slots?doctorId=doc-mehta&date=${date}`);
  check('slots show booked flag', r.status === 200 && r.json.slots.find((s) => s.time === '9:00 AM')?.booked === true);
  r = await call('PATCH', `/api/appointments/${aptId}/status`, { headers: bearer(patientToken), body: { status: 'Confirmed' } });
  check('patient cannot set status', r.status === 403);
  r = await call('PATCH', `/api/appointments/${aptId}/status`, { headers: bearer(adminToken), body: { status: 'Confirmed' } });
  check('admin confirms appointment', r.status === 200 && r.json.appointment.status === 'Confirmed');

  // doctor status on own appointment (seeded sharma appointment today)
  r = await call('GET', '/api/appointments?limit=50', { headers: bearer(doctorToken) });
  check('doctor sees only own appointments', r.status === 200 && r.json.items.every((a) => a.doctorId === 'doc-sharma') && r.json.items.length >= 1);

  // chat: role-gated salary
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-salary-1', message: 'Doctor ki monthly salary kitni hai?' } });
  check('guest salary blocked', r.status === 200 && /not available for guest/.test(r.json.reply.text), JSON.stringify(r.json).slice(0, 200));
  r = await call('POST', '/api/chat', { headers: bearer(adminToken), body: { conversationId: 'smoke-salary-2', message: 'Doctor ki monthly salary kitni hai?' } });
  check('admin salary answered', r.status === 200 && /payroll/i.test(r.json.reply.text));

  // chat: DB facts
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-facts', message: 'Dr. Sharma ki consultation fee kitni hai?' } });
  check('doctor fee from DB', r.status === 200 && /800/.test(r.json.reply.text), r.json?.reply?.text);
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-facts', message: 'ICU mein kitne bed khali hain?' } });
  check('bed availability answered', r.status === 200 && /ICU/.test(r.json.reply.text));
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-facts', message: 'What are the visiting hours?' } });
  check('visiting hours answered', r.status === 200 && /Visiting hours/i.test(r.json.reply.text));

  // chat: MCQ abdominal flow (exact prompt example)
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-mcq', message: 'Mere pet mein dard ho raha hai.' } });
  check('abdominal MCQ starts with location options', r.status === 200 && r.json.reply.mcq?.stepIndex === 0 && r.json.reply.mcq.options.length === 6, JSON.stringify(r.json).slice(0, 300));
  const flowId = r.json.reply.mcq.flowId;
  const answers = ['upper', '1-2d', 'moderate', 'none', 'yes'];
  let last;
  for (const optionId of answers) {
    last = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-mcq', message: '', mcqAction: { flowId, optionId } } });
    check(`mcq step -> ${optionId}`, last.status === 200);
  }
  check('mcq final summary suggests Gastroenterology', /Gastroenterology/.test(last.json.reply.text) && /cannot diagnose/i.test(last.json.reply.text), last.json.reply.text.slice(0, 300));
  const mcqEventId = last.json.eventId;

  // chat: emergency chest flow
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-chest', message: 'I have chest pain' } });
  const chestFlow = r.json.reply.mcq.flowId;
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-chest', message: '', mcqAction: { flowId: chestFlow, optionId: 'severe-now' } } });
  check('severe chest pain -> emergency guidance', /Emergency/i.test(r.json.reply.text) && r.json.reply.emergency === true);

  // chat: prescription only from verified record, only for owner
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-rx-guest', message: 'Meri dawai ki dosage kya hai?' } });
  check('guest cannot see dosage', /log in/i.test(r.json.reply.text));
  r = await call('POST', '/api/chat', { headers: bearer(patientToken), body: { conversationId: 'smoke-rx', message: 'Meri dawai ki dosage kya hai?' } });
  check('patient sees own prescription dosage', /Omeprazole/.test(r.json.reply.text) && /Twice daily/.test(r.json.reply.text));

  // chat: cross-conversation memory (same guest, new conversation)
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-mem-1', message: 'Mujhe pichle 2 din se fever hai.' } });
  check('fever starts MCQ', r.json.reply.mcq?.topic === 'fever');
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-mem-2', message: 'Ab mujhe kya karna chahiye?' } });
  check('memory recalled in new conversation', /earlier conversation/i.test(r.json.reply?.text || ''), (r.json.reply?.text || JSON.stringify(r.json)).slice(0, 300));

  // feedback on response + analytics
  r = await call('POST', '/api/feedback/response', { headers: guest, body: { eventId: mcqEventId, sentiment: 'positive' } });
  check('response feedback recorded', r.status === 200 && r.json.feedback === 'positive');
  r = await call('GET', '/api/admin/analytics', { headers: bearer(adminToken) });
  check('analytics counts positive feedback', r.json.metrics.positiveFeedback >= 1 && r.json.metrics.totalPrompts >= 5);

  // admin review + corrected answer -> knowledge base
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-caf', message: 'Is there a cafeteria inside the hospital premises?' } });
  const cafEvent = r.json.eventId;
  check('unknown hospital question unanswered', r.json.status === 'unanswered', JSON.stringify(r.json).slice(0, 200));
  r = await call('PATCH', `/api/admin/analytics/${cafEvent}/review`, { headers: bearer(adminToken), body: { verdict: 'incorrect', correctedAnswer: 'Yes, the cafeteria inside the hospital premises is on the Ground Floor near reception, open 8 AM to 8 PM.' } });
  check('admin marks incorrect + correction', r.status === 200 && r.json.event.adminVerdict === 'incorrect');
  r = await call('POST', '/api/chat', { headers: guest, body: { conversationId: 'smoke-caf-2', message: 'Is there a cafeteria inside the hospital premises?' } });
  check('corrected answer now served from KB', /cafeteria/i.test(r.json.reply.text) && /Ground Floor near reception/.test(r.json.reply.text));

  // conversations scoped per guest
  r = await call('GET', '/api/conversations', { headers: guest });
  check('guest conversations listed', r.status === 200 && r.json.items.length >= 3);
  r = await call('GET', '/api/conversations', { headers: { 'x-guest-id': 'someone-else' } });
  check('other guest sees none of it', r.status === 200 && r.json.items.length === 0);

  // Excel exports are real .xlsx (PK zip) with expected sheets
  r = await call('GET', '/api/admin/export/patients.xlsx', { headers: bearer(adminToken) });
  const buf1 = r.buffer ? r.buffer.toString('latin1') : '';
  check('patients.xlsx is a real zip/xlsx', r.status === 200 && buf1.startsWith('PK') && buf1.includes('Patient Registrations'));
  r = await call('GET', '/api/admin/export/all.xlsx', { headers: bearer(adminToken) });
  const buf2 = r.buffer ? r.buffer.toString('latin1') : '';
  check('all.xlsx has 4 sheets', r.status === 200 && ['Patient Registrations', 'Doctor Appointments', 'Patient Feedback', 'Contact Requests'].every((s) => buf2.includes(s)));
  r = await call('GET', '/api/admin/export/patients.xlsx', { headers: bearer(patientToken) });
  check('export forbidden for patient', r.status === 403);

  // doctor CRUD (admin) + salary visibility only in admin list
  r = await call('GET', '/api/admin/doctors?limit=100', { headers: bearer(adminToken) });
  check('admin doctor list includes salary', r.status === 200 && r.json.items.some((d) => typeof d.salaryMonthly === 'number'));
} finally {
  try { fakeServer?.close(); } catch { /* noop */ }
  rmSync(dir, { recursive: true, force: true });
}

console.log(`\nAPI smoke: ${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
