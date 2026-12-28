// Hospital AI engine — database-grounded answers first, MCQ symptom intake,
// emergency red-flag handling, role-gated sensitive data, and (only when a
// server-side OPENROUTER_API_KEY is configured) an LLM answer built on top of
// retrieved hospital facts. The LLM never invents hospital facts: the system
// prompt restricts it to the retrieved context pack supplied below.
import { availabilityOn, newId, weekdayOf } from './db.mjs';

export const DISCLAIMER =
  'Please note: I can share hospital information and help you reach the right department, but I cannot diagnose illness or replace a doctor consultation.';

const inr = (n) => `₹${Number(n).toLocaleString('en-IN')}`;

// ---------------------------------------------------------------- MCQ flows
const opt = (id, label) => ({ id, label });

export const MCQ_TOPICS = {
  abdominal: {
    label: 'Abdominal (stomach) pain',
    triggers: [/pet\s*mein\s*dard|stomach\s*pain|abdomen\s*pain|abdominal\s*pain|pet\s*dard|stomachache/i],
    steps: [
      {
        key: 'location', question: 'Can you tell me where exactly you are experiencing the pain?',
        options: [opt('upper', '1. Upper abdomen'), opt('lower', '2. Lower abdomen'), opt('navel', '3. Around the navel'), opt('right', '4. Right side of abdomen'), opt('left', '5. Left side of abdomen'), opt('entire', '6. Entire abdomen')],
      },
      {
        key: 'duration', question: 'How long have you been experiencing this pain?',
        options: [opt('today', 'Just started today'), opt('lt1d', 'Less than a day'), opt('1-2d', '1–2 days'), opt('3-7d', '3–7 days'), opt('gt7d', 'More than a week')],
      },
      {
        key: 'severity', question: 'How severe is the pain right now?',
        options: [opt('mild', 'Mild — noticeable but manageable'), opt('moderate', 'Moderate — uncomfortable, affects routine'), opt('severe', 'Severe — difficult to bear')],
      },
      {
        key: 'associated', question: 'Are you experiencing fever or vomiting along with the pain?',
        options: [opt('none', 'None'), opt('fever', 'Fever'), opt('vomiting', 'Vomiting'), opt('both', 'Both fever and vomiting')],
      },
      {
        key: 'eating', question: 'Does the pain increase after eating?',
        options: [opt('yes', 'Yes, increases after eating'), opt('no', 'No'), opt('unsure', 'Not sure')],
      },
    ],
    summarize(db, a) {
      const loc = labelOf(this.steps[0], a.location);
      const sev = labelOf(this.steps[2], a.severity);
      const assoc = labelOf(this.steps[3], a.associated);
      const emergency = a.severity === 'severe' && (a.associated === 'fever' || a.associated === 'vomiting' || a.associated === 'both');
      const doctor = db.doctors.find((d) => d.id === 'doc-mehta');
      const surg = a.location === 'right' && (a.associated === 'fever' || a.associated === 'both');
      const lines = [
        `Thank you — here is a summary of what you shared: abdominal pain (${loc?.toLowerCase()}), for ${a.duration}, severity: ${sev?.toLowerCase()}, associated symptoms: ${assoc?.toLowerCase()}, and it ${a.eating === 'yes' ? 'increases after eating' : a.eating === 'no' ? 'does not increase after eating' : 'is unclear whether it increases after eating'}.`,
        '',
      ];
      if (emergency) {
        lines.push('⚠ Severe pain with fever/vomiting needs prompt medical attention. Please visit the Emergency Department (Ground Floor, independent entry) or call us at ' + db.hospital.emergencyPhone + ' right away. Do not wait for an OPD slot.');
        lines.push('');
      }
      if (surg) {
        lines.push('Pain on the right side with fever is a combination doctors usually evaluate urgently in person to rule out surgical causes.');
      }
      lines.push(
        `Suggested department: Gastroenterology (Main Block, Wing A, 1st Floor). ${doctor ? `${doctor.name} (${doctor.specialization}) consults ${doctor.schedule[weekdayOf(new Date().toISOString().slice(0, 10))]} in ${doctor.roomNo}; consultation fee ${inr(doctor.fee)}.` : ''}`,
        '',
        'In the meantime: rest, sip water regularly, and avoid self-medicating with antibiotics or painkillers unless a doctor has prescribed them for you.',
        DISCLAIMER,
      );
      return { text: lines.join('\n'), departmentId: surg ? 'dept-surgery' : 'dept-gastro', doctorId: doctor?.id, emergency };
    },
  },
  fever: {
    label: 'Fever',
    triggers: [/fever|bukhar|high temperature|temperature\s*hai/i],
    steps: [
      { key: 'duration', question: 'How long have you had fever?', options: [opt('today', 'Started today'), opt('1-2d', '1–2 days'), opt('3d', '3 days or more')] },
      { key: 'temp', question: 'Do you know your temperature range?', options: [opt('unknown', "Don't know"), opt('99-100.4', '99–100.4 °F'), opt('100.5-102', '100.5–102 °F'), opt('above102', 'Above 102 °F')] },
      { key: 'associated', question: 'What else are you experiencing?', options: [opt('none', 'None'), opt('cough', 'Cough / cold'), opt('bodyache', 'Body ache'), opt('throat', 'Throat pain')] },
      { key: 'chills', question: 'Are you having chills or sweating?', options: [opt('yes', 'Yes'), opt('no', 'No')] },
    ],
    summarize(db, a) {
      const urgent = a.temp === 'above102' || a.duration === '3d';
      const lines = [
        `Thanks — fever for ${a.duration === 'today' ? 'less than a day' : a.duration === '1-2d' ? '1–2 days' : '3 or more days'}${a.temp !== 'unknown' ? `, temperature around ${a.temp} °F` : ''}, with ${a.associated === 'none' ? 'no other major symptoms' : a.associated} and ${a.chills === 'yes' ? 'chills/sweating' : 'no chills'}.`,
        '',
      ];
      if (urgent) lines.push('Fever that is above 102 °F or lasting 3+ days should be evaluated by a doctor promptly — please visit the OPD or Emergency today rather than waiting at home.');
      else lines.push('Rest, drink adequate fluids, and monitor your temperature. If fever crosses 102 °F, persists beyond 2–3 days, or new symptoms appear, please get evaluated at the hospital the same day.');
      lines.push('', `Suggested first point of contact: General Medicine OPD (Ground Floor) — timings ${db.hospital.opdTimings}. For breathlessness, confusion or uncontrolled high fever, go straight to Emergency (24x7, ${db.hospital.emergencyPhone}).`, DISCLAIMER);
      return { text: lines.join('\n'), departmentId: 'dept-med', doctorId: 'doc-iyer', emergency: urgent };
    },
  },
  headache: {
    label: 'Headache',
    triggers: [/headache|sir\s*dard|sar\s*dard|migraine/i],
    steps: [
      { key: 'location', question: 'Where do you feel the headache?', options: [opt('one-side', 'One side of the head'), opt('both', 'Both sides'), opt('forehead', 'Forehead'), opt('back', 'Back of the head')] },
      { key: 'duration', question: 'How long has the headache lasted?', options: [opt('hours', 'A few hours'), opt('today', 'Since today'), opt('2-3d', '2–3 days'), opt('regular', 'It keeps coming back')] },
      { key: 'severity', question: 'How severe is it?', options: [opt('mild', 'Mild'), opt('moderate', 'Moderate'), opt('severe', 'Severe')] },
      { key: 'associated', question: 'Are you experiencing any of these with it?', options: [opt('none', 'None'), opt('nausea', 'Nausea / vomiting'), opt('vision', 'Vision changes'), opt('neck', 'Neck stiffness')] },
    ],
    summarize(db, a) {
      const urgent = a.associated === 'vision' || a.associated === 'neck' || (a.severity === 'severe' && a.associated !== 'none');
      const lines = [`Summary: headache (${a.location}), duration ${a.duration}, severity ${a.severity}${a.associated !== 'none' ? `, with ${a.associated}` : ''}.`, ''];
      if (urgent) lines.push('⚠ Headache with vision changes / neck stiffness / severe intensity needs same-day medical evaluation. Please visit Emergency (24x7, ' + db.hospital.emergencyPhone + ') today.');
      else lines.push('Rest in a quiet, dim room and stay hydrated. If it persists beyond a day, keeps recurring, or worsens, please consult a doctor.');
      lines.push('', 'Suggested department: Neurology (Main Block, Wing A, 3rd Floor) — Dr. Meera Patel consults Mon–Sat mornings (Thu off). ' + DISCLAIMER);
      return { text: lines.join('\n'), departmentId: 'dept-neuro', doctorId: 'doc-patel', emergency: urgent };
    },
  },
  chest: {
    label: 'Chest discomfort',
    triggers: [/chest\s*pain|chest\s*discomfort|seene\s*mein\s*dard|heart\s*pain/i],
    steps: [
      {
        key: 'now', question: 'Is the chest discomfort happening right now, and how severe is it?',
        options: [opt('severe-now', 'Severe — happening right now'), opt('mild-now', 'Mild — happening right now'), opt('earlier', 'It happened earlier, not now')],
        finalizeIf: (a) => a.now === 'severe-now',
      },
      {
        key: 'associated', question: 'Are you also experiencing breathlessness or sweating?',
        options: [opt('yes', 'Yes'), opt('no', 'No')],
        finalizeIf: (a) => a.associated === 'yes',
      },
      {
        key: 'radiation', question: 'Does the discomfort spread anywhere (left arm, jaw or back)?',
        options: [opt('arm-jaw', 'Yes — towards left arm / jaw'), opt('back', 'Towards the back'), opt('none', 'No spread')],
      },
    ],
    summarize(db, a) {
      const emergency = a.now === 'severe-now' || a.associated === 'yes' || a.radiation === 'arm-jaw';
      const lines = [
        '⚠ Chest discomfort can be serious, so treat this as urgent.',
        '',
        emergency
          ? `Please do not drive yourself. Call Emergency now: ${db.hospital.emergencyPhone} or come straight to the Emergency Department (Ground Floor). Sit down and rest while help arrives, and unlock the door so staff can reach you.`
          : `Even though it is not happening right now, chest discomfort should be evaluated by a doctor today. Cardiology OPD (Dr. Rajesh Sharma, 2nd Floor, Wing A) is open Mon–Sat 10 AM–2 PM; outside these hours, visit Emergency (24x7).`,
        '',
        DISCLAIMER,
      ];
      return { text: lines.join('\n'), departmentId: 'dept-cardio', doctorId: 'doc-sharma', emergency: true };
    },
  },
  cough: {
    label: 'Cough / breathing issue',
    triggers: [/cough|khansi|breathless|breathing\s*problem|saans/i],
    steps: [
      { key: 'duration', question: 'How long have you had the cough?', options: [opt('lt3d', 'Less than 3 days'), opt('3-7d', '3–7 days'), opt('1-3w', '1–3 weeks'), opt('gt3w', 'More than 3 weeks')] },
      { key: 'type', question: 'What kind of cough is it?', options: [opt('dry', 'Dry cough'), opt('wet', 'Wet / with mucus')] },
      { key: 'fever', question: 'Do you have fever with it?', options: [opt('yes', 'Yes'), opt('no', 'No')] },
      { key: 'breathlessness', question: 'Are you experiencing breathlessness?', options: [opt('yes', 'Yes'), opt('no', 'No')] },
    ],
    summarize(db, a) {
      const urgent = a.breathlessness === 'yes' || a.duration === 'gt3w';
      const lines = [`Summary: ${a.type} cough for ${a.duration}${a.fever === 'yes' ? ', with fever' : ''}${a.breathlessness === 'yes' ? ', with breathlessness' : ''}.`, ''];
      if (a.breathlessness === 'yes') lines.push(`⚠ Breathlessness needs prompt evaluation — please visit Emergency (24x7, ${db.hospital.emergencyPhone}) today.`);
      else if (urgent) lines.push('A cough lasting over 3 weeks should be evaluated by a doctor — please book an OPD visit this week.');
      else lines.push('Steam inhalation and warm fluids usually soothe a short-term cough. Avoid over-the-counter antibiotics; see a doctor if fever develops or it does not settle in a few days.');
      lines.push('', `Suggested department: General Medicine OPD (Ground Floor), ${db.hospital.opdTimings}. ` + DISCLAIMER);
      return { text: lines.join('\n'), departmentId: 'dept-med', doctorId: 'doc-iyer', emergency: urgent };
    },
  },
};

