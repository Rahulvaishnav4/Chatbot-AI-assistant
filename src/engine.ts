import type { ChatMessage, GraphNode, Memory, RuntimeStats, Settings } from './types';
import { uid } from './store';

/* ================================ identity ================================ */

export const VICTUS_INTRO =
  "I am Aarogya, the AI hospital assistant of AarogyaCare Multi-Speciality Hospital (built on the VICTUS assistant core). I help patients and staff with doctor and department information, appointments, bed availability, lab tests, pharmacy stock, hospital charges and finding the right department. I never diagnose illness or prescribe medicines — dosage comes only from a treating doctor's verified prescription.";

export function modelSummary(s: Settings): string {
  if (!s.configured) return 'Model: Not configured yet (add one in Settings).';
  return [
    `Model: ${s.providerName || 'Custom'} · ${s.model || 'Not set'}`,
    `Context window: ${s.contextWindow > 0 ? s.contextWindow.toLocaleString('en-IN') + ' tokens' : 'Not available'}`,
  ].join('\n');
}

export function whoAreYou(s: Settings): string {
  return [
    "I'm Aarogya — the AI hospital assistant of AarogyaCare Multi-Speciality Hospital (powered by VICTUS).",
    modelSummary(s),
    'I can help with doctors & timings, appointments, beds, lab tests, pharmacy stock and charges, and guide symptoms to the right department with a few questions. Try: “Mere pet mein dard ho raha hai” or “How many ICU beds are free?”',
  ].join('\n\n');
}

export function whatCanYouDo(s: Settings): string {
  return [
    'I can help you with:',
    '• Doctors, departments, timings, fees, joining & leave schedules',
    '• Appointments (Book Appointment section), bed availability, lab tests & reports',
    '• Pharmacy stock and prices (dosage only from your verified prescription)',
    '• Hospital charges, visiting hours and emergency contacts',
    '• Symptom guidance — answer a few MCQs and I will suggest the right department (I never diagnose)',
    '• General chat, web search, documents, calculator, voice and saved memories',
    s.configured ? '' : '\nConnect a model in Settings for full answers to general questions.',
  ].filter(Boolean).join('\n');
}

export function memoryHowItWorks(memories: Memory[]): string {
  return [
    `I have ${memories.length} saved memories, stored locally in this browser.`,
    'Each is labelled confirmed / historical / temporary / assumption, with confidence and source.',
    'Only relevant ones are used in an answer. Edit, delete (with confirmation), search or export them in Memory.',
  ].join('\n\n');
}

/* ================================ retrieval =============================== */

const STOP = new Set('the a an is are was were do does did what who whom when where why how which can you i me my mine your yours and or to of in on for with about tell please explain give show list'.split(' '));

export function keywords(text: string): string[] {
  return text.toLowerCase().replace(/[^a-z0-9\u0900-\u097F\s]/g, ' ').split(/\s+/).filter((w) => w.length > 2 && !STOP.has(w));
}

