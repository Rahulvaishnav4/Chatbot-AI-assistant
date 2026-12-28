/* Offline mirror of the hospital brain (server/hospitalAi.mjs).
   Used only when the hospital API is unreachable, so symptom MCQs and basic
   hospital facts still work from the last loaded snapshot. Option IDs match
   the server exactly; when the API is online the server flow is authoritative. */
import type { McqOption, McqState, Snapshot, UserRole } from './types';
import { inr, todayISO, weekdayOf } from './types';

export const DISCLAIMER =
  'Please note: I can share hospital information and help you reach the right department, but I cannot diagnose illness or replace a doctor consultation.';

export interface LocalAnswer {
  text: string;
  mcq?: McqState;
  emergency?: boolean;
  departmentId?: string;
  doctorId?: string;
  handled: boolean;
  session?: LocalMcqSession;
}

export interface LocalMcqSession {
  flowId: string;
  topic: string;
  stepIndex: number;
  answers: Record<string, string>;
}

interface Step { key: string; question: string; options: McqOption[]; finalizeIf?: (a: Record<string, string>) => boolean }
const opt = (id: string, label: string): McqOption => ({ id, label });

const TOPICS: Record<string, { steps: Step[]; summarize: (snap: Snapshot, a: Record<string, string>) => Omit<LocalAnswer, 'handled' | 'session'> }> = {
  abdominal: {
    steps: [
      { key: 'location', question: 'Can you tell me where exactly you are experiencing the pain?', options: [opt('upper', '1. Upper abdomen'), opt('lower', '2. Lower abdomen'), opt('navel', '3. Around the navel'), opt('right', '4. Right side of abdomen'), opt('left', '5. Left side of abdomen'), opt('entire', '6. Entire abdomen')] },
      { key: 'duration', question: 'How long have you been experiencing this pain?', options: [opt('today', 'Just started today'), opt('lt1d', 'Less than a day'), opt('1-2d', '1–2 days'), opt('3-7d', '3–7 days'), opt('gt7d', 'More than a week')] },
      { key: 'severity', question: 'How severe is the pain right now?', options: [opt('mild', 'Mild — noticeable but manageable'), opt('moderate', 'Moderate — uncomfortable, affects routine'), opt('severe', 'Severe — difficult to bear')] },
      { key: 'associated', question: 'Are you experiencing fever or vomiting along with the pain?', options: [opt('none', 'None'), opt('fever', 'Fever'), opt('vomiting', 'Vomiting'), opt('both', 'Both fever and vomiting')] },
      { key: 'eating', question: 'Does the pain increase after eating?', options: [opt('yes', 'Yes, increases after eating'), opt('no', 'No'), opt('unsure', 'Not sure')] },
    ],
    summarize(snap, a) {
      const doc = snap.doctors.find((d) => d.id === 'doc-mehta');
      const emergency = a.severity === 'severe' && ['fever', 'vomiting', 'both'].includes(a.associated);
      const lines = [
        `Thank you — summary: abdominal pain (${a.location}), duration ${a.duration}, severity ${a.severity}, associated: ${a.associated}, ${a.eating === 'yes' ? 'increases after eating' : 'no clear relation to eating'}.`,
        '',
      ];
      if (emergency) lines.push(`⚠ Severe pain with fever/vomiting needs prompt attention — visit Emergency or call ${snap.hospital.emergencyPhone}.`, '');
      lines.push(`Suggested department: Gastroenterology (Main Block, Wing A, 1st Floor). ${doc ? `${doc.name} consults ${doc.schedule[weekdayOf(todayISO())]} in ${doc.roomNo}; fee ${inr(doc.fee)}.` : ''}`, '', DISCLAIMER);
      return { text: lines.join('\n'), departmentId: 'dept-gastro', doctorId: doc?.id, emergency };
    },
  },
  fever: {
    steps: [
      { key: 'duration', question: 'How long have you had fever?', options: [opt('today', 'Started today'), opt('1-2d', '1–2 days'), opt('3d', '3 days or more')] },
      { key: 'temp', question: 'Do you know your temperature range?', options: [opt('unknown', "Don't know"), opt('99-100.4', '99–100.4 °F'), opt('100.5-102', '100.5–102 °F'), opt('above102', 'Above 102 °F')] },
      { key: 'associated', question: 'What else are you experiencing?', options: [opt('none', 'None'), opt('cough', 'Cough / cold'), opt('bodyache', 'Body ache'), opt('throat', 'Throat pain')] },
      { key: 'chills', question: 'Are you having chills or sweating?', options: [opt('yes', 'Yes'), opt('no', 'No')] },
    ],
    summarize(snap, a) {
      const urgent = a.temp === 'above102' || a.duration === '3d';
      return {
        text: `Summary: fever (${a.duration}${a.temp !== 'unknown' ? `, ~${a.temp} °F` : ''}) with ${a.associated}.\n\n${urgent ? 'Fever above 102 °F or lasting 3+ days should be evaluated today — visit OPD or Emergency.' : 'Rest, stay hydrated and monitor temperature. If it crosses 102 °F or persists beyond 2–3 days, please get evaluated the same day.'}\n\nSuggested first contact: General Medicine OPD (Ground Floor), ${snap.hospital.opdTimings}.\n\n${DISCLAIMER}`,
        departmentId: 'dept-med', doctorId: 'doc-iyer', emergency: urgent,
      };
    },
  },
  headache: {
    steps: [
      { key: 'location', question: 'Where do you feel the headache?', options: [opt('one-side', 'One side of the head'), opt('both', 'Both sides'), opt('forehead', 'Forehead'), opt('back', 'Back of the head')] },
      { key: 'duration', question: 'How long has the headache lasted?', options: [opt('hours', 'A few hours'), opt('today', 'Since today'), opt('2-3d', '2–3 days'), opt('regular', 'It keeps coming back')] },
      { key: 'severity', question: 'How severe is it?', options: [opt('mild', 'Mild'), opt('moderate', 'Moderate'), opt('severe', 'Severe')] },
      { key: 'associated', question: 'Are you experiencing any of these with it?', options: [opt('none', 'None'), opt('nausea', 'Nausea / vomiting'), opt('vision', 'Vision changes'), opt('neck', 'Neck stiffness')] },
    ],
    summarize(snap, a) {
      const urgent = a.associated === 'vision' || a.associated === 'neck' || (a.severity === 'severe' && a.associated !== 'none');
      return {
        text: `Summary: headache (${a.location}), ${a.duration}, ${a.severity}${a.associated !== 'none' ? `, with ${a.associated}` : ''}.\n\n${urgent ? `⚠ This needs same-day evaluation — visit Emergency (24x7, ${snap.hospital.emergencyPhone}).` : 'Rest in a quiet, dim room and stay hydrated. If it persists or keeps recurring, please consult a doctor.'}\n\nSuggested department: Neurology (Main Block, Wing A, 3rd Floor).\n\n${DISCLAIMER}`,
        departmentId: 'dept-neuro', doctorId: 'doc-patel', emergency: urgent,
      };
    },
  },
  chest: {
    steps: [
      { key: 'now', question: 'Is the chest discomfort happening right now, and how severe is it?', options: [opt('severe-now', 'Severe — happening right now'), opt('mild-now', 'Mild — happening right now'), opt('earlier', 'It happened earlier, not now')], finalizeIf: (a) => a.now === 'severe-now' },
      { key: 'associated', question: 'Are you also experiencing breathlessness or sweating?', options: [opt('yes', 'Yes'), opt('no', 'No')], finalizeIf: (a) => a.associated === 'yes' },
      { key: 'radiation', question: 'Does the discomfort spread anywhere (left arm, jaw or back)?', options: [opt('arm-jaw', 'Yes — towards left arm / jaw'), opt('back', 'Towards the back'), opt('none', 'No spread')] },
    ],
    summarize(snap) {
      return {
        text: `⚠ Chest discomfort can be serious, so treat this as urgent.\n\nPlease do not drive yourself. Call Emergency now: ${snap.hospital.emergencyPhone} or come straight to the Emergency Department (Ground Floor). Sit down and rest while help arrives.\n\n${DISCLAIMER}`,
        departmentId: 'dept-cardio', doctorId: 'doc-sharma', emergency: true,
      };
    },
  },
  cough: {
    steps: [
      { key: 'duration', question: 'How long have you had the cough?', options: [opt('lt3d', 'Less than 3 days'), opt('3-7d', '3–7 days'), opt('1-3w', '1–3 weeks'), opt('gt3w', 'More than 3 weeks')] },
      { key: 'type', question: 'What kind of cough is it?', options: [opt('dry', 'Dry cough'), opt('wet', 'Wet / with mucus')] },
      { key: 'fever', question: 'Do you have fever with it?', options: [opt('yes', 'Yes'), opt('no', 'No')] },
      { key: 'breathlessness', question: 'Are you experiencing breathlessness?', options: [opt('yes', 'Yes'), opt('no', 'No')] },
    ],
    summarize(snap, a) {
      const urgent = a.breathlessness === 'yes' || a.duration === 'gt3w';
      return {
        text: `Summary: ${a.type} cough for ${a.duration}${a.fever === 'yes' ? ' with fever' : ''}.\n\n${a.breathlessness === 'yes' ? `⚠ Breathlessness needs prompt evaluation — visit Emergency (24x7, ${snap.hospital.emergencyPhone}) today.` : urgent ? 'A cough over 3 weeks should be evaluated — please book an OPD visit this week.' : 'Warm fluids and steam usually soothe a short cough. See a doctor if fever develops.'}\n\nSuggested department: General Medicine OPD (Ground Floor).\n\n${DISCLAIMER}`,
        departmentId: 'dept-med', doctorId: 'doc-iyer', emergency: urgent,
      };
    },
  },
};