function labelOf(step, optionId) {
  return step?.options?.find((o) => o.id === optionId)?.label?.replace(/^\d+\.\s*/, '') || optionId || '';
}

export function emergencyBanner(db) {
  return {
    text:
      `⚠ This sounds urgent. Please contact Emergency immediately: ${db.hospital.emergencyPhone} (24x7), or reach the Emergency Department (Ground Floor, independent entry) right away. If you cannot travel, call for an ambulance (${db.hospital.ambulancePhone}).\n\n` +
      'While waiting: sit or lie down, do not drive yourself, and unlock your door so help can reach you.\n\n' + DISCLAIMER,
    emergency: true,
  };
}

const HARD_EMERGENCY = [
  /chest\s*(pain|discomfort).*(sweat|breathless|unconscious|left arm|jaw)/i,
  /(sweat|breathless).*(chest|seene)/i,
  /unconscious|became unconscious|collapsed/i,
  /vomiting blood|blood in vomit|khoon.*ulti|ulti.*khoon/i,
  /severe bleeding|heavy bleeding|bahut khoon/i,
  /suicidal|self.?harm/i,
];

function startMcq(db, topicKey, userKey, conversationId) {
  const topic = MCQ_TOPICS[topicKey];
  const flowId = newId('flow');
  db.mcqSessions[flowId] = {
    id: flowId, topic: topicKey, userKey, conversationId,
    stepIndex: 0, answers: {}, status: 'active', createdAt: Date.now(), updatedAt: Date.now(),
  };
  const step = topic.steps[0];
  return {
    text: `I'm sorry you're going through this. I can help you reach the right department — may I ask a few quick questions? One at a time.\n\n${step.question}`,
    mcq: { flowId, topic: topicKey, stepIndex: 0, totalSteps: topic.steps.length, question: step.question, options: step.options },
    source: 'mcq',
  };
}