export function retrieveMemories(query: string, memories: Memory[], limit = 5): Memory[] {
  const kw = keywords(query);
  if (!kw.length) return [];
  return memories
    .map((m) => {
      const hay = `${m.title} ${m.detail} ${m.category}`.toLowerCase();
      const score = kw.reduce((acc, k) => acc + (hay.includes(k) ? 1 : 0), 0);
      return { m, score };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score || b.m.updatedAt - a.m.updatedAt)
    .slice(0, limit)
    .map((x) => x.m);
}

export function retrieveNodes(query: string, nodes: GraphNode[], limit = 4): GraphNode[] {
  const kw = keywords(query);
  if (!kw.length) return [];
  return nodes
    .map((n) => {
      const hay = `${n.label} ${n.detail} ${n.category}`.toLowerCase();
      return { n, score: kw.reduce((a, k) => a + (hay.includes(k) ? 1 : 0), 0) };
    })
    .filter((x) => x.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((x) => x.n);
}

/* =============================== calculator =============================== */
/* Safe recursive-descent evaluator — no eval(). */

export function evaluateExpression(exprRaw: string): number {
  const expr = exprRaw.replace(/×/g, '*').replace(/÷/g, '/').replace(/−/g, '-').replace(/,/g, '').replace(/\s+/g, '');
  if (!expr || !/^[0-9+\-*/().%^eE]+$/.test(expr)) throw new Error('Expression contains unsupported characters.');
  let pos = 0;
  const peek = () => expr[pos];
  const eat = (c: string) => { if (expr[pos] === c) { pos++; return true; } return false; };
  function parseExpr(): number {
    let v = parseTerm();
    while (peek() === '+' || peek() === '-') { const op = expr[pos++]; const r = parseTerm(); v = op === '+' ? v + r : v - r; }
    return v;
  }
  function parseTerm(): number {
    let v = parseFactor();
    while (peek() === '*' || peek() === '/' || peek() === '%') { const op = expr[pos++]; const r = parseFactor(); v = op === '*' ? v * r : op === '/' ? v / r : v % r; }
    return v;
  }
  function parseFactor(): number {
    let v = parseUnary();
    while (peek() === '^') { pos++; v = Math.pow(v, parseUnary()); }
    return v;
  }
  function parseUnary(): number {
    if (eat('-')) return -parseUnary();
    if (eat('+')) return parseUnary();
    return parseAtom();
  }
  function parseAtom(): number {
    if (eat('(')) { const v = parseExpr(); if (!eat(')')) throw new Error('Missing closing parenthesis.'); return v; }
    const m = /^[0-9]*\.?[0-9]+(?:[eE][+-]?[0-9]+)?/.exec(expr.slice(pos));
    if (!m) throw new Error(`Unexpected character at "${expr.slice(pos, pos + 8)}".`);
    pos += m[0].length;
    return parseFloat(m[0]);
  }
  const v = parseExpr();
  if (pos !== expr.length) throw new Error('Could not parse the whole expression.');
  if (!Number.isFinite(v)) throw new Error('Result is not finite (division by zero?).');
  return v;
}

/* ============================ memory extraction =========================== */

export function inferCategory(text: string): Memory['category'] {
  const t = text.toLowerCase();
  if (/project|app|website|built|building|developing/.test(t)) return 'project';
  if (/skill|know|react|typescript|javascript|python|code|coding|programming/.test(t)) return 'skill';
  if (/study|studied|college|university|degree|school|education/.test(t)) return 'education';
  if (/intern|internship/.test(t)) return 'internship';
  if (/prefer|like|style|hindi|hinglish|english/.test(t)) return 'preference';
  if (/goal|dream|want to become|aim/.test(t)) return 'goal';
  if (/webaddicted|creator|content|youtube|instagram|social/.test(t)) return 'creator';
  if (/working on|currently|activity/.test(t)) return 'activity';
  return 'general';
}

export function makeMemory(text: string, source: string, kind: Memory['kind'], confidence: number, category?: Memory['category']): Memory {
  const clean = text.trim().replace(/\.$/, '');
  const temporal: Memory['temporal'] = kind === 'historical' ? 'historical' : kind === 'temporary' ? 'temporary' : 'current';
  return {
    id: uid(),
    title: clean.length > 72 ? clean.slice(0, 72) + '…' : clean,
    detail: clean,
    category: category ?? inferCategory(clean),
    kind, temporal, confidence, source,
    createdAt: Date.now(), updatedAt: Date.now(),
  };
}

export function autoExtract(text: string): string | null {
  const pats: RegExp[] = [
    /i(?:'m| am) (?:currently )?(?:working on|building|developing) (.+)/i,
    /my (?:current )?project is (.+)/i,
    /i (?:really )?(?:prefer|like) (.+)/i,
    /my preferred (?:explanation )?style is (.+)/i,
    /i (?:know|can code in|work with) (.+)/i,
    /i (?:want to|will|am going to) (.+)/i,
  ];
  for (const p of pats) { const m = p.exec(text); if (m) return m[1].trim(); }
  return null;
}

/* ================================ intents ================================= */

export interface IntentResult {
  text: string;
  kind: ChatMessage['kind'];
  saveMemory?: Memory;
  deleteCandidates?: Memory[];
  tools?: string[];
  retrievedIds?: string[];
  needsProvider?: boolean;
  topic?: string;
  hinglishStyle?: boolean;
}

export interface IntentContext {
  settings: Settings;
  memories: Memory[];
  nodes: GraphNode[];
  history: ChatMessage[];
  pastSessions: ChatMessage[][];
}

const has = (t: string, ...ws: string[]) => ws.some((w) => t.includes(w));

export function handleLocalIntent(raw: string, ctx: IntentContext): IntentResult | null {
  const text = raw.trim();
  const t = text.toLowerCase();
  const { settings, memories, nodes, history, pastSessions } = ctx;

  /* --- identity ------------------------------------------------------ */
  if (/\b(who are you|what is your name|your name\??|introduce yourself)\b/.test(t) && !t.includes('rahul')) {
    return { text: whoAreYou(settings), kind: 'greeting' };
  }
  if (/\b(created you|made you|who created|who built you|your creator)\b/.test(t)) {
    return { text: 'Aarogya was built for AarogyaCare Multi-Speciality Hospital on the VICTUS assistant core.', kind: 'answer' };
  }
  if (/\b(whom do you assist|who do you assist|who do you help|assist whom)\b/.test(t)) {
    return { text: "I assist Rahul Vaishnav — personally, educationally, technically and professionally.", kind: 'answer' };
  }
  if (/\b(what (ai )?model|which (ai )?model|model are you|model.*powers|provider)\b/.test(t) && has(t, 'model', 'provider')) {
    return { text: modelSummary(settings) + (settings.configured ? '\n\nIf you change the model in the Model tab, I will report the new one — I always read it live from my runtime configuration.' : '\n\nConfigure a provider in the Model tab and I will report it exactly.'), kind: 'answer' };
  }
  if (/\b(what is your purpose|your purpose|why do you exist)\b/.test(t)) {
    return { text: "To assist patients and staff of AarogyaCare Hospital — quickly answering from hospital records, guiding symptoms to the right department, and helping with appointments and information. Medical decisions always stay with doctors.", kind: 'answer' };
  }
  if (/\b(what can you do|your capabilities|how can you help)\b/.test(t)) {
    return { text: whatCanYouDo(settings), kind: 'answer' };
  }
  if (/\b(how does your memory|how.*memory work)\b/.test(t)) {
    return { text: memoryHowItWorks(memories), kind: 'answer' };
  }

  /* --- who is Rahul / what do you know ------------------------------- */
  if (/\bwho is rahul\b/.test(t) || /\bwhat do you know about (rahul|me|him)\b/.test(t) || /\bwho am i\b/.test(t)) {
    const profile = memories.filter((m) => m.category === 'profile');
    const rel = retrieveMemories(text + ' rahul profile skills projects business', memories, 6);
    const seen = new Set<string>();
    const lines: string[] = [];
    [...profile, ...rel].forEach((m) => {
      if (seen.has(m.id)) return; seen.add(m.id);
      lines.push(`• ${m.title} — ${m.detail} (${m.kind}, source: ${m.source})`);
    });
    const node = nodes.find((n) => n.id === 'personal');
    void node;
    return {
      text: [
        'From my stored personal profile:',
        ...(lines.length ? lines.slice(0, 4) : ['• Rahul Vaishnav — the person I assist. No further details saved yet.']),
      ].join('\n'),
      kind: 'answer', retrievedIds: [...seen],
    };
  }

  /* --- projects -------------------------------------------------------- */
  if (/\bprojects?\b/.test(t) && /\b(what|my|working|current|list)\b/.test(t)) {
    const projects = memories.filter((m) => m.category === 'project' || m.category === 'business');
    const current = projects.filter((m) => m.temporal === 'current');
    const historical = projects.filter((m) => m.temporal !== 'current');
    const node = nodes.find((n) => n.id === 'projects');
    const fmt = (m: Memory) => (m.detail.toLowerCase().startsWith(m.title.toLowerCase()) ? `• ${m.detail}` : `• ${m.title} — ${m.detail}`);
    void node;
    return {
      text: [
        'Current (ongoing) projects:',
        ...(current.length ? current.map(fmt) : ['• None saved yet.']),
        `\nHistorical: ${historical.length ? historical.map(fmt).join(' ') : 'none saved.'}`,
        '\nSay “Remember this new project: …” to add one.',
      ].join('\n'),
      kind: 'answer', retrievedIds: projects.map((m) => m.id),
    };
  }

  /* --- previous conversation ------------------------------------------ */
  if (/\b(previous conversation|last time|discussed|we talked|earlier)\b/.test(t)) {
    const all = [...pastSessions.flat(), ...history].filter((m) => m.role !== 'system');
    if (!all.length) return { text: 'We have no saved conversation history yet.', kind: 'info' };
    const last = all.slice(-6);
    return {
      text: 'Recently, we discussed:\n' + last.map((m) => `${m.role === 'user' ? 'You' : 'VICTUS'}: ${m.text.slice(0, 150)}`).join('\n'),
      kind: 'answer',
    };
  }

  /* --- preferred style explanation ------------------------------------- */
  const explainMatch = /\bexplain\b(.+)/i.exec(text);
  if (explainMatch && /\b(preferred style|my style|hinglish)\b/.test(t)) {
    const topic = explainMatch[1].replace(/in my preferred style/i, '').replace(/in hinglish/i, '').replace(/please/gi, '').trim() || 'this topic';
    const pref = memories.find((m) => m.category === 'preference' && /hinglish/i.test(m.detail + m.title));
    if (settings.configured) return { text: '', kind: 'answer', needsProvider: true, topic, hinglishStyle: true };
    return {
      text: [
        `Bilkul — ${topic} ko simple Hinglish mein samjho:`,
        `Pehle ek chhota example dekho, phir core idea ek line mein yaad karo. Example ko apne kisi project se jod do — bas, concept clear.`,
        `(Poori detail isi style mein milegi jab Settings mein model connect hoga.)`,
      ].join('\n\n'),
      kind: 'answer', retrievedIds: pref ? [pref.id] : [],
    };
  }

  /* --- remember -------------------------------------------------------- */
  const rememberMatch = /\bremember(?:\s+this(?:\s+new)?\s+project)?(?:\s+that)?\s*[:\-]?\s*(.+)/i.exec(text);
  if (rememberMatch && !/^(what|how|did|do|have)\b/i.test(rememberMatch[1])) {
    const content = rememberMatch[1].trim();
    if (content.length >= 3) {
      const approxProject = /\bproject\b/i.test(text.slice(0, 40));
      const mem = makeMemory(content, 'direct instruction (“Remember …”)', 'confirmed', 0.95, approxProject ? 'project' : undefined);
      return {
        text: `Saved to long-term memory ✓ (${mem.category})\n“${mem.detail}”`,
        kind: 'memory', saveMemory: mem,
      };
    }
  }

  /* --- delete memory (confirmation handled by UI) ----------------------- */
  if (/\b(delete|remove|forget)\b/.test(t) && /\b(memory|memories|this|that)\b/.test(t)) {
    const aboutMatch = /(?:about|named|called)\s+(.+)/i.exec(text);
    let candidates = memories;
    if (aboutMatch) {
      const kw = keywords(aboutMatch[1]);
      candidates = memories.filter((m) => kw.some((k) => (m.title + m.detail).toLowerCase().includes(k)));
    }
    if (!candidates.length) candidates = [];
    return {
      text: candidates.length
        ? `I found ${candidates.length} matching ${candidates.length === 1 ? 'memory' : 'memories'}. Please confirm below — nothing is deleted until you confirm.`
        : 'I could not find a matching memory to delete. Say “Delete memory about …” or pick one in the Memory tab.',
      kind: 'memory', deleteCandidates: candidates,
    };
  }

  /* --- calculator (tool) ------------------------------------------------ */
  const calcMatch = /(?:calculate|compute|what is|solve)\s+([0-9][0-9\s+\-*/().%^×÷,eE]*)/i.exec(text);
  if (calcMatch && /[+\-*/%^]/.test(calcMatch[1])) {
    try {
      const v = evaluateExpression(calcMatch[1]);
      const pretty = Number.isInteger(v) ? v.toLocaleString('en-IN') : String(Math.round(v * 1e10) / 1e10);
      return { text: `Calculator tool result:\n${calcMatch[1].trim()} = ${pretty}`, kind: 'tool', tools: ['calculator'] };
    } catch (e) {
      return { text: `Calculator could not finish that: ${e instanceof Error ? e.message : 'invalid expression'}. Try e.g. “Calculate 234 * 17 + 9”.`, kind: 'error', tools: ['calculator'] };
    }
  }

  /* --- greeting --------------------------------------------------------- */
  if (/^(hi|hello|hey|namaste|hii+)\b/.test(t) && text.length < 30) {
    return {
      text: settings.configured
        ? `Namaste — I'm Aarogya, AarogyaCare's hospital assistant (${settings.providerName} · ${settings.model}). Ask me about doctors, appointments, beds or fees.`
        : 'Namaste — I\'m Aarogya, AarogyaCare\'s hospital assistant. Ask me about doctors, appointments, beds or fees, or describe a symptom.',
      kind: 'greeting',
    };
  }

  return null;
}

/* ============================ provider client ============================= */

export interface ProviderReply {
  text: string;
  usage: RuntimeStats['lastUsage'];
  streamed: boolean;
}

export function styleInstruction(style: Settings['responseStyle'] | undefined): string {
  switch (style) {
    case 'detailed':
      return 'Give thorough, detailed answers with helpful examples and structure where useful, while staying on-topic. Be personalised only where relevant.';
    case 'balanced':
      return 'Answer helpfully with moderate detail: cover the key points clearly, avoid filler, use short paragraphs or bullets when they help. Be personalised only where relevant.';
    case 'concise':
    default:
      return 'Answer concisely like ChatGPT: give only the information the user asked for — no filler intros, no repeating the question, no unnecessary paragraphs. Use short paragraphs or bullets only when they help. Be personalised only where relevant.';
  }
}

function buildSystemPrompt(ctx: IntentContext, userText: string, hinglish: boolean): { prompt: string; retrieved: Memory[] } {
  const { settings, memories, nodes } = ctx;
  const rel = retrieveMemories(userText, memories, 6);
  const relNodes = retrieveNodes(userText, nodes, 3);
  const prompt = [
    `You are Aarogya, the AI hospital assistant of AarogyaCare Multi-Speciality Hospital (VICTUS core). Identity: ${VICTUS_INTRO}`,
    'Medical safety rules (non-negotiable): never diagnose a disease; never prescribe, start, stop or change medicine dosage — dosage may only be quoted from a verified prescription; for serious symptoms (chest pain, breathlessness, unconsciousness, severe bleeding) advise Emergency care immediately; end medical guidance with a disclaimer that AI information does not replace a doctor consultation.',
    hinglish
      ? 'Reply in simple Hinglish (easy Hindi-English mix), short sentences, with one everyday example. Be concise: only give what was asked.'
      : styleInstruction(settings.responseStyle),
    settings.configured ? `Runtime: provider ${settings.providerName}, model ${settings.model}.` : '',
    rel.length ? `Relevant saved memories:\n${rel.map((m) => `- [${m.kind}/${m.category}] ${m.detail}`).join('\n')}` : 'No relevant saved memories for this question.',
    relNodes.length ? `Relevant knowledge-graph nodes:\n${relNodes.map((n) => `- ${n.label}: ${n.detail}`).join('\n')}` : '',
    'Never invent Rahul facts that are not above. If personal details are missing, say they are not saved yet.',
    'Use personal memories only when they are directly relevant to this question. Never volunteer unrelated personal details about Rahul.',
  ].filter(Boolean).join('\n\n');
  return { prompt, retrieved: rel };
}

export async function callProvider(
  userText: string, ctx: IntentContext, opts: { hinglish?: boolean; onToken?: (t: string) => void; signal?: AbortSignal },
): Promise<ProviderReply> {
  const s = ctx.settings;
  if (!s.configured || !s.baseUrl) throw new Error('No provider configured.');
  const { prompt } = buildSystemPrompt(ctx, userText, !!opts.hinglish);
  const url = `${s.baseUrl.replace(/\/$/, '')}/chat/completions`;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (s.apiKey) headers.Authorization = `Bearer ${s.apiKey}`;
  headers['X-Title'] = 'VICTUS'; // harmless elsewhere; OpenRouter attribution
  const messages = [
    { role: 'system', content: prompt },
    ...ctx.history.slice(-10).map((m) => ({ role: m.role === 'assistant' ? 'assistant' : 'user', content: m.text })),
    { role: 'user', content: userText },
  ];
  const expectStream = s.streaming && !!opts.onToken;
  const ac = new AbortController();
  const timer = window.setTimeout(() => ac.abort(new Error('Request timed out after 60s')), 60000);
  const userSignal = opts.signal;
  const onUserAbort = () => ac.abort(userSignal?.reason);
  if (userSignal) {
    if (userSignal.aborted) ac.abort(userSignal.reason);
    else userSignal.addEventListener('abort', onUserAbort, { once: true });
  }
  // Note: the timer/listener intentionally stay live while the (possibly
  // streaming) body is consumed; aborting after completion is a no-op and
  // the per-request controller is discarded with the request.
  void timer; void onUserAbort;
  const body: Record<string, unknown> = { model: s.model, messages, stream: expectStream };
  if (expectStream && s.baseUrl.includes('openrouter')) body.stream_options = { include_usage: true };
  const res = await fetch(url, {
    method: 'POST', headers,
    body: JSON.stringify(body),
    signal: ac.signal,
  });
  if (!res.ok) {
    const errBody = await res.text().catch(() => '');
    throw new Error(`Provider returned HTTP ${res.status}. ${errBody.slice(0, 200)}`);
  }
  const contentType = res.headers.get('content-type') ?? '';
  if (expectStream && res.body && !contentType.includes('application/json')) {
    /* Genuine SSE token streaming: parse delta.content chunks as they arrive
       and forward each piece immediately. Handles split lines, [DONE],
       trailing partial chunks, and usage in the final chunk. */
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let full = ''; let buffer = ''; let finished = false;
    let usage: ProviderReply['usage'] = null;
    const consumeLine = (raw: string) => {
      const trimmed = raw.trim();
      if (!trimmed.startsWith('data:')) return true;
      const data = trimmed.slice(5).trim();
      if (data === '[DONE]') return false;
      try {
        const json = JSON.parse(data) as {
          choices?: { delta?: { content?: string } }[];
          usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
        };
        if (json?.usage) usage = { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens, totalTokens: json.usage.total_tokens };
        const piece: string = json?.choices?.[0]?.delta?.content ?? '';
        if (piece) { full += piece; opts.onToken?.(piece); }
      } catch { /* keep-alive / split chunk — ignore */ }
      return true;
    };
    while (!finished) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() ?? '';
      for (const line of lines) { if (!consumeLine(line)) { finished = true; break; } }
    }
    if (!finished && buffer.trim()) consumeLine(buffer); // trailing partial line
    if (full) return { text: full.trim(), usage, streamed: true };
    // Stream yielded nothing (empty completion): fall through to JSON parse.
  }
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
  };
  const text = json?.choices?.[0]?.message?.content?.trim();
  if (!text) throw new Error('Provider returned an empty reply.');
  return {
    text,
    usage: json.usage ? { promptTokens: json.usage.prompt_tokens, completionTokens: json.usage.completion_tokens, totalTokens: json.usage.total_tokens } : null,
    streamed: false,
  };
}

/* ================================ web search ============================== */

export async function webSearch(query: string, s: Settings): Promise<{ text: string; source: string }> {
  if (s.searchProvider === 'tavily') {
    if (!s.searchKey) throw new Error('Tavily is selected but no API key is saved in Settings.');
    const res = await fetch('https://api.tavily.com/search', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ api_key: s.searchKey, query, max_results: 5 }),
      signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`Tavily HTTP ${res.status}`);
    const j = (await res.json()) as { results?: { title: string; url: string; content: string }[] };
    const hits = j.results ?? [];
    if (!hits.length) return { text: `Web search (Tavily) found no results for “${query}”.`, source: 'Tavily web search' };
    return { text: `Web search results (Tavily — retrieved facts, not my prior knowledge):\n\n` + hits.map((h) => `• ${h.title}\n  ${h.url}\n  ${h.content.slice(0, 260)}`).join('\n\n'), source: 'Tavily web search' };
  }
  if (s.searchProvider === 'brave') {
    if (!s.searchKey) throw new Error('Brave is selected but no API key is saved in Settings.');
    const res = await fetch(`https://api.search.brave.com/res/v1/web/search?q=${encodeURIComponent(query)}&count=5`, {
      headers: { 'X-Subscription-Token': s.searchKey }, signal: AbortSignal.timeout(30000),
    });
    if (!res.ok) throw new Error(`Brave HTTP ${res.status}`);
    const j = (await res.json()) as { web?: { results?: { title: string; url: string; description: string }[] } };
    const hits = j.web?.results ?? [];
    if (!hits.length) return { text: `Web search (Brave) found no results for “${query}”.`, source: 'Brave web search' };
    return { text: `Web search results (Brave — retrieved facts, not my prior knowledge):\n\n` + hits.map((h) => `• ${h.title}\n  ${h.url}\n  ${h.description.slice(0, 260)}`).join('\n\n'), source: 'Brave web search' };
  }
  // DuckDuckGo Instant Answer API — no key required.
  const res = await fetch(`https://api.duckduckgo.com/?q=${encodeURIComponent(query)}&format=json&no_html=1&skip_disambig=1`, { signal: AbortSignal.timeout(20000) });
  if (!res.ok) throw new Error(`Search service HTTP ${res.status}`);
  const j = (await res.json()) as { AbstractText?: string; AbstractURL?: string; Answer?: string; RelatedTopics?: { Text?: string; FirstURL?: string }[] };
  const parts: string[] = [];
  if (j.AbstractText) parts.push(j.AbstractText);
  if (j.Answer) parts.push(String(j.Answer));
  (j.RelatedTopics ?? []).slice(0, 4).forEach((r) => { if (r.Text) parts.push(r.Text); });
  if (!parts.length) return { text: `DuckDuckGo returned no instant answer for “${query}”. Try Tavily/Brave with an API key in Settings for full web results.`, source: 'DuckDuckGo Instant Answer' };
  return { text: `Retrieved from the web (DuckDuckGo Instant Answer — separate from my existing knowledge):\n\n${parts.join('\n\n')}${j.AbstractURL ? `\n\nSource: ${j.AbstractURL}` : ''}`, source: 'DuckDuckGo Instant Answer' };
}