const TRIGGERS: [string, RegExp][] = [
  ['chest', /chest\s*pain|chest\s*discomfort|seene\s*mein\s*dard/i],
  ['abdominal', /pet\s*mein\s*dard|stomach\s*pain|abdomen\s*pain|abdominal\s*pain|pet\s*dard|stomachache/i],
  ['fever', /fever|bukhar/i],
  ['headache', /headache|sir\s*dard|sar\s*dard|migraine/i],
  ['cough', /cough|khansi|breathless/i],
];

function mcqState(session: LocalMcqSession): McqState {
  const topic = TOPICS[session.topic];
  const step = topic.steps[session.stepIndex];
  return { flowId: session.flowId, topic: session.topic, stepIndex: session.stepIndex, totalSteps: topic.steps.length, question: step.question, options: step.options };
}

export function startLocalMcq(topic: string): { session: LocalMcqSession; answer: LocalAnswer } {
  const session: LocalMcqSession = { flowId: `local-${topic}-${Date.now().toString(36)}`, topic, stepIndex: 0, answers: {} };
  return {
    session,
    answer: {
      handled: true, session,
      text: `I'm sorry you're going through this. I can help you reach the right department — may I ask a few quick questions? One at a time.\n\n${TOPICS[topic].steps[0].question}`,
      mcq: mcqState(session),
    },
  };
}

