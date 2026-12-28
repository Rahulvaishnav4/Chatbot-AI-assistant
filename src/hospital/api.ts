/* Hospital API client — talks to the server in server/router.mjs (Vite dev
   middleware locally, Vercel catch-all function in production). The session
   token and a per-device guest id are the only credentials kept client-side;
   all authorization decisions are re-made on the server for every request. */
import type {
  AnalyticsData, Appointment, BillingRecord, Doctor, HospitalUser, Page, PatientRecord,
  Prescription, Snapshot,
} from './types';
import type { Conversation } from '../types';

const TOKEN_KEY = 'hospital.token';
const GUEST_KEY = 'hospital.guestId';

export function getToken(): string | null {
  try { return localStorage.getItem(TOKEN_KEY); } catch { return null; }
}
export function setToken(t: string | null) {
  try {
    if (t) localStorage.setItem(TOKEN_KEY, t);
    else localStorage.removeItem(TOKEN_KEY);
  } catch { /* storage unavailable */ }
}
export function getGuestId(): string {
  try {
    let g = localStorage.getItem(GUEST_KEY);
    if (!g) {
      g = `guest-${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`;
      localStorage.setItem(GUEST_KEY, g);
    }
    return g;
  } catch {
    return 'guest-anon';
  }
}

export class ApiError extends Error {
  status: number;
  fields?: Record<string, string>;
  constructor(message: string, status: number, fields?: Record<string, string>) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

async function call<T>(method: string, path: string, body?: unknown): Promise<T> {
  const headers: Record<string, string> = { 'X-Guest-Id': getGuestId() };
  const token = getToken();
  if (token) headers.Authorization = `Bearer ${token}`;
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: { ...headers, ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('Cannot reach the hospital server. Check the connection and try again.', 0);
  }
  const text = await res.text();
  let json: unknown = null;
  try { json = text ? JSON.parse(text) : null; } catch { json = null; }
  if (!res.ok) {
    const e = json as { error?: string; fields?: Record<string, string> } | null;
    throw new ApiError(e?.error || `Request failed (${res.status})`, res.status, e?.fields);
  }
  return json as T;
}

const qs = (params: Record<string, string | number | undefined>) => {
  const u = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.set(k, String(v));
  const s = u.toString();
  return s ? `?${s}` : '';
};

export interface ChatApiResult {
  fallthrough?: boolean;
  conversationId?: string;
  source?: string;
  status?: string;
  eventId?: string;
  error?: string | null;
  reply?: {
    text: string;
    mcq?: import('./types').McqState;
    emergency?: boolean;
    departmentId?: string;
    doctorId?: string;
    actions?: import('./types').ChatReplyAction[];
  };
}

export interface SheetsSyncData {
  configured: boolean;
  mode: string | null;
  spreadsheetId: string;
  totals: { patients: number; synced: number; pending: number; failed: number };
  lastSyncedAt: number | null;
  records: Page<{
    id: string; name: string; email: string; phone: string; createdAt: number;
    sheetSyncStatus: string; sheetSyncedAt: number | null; sheetSyncError: string | null; sheetRow: number | null;
  }>;
}

export const hospitalApi = {
  // auth
  login: (email: string, password: string) => call<{ token: string; user: HospitalUser }>('POST', '/auth/login', { email, password }),
  me: () => call<{ user: HospitalUser }>('GET', '/auth/me'),
  logout: () => call<{ ok: boolean }>('POST', '/auth/logout', {}).catch(() => null),

  // public data
  snapshot: () => call<Snapshot>('GET', '/public/snapshot'),
  doctors: (params: Record<string, string | number | undefined>) => call<Page<Doctor>>('GET', `/doctors${qs(params)}`),

  // forms
  registerPatient: (body: Record<string, unknown>) => call<{ patient: PatientRecord }>('POST', '/patients/register', body),
  bookAppointment: (body: Record<string, unknown>) => call<{ appointment: Appointment }>('POST', '/appointments', body),
  slots: (doctorId: string, date: string) =>
    call<{ doctorId: string; date: string; available: boolean; reason: string | null; slots: { time: string; booked: boolean }[] }>('GET', `/appointments/slots${qs({ doctorId, date })}`),
  track: (id: string, phone: string) =>
    call<{ appointment: { id: string; status: string; date: string; timeSlot: string; doctorName: string; department: string } }>('GET', `/appointments/track${qs({ id, phone })}`),

  // scoped records
  patients: (params: Record<string, string | number | undefined>) => call<Page<PatientRecord>>('GET', `/patients${qs(params)}`),
  appointments: (params: Record<string, string | number | undefined>) => call<Page<Appointment>>('GET', `/appointments${qs(params)}`),
  setAppointmentStatus: (id: string, status: string) => call<{ appointment: Appointment }>('PATCH', `/appointments/${id}/status`, { status }),
  myPrescriptions: (params: Record<string, string | number | undefined> = {}) => call<Page<Prescription>>('GET', `/prescriptions/mine${qs(params)}`),
  patientPrescriptions: (patientId: string) => call<{ items: Prescription[] }>('GET', `/patients/${patientId}/prescriptions`),
  myBilling: (params: Record<string, string | number | undefined> = {}) => call<Page<BillingRecord>>('GET', `/billing/mine${qs(params)}`),
  doctorAvailability: (body: Record<string, unknown>) => call<{ doctor: Doctor }>('PATCH', '/doctor/me/availability', body),

  // feedback & contact
  sendFeedback: (body: Record<string, unknown>) => call('POST', '/feedback', body),
  sendContact: (body: Record<string, unknown>) => call('POST', '/contact', body),
  feedbackResponse: (eventId: string, sentiment: 'positive' | 'negative') => call('POST', '/feedback/response', { eventId, sentiment }),

  // chat + memory
  chat: (payload: { conversationId?: string; message: string; mcqAction?: { flowId: string; optionId: string; restartFromStep?: number } }) =>
    call<ChatApiResult>('POST', '/chat', payload),
  conversations: () => call<{ items: { id: string; title: string; createdAt: number; updatedAt: number; messageCount: number }[] }>('GET', '/conversations'),
  conversation: (id: string) => call<{ conversation: Conversation & { userKey?: string } }>('GET', `/conversations/${id}`),
  deleteConversation: (id: string) => call('DELETE', `/conversations/${id}`),
  deleteAllConversations: () => call('DELETE', '/conversations'),
  importConversations: (conversations: Conversation[]) => call<{ imported: number }>('POST', '/conversations/import', { conversations }),

  // admin
  adminOverview: () => call<{
    counts: Record<string, number>;
    recentAppointments: Appointment[];
  }>('GET', '/admin/overview'),
  adminDoctors: (params: Record<string, string | number | undefined> = {}) => call<Page<Doctor>>('GET', `/admin/doctors${qs(params)}`),
  createDoctor: (body: Record<string, unknown>) => call<{ doctor: Doctor }>('POST', '/admin/doctors', body),
  updateDoctor: (id: string, body: Record<string, unknown>) => call<{ doctor: Doctor }>('PATCH', `/admin/doctors/${id}`, body),
  deleteDoctor: (id: string) => call('DELETE', `/admin/doctors/${id}`),
  createDepartment: (body: Record<string, unknown>) => call('POST', '/admin/departments', body),
  updateDepartment: (id: string, body: Record<string, unknown>) => call('PATCH', `/admin/departments/${id}`, body),
  deleteDepartment: (id: string) => call('DELETE', `/admin/departments/${id}`),
  createMedicine: (body: Record<string, unknown>) => call('POST', '/admin/medicines', body),
  updateMedicine: (id: string, body: Record<string, unknown>) => call('PATCH', `/admin/medicines/${id}`, body),
  deleteMedicine: (id: string) => call('DELETE', `/admin/medicines/${id}`),
  adminUsers: () => call<{ items: HospitalUser[] }>('GET', '/admin/users'),
  setUserRole: (id: string, role: string) => call<{ user: HospitalUser }>('PATCH', `/admin/users/${id}`, { role }),
  auditLogs: (params: Record<string, string | number | undefined> = {}) =>
    call<Page<{ id: string; actorId: string; actorRole: string; action: string; detail: string; at: number }>>('GET', `/admin/audit-logs${qs(params)}`),
  adminBilling: (params: Record<string, string | number | undefined> = {}) => call<Page<BillingRecord>>('GET', `/admin/billing${qs(params)}`),
  adminSheetsSync: (params: Record<string, string | number | undefined> = {}) => call<SheetsSyncData>('GET', `/admin/sheets-sync${qs(params)}`),
  retrySheetsSync: (patientId?: string) =>
    call<{ configured: boolean; retried: number; results: { id: string; status: string; duplicate: boolean; error: string | null }[]; error?: string }>(
      'POST', '/admin/sheets-sync/retry', patientId ? { patientId } : {},
    ),
  adminAnalytics: (params: Record<string, string | number | undefined> = {}) => call<AnalyticsData>('GET', `/admin/analytics${qs(params)}`),
  reviewEvent: (id: string, verdict: 'verified' | 'incorrect', correctedAnswer?: string) =>
    call('PATCH', `/admin/analytics/${id}/review`, { verdict, correctedAnswer }),

  async downloadExport(sheet: 'patients' | 'appointments' | 'feedback' | 'contact' | 'all') {
    const token = getToken();
    const res = await fetch(`/api/admin/export/${sheet}.xlsx`, {
      headers: { 'X-Guest-Id': getGuestId(), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
    if (!res.ok) {
      const j = await res.json().catch(() => null);
      throw new ApiError((j as { error?: string } | null)?.error || 'Export failed', res.status);
    }
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `aarogyacare-${sheet}.xlsx`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  },
};