function advanceMcq(db, action) {
  // action: { flowId, optionId, stepIndex? } or { flowId, restartFromStep, optionId }
  const session = db.mcqSessions[action.flowId];
  if (!session || session.status !== 'active') return null;
  const topic = MCQ_TOPICS[session.topic];
  if (!topic) return null;
  if (typeof action.restartFromStep === 'number') {
    session.stepIndex = action.restartFromStep;
    // clear answers from that step onwards
    for (let i = action.restartFromStep; i < topic.steps.length; i++) delete session.answers[topic.steps[i].key];
  }
  const step = topic.steps[session.stepIndex];
  if (!step) return null;
  if (action.optionId && !step.options.some((o) => o.id === action.optionId)) return null;
  if (action.optionId) session.answers[step.key] = action.optionId;
  session.updatedAt = Date.now();

  const idx = session.stepIndex;
  const shouldFinalize = (typeof step.finalizeIf === 'function' && step.finalizeIf(session.answers)) || idx >= topic.steps.length - 1;
  if (shouldFinalize) {
    const { text, ...rest } = topic.summarize(db, session.answers);
    session.status = 'completed';
    return { text, source: 'mcq', mcqDone: { topic: session.topic, answers: { ...session.answers } }, ...rest };
  }
  session.stepIndex = idx + 1;
  const next = topic.steps[session.stepIndex];
  return {
    text: next.question,
    mcq: { flowId: session.id, topic: session.topic, stepIndex: session.stepIndex, totalSteps: topic.steps.length, question: next.question, options: next.options },
    source: 'mcq',
  };
}

function genericSymptomMcq(db, userKey, conversationId) {
  const flowId = newId('flow');
  db.mcqSessions[flowId] = { id: flowId, topic: 'generic', userKey, conversationId, stepIndex: 0, answers: {}, status: 'active', createdAt: Date.now(), updatedAt: Date.now() };
  return {
    text: 'Could you tell me a little more so I can guide you correctly? What kind of problem are you facing?',
    mcq: {
      flowId, topic: 'generic', stepIndex: 0, totalSteps: 1,
      question: 'What kind of problem are you facing?',
      options: [
        opt('abdominal', 'Stomach / abdominal pain'),
        opt('fever', 'Fever'),
        opt('headache', 'Headache'),
        opt('chest', 'Chest discomfort'),
        opt('cough', 'Cough / breathing issue'),
        opt('other', 'Something else — I will type below'),
      ],
    },
    source: 'mcq',
  };
}