export function advanceLocalMcq(snap: Snapshot, session: LocalMcqSession, optionId: string, restartFromStep?: number): LocalAnswer {
  const topic = TOPICS[session.topic];
  if (!topic) return { handled: false, text: '' };
  if (typeof restartFromStep === 'number') {
    session.stepIndex = restartFromStep;
    for (let i = restartFromStep; i < topic.steps.length; i++) delete session.answers[topic.steps[i].key];
  }
  const step = topic.steps[session.stepIndex];
  if (!step || !step.options.some((o) => o.id === optionId)) return { handled: false, text: '', session };
  session.answers[step.key] = optionId;
  const shouldFinalize = (typeof step.finalizeIf === 'function' && step.finalizeIf(session.answers)) || session.stepIndex >= topic.steps.length - 1;
  if (shouldFinalize) {
    const done = topic.summarize(snap, session.answers);
    return { ...done, handled: true, session: { ...session, stepIndex: -1 } };
  }
  session.stepIndex += 1;
  const next = topic.steps[session.stepIndex];
  return { handled: true, session, text: next.question, mcq: mcqState(session) };
}

export function startGenericLocalMcq(): { session: LocalMcqSession; answer: LocalAnswer } {
  const session: LocalMcqSession = { flowId: `local-generic-${Date.now().toString(36)}`, topic: 'generic', stepIndex: 0, answers: {} };
  const state: McqState = {
    flowId: session.flowId, topic: 'generic', stepIndex: 0, totalSteps: 1,
    question: 'What kind of problem are you facing?',
    options: [opt('abdominal', 'Stomach / abdominal pain'), opt('fever', 'Fever'), opt('headache', 'Headache'), opt('chest', 'Chest discomfort'), opt('cough', 'Cough / breathing issue'), opt('other', 'Something else — I will type below')],
  };
  return { session, answer: { handled: true, session, text: 'Could you tell me a little more so I can guide you correctly? What kind of problem are you facing?', mcq: state } };
}

