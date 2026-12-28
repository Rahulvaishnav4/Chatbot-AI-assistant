// Hospital database layer — persistent JSON-file store (local dev / self-host).
// Swap persist() for Turso/Neon/Supabase in production: every route talks to
// this module only, so the storage engine can change without touching routes.
// On Vercel the file falls back to /tmp (ephemeral per-instance) — see README.
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from './security.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DB_PATH =
  process.env.HOSPITAL_DB_PATH ||
  (process.env.VERCEL ? '/tmp/hospital-db.json' : join(HERE, '..', 'data', 'hospital-db.json'));

let seq = 0;
export function newId(prefix = 'id') {
  seq += 1;
  return `${prefix}-${Date.now().toString(36)}-${seq.toString(36)}${Math.random().toString(36).slice(2, 6)}`;
}

const dayMs = 86400000;
const iso = (offsetDays) => {
  const d = new Date(Date.now() + offsetDays * dayMs);
  return d.toISOString().slice(0, 10);
};

function seedDb() {
  const now = Date.now();
  const dept = (id, name, location, floor, phone, description, headDoctorId) =>
    ({ id, name, location, floor, phone, description, headDoctorId });

  const departments = [
    dept('dept-cardio', 'Cardiology', 'Main Block, Wing A', '2nd Floor', '020-4123 4101', 'Heart care, ECG, Echo, TMT and cardiac OPD.', 'doc-sharma'),
    dept('dept-neuro', 'Neurology', 'Main Block, Wing A', '3rd Floor', '020-4123 4102', 'Brain, spine and nervous-system disorders, EEG/EMG.', 'doc-patel'),
    dept('dept-surgery', 'General Surgery', 'Main Block, Wing B', '1st Floor', '020-4123 4103', 'General and laparoscopic surgery, OT complex.', 'doc-verma'),
    dept('dept-peds', 'Pediatrics', 'Children Block', 'Ground Floor', '020-4123 4104', 'Child health, vaccination and NICU/PICU support.', 'doc-rao'),
    dept('dept-ortho', 'Orthopedics', 'Main Block, Wing B', '2nd Floor', '020-4123 4105', 'Bone, joint and sports injuries, physiotherapy.', 'doc-singh'),
    dept('dept-gyn', 'Gynecology & Obstetrics', 'Maternity Block', '1st Floor', '020-4123 4106', 'Women health, delivery, ultrasound and ANC care.', 'doc-nair'),
    dept('dept-gastro', 'Gastroenterology', 'Main Block, Wing A', '1st Floor', '020-4123 4107', 'Digestive system, liver, endoscopy and colonoscopy.', 'doc-mehta'),
    dept('dept-derm', 'Dermatology', 'Outpatient Block', 'Ground Floor', '020-4123 4108', 'Skin, hair and allergy care, minor procedures.', 'doc-gupta'),
    dept('dept-emergency', 'Emergency & Trauma', 'Emergency Block (independent entry)', 'Ground Floor', '020-4123 9999', '24x7 emergency, trauma and critical care.', 'doc-khan'),
    dept('dept-eye', 'Ophthalmology', 'Outpatient Block', '1st Floor', '020-4123 4109', 'Eye care, cataract evaluation and vision clinic.', 'doc-desai'),
    dept('dept-med', 'General Medicine', 'Outpatient Block', 'Ground Floor', '020-4123 4100', 'General physician OPD — fever, infections, BP/diabetes reviews and referrals.', 'doc-iyer'),
  ];

  const monSat = (range) => ({ Mon: range, Tue: range, Wed: range, Thu: range, Fri: range, Sat: range, Sun: 'Off' });
  const slots = (from, count, stepMin = 30) => {
    const out = [];
    let [h, m] = from.split(':').map(Number);
    for (let i = 0; i < count; i++) {
      const ampm = h >= 12 ? 'PM' : 'AM';
      const h12 = h % 12 === 0 ? 12 : h % 12;
      out.push(`${h12}:${String(m).padStart(2, '0')} ${ampm}`);
      m += stepMin;
      if (m >= 60) { h += 1; m -= 60; }
    }
    return out;
  };

  const doctors = [
    {
      id: 'doc-sharma', name: 'Dr. Rajesh Sharma', specialization: 'Cardiologist', departmentId: 'dept-cardio',
      qualification: 'MBBS, MD (Medicine), DM (Cardiology)', experienceYears: 18, fee: 800,
      roomNo: 'Cardio OPD Room 204', joiningDate: '2019-04-15', leaveFrom: null, leaveTo: null,
      schedule: monSat('10:00 AM – 2:00 PM'), slots: slots('10:00', 8), available: true,
      email: 'dr.sharma@aarogyacare.in', phone: '98220 11001', rating: 4.8,
      bio: 'Chief Cardiologist. Interventional cardiology, pacemaker and preventive heart programmes.',
      salaryMonthly: 185000,
    },
    {
      id: 'doc-patel', name: 'Dr. Meera Patel', specialization: 'Neurologist', departmentId: 'dept-neuro',
      qualification: 'MBBS, MD (Medicine), DM (Neurology)', experienceYears: 15, fee: 1000,
      roomNo: 'Neuro OPD Room 312', joiningDate: '2020-01-10', leaveFrom: null, leaveTo: null,
      schedule: { Mon: '9:00 AM – 1:00 PM', Tue: '9:00 AM – 1:00 PM', Wed: '9:00 AM – 1:00 PM', Thu: 'Off', Fri: '9:00 AM – 1:00 PM', Sat: '9:00 AM – 1:00 PM', Sun: 'Off' },
      slots: slots('9:00', 8), available: true, email: 'dr.patel@aarogyacare.in', phone: '98220 11002', rating: 4.9,
      bio: 'Stroke, epilepsy, migraine and movement-disorder specialist.', salaryMonthly: 210000,
    },
    {
      id: 'doc-verma', name: 'Dr. Amit Verma', specialization: 'General Surgeon', departmentId: 'dept-surgery',
      qualification: 'MBBS, MS (General Surgery)', experienceYears: 14, fee: 900,
      roomNo: 'Surgery OPD Room 108', joiningDate: '2018-08-01', leaveFrom: null, leaveTo: null,
      schedule: monSat('9:00 AM – 5:00 PM'), slots: [...slots('9:00', 6), ...slots('15:00', 4)], available: true,
      email: 'dr.verma@aarogyacare.in', phone: '98220 11003', rating: 4.6,
      bio: 'Laparoscopic and general surgery; hernia, gall-bladder and appendix care.', salaryMonthly: 165000,
    },
    {
      id: 'doc-rao', name: 'Dr. Sunita Rao', specialization: 'Pediatrician', departmentId: 'dept-peds',
      qualification: 'MBBS, MD (Pediatrics)', experienceYears: 12, fee: 600,
      roomNo: 'Pediatrics OPD Room 4', joiningDate: '2021-03-08', leaveFrom: iso(6), leaveTo: iso(8),
      schedule: monSat('9:00 AM – 1:00 PM'), slots: slots('9:00', 8), available: true,
      email: 'dr.rao@aarogyacare.in', phone: '98220 11004', rating: 4.7,
      bio: 'Child health, growth tracking, vaccination and adolescent care.', salaryMonthly: 140000,
    },
    {
      id: 'doc-singh', name: 'Dr. Vikram Singh', specialization: 'Orthopedic Surgeon', departmentId: 'dept-ortho',
      qualification: 'MBBS, MS (Orthopedics)', experienceYears: 16, fee: 750,
      roomNo: 'Ortho OPD Room 210', joiningDate: '2017-11-20', leaveFrom: null, leaveTo: null,
      schedule: { Mon: '10:00 AM – 2:00 PM', Tue: 'Off', Wed: '10:00 AM – 2:00 PM', Thu: 'Off', Fri: '10:00 AM – 2:00 PM', Sat: '10:00 AM – 2:00 PM', Sun: 'Off' },
      slots: slots('10:00', 8), available: true, email: 'dr.singh@aarogyacare.in', phone: '98220 11005', rating: 4.5,
      bio: 'Joint replacement, fractures and sports injury care.', salaryMonthly: 172000,
    },
    {
      id: 'doc-nair', name: 'Dr. Kavita Nair', specialization: 'Gynecologist & Obstetrician', departmentId: 'dept-gyn',
      qualification: 'MBBS, MS (Obstetrics & Gynecology)', experienceYears: 17, fee: 850,
      roomNo: 'Gynae OPD Room 6', joiningDate: '2019-07-01', leaveFrom: null, leaveTo: null,
      schedule: monSat('10:00 AM – 6:00 PM'), slots: [...slots('10:00', 6), ...slots('15:00', 6)], available: true,
      email: 'dr.nair@aarogyacare.in', phone: '98220 11006', rating: 4.8,
      bio: 'Pregnancy care, deliveries and women wellness clinic.', salaryMonthly: 178000,
    },
    {
      id: 'doc-mehta', name: 'Dr. Arjun Mehta', specialization: 'Gastroenterologist', departmentId: 'dept-gastro',
      qualification: 'MBBS, MD (Medicine), DM (Gastroenterology)', experienceYears: 13, fee: 900,
      roomNo: 'Gastro OPD Room 112', joiningDate: '2020-09-14', leaveFrom: null, leaveTo: null,
      schedule: { Mon: '9:00 AM – 1:00 PM', Tue: '9:00 AM – 1:00 PM', Wed: '9:00 AM – 1:00 PM', Thu: '9:00 AM – 1:00 PM', Fri: '9:00 AM – 1:00 PM', Sat: 'Off', Sun: 'Off' },
      slots: slots('9:00', 8), available: true, email: 'dr.mehta@aarogyacare.in', phone: '98220 11007', rating: 4.7,
      bio: 'Acidity, IBS, liver disease, endoscopy and colonoscopy.', salaryMonthly: 195000,
    },
    {
      id: 'doc-gupta', name: 'Dr. Neha Gupta', specialization: 'Dermatologist', departmentId: 'dept-derm',
      qualification: 'MBBS, MD (Dermatology)', experienceYears: 10, fee: 650,
      roomNo: 'Skin OPD Room 2', joiningDate: '2022-02-07', leaveFrom: null, leaveTo: null,
      schedule: monSat('11:00 AM – 4:00 PM'), slots: [...slots('11:00', 5), ...slots('13:30', 5)], available: true,
      email: 'dr.gupta@aarogyacare.in', phone: '98220 11008', rating: 4.6,
      bio: 'Skin, hair fall, acne, allergy and minor dermatology procedures.', salaryMonthly: 128000,
    },
    {
      id: 'doc-khan', name: 'Dr. Sameer Khan', specialization: 'Emergency Medicine', departmentId: 'dept-emergency',
      qualification: 'MBBS, MD (Emergency Medicine)', experienceYears: 11, fee: 500,
      roomNo: 'Emergency Department', joiningDate: '2021-06-01', leaveFrom: null, leaveTo: null,
      schedule: { Mon: '24 hours', Tue: '24 hours', Wed: '24 hours', Thu: '24 hours', Fri: '24 hours', Sat: '24 hours', Sun: '24 hours' },
      slots: slots('9:00', 4), available: true, email: 'dr.khan@aarogyacare.in', phone: '98220 11009', rating: 4.7,
      bio: 'Emergency and trauma care, headed by the 24x7 emergency team.', salaryMonthly: 155000,
    },
    {
      id: 'doc-desai', name: 'Dr. Priya Desai', specialization: 'Ophthalmologist', departmentId: 'dept-eye',
      qualification: 'MBBS, MS (Ophthalmology)', experienceYears: 9, fee: 700,
      roomNo: 'Eye OPD Room 3', joiningDate: '2023-01-16', leaveFrom: iso(10), leaveTo: iso(14),
      schedule: monSat('10:00 AM – 2:00 PM'), slots: slots('10:00', 8), available: true,
      email: 'dr.desai@aarogyacare.in', phone: '98220 11010', rating: 4.5,
      bio: 'Cataract evaluation, retina screening and vision care.', salaryMonthly: 118000,
    },
    {
      id: 'doc-iyer', name: 'Dr. Nikhil Iyer', specialization: 'General Physician', departmentId: 'dept-med',
      qualification: 'MBBS, MD (General Medicine)', experienceYears: 15, fee: 500,
      roomNo: 'General OPD Room 1', joiningDate: '2018-05-21', leaveFrom: null, leaveTo: null,
      schedule: monSat('9:00 AM – 5:00 PM'), slots: slots('9:00', 8), available: true,
      email: 'dr.iyer@aarogyacare.in', phone: '98220 11011', rating: 4.6,
      bio: 'Fever, respiratory infections, BP/diabetes follow-up and referrals to specialists.', salaryMonthly: 132000,
    },
  ];

  const users = [
    { id: 'user-admin', name: 'Hospital Admin', email: 'admin@aarogyacare.in', role: 'admin', passwordHash: hashPassword('Admin@123'), phone: '020-4123 4000', createdAt: now },
    { id: 'user-doc-sharma', name: 'Dr. Rajesh Sharma', email: 'dr.sharma@aarogyacare.in', role: 'doctor', doctorId: 'doc-sharma', passwordHash: hashPassword('Doctor@123'), phone: '98220 11001', createdAt: now },
    { id: 'user-doc-patel', name: 'Dr. Meera Patel', email: 'dr.patel@aarogyacare.in', role: 'doctor', doctorId: 'doc-patel', passwordHash: hashPassword('Doctor@123'), phone: '98220 11002', createdAt: now },
    { id: 'user-patient-priya', name: 'Priya Verma', email: 'patient@demo.in', role: 'patient', patientId: 'PAT-2026-0001', passwordHash: hashPassword('Patient@123'), phone: '98XXXXXX42', createdAt: now },
  ];

  const patients = [
    { id: 'PAT-2026-0001', userId: 'user-patient-priya', name: 'Priya Verma', age: 29, gender: 'Female', email: 'patient@demo.in', phone: '9812345642', disease: 'Acidity and stomach pain', bloodGroup: 'B+', address: 'Kothrud, Pune', message: '', createdAt: now - 21 * dayMs, source: 'seed' },
    { id: 'PAT-2026-0002', name: 'Rohit Kumar', age: 42, gender: 'Male', email: 'rohit.kumar@example.in', phone: '9812345643', disease: 'Knee joint pain', bloodGroup: 'O+', address: 'Baner, Pune', message: '', createdAt: now - 9 * dayMs, source: 'seed' },
    { id: 'PAT-2026-0003', name: 'Ananya Iyer', age: 7, gender: 'Female', email: 'ananya.parent@example.in', phone: '9812345644', disease: 'Fever and cough', bloodGroup: 'A+', address: 'Aundh, Pune', message: '', createdAt: now - 4 * dayMs, source: 'seed' },
    { id: 'PAT-2026-0004', name: 'Mohammed Faizan', age: 55, gender: 'Male', email: 'faizan@example.in', phone: '9812345645', disease: 'Diabetes follow-up', bloodGroup: 'AB+', address: 'Hadapsar, Pune', message: '', createdAt: now - 2 * dayMs, source: 'seed' },
    { id: 'PAT-2026-0005', name: 'Sneha Kulkarni', age: 34, gender: 'Female', email: 'sneha.k@example.in', phone: '9812345646', disease: 'Prescription refill review', bloodGroup: 'O-', address: 'Wakad, Pune', message: '', createdAt: now - 1 * dayMs, source: 'seed' },
    { id: 'PAT-2026-0006', name: 'Vijay Patil', age: 61, gender: 'Male', email: 'vijay.patil@example.in', phone: '9812345647', disease: 'BP checkup', bloodGroup: 'B-', address: 'Pimple Saudagar, Pune', message: '', createdAt: now - 3600000, source: 'seed' },
  ];
  // Google Sheets sync state (see server/googleSheets.mjs). Seeds are marked
  // Synced except the newest one, so the Admin retry flow is visible in demo.
  patients.forEach((p, i) => {
    p.sheetSyncStatus = i === patients.length - 1 ? 'Pending' : 'Synced';
    p.sheetSyncedAt = p.sheetSyncStatus === 'Synced' ? p.createdAt : null;
    p.sheetSyncError = null;
    p.sheetRow = null;
  });

  const appointments = [
    { id: 'APT-2026-1001', patientId: 'PAT-2026-0001', userId: 'user-patient-priya', patientName: 'Priya Verma', phone: '9812345642', email: 'patient@demo.in', departmentId: 'dept-gastro', doctorId: 'doc-mehta', date: iso(1), timeSlot: '9:30 AM', reason: 'Stomach pain follow-up', message: '', status: 'Confirmed', createdAt: now - 20 * dayMs },
    { id: 'APT-2026-1002', patientId: 'PAT-2026-0002', patientName: 'Rohit Kumar', phone: '9812345643', email: 'rohit.kumar@example.in', departmentId: 'dept-ortho', doctorId: 'doc-singh', date: iso(0), timeSlot: '10:00 AM', reason: 'Knee pain consultation', message: '', status: 'Confirmed', createdAt: now - 8 * dayMs },
    { id: 'APT-2026-1003', patientId: 'PAT-2026-0003', patientName: 'Ananya Iyer', phone: '9812345644', email: 'ananya.parent@example.in', departmentId: 'dept-peds', doctorId: 'doc-rao', date: iso(0), timeSlot: '10:30 AM', reason: 'Fever and cough', message: '', status: 'Completed', createdAt: now - 3 * dayMs },
    { id: 'APT-2026-1004', patientId: 'PAT-2026-0004', patientName: 'Mohammed Faizan', phone: '9812345645', email: 'faizan@example.in', departmentId: 'dept-cardio', doctorId: 'doc-sharma', date: iso(2), timeSlot: '11:00 AM', reason: 'Diabetes + cardiac review', message: '', status: 'Pending', createdAt: now - 1 * dayMs },
    { id: 'APT-2026-1005', patientId: 'PAT-2026-0005', patientName: 'Sneha Kulkarni', phone: '9812345646', email: 'sneha.k@example.in', departmentId: 'dept-derm', doctorId: 'doc-gupta', date: iso(3), timeSlot: '11:30 AM', reason: 'Skin allergy', message: '', status: 'Confirmed', createdAt: now - 3600000 },
    { id: 'APT-2026-1006', patientId: 'PAT-2026-0006', patientName: 'Vijay Patil', phone: '9812345647', email: 'vijay.patil@example.in', departmentId: 'dept-cardio', doctorId: 'doc-sharma', date: iso(0), timeSlot: '12:00 PM', reason: 'BP checkup', message: '', status: 'Confirmed', createdAt: now - 7200000 },
    { id: 'APT-2026-1007', patientId: 'PAT-2026-0004', patientName: 'Mohammed Faizan', phone: '9812345645', email: 'faizan@example.in', departmentId: 'dept-neuro', doctorId: 'doc-patel', date: iso(-2), timeSlot: '9:00 AM', reason: 'Migraine review', message: '', status: 'Completed', createdAt: now - 12 * dayMs },
  ];

  const prescriptions = [
    {
      id: 'RX-2026-0001', patientId: 'PAT-2026-0001', userId: 'user-patient-priya', doctorId: 'doc-mehta',
      date: iso(-20), diagnosisNote: 'Gastritis (as recorded by treating doctor)',
      medicines: [
        { name: 'Omeprazole 20mg', dosage: '1 tablet', timing: 'Twice daily, before breakfast and dinner', duration: '5 days', note: 'Take as prescribed' },
        { name: 'Paracetamol 650mg', dosage: '1 tablet', timing: 'If pain/fever, as prescribed', duration: 'As needed', note: 'Do not exceed dose in prescription' },
      ],
      advice: 'Light diet, avoid spicy food. Review after 5 days or sooner if pain worsens.',
    },
    {
      id: 'RX-2026-0002', patientId: 'PAT-2026-0004', doctorId: 'doc-sharma', date: iso(-2),
      diagnosisNote: 'Hypertension review (as recorded by treating doctor)',
      medicines: [{ name: 'Amlodipine 5mg', dosage: '1 tablet', timing: 'Once daily in the morning', duration: '30 days', note: 'Continue as prescribed; do not stop without consulting doctor' }],
      advice: 'Low-salt diet, daily walk. BP diary for 2 weeks.',
    },
  ];

  const medicines = [
    { id: 'med-01', name: 'Paracetamol 650', generic: 'Paracetamol', strength: '650 mg', category: 'Pain & Fever', price: 32, stock: 480, rxRequired: false, location: 'Pharmacy Counter A', expiry: '2027-03-31' },
    { id: 'med-02', name: 'Ibuprofen 400', generic: 'Ibuprofen', strength: '400 mg', category: 'Pain & Inflammation', price: 55, stock: 260, rxRequired: false, location: 'Pharmacy Counter A', expiry: '2026-12-31' },
    { id: 'med-03', name: 'Amoxicillin 500', generic: 'Amoxicillin', strength: '500 mg', category: 'Antibiotic', price: 120, stock: 340, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2027-01-31' },
    { id: 'med-04', name: 'Cetirizine 10', generic: 'Cetirizine', strength: '10 mg', category: 'Allergy', price: 28, stock: 520, rxRequired: false, location: 'Pharmacy Counter A', expiry: '2027-06-30' },
    { id: 'med-05', name: 'Omeprazole 20', generic: 'Omeprazole', strength: '20 mg', category: 'Acidity', price: 85, stock: 410, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2026-11-30' },
    { id: 'med-06', name: 'Metformin 500', generic: 'Metformin', strength: '500 mg', category: 'Diabetes', price: 64, stock: 295, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2027-04-30' },
    { id: 'med-07', name: 'Amlodipine 5', generic: 'Amlodipine', strength: '5 mg', category: 'Blood Pressure', price: 48, stock: 380, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2027-02-28' },
    { id: 'med-08', name: 'Salbutamol Inhaler', generic: 'Salbutamol', strength: '100 mcg/dose', category: 'Respiratory', price: 210, stock: 96, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2026-09-30' },
    { id: 'med-09', name: 'Oral Rehydration Salts (ORS)', generic: 'ORS', strength: '21.8 g sachet', category: 'Hydration', price: 18, stock: 800, rxRequired: false, location: 'Pharmacy Counter A', expiry: '2027-08-31' },
    { id: 'med-10', name: 'Vitamin D3 60000 IU', generic: 'Cholecalciferol', strength: '60000 IU', category: 'Supplement', price: 140, stock: 140, rxRequired: false, location: 'Pharmacy Counter A', expiry: '2026-10-31' },
    { id: 'med-11', name: 'Azithromycin 250', generic: 'Azithromycin', strength: '250 mg', category: 'Antibiotic', price: 165, stock: 18, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2026-08-31' },
    { id: 'med-12', name: 'Diclofenac Gel 1%', generic: 'Diclofenac', strength: '1% gel', category: 'Pain Relief (Topical)', price: 95, stock: 230, rxRequired: false, location: 'Pharmacy Counter A', expiry: '2027-05-31' },
    { id: 'med-13', name: 'Insulin Glargine 100 IU/ml', generic: 'Insulin Glargine', strength: '100 IU/ml', category: 'Diabetes', price: 620, stock: 42, rxRequired: true, location: 'Pharmacy Cold Storage', expiry: '2026-12-31' },
    { id: 'med-14', name: 'Cefixime 200', generic: 'Cefixime', strength: '200 mg', category: 'Antibiotic', price: 190, stock: 175, rxRequired: true, location: 'Pharmacy Counter B (Rx)', expiry: '2027-03-31' },
  ];

  const rooms = [
    { id: 'room-ward-a', type: 'General Ward A', ward: 'Main Block, Ground Floor', totalBeds: 40, occupiedBeds: 31, chargePerDay: 2500 },
    { id: 'room-ward-b', type: 'General Ward B', ward: 'Main Block, Ground Floor', totalBeds: 40, occupiedBeds: 36, chargePerDay: 2500 },
    { id: 'room-semi', type: 'Semi-Private', ward: 'Main Block, 1st Floor', totalBeds: 20, occupiedBeds: 12, chargePerDay: 4200 },
    { id: 'room-private', type: 'Private Room', ward: 'Main Block, 3rd Floor', totalBeds: 16, occupiedBeds: 9, chargePerDay: 6000 },
    { id: 'room-icu', type: 'ICU', ward: 'Critical Care Block, 1st Floor', totalBeds: 12, occupiedBeds: 10, chargePerDay: 12000 },
    { id: 'room-hdu', type: 'HDU', ward: 'Critical Care Block, 1st Floor', totalBeds: 10, occupiedBeds: 6, chargePerDay: 8000 },
  ];

  const labTests = [
    { id: 'lab-cbc', name: 'Complete Blood Count (CBC)', category: 'Haematology', price: 350, reportHours: 6, fasting: false, location: 'Central Lab, Ground Floor' },
    { id: 'lab-lft', name: 'Liver Function Test (LFT)', category: 'Biochemistry', price: 900, reportHours: 10, fasting: true, location: 'Central Lab, Ground Floor' },
    { id: 'lab-kft', name: 'Kidney Function Test (KFT)', category: 'Biochemistry', price: 850, reportHours: 10, fasting: true, location: 'Central Lab, Ground Floor' },
    { id: 'lab-lipid', name: 'Lipid Profile', category: 'Biochemistry', price: 700, reportHours: 8, fasting: true, location: 'Central Lab, Ground Floor' },
    { id: 'lab-hba1c', name: 'HbA1c (Glycated Haemoglobin)', category: 'Diabetes', price: 450, reportHours: 8, fasting: false, location: 'Central Lab, Ground Floor' },
    { id: 'lab-tsh', name: 'Thyroid Profile (TSH, T3, T4)', category: 'Hormones', price: 550, reportHours: 12, fasting: false, location: 'Central Lab, Ground Floor' },
    { id: 'lab-ecg', name: 'ECG (12-Lead)', category: 'Cardiology', price: 300, reportHours: 1, fasting: false, location: 'Cardiology Dept, 2nd Floor' },
    { id: 'lab-xray', name: 'X-Ray Chest (PA View)', category: 'Radiology', price: 600, reportHours: 3, fasting: false, location: 'Radiology, Ground Floor' },
    { id: 'lab-mri', name: 'MRI Brain (with contrast)', category: 'Radiology', price: 6500, reportHours: 24, fasting: true, location: 'Imaging Centre, Basement' },
    { id: 'lab-ct', name: 'CT Abdomen', category: 'Radiology', price: 4500, reportHours: 12, fasting: true, location: 'Imaging Centre, Basement' },
  ];

  const charges = [
    { service: 'OPD Registration', price: 100, note: 'One-time per visit' },
    { service: 'General Ward (per day)', price: 2500, note: 'Includes nursing care' },
    { service: 'Semi-Private Room (per day)', price: 4200, note: '' },
    { service: 'Private Room (per day)', price: 6000, note: '' },
    { service: 'HDU (per day)', price: 8000, note: 'Includes monitoring' },
    { service: 'ICU (per day)', price: 12000, note: 'Ventilator charges extra as applicable' },
    { service: 'Ambulance (within city)', price: 1500, note: 'Oxygen support on request' },
    { service: 'Health checkup package (Basic)', price: 2999, note: 'CBC, LFT, KFT, Lipid, HbA1c, ECG, urine routine' },
  ];

  const billing = [
    { id: 'bill-01', patientId: 'PAT-2026-0001', description: 'Gastroenterology consultation', amount: 900, status: 'Paid', date: iso(-20) },
    { id: 'bill-02', patientId: 'PAT-2026-0001', description: 'Upper GI endoscopy', amount: 3500, status: 'Paid', date: iso(-20) },
    { id: 'bill-03', patientId: 'PAT-2026-0004', description: 'Cardiology consultation', amount: 800, status: 'Pending', date: iso(-2) },
    { id: 'bill-04', patientId: 'PAT-2026-0002', description: 'X-Ray knee + consultation', amount: 1550, status: 'Paid', date: iso(-9) },
  ];

  const knowledgeBase = [
    {
      id: 'kb-admission', question: 'What documents are needed for admission?',
      answer: 'For admission please carry: (1) photo ID (Aadhaar/PAN), (2) previous reports/prescriptions if available, (3) insurance/TPA card if applicable, and (4) one attendant ID. Admission desk is on the Ground Floor near the main entrance, open 24x7.',
      createdAt: now - 30 * dayMs, source: 'seed',
    },
    {
      id: 'kb-appointment', question: 'How do I book an appointment?',
      answer: 'You can book an appointment from the "Book Appointment" section, by calling 020-4123 4567, or at the OPD registration desk (Ground Floor). Please arrive 15 minutes early with your Patient ID.',
      createdAt: now - 30 * dayMs, source: 'seed',
    },
    {
      id: 'kb-reports', question: 'How do I collect lab reports?',
      answer: 'Reports are ready as per the test time shown in Lab Tests (e.g. CBC ~6 hours). Collect them from the Central Lab counter (Ground Floor) with your receipt, or ask at the help desk to forward them to your doctor.',
      createdAt: now - 30 * dayMs, source: 'seed',
    },
  ];

  return {
    version: 1,
    hospital: {
      name: 'AarogyaCare Multi-Speciality Hospital',
      tagline: 'Trusted care, closer to home',
      address: '42, MG Road, Camp, Pune — 411001',
      phone: '020-4123 4567',
      emergencyPhone: '020-4123 9999',
      ambulancePhone: '020-4123 9998',
      email: 'care@aarogyacare.in',
      established: 2009,
      opdTimings: 'Mon–Sat 9:00 AM – 8:00 PM · Sun: Emergency & selected clinics only',
      emergencyTimings: '24 x 7 (Emergency, ICU, Lab, Pharmacy)',
      visitingHours: '11:00 AM – 1:00 PM and 5:00 PM – 7:00 PM (ICU: one attendant, 12:00–12:30 PM only)',
      registrationProcedure:
        'New patients can register online (Patient Registration section), at the OPD desk (Ground Floor), or by phone. Carry a photo ID. You receive a Patient ID beginning with PAT-.',
      admissionProcedure:
        'Admission requires a treating doctor recommendation. Carry photo ID, previous reports and insurance/TPA card if applicable. The Admission Desk (Ground Floor, near main entrance) is open 24x7.',
      billingInfo:
        'Bills can be paid at the Billing Counter (Ground Floor) by cash, card or UPI. Itemised bills and discharge summaries are issued at discharge. Insurance/TPA assistance is available at the TPA help desk.',
      description:
        'A 138-bed multi-speciality hospital with 10 departments, 24x7 emergency, ICU/HDU, central laboratory, imaging centre and in-house pharmacy.',
    },
    departments,
    doctors,
    users,
    patients,
    appointments,
    prescriptions,
    medicines,
    rooms,
    labTests,
    charges,
    billing,
    knowledgeBase,
    feedback: [
      { id: 'fb-seed-1', name: 'Priya Verma', email: 'patient@demo.in', rating: 5, message: 'Appointment booking was quick and Dr. Mehta explained everything clearly.', category: 'feedback', createdAt: now - 19 * dayMs },
    ],
    contactRequests: [
      { id: 'ct-seed-1', name: 'Karan Shah', email: 'karan@example.in', phone: '9812345699', topic: 'Health checkup package', message: 'Please share details of the Basic health checkup package.', createdAt: now - 2 * dayMs },
    ],
    conversations: [],
    mcqSessions: {},
    analyticsEvents: [],
    auditLogs: [
      { id: newId('audit'), actorId: 'user-admin', actorRole: 'admin', action: 'system.seed', detail: 'Hospital database seeded with demo data', at: now },
    ],
    counters: { patient: 6, appointment: 1007, prescription: 2 },
  };
}

let cache = null;

export function loadDb() {
  if (cache) return cache;
  if (existsSync(DB_PATH)) {
    try {
      cache = JSON.parse(readFileSync(DB_PATH, 'utf8'));
      // Migration: older DB files have no Google Sheets sync fields.
      for (const p of cache.patients || []) {
        if (!p.sheetSyncStatus) p.sheetSyncStatus = 'Pending';
        p.sheetSyncedAt ??= null;
        p.sheetSyncError ??= null;
        p.sheetRow ??= null;
      }
      return cache;
    } catch {
      // corrupt file: fall through to fresh seed (keep a backup)
      try { writeFileSync(`${DB_PATH}.corrupt-${Date.now()}`, readFileSync(DB_PATH)); } catch { /* noop */ }
    }
  }
  cache = seedDb();
  persist();
  return cache;
}

export function persist() {
  if (!cache) return;
  try {
    mkdirSync(dirname(DB_PATH), { recursive: true });
    const tmp = `${DB_PATH}.tmp`;
    writeFileSync(tmp, JSON.stringify(cache, null, 1), 'utf8');
    renameSync(tmp, DB_PATH);
  } catch (e) {
    console.error('[hospital-db] persist failed:', e?.message || e);
  }
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function weekdayOf(dateISO) {
  const d = new Date(`${dateISO}T00:00:00`);
  return WEEKDAYS[d.getDay()] || 'Mon';
}

/** Availability for a doctor on a date ('YYYY-MM-DD'): schedule + leave window. */
export function availabilityOn(doctor, dateISO) {
  const todayISO = new Date().toISOString().slice(0, 10);
  const target = dateISO || todayISO;
  if (doctor.leaveFrom && doctor.leaveTo && target >= doctor.leaveFrom && target <= doctor.leaveTo) {
    return { available: false, reason: `-on leave from ${doctor.leaveFrom} to ${doctor.leaveTo}`, onLeave: true };
  }
  if (doctor.available === false) return { available: false, reason: ' — bookings currently closed', onLeave: false };
  const day = weekdayOf(target);
  const hours = doctor.schedule?.[day];
  if (!hours || hours === 'Off') return { available: false, reason: ` — off on ${day}s`, onLeave: false };
  return { available: true, reason: '', onLeave: false, hours, day };
}

/** Strip sensitive fields for non-admin audiences. Salary is admin-only, always. */
export function publicDoctor(d, { includeSalary = false } = {}) {
  const { salaryMonthly, ...rest } = d;
  return includeSalary ? { ...rest, salaryMonthly } : rest;
}

export function nextPatientId(db) {
  db.counters.patient = (db.counters.patient || 0) + 1;
  return `PAT-${new Date().getFullYear()}-${String(db.counters.patient).padStart(4, '0')}`;
}

export function nextAppointmentId(db) {
  db.counters.appointment = (db.counters.appointment || 1000) + 1;
  return `APT-${new Date().getFullYear()}-${db.counters.appointment}`;
}

export function DB_FILE() {
  return DB_PATH;
}