function advanceGeneric(db, action) {
  const session = db.mcqSessions[action.flowId];
  if (!session) return null;
  session.status = 'completed';
  const choice = action.optionId;
  if (MCQ_TOPICS[choice]) return startMcq(db, choice, session.userKey, session.conversationId);
  return {
    text: `No problem — please describe your problem in your own words, and I will guide you to the right department. For anything urgent, Emergency is open 24x7 (${db.hospital.emergencyPhone}).\n\n${DISCLAIMER}`,
    source: 'mcq',
  };
}

// ------------------------------------------------------------- DB retrieval
const includesAny = (text, words) => words.some((w) => text.includes(w));

function doctorLine(db, d) {
  const a = availabilityOn(d, new Date().toISOString().slice(0, 10));
  const dept = db.departments.find((x) => x.id === d.departmentId);
  return `• ${d.name} — ${d.specialization} (${dept?.name || ''}), ${d.qualification}. Fee ${inr(d.fee)}. ${d.roomNo}. ${d.experienceYears} yrs experience.${a.available ? ` Available today: ${a.hours}` : ` Today: not available${a.reason}`}`;
}

function findDoctors(db, q) {
  const t = q.toLowerCase();
  return db.doctors.filter((d) =>
    `${d.name} ${d.specialization} ${db.departments.find((x) => x.id === d.departmentId)?.name || ''}`.toLowerCase()
      .split(/\s+/).some((w) => w.length > 3 && t.includes(w.replace(/^dr\.?$/, ''))) ||
    t.includes(d.name.toLowerCase().replace('dr. ', '')) ||
    t.includes(d.specialization.toLowerCase()),
  );
}

function recentUserContext(db, userKey, conversationId) {
  const msgs = [];
  for (const c of db.conversations) {
    if (c.userKey !== userKey || c.id === conversationId) continue;
    for (const m of c.messages) if (m.role === 'user') msgs.push({ text: m.text, at: m.at });
  }
  return msgs.sort((a, b) => b.at - a.at).slice(0, 8).reverse();
}

function doctorById(db, id) { return db.doctors.find((d) => d.id === id); }

function deptOf(db, d) { return db.departments.find((x) => x.id === d?.departmentId); }