export function localHospitalAnswer(snap: Snapshot | null, rawText: string, role: UserRole | 'guest'): LocalAnswer | null {
  if (!snap) return null;
  const t = rawText.toLowerCase();

  if (/(salary|payroll|monthly pay)/i.test(rawText)) {
    if (role !== 'admin') return { handled: true, text: `Sorry, this information is not available for ${role === 'guest' ? 'guest' : role} accounts. Salary and hospital financials are restricted to authorized administrators.` };
    return { handled: true, text: 'Admin: doctor salary figures (admin-only fields) are available in Admin Dashboard → Doctors, never in public chat snapshots. Sign in as admin and open the Server API admin list for exact values.' };
  }

  for (const [topic, re] of TRIGGERS) {
    if (re.test(rawText)) {
      const { answer } = startLocalMcq(topic);
      return answer;
    }
  }

  const feeMatch = /fee|charge/i.test(rawText);
  const docHit = snap.doctors.find((d) => {
    const nameWords = d.name.toLowerCase().replace('dr.', '').split(/\s+/).filter((w) => w.length > 3);
    return nameWords.some((w) => t.includes(w)) || t.includes(d.specialization.toLowerCase());
  });
  if (docHit && (feeMatch || /(doctor|dr\.?)/i.test(rawText))) {
    const dept = snap.departments.find((x) => x.id === docHit.departmentId);
    if (feeMatch) return { handled: true, text: `${docHit.name} (${docHit.specialization}) consultation fee: ${inr(docHit.fee)}.${dept ? ` ${dept.name} is at ${dept.location}, ${dept.floor}.` : ''}`, doctorId: docHit.id };
    return { handled: true, text: `• ${docHit.name} — ${docHit.specialization}, fee ${inr(docHit.fee)}, ${docHit.roomNo}. Joined ${docHit.joiningDate}.${docHit.leaveFrom ? ` Planned leave: ${docHit.leaveFrom} to ${docHit.leaveTo}.` : ''} Schedule today: ${docHit.schedule[weekdayOf(todayISO())] || '—'}.`, doctorId: docHit.id, departmentId: docHit.departmentId };
  }

  if (/(bed|room|ward|icu)/i.test(rawText)) {
    return { handled: true, text: `Current room & bed availability:\n${snap.rooms.map((r) => `• ${r.type}: ${r.totalBeds - r.occupiedBeds} of ${r.totalBeds} beds free — ${inr(r.chargePerDay)}/day`).join('\n')}` };
  }
  if (/(visiting hour|visiting time)/i.test(rawText)) {
    return { handled: true, text: `Visiting hours: ${snap.hospital.visitingHours}. OPD: ${snap.hospital.opdTimings}.` };
  }
  if (/(emergency number|emergency contact|ambulance)/i.test(rawText)) {
    return { handled: true, text: `Emergency: ${snap.hospital.emergencyPhone} (24x7) · Ambulance: ${snap.hospital.ambulancePhone} · Hospital: ${snap.hospital.phone}.` };
  }
  if (/(doctor.*available|available.*doctor|which doctor|list.*doctor)/i.test(rawText)) {
    return { handled: true, text: `Doctors today:\n${snap.doctors.map((d) => `• ${d.name} — ${d.specialization}, ${d.schedule[weekdayOf(todayISO())] || 'Off today'}, fee ${inr(d.fee)}`).join('\n')}` };
  }
  if (/(charges|fees|kitna lagega)/i.test(rawText)) {
    return { handled: true, text: `Hospital charges:\n${snap.charges.map((c) => `• ${c.service}: ${inr(c.price)}`).join('\n')}\nDoctor fees vary by specialist — ask "Dr. Sharma fee".` };
  }
  if (/(dard|pain|takleef|bimar|unwell|chakkar|ulti|vomiting)/i.test(rawText)) {
    const { answer } = startGenericLocalMcq();
    return answer;
  }
  return null;
}
