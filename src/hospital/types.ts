/* Hospital domain types — mirror server/db.mjs shapes (public fields only;
   salaries are never present in client payloads except admin endpoints). */

export type UserRole = 'admin' | 'doctor' | 'patient';

export interface HospitalUser {
  id: string;
  name: string;
  email: string;
  role: UserRole;
  doctorId?: string | null;
  patientId?: string | null;
  phone?: string;
  createdAt?: number;
}

export interface Department {
  id: string;
  name: string;
  location: string;
  floor: string;
  phone: string;
  description: string;
  headDoctorId?: string | null;
}

export interface Doctor {
  id: string;
  name: string;
  specialization: string;
  departmentId: string;
  qualification: string;
  experienceYears: number;
  fee: number;
  roomNo: string;
  joiningDate: string;
  leaveFrom?: string | null;
  leaveTo?: string | null;
  schedule: Record<string, string>;
  slots: string[];
  available: boolean;
  email: string;
  phone: string;
  rating: number;
  bio: string;
  salaryMonthly?: number; // admin endpoints only
  todayAvailable?: boolean;
  todayHours?: string | null;
  todayReason?: string;
}

export interface Medicine {
  id: string;
  name: string;
  generic: string;
  strength: string;
  category: string;
  price: number;
  stock: number;
  rxRequired: boolean;
  location: string;
  expiry?: string;
}

export interface LabTest {
  id: string;
  name: string;
  category: string;
  price: number;
  reportHours: number;
  fasting: boolean;
  location: string;
}

export interface RoomInfo {
  id: string;
  type: string;
  ward: string;
  totalBeds: number;
  occupiedBeds: number;
  chargePerDay: number;
  freeBeds?: number;
}

export interface HospitalInfo {
  name: string;
  tagline: string;
  address: string;
  phone: string;
  emergencyPhone: string;
  ambulancePhone: string;
  email: string;
  established: number;
  opdTimings: string;
  emergencyTimings: string;
  visitingHours: string;
  registrationProcedure: string;
  admissionProcedure: string;
  billingInfo: string;
  description: string;
}

export interface Charge { service: string; price: number; note?: string }

export interface Snapshot {
  hospital: HospitalInfo;
  departments: Department[];
  doctors: Doctor[];
  medicines: Medicine[];
  labTests: LabTest[];
  charges: Charge[];
  rooms: RoomInfo[];
}

export interface PatientRecord {
  id: string;
  userId?: string | null;
  name: string;
  age: number | null;
  gender: string;
  email: string;
  phone: string;
  disease: string;
  bloodGroup: string;
  address: string;
  message?: string;
  createdAt: number;
  source?: string;
  /** Google Sheets sync state (server-managed; see server/googleSheets.mjs) */
  sheetSyncStatus?: 'Synced' | 'Pending' | 'Failed';
  sheetSyncedAt?: number | null;
  sheetSyncError?: string | null;
  sheetRow?: number | null;
}

export type AppointmentStatus = 'Pending' | 'Confirmed' | 'Completed' | 'Cancelled';

export interface Appointment {
  id: string;
  patientId?: string | null;
  userId?: string | null;
  patientName: string;
  phone: string;
  email: string;
  departmentId: string;
  doctorId: string;
  date: string;
  timeSlot: string;
  reason: string;
  message?: string;
  status: AppointmentStatus | string;
  createdAt: number;
  doctorName?: string;
}

export interface PrescriptionMedicine { name: string; dosage: string; timing: string; duration: string; note?: string }
export interface Prescription {
  id: string;
  patientId: string;
  doctorId: string;
  date: string;
  diagnosisNote?: string;
  medicines: PrescriptionMedicine[];
  advice: string;
}

export interface BillingRecord { id: string; patientId: string; description: string; amount: number; status: string; date: string }

export interface McqOption { id: string; label: string }
export interface McqState {
  flowId: string;
  topic: string;
  stepIndex: number;
  totalSteps: number;
  question: string;
  options: McqOption[];
  selectedId?: string;
}

export interface ChatReplyAction { label: string; section: string }

export interface Page<T> { items: T[]; total: number; page: number; limit: number; pages: number }

export interface AnalyticsEvent {
  id: string;
  conversationId?: string;
  userRole?: string;
  question: string;
  answer: string;
  source: string;
  status: string;
  model?: string | null;
  usage?: { promptTokens?: number | null; completionTokens?: number | null; totalTokens?: number | null; cost?: number | null } | null;
  latencyMs?: number | null;
  error?: string | null;
  feedback?: 'positive' | 'negative' | null;
  adminVerdict?: 'verified' | 'incorrect' | null;
  correctedAnswer?: string | null;
  mcqAnswers?: Record<string, string> | null;
  at: number;
}

export interface AnalyticsData {
  metrics: {
    totalConversations: number;
    totalPrompts: number;
    answered: number;
    unanswered: number;
    failed: number;
    blocked: number;
    positiveFeedback: number;
    negativeFeedback: number;
    avgLatencyMs: number | null;
    tokens: { prompt: number; completion: number; total: number; cost: number; costKnown: boolean };
    estimatedCostUsd: number | null;
  };
  series: { date: string; prompts: number; answered: number; failed: number }[];
  topQuestions: { question: string; count: number }[];
  review: Page<AnalyticsEvent>;
}

export const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
export const weekdayOf = (dateISO: string) => WEEKDAYS[new Date(`${dateISO}T00:00:00`).getDay()] || 'Mon';
export const todayISO = () => new Date().toISOString().slice(0, 10);
export const inr = (n: number | undefined | null) => `₹${Number(n || 0).toLocaleString('en-IN')}`;