// Server-side OpenRouter (key never reaches the browser).
async function callOpenRouter(contextPack, userText, recent) {
  const key = process.env.OPENROUTER_API_KEY;
  if (!key) return null;
  const model = process.env.OPENROUTER_MODEL || 'openai/gpt-4o-mini';
  const system = [
    'You are Aarogya, the hospital AI assistant of AarogyaCare Multi-Speciality Hospital.',
    'Answer ONLY using the hospital facts provided below. If a fact is not provided, say you do not have that information in hospital records and suggest contacting the hospital — never invent doctors, timings, fees, medicines or availability.',
    'Medical safety: never diagnose a disease, never prescribe or change medicine dosage, and never advise stopping prescribed medication. Dosage may only be quoted from a verified prescription in the context. For serious symptoms, advise Emergency care.',
    'End with: "' + DISCLAIMER + '"',
    '',
    'HOSPITAL FACTS:',
    contextPack,
  ].join('\n');
  const messages = [
    { role: 'system', content: system },
    ...recent.slice(-4).map((m) => ({ role: 'user', content: m.text })),
    { role: 'user', content: userText },
  ];
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}`, 'X-Title': 'AarogyaCare Hospital Assistant' },
      body: JSON.stringify({ model, messages, stream: false, usage: { include: true } }),
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (!res.ok) throw new Error(`OpenRouter HTTP ${res.status}`);
    const j = await res.json();
    const text = j?.choices?.[0]?.message?.content?.trim();
    if (!text) throw new Error('Empty completion');
    const u = j.usage || {};
    return {
      text, model: j.model || model,
      usage: { promptTokens: u.prompt_tokens ?? null, completionTokens: u.completion_tokens ?? null, totalTokens: u.total_tokens ?? null, cost: typeof u.cost === 'number' ? u.cost : null },
    };
  } catch (e) {
    clearTimeout(timer);
    return { error: e?.message || String(e) };
  }
}

function contextPack(db, q) {
  const t = q.toLowerCase();
  const parts = [
    `Hospital: ${db.hospital.name}, ${db.hospital.address}. Phone ${db.hospital.phone}, Emergency ${db.hospital.emergencyPhone}. OPD: ${db.hospital.opdTimings}. Visiting hours: ${db.hospital.visitingHours}.`,
    'Doctors:\n' + db.doctors.map((d) => `- ${d.name}, ${d.specialization}, fee ${inr(d.fee)}, joined ${d.joiningDate}, schedule ${Object.entries(d.schedule).map(([k, v]) => `${k} ${v}`).join(', ')}, leave: ${d.leaveFrom ? `${d.leaveFrom} to ${d.leaveTo}` : 'none scheduled'}`).join('\n'),
    'Departments:\n' + db.departments.map((x) => `- ${x.name} at ${x.location}, ${x.floor}`).join('\n'),
    'Rooms:\n' + db.rooms.map((r) => `- ${r.type} (${r.ward}): ${r.totalBeds - r.occupiedBeds} of ${r.totalBeds} beds free, ${inr(r.chargePerDay)}/day`).join('\n'),
    'Medicines (examples):\n' + db.medicines.slice(0, 20).map((m) => `- ${m.name} ${inr(m.price)}, stock ${m.stock}, ${m.rxRequired ? 'prescription required' : 'no prescription needed'}, at ${m.location}`).join('\n'),
    'Lab tests:\n' + db.labTests.map((l) => `- ${l.name} ${inr(l.price)}, report in ~${l.reportHours}h${l.fasting ? ', fasting required' : ''}`).join('\n'),
    'Charges:\n' + db.charges.map((c) => `- ${c.service}: ${inr(c.price)}`).join('\n'),
  ];
  return parts.join('\n\n');
}

// --------------------------------------------------------------- main entry
/**
 * answerChat(db, ctx) -> { text, source, status?, mcq?, emergency?, departmentId?, doctorId?, model?, usage?, error?, fallthrough? }
 * ctx: { user|null, userKey, conversationId, message, mcqAction? }
 */
export async function answerChat(db, ctx) {
  const { user, userKey, conversationId } = ctx;
  const role = user?.role || 'guest';
  const roleLabel = role === 'guest' ? 'guest' : role;
  const raw = String(ctx.message || '').trim();
  const t = raw.toLowerCase();

  // 1) MCQ option selection / restart
  if (ctx.mcqAction) {
    const flowId = ctx.mcqAction.flowId;
    const session = flowId ? db.mcqSessions[flowId] : null;
    if (session?.topic === 'generic') {
      const r = advanceGeneric(db, ctx.mcqAction);
      if (r) return { ...r, status: 'answered' };
    }
    const r = advanceMcq(db, ctx.mcqAction);
    if (r) return { ...r, status: 'answered' };
    return { text: 'That question session has expired — please describe your problem again and I will restart the questions.', source: 'mcq', status: 'answered' };
  }

  // 2) Hard emergency phrasing
  if (HARD_EMERGENCY.some((re) => re.test(raw))) {
    return { ...emergencyBanner(db), source: 'db', status: 'answered' };
  }

  // 3) Sensitive / admin-only topics — enforced by role, never by UI alone549
  if (/(salary|payroll|monthly pay|staff pay|employee salary|hospital revenue|profit|financial report|collection report|surgery profit)/i.test(raw)) {
    if (role !== 'admin') {
      return { text: `Sorry, this information is not available for ${roleLabel} accounts. Salary and hospital financials are restricted to authorized administrators.`, source: 'blocked', status: 'blocked' };
    }
    const total = db.doctors.reduce((s, d) => s + (d.salaryMonthly || 0), 0);
    return {
      text: `Admin view — doctor salaries (registered in the hospital database):\n${db.doctors.map((d) => `• ${d.name}: ${inr(d.salaryMonthly)}/month`).join('\n')}\n\nTotal monthly doctor payroll: ${inr(total)}.`,
      source: 'db', status: 'answered',
    };
  }
  if (/(total billing|billing collection|revenue this month)/i.test(raw)) {
    if (role !== 'admin') return { text: `Sorry, this information is not available for ${roleLabel} accounts. Aggregate billing figures are restricted to administrators.`, source: 'blocked', status: 'blocked' };
    const paid = db.billing.filter((b) => b.status === 'Paid').reduce((s, b) => s + b.amount, 0);
    const pending = db.billing.filter((b) => b.status !== 'Paid').reduce((s, b) => s + b.amount, 0);
    return { text: `Admin view — billing summary from records: collected ${inr(paid)}, pending ${inr(pending)} across ${db.billing.length} seeded bill entries. (See Admin Dashboard → Billing for live data.)`, source: 'db', status: 'answered' };
  }

  // 4) Verified knowledge base (incl. admin-corrected answers)
  {
    const words = t.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w.length > 3);
    let best = null;
    for (const kb of db.knowledgeBase) {
      const qw = kb.question.toLowerCase().replace(/[^a-z0-9 ]/g, ' ').split(/\s+/);
      const score = words.filter((w) => qw.includes(w)).length;
      if (score >= 3 && (!best || score > best.score)) best = { kb, score };
    }
    if (best) return { text: best.kb.answer, source: 'db', status: 'answered' };
  }

  // 5) Own-data queries (role-scoped)
  const todayISO = new Date().toISOString().slice(0, 10);
  const aptMatch = /APT-\d{4}-\d+/i.exec(raw);
  if (aptMatch) {
    const apt = db.appointments.find((a) => a.id.toUpperCase() === aptMatch[0].toUpperCase());
    if (!apt) return { text: `I could not find an appointment with ID ${aptMatch[0].toUpperCase()} in hospital records. Please check the ID on your confirmation.`, source: 'db', status: 'unanswered' };
    const doc = doctorById(db, apt.doctorId);
    return { text: `Appointment ${apt.id}: ${apt.status} with ${doc?.name || 'your doctor'} on ${apt.date} at ${apt.timeSlot}. Reason: ${apt.reason || '—'}. Please arrive 15 minutes early.`, source: 'db', status: 'answered' };
  }
  if (/(my appointment|meri appointment|appointment status|kab hai meri)/i.test(raw)) {
    if (!user) return { text: 'Please log in (or use "Track Appointment" with your Appointment ID) to see your appointment status privately. I cannot show personal appointment details to a guest session.', source: 'db', status: 'answered' };
    const mine = user.role === 'doctor'
      ? db.appointments.filter((a) => a.doctorId === user.doctorId)
      : user.role === 'admin'
        ? db.appointments
        : db.appointments.filter((a) => a.userId === user.id || (user.patientId && a.patientId === user.patientId));
    if (!mine.length) return { text: 'You have no appointments on record yet. You can book one from the "Book Appointment" section.', source: 'db', status: 'answered' };
    return { text: 'Your appointments:\n' + mine.slice(0, 5).map((a) => `• ${a.id} — ${doctorById(db, a.doctorId)?.name || ''} on ${a.date} (${a.timeSlot}) · ${a.status}`).join('\n'), source: 'db', status: 'answered' };
  }
  if (/(my prescription|my medicine|meri dawai|prescribed medicine|dosage|dose kitni|dawai kab|kab leni hai)/i.test(raw)) {
    if (!user || user.role === 'guest') return { text: 'Medicine dosage can only be shown from your verified prescription. Please log in with your patient account, or ask at Pharmacy Counter B with your prescription. I cannot suggest dosage on my own.', source: 'db', status: 'answered' };
    let rxs = [];
    if (user.role === 'patient') rxs = db.prescriptions.filter((p) => p.patientId === user.patientId || p.userId === user.id);
    else if (user.role === 'doctor') rxs = db.prescriptions.filter((p) => p.doctorId === user.doctorId);
    else rxs = db.prescriptions;
    if (!rxs.length) return { text: 'No prescription is on record for your account. If a doctor prescribed medicine in person, it will appear here after it is recorded.', source: 'db', status: 'answered' };
    const rx = rxs[rxs.length - 1];
    return {
      text: `From your verified prescription (${rx.id}, ${rx.date}, by ${doctorById(db, rx.doctorId)?.name || 'treating doctor'}):\n${rx.medicines.map((m) => `• ${m.name} — ${m.dosage}, ${m.timing}, for ${m.duration}${m.note ? ` (${m.note})` : ''}`).join('\n')}\nAdvice: ${rx.advice}\n\nPlease take medicines exactly as prescribed and never stop a prescribed medicine without consulting your doctor.`,
      source: 'db', status: 'answered',
    };
  }
  if (/(my bill|my billing|bill kitna|kitna bill)/i.test(raw)) {
    if (role === 'patient' && user?.patientId) {
      const bills = db.billing.filter((b) => b.patientId === user.patientId);
      if (!bills.length) return { text: 'No billing entries are on record for your Patient ID yet.', source: 'db', status: 'answered' };
      return { text: 'Your billing records:\n' + bills.map((b) => `• ${b.date} — ${b.description}: ${inr(b.amount)} (${b.status})`).join('\n') + `\n\nTotal: ${inr(bills.reduce((s, b) => s + b.amount, 0))}. For queries, Billing Counter (Ground Floor) can help.`, source: 'db', status: 'answered' };
    }
    if (role === 'admin') return { text: 'Admin: open the Admin Dashboard → Billing section for aggregate figures. Individual patient bills are listed per Patient ID there.', source: 'db', status: 'answered' };
    return { text: 'Billing details are private to the patient account. Please log in as the patient to view your own bills.', source: 'db', status: 'answered' };
  }

  // 6) Symptom statements -> MCQ intake (before generic LLM so flows stay guided)
  for (const [key, topic] of Object.entries(MCQ_TOPICS)) {
    if (topic.triggers.some((re) => re.test(raw))) {
      if (key === 'chest') {
        // Chest symptoms always begin with the severity/red-flag question.
        return { ...startMcq(db, 'chest', userKey, conversationId), status: 'answered' };
      }
      return { ...startMcq(db, key, userKey, conversationId), status: 'answered' };
    }
  }

  // 7) Direct hospital fact intents
  // emergency contacts / visiting / OPD timings / admission / helpdesk
  if (/(emergency number|emergency contact|ambulance|emergency me|helpdesk|helpline)/i.test(raw)) {
    return { text: `Emergency: ${db.hospital.emergencyPhone} (24x7) · Ambulance: ${db.hospital.ambulancePhone} · Hospital: ${db.hospital.phone}. Emergency Department is on the Ground Floor with a separate entrance.`, source: 'db', status: 'answered' };
  }
  if (/(visiting hour|visiting time|meet.*patient|mulakat)/i.test(raw)) {
    return { text: `Visiting hours: ${db.hospital.visitingHours}. General OPD hours: ${db.hospital.opdTimings}.`, source: 'db', status: 'answered' };
  }
  if (/(opd timing|opd kab|clinic timing|hospital timing|khula|band kab)/i.test(raw)) {
    return { text: `OPD timings: ${db.hospital.opdTimings}. Emergency, ICU, Central Lab and Pharmacy run 24x7.\n\n${db.hospital.description}`, source: 'db', status: 'answered' };
  }
  if (/(admission|admit hona|register.*patient|patient registration|naya patient)/i.test(raw) && !/(fees|doctor)/i.test(raw)) {
    return { text: `Patient registration: ${db.hospital.registrationProcedure}\n\nAdmission: ${db.hospital.admissionProcedure}`, source: 'db', status: 'answered' };
  }
  if (/(documents.*admission|admission.*document|required.*admission)/i.test(raw)) {
    const kb = db.knowledgeBase.find((k) => k.id === 'kb-admission');
    return { text: kb?.answer || db.hospital.admissionProcedure, source: 'db', status: 'answered' };
  }

  // doctors: list / by department / by name / availability / joining / leave / fee
  const wantsDoctors = /(doctor|specialist|consult)/i.test(raw);
  const wantsAvailability = /(available|arrival|aayenge|aayega|timing|schedule|kab aate|join|leave|chhutti|off hai)/i.test(raw);
  if (wantsDoctors || wantsAvailability) {
    const matched = findDoctors(db, raw);
    if (matched.length) {
      const d = matched[0];
      const dept = deptOf(db, d);
      const isFeeQ = /(fee|charge|kitna|consultation cost)/i.test(raw);
      const isJoinQ = /(join|kab se|since)/i.test(raw);
      const isLeaveQ = /(leave|chhutti|off|vacation)/i.test(raw);
      if (isFeeQ) return { text: `${d.name} (${d.specialization}) consultation fee: ${inr(d.fee)}. ${dept ? `${dept.name} is located at ${dept.location}, ${dept.floor}.` : ''}`, source: 'db', status: 'answered', doctorId: d.id };
      if (isJoinQ) return { text: `${d.name} joined AarogyaCare on ${d.joiningDate} and has ${d.experienceYears} years of experience. Qualification: ${d.qualification}.`, source: 'db', status: 'answered', doctorId: d.id };
      if (isLeaveQ) return { text: d.leaveFrom ? `${d.name} is on planned leave from ${d.leaveFrom} to ${d.leaveTo}. Please book with another ${dept?.name || 'specialist'} or choose a date after ${d.leaveTo}.` : `${d.name} has no leave scheduled in current records. Weekly schedule: available as listed in the Doctor Directory.`, source: 'db', status: 'answered', doctorId: d.id };
      return {
        text: `${doctorLine(db, d)}\nJoined: ${d.joiningDate}.${d.leaveFrom ? ` Planned leave: ${d.leaveFrom} to ${d.leaveTo}.` : ''}\n${d.bio}`,
        source: 'db', status: 'answered', doctorId: d.id, departmentId: d.departmentId,
      };
    }
    const deptHit = db.departments.find((x) => t.includes(x.name.toLowerCase()) || t.includes(x.name.toLowerCase().split(' ')[0]));
    if (deptHit) {
      const docs = db.doctors.filter((d) => d.departmentId === deptHit.id);
      return {
        text: `${deptHit.name} (${deptHit.location}, ${deptHit.floor}; helpline ${deptHit.phone}):\n${docs.map((d) => doctorLine(db, d)).join('\n') || '• No doctor listed right now.'}\n${deptHit.description}`,
        source: 'db', status: 'answered', departmentId: deptHit.id,
      };
    }
    if (/(which doctor|list.*doctor|all doctor|sabhi doctor|doctors available|doctor available)/i.test(raw)) {
      const all = db.doctors.map((d) => doctorLine(db, d)).join('\n');
      return { text: `Doctors at AarogyaCare today:\n${all}\n\nTell me a department or doctor name for timings and fees.`, source: 'db', status: 'answered' };
    }
    if (wantsDoctors) {
      return { text: 'I can help with that — which specialist or department do you need? For example: "Cardiology doctor fee", "Dr. Mehta timing", or "Pediatrics doctor available today?" You can also open the Doctor Directory.', source: 'db', status: 'answered' };
    }
  }

  // departments & locations
  if (/(department|where is|kahan hai|location|floor|wing)/i.test(raw)) {
    const hit = db.departments.find((x) => t.includes(x.name.toLowerCase().split(' ')[0]) && x.name.toLowerCase().split(' ')[0].length > 3);
    if (hit) return { text: `${hit.name} is located at ${hit.location}, ${hit.floor} (contact ${hit.phone}). ${hit.description}`, source: 'db', status: 'answered', departmentId: hit.id };
    return { text: 'Departments:\n' + db.departments.map((x) => `• ${x.name} — ${x.location}, ${x.floor}`).join('\n'), source: 'db', status: 'answered' };
  }

  // beds / rooms
  if (/(bed|room|ward|icu bed|availability of bed|khali bed)/i.test(raw)) {
    const lines = db.rooms.map((r) => `• ${r.type} (${r.ward}): ${r.totalBeds - r.occupiedBeds} of ${r.totalBeds} beds free — ${inr(r.chargePerDay)}/day`).join('\n');
    return { text: `Current room & bed availability (live from hospital records):\n${lines}\n\nFor admission enquiries call ${db.hospital.phone} or visit the Admission Desk (Ground Floor).`, source: 'db', status: 'answered' };
  }

  // medicines & pharmacy
  if (/(medicine|dawai|pharmacy|tablet|stock|available.*medicine|is .* available)/i.test(raw)) {
    const medHit = db.medicines.find((m) => t.includes(m.name.toLowerCase().split(' ')[0]) || t.includes(m.generic.toLowerCase()));
    if (medHit) {
      return {
        text: `${medHit.name} (${medHit.generic}, ${medHit.strength}): ${inr(medHit.price)} at ${medHit.location}. Stock: ${medHit.stock > 0 ? `${medHit.stock} units available` : 'currently out of stock'}.${medHit.rxRequired ? ' Prescription is required — please carry a valid prescription; our pharmacist will guide dosage exactly as prescribed.' : ''}`,
        source: 'db', status: 'answered',
      };
    }
    return {
      text: `Pharmacy is open 24x7 (main counter Ground Floor; prescription medicines at Counter B). Some medicines in stock right now:\n${db.medicines.slice(0, 8).map((m) => `• ${m.name} — ${inr(m.price)}${m.rxRequired ? ' (Rx required)' : ''}`).join('\n')}\n\nTell me a medicine name and I will check its stock and price. I cannot suggest dosage — that comes only from your doctor's prescription.`,
      source: 'db', status: 'answered',
    };
  }

  // lab tests & reports
  if (/(lab test|blood test|report|test price|x-ray|mri|ct scan|ecg| जांच|janch)/i.test(raw)) {
    const hit = db.labTests.find((l) => l.name.toLowerCase().split(/[\s(]/).some((w) => w.length > 3 && t.includes(w)));
    if (hit) return { text: `${hit.name}: ${inr(hit.price)}, report in ~${hit.reportHours} hour(s)${hit.fasting ? ', fasting required' : ''}. ${hit.location}.`, source: 'db', status: 'answered' };
    return { text: 'Lab & diagnostic services:\n' + db.labTests.map((l) => `• ${l.name} — ${inr(l.price)}, report ~${l.reportHours}h${l.fasting ? ' (fasting)' : ''}`).join('\n') + '\n\nReports can be collected from the Central Lab counter with your receipt.', source: 'db', status: 'answered' };
  }

  // charges & fees (general)
  if (/(charges|fees|price|cost|kitna lagega|bill kitna|consultation fee)/i.test(raw)) {
    return {
      text: `Hospital charges:\n${db.charges.map((c) => `• ${c.service}: ${inr(c.price)}${c.note ? ` (${c.note})` : ''}`).join('\n')}\nDoctor consultation fees vary by specialist (₹500–₹1,000) — ask me "Dr. Sharma fee" or check the Doctor Directory. Billing Counter is on the Ground Floor (cash/card/UPI).`,
      source: 'db', status: 'answered',
    };
  }

  // billing & payment (generic)
  if (/(billing|payment|pay|insurance|tpa|claim)/i.test(raw)) {
    return { text: `${db.hospital.billingInfo}\n\n${DISCLAIMER}`, source: 'db', status: 'answered' };
  }

  // appointment booking intent -> guide to form (still an answer, not dead-end)
  if (/(book.*appointment|appointment.*book|appointment chahiye|doctor se milna)/i.test(raw)) {
    return {
      text: `Please sign in first, then book from the "Book Appointment" section — pick a doctor and a time slot. Booking by phone: ${db.hospital.phone}. OPD desk (Ground Floor) timings: ${db.hospital.opdTimings}.`,
      source: 'db', status: 'answered', actions: [{ label: 'Book Appointment', section: 'book-appointment' }],
    };
  }
  if (/(register|registration|naya patient|patient id)/i.test(raw)) {
    return { text: `${db.hospital.registrationProcedure}\n\nYou can register now from the "Patient Registration" section.`, source: 'db', status: 'answered', actions: [{ label: 'Register Patient', section: 'register' }] };
  }

  // identity / hospital intro
  if (/(who are you|what.*your name|tumhara naam|aap kaun)/i.test(raw)) {
    return { text: `I am Aarogya, the AI hospital assistant of ${db.hospital.name} (${db.hospital.address}). I can help with doctors & timings, appointments, beds, lab tests, pharmacy stock, charges and finding the right department. ${DISCLAIMER}`, source: 'db', status: 'answered' };
  }

  // vague follow-up with cross-conversation memory
  if (/(kya karna chahiye|ab kya|what should i do|uska kya|now what|what next|theek hoga|kab theek|mujhe kya karna)/i.test(raw)) {
    const recent = recentUserContext(db, userKey, conversationId);
    const symptomWord = recent.find((m) => Object.values(MCQ_TOPICS).some((tp) => tp.triggers.some((re) => re.test(m.text))));
    if (symptomWord) {
      return {
        text: `Based on what you mentioned in our earlier conversation ("${symptomWord.text.slice(0, 120)}"), the safest next step is a doctor evaluation rather than self-medication. If symptoms are worsening or severe, go to Emergency (24x7, ${db.hospital.emergencyPhone}). Otherwise, please book an OPD visit — tell me the symptom again and I will ask a few questions and suggest the right department.\n\n${DISCLAIMER}`,
        source: 'db', status: 'answered',
      };
    }
    return { text: `I want to guide you correctly — please tell me your main symptom in one line (for example "pet mein dard ho raha hai" or "mujhe fever hai"), and I will ask a few short questions and suggest the right department.\n\n${DISCLAIMER}`, source: 'db', status: 'answered' };
  }

  // generic health complaint without a matched topic -> generic MCQ
  if (/(dard|pain|takleef|problem hai|bimar|ill|unwell|thakan|kamzori|dizziness|chakkar|ulti|vomiting|loose motion|diarrhea|constipation)/i.test(raw)) {
    return { ...genericSymptomMcq(db, userKey, conversationId), status: 'answered' };
  }

  // LLM path (server-side key only)
  const llm = await callOpenRouter(contextPack(db, raw), raw, recentUserContext(db, userKey, conversationId));
  if (llm && llm.text) {
    return { text: llm.text, source: 'llm', status: 'answered', model: llm.model, usage: llm.usage };
  }
  if (llm && llm.error) {
    // record failure upstream; hospital-ish questions get an honest unanswered reply
    const hospitalish = /(hospital|doctor|appointment|patient|medicine|lab|bed|fee|charge|emergency|department|opd|ward|pharmacy)/i.test(raw);
    if (hospitalish) {
      return { text: `I could not find that in the hospital records I can access, and the AI model is currently unavailable (${llm.error}). Please try a doctor/department name, or contact the help desk at ${db.hospital.phone}.`, source: 'llm', status: 'failed', error: llm.error };
    }
    return { fallthrough: true, error: llm.error, status: 'failed' };
  }

  // No LLM configured: hospital-ish = honest unanswered; else let legacy engine answer.
  const hospitalish = /(hospital|doctor|appointment|patient|medicine|lab|bed|fee|charge|emergency|department|opd|ward|pharmacy|bed|report)/i.test(raw);
  if (hospitalish) {
    return {
      text: `I do not have that information in the hospital records I can access (${db.hospital.name}). You can ask me about doctors & timings, department locations, bed availability, lab prices, pharmacy stock, charges, or visiting hours — or call the help desk at ${db.hospital.phone} for anything else.`,
      source: 'db', status: 'unanswered',
    };
  }
  return { fallthrough: true, status: 'unanswered' };
}

export { availabilityOn, weekdayOf };
