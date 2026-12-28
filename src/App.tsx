import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion, useMotionValue, useSpring } from 'framer-motion';
import { Menu, Moon, Sun, ChevronDown, Check, Settings as SettingsIcon, SquarePen, WifiOff } from 'lucide-react';
import type { ChatMessage, Conversation, CoreState, LibraryItem, Memory, RuntimeStats, Settings } from './types';
import {
  DEFAULT_SETTINGS, PROVIDER_PRESETS, SEED_EDGES, SEED_MEMORIES, SEED_NODES,
  conversationTitle, detectLocalModel, envProviderDefaults, load, save, uid, useStoredState,
} from './store';
import { autoExtract, callProvider, handleLocalIntent, keywords, makeMemory, retrieveMemories, retrieveNodes, webSearch } from './engine';
import { parseCommand, stripWake, decideActionWithAI, tryOpenUrl } from './commands';
import { useVoice } from './voice';
import ChatView, { type VoiceUiState } from './components/ChatView';
import Sidebar, { type MainSection } from './components/Sidebar';
import GraphView from './components/GraphView';
import MemoryView from './components/MemoryView';
import ToolsView from './components/ToolsView';
import ModelView from './components/ModelView';
import { LibraryView, McpView, ProfileView, SkillsView } from './components/Sections';
import { ImageStudioView, VideoStudioView } from './components/StudioViews';
import VoiceAssistantView from './components/VoiceAssistantView';
import { MediaPanel, ActionSheet, type MediaPanelState, type ActionSheetState } from './components/MediaPanel';
import { ConfirmDialog, ErrorBoundary } from './components/ui';
import { hospitalApi } from './hospital/api';
import { advanceLocalMcq, localHospitalAnswer, startGenericLocalMcq, startLocalMcq, type LocalMcqSession } from './hospital/localEngine';
import { useHospitalSession } from './hospital/useHospitalSession';
import AuthView from './hospital/AuthView';
import { AppointmentForm, PatientRegistrationForm } from './hospital/Forms';
import { DoctorDirectory, HospitalInfoView, MyAppointmentsView, PharmacyView } from './hospital/PublicViews';
import { DoctorDashboard, PatientDashboard } from './hospital/Dashboards';
import { AdminDashboard, AnalyticsView } from './hospital/Admin';

const VOICE_INTRO = "Hey, I'm Aarogya, the AI assistant of AarogyaCare Hospital. How can I help you today?";

const IDLE_STATS: RuntimeStats = {
  lastLatencyMs: null, lastStatus: 'idle', lastError: null, lastUsage: null,
  lastRetrievedCount: 0, streamingUsed: null, apiCheckedAt: null, apiReachable: null,
};

function latestConversationMigration(): { conversations: Conversation[]; activeId: string } {
  const stored = load<Conversation[] | null>('conversations', null);
  /* Empty conversations are never saved or shown in history — only chats
     with at least one message are real history. */
  const usable = (stored ?? []).filter((c) => c.messages.length > 0);
  if (usable.length) {
    const savedActive = load<string | null>('activeConversationId', null);
    const active = usable.some((c) => c.id === savedActive)
      ? savedActive!
      : [...usable].sort((a, b) => b.updatedAt - a.updatedAt)[0].id;
    return { conversations: usable, activeId: active };
  }
  // Migrate the previous single-thread storage (messages + pastSessions).
  const legacy = load<ChatMessage[]>('messages', []);
  const past = load<ChatMessage[][]>('pastSessions', []);
  const convs: Conversation[] = [];
  const mk = (msgs: ChatMessage[]): Conversation => ({
    id: uid(), title: conversationTitle(msgs), messages: msgs,
    createdAt: msgs[0]?.at ?? Date.now(), updatedAt: msgs[msgs.length - 1]?.at ?? Date.now(),
  });
  past.filter((s) => s.length).forEach((s) => convs.push(mk(s)));
  if (legacy.length) convs.push(mk(legacy));
  if (!convs.length) {
    const fresh: Conversation = { id: uid(), title: 'New conversation', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    return { conversations: [fresh], activeId: fresh.id };
  }
  return { conversations: convs, activeId: convs[convs.length - 1].id };
}

export default function App() {
  const [section, setSection] = useState<MainSection>('chat');

  /* conversations (migrated + persisted) */
  const initRef = useRef<{ conversations: Conversation[]; activeId: string } | null>(null);
  if (!initRef.current) initRef.current = latestConversationMigration();
  const [conversations, setConversations] = useState<Conversation[]>(initRef.current.conversations);
  const [activeId, setActiveId] = useState<string>(initRef.current.activeId);
  const saveHistoryRef = useRef(true);
  useEffect(() => {
    if (saveHistoryRef.current) save('conversations', conversations.filter((c) => c.messages.length > 0));
    else { localStorage.removeItem('victus.v1.conversations'); localStorage.removeItem('victus.v1.activeConversationId'); }
  }, [conversations]);
  useEffect(() => {
    if (saveHistoryRef.current) save('activeConversationId', activeId);
  }, [activeId]);

  /* hospital layer: session (role), public snapshot, API availability */
  const hosp = useHospitalSession();
  const hospRef = useRef(hosp); hospRef.current = hosp;
  const localMcqRef = useRef<LocalMcqSession | null>(null);
  const importedForUserRef = useRef<string | null>(null);

  const [memories, setMemories] = useStoredState<Memory[]>('memories', SEED_MEMORIES);
  const [nodes, setNodes] = useStoredState('nodes', SEED_NODES);
  const [edges, setEdges] = useStoredState('edges', SEED_EDGES);
  const [library, setLibrary] = useStoredState<LibraryItem[]>('library', []);
  const [settings, setSettings] = useStoredState<Settings>('settings', DEFAULT_SETTINGS);
  const [stats, setStats] = useStoredState<RuntimeStats>('stats', IDLE_STATS);

  /* settings backfill for older stored shapes (e.g. missing theme) */
  const backfilledRef = useRef(false);
  useEffect(() => {
    if (backfilledRef.current) return;
    backfilledRef.current = true;
    setSettings((s) => ({ ...DEFAULT_SETTINGS, ...s }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* Zero-config model bootstrap: env defaults (.env.local) or auto-detect a
     local Ollama/LM Studio. Only applies while unconfigured; user settings
     always win afterwards. */
  useEffect(() => {
    let cancelled = false;
    const applyIfUnconfigured = (patch: Partial<Settings> | null, announce: string) => {
      if (!patch || cancelled) return;
      setSettings((s) => {
        if (s.configured) return s;
        return { ...s, ...patch, theme: s.theme, autoMemory: s.autoMemory, voiceLang: s.voiceLang, speakReplies: s.speakReplies };
      });
      setToast(announce);
    };
    const fromEnv = envProviderDefaults();
    if (fromEnv) {
      applyIfUnconfigured(fromEnv, `Model configured from environment: ${fromEnv.providerName} · ${fromEnv.model}`);
      return () => { cancelled = true; };
    }
    detectLocalModel().then((found) => {
      if (found) applyIfUnconfigured(found, `Connected to local model: ${found.providerName} · ${found.model}`);
    });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme ?? 'dark';
  }, [settings.theme]);

  useEffect(() => {
    if (settings.accent) document.documentElement.style.setProperty('--color-accent', settings.accent);
  }, [settings.accent]);

  useEffect(() => {
    document.documentElement.dataset.reduceMotion = settings.reduceMotion ? 'true' : 'false';
  }, [settings.reduceMotion]);

  /* Privacy: toggling history saving applies immediately to storage. */
  useEffect(() => {
    if (settings.saveHistory === false) {
      localStorage.removeItem('victus.v1.conversations');
      localStorage.removeItem('victus.v1.activeConversationId');
    } else {
      save('conversations', conversationsRef.current.filter((c) => c.messages.length > 0));
      save('activeConversationId', activeIdRef.current);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings.saveHistory]);

  const [busy, setBusy] = useState(false);
  const [errorFlash, setErrorFlash] = useState(false);
  const [pendingDelete, setPendingDelete] = useState<Memory[] | null>(null);
  const [pendingDeleteConv, setPendingDeleteConv] = useState<Conversation | null>(null);
  const [docContext, setDocContext] = useState<{ name: string; content: string } | null>(null);
  const [voiceUi, setVoiceUi] = useState<VoiceUiState>({ listening: false, speaking: false, conversation: false, interim: '' });
  const [voiceError, setVoiceError] = useState<string | null>(null);
  /* Introduction is spoken ONCE per app session — never repeated on every
     command, mode switch, or session restart. */
  const introducedRef = useRef(false);
  const [toast, setToast] = useState<string | null>(null);
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [modelMenuOpen, setModelMenuOpen] = useState(false);
  const [mediaPanel, setMediaPanel] = useState<MediaPanelState | null>(null);
  const mediaPanelRef = useRef<MediaPanelState | null>(null);
  mediaPanelRef.current = mediaPanel;
  const [pendingConfirm, setPendingConfirm] = useState<{ url: string; host: string } | null>(null);
  /* Pre-opened blank tab primed during a TRUSTED mic/button click.
     Speech-result callbacks carry no user activation, so window.open()
     there is popup-blocked; navigating this tab later needs no activation. */
  const preopenedTabRef = useRef<Window | null>(null);
  const primePopupTab = useCallback(() => {
    try {
      const w = window.open('', '_blank');
      if (w) preopenedTabRef.current = w;
    } catch { /* popup blocked even at click — executor falls back to sheet link */ }
  }, []);
  const closePrimedTab = useCallback(() => {
    const w = preopenedTabRef.current;
    preopenedTabRef.current = null;
    if (w && !w.closed) {
      try { if (w.location.href === 'about:blank' || w.location.href === '') w.close(); } catch { /* cross-origin already navigated */ }
    }
  }, []);
  const [actionSheet, setActionSheet] = useState<ActionSheetState | null>(null);
  const sheetTimer = useRef<number | null>(null);
  const showActionSheet = useCallback((title: string, line: string, opts?: { href?: string; sticky?: boolean }) => {
    setActionSheet({ title, line, href: opts?.href, actionLabel: opts?.href ? 'Open' : undefined });
    if (sheetTimer.current) window.clearTimeout(sheetTimer.current);
    if (!opts?.sticky) sheetTimer.current = window.setTimeout(() => setActionSheet(null), 3200);
  }, []);
  const [seedDraft, setSeedDraft] = useState<string | null>(null);
  const [online, setOnline] = useState(() => navigator.onLine);
  const [pendingClearAll, setPendingClearAll] = useState(false);

  const startCollapsedDone = useRef(false);
  useEffect(() => {
    if (startCollapsedDone.current) return;
    startCollapsedDone.current = true;
    if (settingsRef.current.startCollapsed) setCollapsed(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const settingsRef = useRef(settings); settingsRef.current = settings;
  saveHistoryRef.current = settings.saveHistory !== false;
  const memoriesRef = useRef(memories); memoriesRef.current = memories;
  const conversationsRef = useRef(conversations); conversationsRef.current = conversations;
  const activeIdRef = useRef(activeId); activeIdRef.current = activeId;
  /* On sign-in, import this browser's existing chats into the server-side
     per-user memory (once per account; server dedupes by conversation id). */
  useEffect(() => {
    const uidNow = hosp.user?.id;
    if (uidNow && importedForUserRef.current !== uidNow) {
      importedForUserRef.current = uidNow;
      void hospitalApi.importConversations(conversationsRef.current.filter((c) => c.messages.length > 0)).catch(() => null);
    }
  }, [hosp.user?.id]);

  const busyRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const lastSpokenIdRef = useRef<string | null>(null);
  const errorTimer = useRef<number | null>(null);

  useEffect(() => {
    const on = () => setOnline(true);
    const off = () => setOnline(false);
    window.addEventListener('online', on);
    window.addEventListener('offline', off);
    return () => { window.removeEventListener('online', on); window.removeEventListener('offline', off); };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        newChatRef.current();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const flashError = useCallback(() => {
    setErrorFlash(true);
    if (errorTimer.current) window.clearTimeout(errorTimer.current);
    errorTimer.current = window.setTimeout(() => setErrorFlash(false), 2800);
  }, []);

  const activeConversation = conversations.find((c) => c.id === activeId) ?? null;
  const messages = activeConversation?.messages ?? [];
  /* Real generation phases: busy with no/short text = waiting (thinking);
     busy while assistant text is actively arriving = streaming (responding). */
  const lastForPhase = messages[messages.length - 1];
  const isStreamingNow = busy && lastForPhase?.role === 'assistant' && !!lastForPhase.text.trim();
  const coreState: CoreState = errorFlash ? 'error'
    : voiceUi.listening ? 'listening'
    : voiceUi.speaking ? 'responding'
    : isStreamingNow ? 'responding'
    : busy ? 'thinking'
    : 'idle';

  const mutateActive = useCallback((fn: (msgs: ChatMessage[]) => ChatMessage[]) => {
    setConversations((prev) => prev.map((c) => {
      if (c.id !== activeIdRef.current) return c;
      const next = fn(c.messages);
      return {
        ...c, messages: next, updatedAt: Date.now(),
        title: c.title === 'New conversation' ? conversationTitle(next) : c.title,
      };
    }));
  }, []);

  const pushAssistant = useCallback((text: string, extra?: Partial<ChatMessage>): ChatMessage => {
    const msg: ChatMessage = { id: uid(), role: 'assistant', text, at: Date.now(), ...extra };
    mutateActive((m) => [...m, msg]);
    return msg;
  }, [mutateActive]);

  /* Animated assistant reply outside send() (used by MCQ follow-ups). */
  const pushReplyAnimated = useCallback(async (text: string, extra?: Partial<ChatMessage>) => {
    const pid = uid();
    mutateActive((m) => [...m, { id: pid, role: 'assistant' as const, text: '', at: Date.now(), ...extra }]);
    await new Promise((r) => setTimeout(r, 240));
    const lines = text.split(/(?<=\n)/);
    let shown = '';
    for (const line of lines) {
      shown += line;
      mutateActive((m) => m.map((x) => (x.id === pid ? { ...x, text: shown } : x)));
      await new Promise((r) => setTimeout(r, Math.max(18, Math.min(90, line.length * 2.2))));
    }
  }, [mutateActive]);

  const voice = useVoice(settings.voiceLang, settings.voiceName, settings.speechRate, {
    onFinal: (text) => { void sendRef.current(text, { viaVoice: true }); },
    onInterim: (text) => setVoiceUi((v) => ({ ...v, interim: text })),
    onListeningChange: (listening) => {
      if (listening) setVoiceError(null);
      setVoiceUi((v) => ({ ...v, listening, interim: listening ? v.interim : '' }));
    },
    onSpeakingChange: (speaking) => setVoiceUi((v) => ({ ...v, speaking })),
    onError: (msg) => { setVoiceError(msg); setToast(msg); pushAssistant(msg, { kind: 'error' }); flashError(); },
  });
  const voiceRef = useRef(voice); voiceRef.current = voice;

  const persistMemoryAndSyncGraph = useCallback((mem: Memory) => {
    setMemories((prev) => [mem, ...prev]);
    if (mem.category === 'project' || mem.category === 'business') {
      setNodes((prev) => {
        if (prev.some((n) => n.label.toLowerCase() === mem.title.toLowerCase())) return prev;
        const label = mem.title.length > 34 ? mem.title.slice(0, 34) + '…' : mem.title;
        return [...prev, { id: `node-${mem.id}`, label, category: mem.category, detail: mem.detail, x: (Math.random() - 0.5) * 500, y: 120 + Math.random() * 160 }];
      });
      setEdges((prev) => [...prev, { id: uid(), from: 'projects', to: `node-${mem.id}`, label: 'works on' }]);
    }
  }, [setEdges, setMemories, setNodes]);

  const maybeAutoSave = useCallback((userText: string): boolean => {
    if (!settingsRef.current.autoMemory) return false;
    if (/^\s*(remember|delete|forget)\b/i.test(userText)) return false;
    const extracted = autoExtract(userText);
    if (!extracted || extracted.length < 4) return false;
    const dup = memoriesRef.current.some((m) => m.detail.toLowerCase().includes(extracted.toLowerCase().slice(0, 40)));
    if (dup) return false;
    persistMemoryAndSyncGraph(makeMemory(extracted, 'auto-extraction (review in Memory tab)', 'assumption', 0.6));
    return true;
  }, [persistMemoryAndSyncGraph]);

  const docAnswerLocal = useCallback((question: string): string | null => {
    if (!docContext) return null;
    const kw = keywords(question);
    const sentences = docContext.content.split(/(?<=[.!?])\s+/).filter((s) => s.trim().length > 20);
    const scored = sentences
      .map((s) => ({ s, score: kw.reduce((a, k) => a + (s.toLowerCase().includes(k) ? 1 : 0), 0) }))
      .filter((x) => x.score > 0).sort((a, b) => b.score - a.score).slice(0, 4);
    if (!scored.length && !/\b(summarize|summarise|summary|about|what is in)\b/i.test(question)) return null;
    const body = scored.length ? scored.map((x) => x.s.trim()).join('\n') : sentences.slice(0, 5).join('\n');
    return `From "${docContext.name}" (extracted on-device):\n\n${body}`;
  }, [docContext]);

  const send = useCallback(async (rawText: string, opts?: { viaVoice?: boolean }) => {
    const text = stripWake(rawText.trim());
    if (!text || busyRef.current) return;
    busyRef.current = true;
    setBusy(true);
    const ac = new AbortController();
    abortRef.current = ac;
    let placeholderId: string | null = null;
    let streamAcc = '';
    mutateActive((m) => [...m, { id: uid(), role: 'user', text, at: Date.now() }]);
    const autoSaved = maybeAutoSave(text);
    const autoNote = autoSaved ? '\n\nSaved one item from that to memory as an assumption (confidence 60%) — review or correct it in the Memory tab. Turn off automatic extraction there anytime.' : '';
    const t0 = performance.now();
    const setPlaceholder = (finalText: string, extra?: Partial<ChatMessage>) => {
      if (!placeholderId) return;
      mutateActive((m) => m.map((x) => (x.id === placeholderId ? { ...x, text: finalText, ...extra } : x)));
    };
    /* Natural reveal for non-streamed replies: a brief Thinking beat, then
       the answer appears line by line at a reading pace — progressive like
       ChatGPT streaming, capped so it never feels slow. Stop keeps what's shown. */
    let typeAborted = false;
    const typeOut = async (pid: string, fullText: string) => {
      if (!fullText) return;
      const lines = fullText.split(/(?<=\n)/);
      const pace = lines.length > 12 ? 12 / lines.length : 1;
      let shownText = '';
      for (const line of lines) {
        if (ac.signal.aborted) {
          typeAborted = true;
          const stoppedText = shownText ? `${shownText.replace(/\n?$/, '')}\n\n— stopped` : 'Generation stopped.';
          mutateActive((m) => m.map((x) => (x.id === pid ? { ...x, text: stoppedText } : x)));
          return;
        }
        shownText += line;
        mutateActive((m) => m.map((x) => (x.id === pid ? { ...x, text: shownText } : x)));
        const wait = Math.max(25, Math.min(130, line.length * 3.5) * pace);
        await new Promise((r) => setTimeout(r, wait));
      }
    };
    /* Throttled token flush: coalesce SSE pieces to ~30ms updates so long
       streaming answers stay smooth instead of re-rendering per token. */
    const makeTokenHandler = (pid: string) => {
      let lastFlush = 0;
      return (piece: string) => {
        streamAcc += piece;
        const now = performance.now();
        if (now - lastFlush >= 32) {
          lastFlush = now;
          mutateActive((m) => m.map((x) => (x.id === pid ? { ...x, text: streamAcc } : x)));
        }
      };
    };
    const respondAnimated = async (textValue: string, extra?: Partial<ChatMessage>) => {
      placeholderId = uid();
      const pid = placeholderId;
      mutateActive((m) => [...m, { id: pid, role: 'assistant', text: '', at: Date.now(), ...extra }]);
      /* natural Thinking beat before local answers start appearing */
      await new Promise((r) => setTimeout(r, 280));
      await typeOut(pid, textValue);
    };

    try {
      const convs = conversationsRef.current;
      const history = convs.find((c) => c.id === activeIdRef.current)?.messages ?? [];
      const pastSessions = convs.filter((c) => c.id !== activeIdRef.current).map((c) => c.messages);
      const ctx = { settings: settingsRef.current, memories: memoriesRef.current, nodes, history, pastSessions };
      const local = handleLocalIntent(text, ctx);

      /* Voice/text commands perform real actions: "open YouTube", "dark mode",
         "new chat", "open settings", time/date, etc. Checked before local
         answers so commands act instead of being discussed. */
      const cmd = parseCommand(text);
      if (cmd) {
        if (cmd.panel) {
          setMediaPanel(cmd.panel);
          showActionSheet(cmd.panel.title, 'Opening in VICTUS…');
        } else if (cmd.url && cmd.confirm) {
          /* Sensitive: unknown domain — confirm before opening anything. */
          const host = new URL(cmd.url).hostname;
          setPendingConfirm({ url: cmd.url, host });
          if (opts?.viaVoice) voice.speak(`I need your confirmation before opening ${host}. Please confirm on screen.`);
          await respondAnimated(`I need your confirmation before opening ${host}. Nothing has been opened yet.`, { kind: 'tool', tools: ['command'] });
          return;
        } else if (cmd.url) {
          /* Execute FIRST, then report — never claim "Opening" for a blocked pop-up. */
          const res = tryOpenUrl(cmd.url, preopenedTabRef.current);
          const title = (cmd.text ?? 'Opening…').replace(/…$/, '');
          if (res.opened) {
            preopenedTabRef.current = null;
            showActionSheet(title, res.via === 'preopened' ? 'Opened in a new tab' : 'Opening your browser…');
          } else {
            showActionSheet(title, 'Pop-up blocked — tap Open', { href: cmd.url, sticky: true });
            await respondAnimated(`Your browser blocked the pop-up. Tap “Open” on the sheet above to open ${title}.`, { kind: 'tool', tools: ['command'] });
            return;
          }
        }
        if (cmd.action === 'newchat') { newChatRef.current(); return; }
        if (cmd.action === 'home') { setMediaPanel(null); newChatRef.current(); return; }
        if (cmd.action === 'clearall') {
          setPendingClearAll(true);
          await respondAnimated('Deleting all conversations needs confirmation — please confirm in the dialog. Nothing has been deleted yet.', { kind: 'tool', tools: ['command'] });
          return;
        }
        if (cmd.action === 'back') {
          if (mediaPanelRef.current) setMediaPanel(null);
          else window.history.back();
        } else if (cmd.action === 'scrolldown' || cmd.action === 'scrollup' || cmd.action === 'scrolltop' || cmd.action === 'scrollbottom') {
          const el = document.querySelector('.chat-scroll');
          if (el) {
            if (cmd.action === 'scrolltop') el.scrollTo({ top: 0, behavior: 'smooth' });
            else if (cmd.action === 'scrollbottom') el.scrollTo({ top: el.scrollHeight, behavior: 'smooth' });
            else el.scrollBy({ top: cmd.action === 'scrolldown' ? 600 : -600, behavior: 'smooth' });
          }
        } else if (cmd.action === 'dark' || cmd.action === 'light') { const theme = cmd.action === 'dark' ? 'dark' as const : 'light' as const; setSettings((s) => ({ ...s, theme })); }
        else if (cmd.action === 'stopvoice') onToggleConversation(false);
        else if (cmd.action === 'settings' || cmd.action === 'profile' || cmd.action === 'memory' || cmd.action === 'voice' || cmd.action === 'image' || cmd.action === 'video') setSection(cmd.action);
        await respondAnimated((cmd.text ?? 'Done.') + autoNote, { kind: 'tool', tools: ['command'] });
        return;
      }

      /* AI intent router: natural voice phrasing the parser missed (e.g.
         "take me to my LinkedIn", "put on some jazz") is decided by the
         configured model under strict JSON + URL validation. Trusted
         well-known hosts open immediately; anything else needs confirmation.
         No code/shell is ever executed — only validated https URLs. */
      const shouldRoute = (opts?.viaVoice || /^\s*(open|go to|take me to|show me|play|put on|launch|visit)\s/i.test(text)) && settingsRef.current.configured;
      if (shouldRoute) {
        const decision = await decideActionWithAI(text, settingsRef.current, ac.signal);
        if (decision && !ac.signal.aborted) {
          if (decision.trusted) {
            const res = tryOpenUrl(decision.url, preopenedTabRef.current);
            if (res.opened) {
              preopenedTabRef.current = null;
              showActionSheet(decision.speak.replace(/…$/, ''), res.via === 'preopened' ? 'Opened in a new tab' : 'Opening your browser…');
              await respondAnimated(decision.speak + autoNote, { kind: 'tool', tools: ['command'] });
            } else {
              showActionSheet(decision.speak.replace(/…$/, ''), 'Pop-up blocked — tap Open', { href: decision.url, sticky: true });
              await respondAnimated('Your browser blocked the pop-up. Tap “Open” on the sheet above to open it.', { kind: 'tool', tools: ['command'] });
            }
          } else {
            const host = new URL(decision.url).hostname;
            setPendingConfirm({ url: decision.url, host });
            if (opts?.viaVoice) voice.speak(`I need your confirmation before opening ${host}. Please confirm on screen.`);
            await respondAnimated(`I need your confirmation before opening ${host}. Nothing has been opened yet.`, { kind: 'tool', tools: ['command'] });
          }
          return;
        }
      }

      /* Hospital brain (server-grounded, role-aware) runs before generic
         provider answers; explicit memory commands keep legacy handling. */
      if (!local?.saveMemory && !local?.deleteCandidates) {
        const hospRole = hospRef.current.user?.role ?? 'guest';
        let hospHandled = false;
        if (hospRef.current.apiOnline) {
          try {
            const hr = await hospitalApi.chat({ conversationId: activeIdRef.current, message: text });
            if (!hr.fallthrough && hr.reply?.text) {
              localMcqRef.current = null;
              await respondAnimated(hr.reply.text + autoNote, {
                kind: 'answer',
                ...(hr.reply.mcq ? { mcq: hr.reply.mcq } : {}),
                ...(hr.eventId ? { eventId: hr.eventId } : {}),
                ...(hr.reply.emergency ? { emergency: true } : {}),
                ...(hr.reply.actions ? { actions: hr.reply.actions } : {}),
              });
              setStats((s) => ({ ...s, lastLatencyMs: Math.round(performance.now() - t0), lastStatus: 'ready', lastError: null, lastUsage: null, streamingUsed: false, apiCheckedAt: Date.now(), apiReachable: true }));
              hospHandled = true;
            }
          } catch { /* fall through to offline mirror / legacy engine */ }
        }
        if (!hospHandled) {
          const mirror = localHospitalAnswer(hospRef.current.snapshot, text, hospRole);
          if (mirror?.handled) {
            localMcqRef.current = mirror.session ?? null;
            await respondAnimated(mirror.text + autoNote, {
              kind: mirror.emergency ? 'error' : 'answer',
              ...(mirror.mcq ? { mcq: mirror.mcq } : {}),
              ...(mirror.emergency ? { emergency: true } : {}),
            });
            hospHandled = true;
          }
        }
        if (hospHandled) return;
      }

      if (local?.saveMemory) {
        persistMemoryAndSyncGraph(local.saveMemory);
        await respondAnimated(local.text, { kind: 'memory' });
        return;
      }
      if (local?.deleteCandidates) {
        pushAssistant(local.text, { kind: 'memory' });
        if (local.deleteCandidates.length) setPendingDelete(local.deleteCandidates);
        return;
      }
      if (local?.needsProvider) {
        placeholderId = uid();
        const pid = placeholderId;
        mutateActive((m) => [...m, { id: pid, role: 'assistant', text: '', at: Date.now() }]);
        const reply = await callProvider(text, ctx, {
          hinglish: true, signal: ac.signal,
          onToken: settingsRef.current.streaming ? makeTokenHandler(pid) : undefined,
        });
        if (!reply.streamed) await typeOut(pid, reply.text + autoNote);
        if (!typeAborted) setPlaceholder(reply.text + autoNote, { retrievedMemoryIds: retrieveMemories(text, memoriesRef.current).map((mm) => mm.id) });
        setStats((s) => ({ ...s, lastLatencyMs: Math.round(performance.now() - t0), lastStatus: 'ready', lastError: null, lastUsage: reply.usage, streamingUsed: reply.streamed, apiCheckedAt: Date.now(), apiReachable: true, lastRetrievedCount: retrieveMemories(text, memoriesRef.current).length }));
        return;
      }
      if (local?.text) {
        await respondAnimated(local.text + autoNote, { kind: local.kind ?? 'answer', tools: local.tools, retrievedMemoryIds: local.retrievedIds });
        if (local.kind === 'error') flashError();
        return;
      }

      const searchMatch = /\bsearch(?:\s+(?:the\s+)?web)?\s+(?:for\s+)?(.+)/i.exec(text) || /\blatest (?:information|news) about (.+)/i.exec(text);
      if (searchMatch) {
        const query = searchMatch[1].trim().replace(/\?$/, '');
        try {
          const res = await webSearch(query, settingsRef.current);
          await respondAnimated(res.text + autoNote, { kind: 'tool', tools: ['web-search'] });
          setStats((s) => ({ ...s, lastLatencyMs: Math.round(performance.now() - t0), lastStatus: 'ready', apiCheckedAt: Date.now(), apiReachable: true }));
        } catch (e) {
          if (ac.signal.aborted) throw e;
          pushAssistant(`Web search tool failed: ${e instanceof Error ? e.message : 'unknown error'}. I have not invented any results.`, { kind: 'error', tools: ['web-search'] });
          flashError();
        }
        return;
      }

      const docLocal = docAnswerLocal(text);
      if (docLocal) { await respondAnimated(docLocal + autoNote, { kind: 'tool', tools: ['document-analysis'] }); return; }
      if (docContext && settingsRef.current.configured) {
        const withDoc = `Document "${docContext.name}" content:\n${docContext.content.slice(0, 12000)}\n\nQuestion: ${text}`;
        const reply = await callProvider(withDoc, ctx, { signal: ac.signal });
        pushAssistant(reply.text + autoNote, { kind: 'tool', tools: ['document-analysis'] });
        setStats((s) => ({ ...s, lastLatencyMs: Math.round(performance.now() - t0), lastStatus: 'ready', lastUsage: reply.usage, streamingUsed: reply.streamed, apiCheckedAt: Date.now(), apiReachable: true }));
        return;
      }

      if (settingsRef.current.configured) {
        placeholderId = uid();
        const pid = placeholderId;
        mutateActive((m) => [...m, { id: pid, role: 'assistant', text: '', at: Date.now() }]);
        const retrieved = retrieveMemories(text, memoriesRef.current);
        const reply = await callProvider(text, ctx, {
          signal: ac.signal,
          onToken: settingsRef.current.streaming ? makeTokenHandler(pid) : undefined,
        });
        if (!reply.streamed) await typeOut(pid, reply.text + autoNote);
        if (!typeAborted) setPlaceholder(reply.text + autoNote, { retrievedMemoryIds: retrieved.map((mm) => mm.id) });
        setStats((s) => ({ ...s, lastLatencyMs: Math.round(performance.now() - t0), lastStatus: 'ready', lastError: null, lastUsage: reply.usage, streamingUsed: reply.streamed, apiCheckedAt: Date.now(), apiReachable: true, lastRetrievedCount: retrieved.length }));
        return;
      }

      const rel = retrieveMemories(text, memoriesRef.current, 3);
      const relNodes = retrieveNodes(text, nodes, 2);
      const parts: string[] = [];
      if (rel.length) parts.push('From your saved memory:\n' + rel.map((mm) => `• ${mm.detail.slice(0, 160)}`).join('\n'));
      if (relNodes.length) parts.push('From your knowledge graph:\n' + relNodes.map((n) => `• ${n.label}: ${n.detail.slice(0, 160)}`).join('\n'));
      parts.push('I\'m in local mode, so I can\'t answer that fully yet — connect a model in Settings for complete answers.');
      await respondAnimated(parts.join('\n\n') + autoNote, { kind: 'answer', retrievedMemoryIds: rel.map((mm) => mm.id) });
    } catch (e) {
      const aborted = ac.signal.aborted || (e instanceof Error && e.name === 'AbortError');
      if (aborted) {
        if (typeAborted) {
          /* typewriter already kept the partial text + stopped note */
        } else {
          const finalText = (streamAcc.trim() || 'Generation stopped.') + (streamAcc.trim() ? '\n\n— stopped' : '');
          if (placeholderId) setPlaceholder(finalText);
          else pushAssistant(finalText);
        }
        setStats((s) => ({ ...s, lastStatus: 'idle', lastLatencyMs: Math.round(performance.now() - t0) }));
        return;
      }
      const msg = e instanceof Error ? e.message : 'Something went wrong.';
      if (placeholderId && streamAcc.trim()) {
        /* Network dropped mid-stream: keep what genuinely arrived. */
        setPlaceholder(`${streamAcc.trim()}\n\n⚠ Connection interrupted (${msg}). Use Regenerate to retry.`, { kind: 'error' });
      } else if (placeholderId) setPlaceholder(`I hit an error: ${msg}\n\nNothing was saved or sent based on a guess. Check the model connection in Settings and try again — or use Regenerate.`, { kind: 'error' });
      else pushAssistant(`I hit an error: ${msg}\n\nNothing was saved or sent based on a guess. Check the model connection in Settings and try again.`, { kind: 'error' });
      setStats((s) => ({ ...s, lastStatus: 'error', lastError: msg, lastLatencyMs: Math.round(performance.now() - t0), apiCheckedAt: Date.now(), apiReachable: false }));
      flashError();
    } finally {
      busyRef.current = false;
      setBusy(false);
      if (abortRef.current === ac) abortRef.current = null;
    }
  }, [docAnswerLocal, docContext, flashError, maybeAutoSave, mutateActive, nodes, persistMemoryAndSyncGraph, pushAssistant]);

  const sendRef = useRef(send); sendRef.current = send;

  /* MCQ option click: records the choice (previous answers can be changed by
     tapping another option, which restarts the flow from that step). */
  const submitMcq = useCallback(async (msg: ChatMessage, optionId: string) => {
    if (busyRef.current || !msg.mcq) return;
    const mcq = msg.mcq;
    if (mcq.selectedId === optionId) return;
    const restartFromStep = mcq.selectedId ? mcq.stepIndex : undefined;
    const label = mcq.options.find((o) => o.id === optionId)?.label || optionId;
    mutateActive((m) => m.map((x) => (x.id === msg.id && x.mcq ? { ...x, mcq: { ...x.mcq, selectedId: optionId } } : x)));
    mutateActive((m) => [...m, { id: uid(), role: 'user' as const, text: label, at: Date.now() }]);
    busyRef.current = true;
    setBusy(true);
    try {
      let handled = false;
      if (hospRef.current.apiOnline && !mcq.flowId.startsWith('local-')) {
        try {
          const r = await hospitalApi.chat({ conversationId: activeIdRef.current, message: '', mcqAction: { flowId: mcq.flowId, optionId, restartFromStep } });
          if (!r.fallthrough && r.reply?.text) {
            await pushReplyAnimated(r.reply.text, {
              kind: 'answer',
              ...(r.reply.mcq ? { mcq: r.reply.mcq } : {}),
              ...(r.eventId ? { eventId: r.eventId } : {}),
              ...(r.reply.emergency ? { emergency: true } : {}),
            });
            handled = true;
          }
        } catch { /* offline mirror below */ }
      }
      if (!handled) {
        const snap = hospRef.current.snapshot;
        const sess = localMcqRef.current;
        if (snap && sess && sess.flowId === mcq.flowId && sess.topic === 'generic') {
          if (optionId === 'other') {
            await pushReplyAnimated('No problem — please describe your problem in your own words, and I will guide you to the right department. For anything urgent, Emergency is open 24x7.', { kind: 'answer' });
          } else {
            const started = startLocalMcq(optionId);
            localMcqRef.current = started.session;
            await pushReplyAnimated(started.answer.text, { kind: 'answer', ...(started.answer.mcq ? { mcq: started.answer.mcq } : {}) });
          }
          handled = true;
        } else if (snap && mcq.topic !== 'generic') {
          const session: LocalMcqSession = sess && sess.flowId === mcq.flowId
            ? sess
            : { flowId: mcq.flowId, topic: mcq.topic, stepIndex: restartFromStep ?? mcq.stepIndex, answers: {} };
          const ans = advanceLocalMcq(snap, session, optionId, restartFromStep);
          if (ans.handled) {
            localMcqRef.current = ans.session ?? null;
            await pushReplyAnimated(ans.text, { kind: 'answer', ...(ans.mcq ? { mcq: ans.mcq } : {}), ...(ans.emergency ? { emergency: true } : {}) });
            handled = true;
          }
        } else if (snap && mcq.topic === 'generic' && optionId !== 'other') {
          const started = startLocalMcq(optionId);
          localMcqRef.current = started.session;
          await pushReplyAnimated(started.answer.text, { kind: 'answer', ...(started.answer.mcq ? { mcq: started.answer.mcq } : {}) });
          handled = true;
        }
      }
      if (!handled) pushAssistant('This question session is no longer active. Please describe your problem again and I will restart the questions.', { kind: 'info' });
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  }, [mutateActive, pushAssistant, pushReplyAnimated]);

  const handleFeedback = useCallback((msgId: string, sentiment: 'positive' | 'negative') => {
    mutateActive((m) => m.map((x) => (x.id === msgId ? { ...x, feedback: sentiment } : x)));
    const msg = conversationsRef.current.find((c) => c.id === activeIdRef.current)?.messages.find((x) => x.id === msgId);
    if (msg?.eventId) void hospitalApi.feedbackResponse(msg.eventId, sentiment).catch(() => null);
  }, [mutateActive]);

  const stopGeneration = useCallback(() => { abortRef.current?.abort(); }, []);

  const regenerate = useCallback(() => {
    if (busyRef.current) return;
    const conv = conversationsRef.current.find((c) => c.id === activeIdRef.current);
    if (!conv) return;
    const idx = conv.messages.map((m, i) => (m.role === 'user' ? i : -1)).filter((i) => i >= 0).pop();
    if (idx == null) return;
    const text = conv.messages[idx].text;
    mutateActive((m) => m.slice(0, idx));
    window.setTimeout(() => { void sendRef.current(text); }, 40);
  }, [mutateActive]);

  /* speak finished assistant replies when voice replies / conversation mode is on */
  useEffect(() => {
    const last = [...messages].reverse().find((m) => m.role === 'assistant' && m.text.trim());
    if (!last || busy) return;
    if (lastSpokenIdRef.current === last.id) return;
    /* Voiceover is the master speech switch: replies are only read aloud
       when it is ON (conversation mode still listens/replies in text when off). */
    if (settings.speakReplies) {
      lastSpokenIdRef.current = last.id;
      voice.speak(last.text);
    }
  }, [messages, busy, settings.speakReplies, voiceUi.conversation, voice]);

  useEffect(() => {
    if (!voiceUi.conversation || busy || voiceUi.speaking || voiceUi.listening) return;
    const t = window.setTimeout(() => { void voiceRef.current.startListening(); }, 700);
    return () => window.clearTimeout(t);
  }, [voiceUi.conversation, voiceUi.speaking, voiceUi.listening, busy, messages]);

  /* Turning voice replies off stops any current speech immediately. */
  useEffect(() => {
    if (!settings.speakReplies) voiceRef.current.stopSpeaking();
  }, [settings.speakReplies]);

  const onToggleConversation = useCallback((v: boolean) => {
    setVoiceUi((s) => ({ ...s, conversation: v }));
    if (!v) { voice.stopListening(); voice.stopSpeaking(); closePrimedTab(); }
    else {
      /* Prime a blank tab NOW, inside the trusted click — later voice
         commands navigate it without needing popup permission. */
      primePopupTab();
      voice.stopSpeaking();
      /* Intro ONCE per app session; afterwards listen immediately. */
      if (settingsRef.current.speakReplies && !introducedRef.current) {
        introducedRef.current = true;
        voice.speak(VOICE_INTRO);
      } else void voice.startListening();
    }
  }, [voice, primePopupTab, closePrimedTab]);

  /* Mic button = hands-free voice session: short intro -> listen -> answer
     (spoken) -> listen again, until tapped off. No repeated clicks needed. */
  const toggleListen = useCallback(async () => {
    if (voiceUi.listening || voiceUi.conversation) { onToggleConversation(false); return; }
    /* First, synchronously inside the trusted click: prime the navigation tab. */
    primePopupTab();
    if (!settingsRef.current.speakReplies) setSettings((s) => ({ ...s, speakReplies: true }));
    setVoiceUi((s) => ({ ...s, conversation: true }));
    voice.stopSpeaking();
    /* Intro only the very first time in this app session. */
    if (!introducedRef.current) {
      introducedRef.current = true;
      voice.speak(VOICE_INTRO);
    } else void voice.startListening();
  }, [voice, voiceUi.listening, voiceUi.conversation, onToggleConversation, primePopupTab]);

  const confirmDeleteMemories = useCallback(() => {
    if (!pendingDelete) return;
    const ids = new Set(pendingDelete.map((m) => m.id));
    setMemories((prev) => prev.filter((m) => !ids.has(m.id)));
    pushAssistant(`Deleted ${pendingDelete.length} ${pendingDelete.length === 1 ? 'memory' : 'memories'} as confirmed:\n${pendingDelete.map((m) => `• ${m.title}`).join('\n')}`, { kind: 'memory' });
    setPendingDelete(null);
  }, [pendingDelete, pushAssistant, setMemories]);

  /* ------------------------- conversation management ------------------------- */

  const newChat = useCallback(() => {
    /* Reuse the current chat if it's still empty — repeated New Chat clicks
       must not pile up empty "New conversation" entries. */
    const active = conversationsRef.current.find((c) => c.id === activeIdRef.current);
    if (active && active.messages.length === 0) {
      setSection('chat');
      setDocContext(null);
      voice.stopListening(); voice.stopSpeaking();
      setVoiceUi((v) => ({ ...v, conversation: false, interim: '' }));
      lastSpokenIdRef.current = null;
      return;
    }
    const conv: Conversation = { id: uid(), title: 'New conversation', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    setConversations((prev) => [conv, ...prev]);
    setActiveId(conv.id);
    setSection('chat');
    setDocContext(null);
    voice.stopListening(); voice.stopSpeaking();
    setVoiceUi((v) => ({ ...v, conversation: false, interim: '' }));
    lastSpokenIdRef.current = null;
  }, [voice]);
  const newChatRef = useRef(newChat); newChatRef.current = newChat;

  const selectConversation = useCallback((id: string) => {
    setActiveId(id);
    setSection('chat');
    const conv = conversationsRef.current.find((c) => c.id === id);
    lastSpokenIdRef.current = conv?.messages[conv.messages.length - 1]?.id ?? null;
    voice.stopSpeaking();
  }, [voice]);

  const renameConversation = useCallback((id: string, title: string) => {
    setConversations((prev) => prev.map((c) => (c.id === id ? { ...c, title } : c)));
  }, []);

  const confirmDeleteConversation = useCallback(() => {
    if (!pendingDeleteConv) return;
    const gone = pendingDeleteConv;
    setPendingDeleteConv(null);
    setConversations((prev) => {
      const rest = prev.filter((c) => c.id !== gone.id);
      if (rest.length) return rest;
      const fresh: Conversation = { id: uid(), title: 'New conversation', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
      queueMicrotask(() => setActiveId(fresh.id));
      return [fresh];
    });
    if (activeIdRef.current === gone.id) {
      const rest = conversationsRef.current.filter((c) => c.id !== gone.id).sort((a, b) => b.updatedAt - a.updatedAt);
      if (rest.length) setActiveId(rest[0].id);
    }
    setSection('chat');
  }, [pendingDeleteConv]);

  const confirmClearAll = useCallback(() => {
    const fresh: Conversation = { id: uid(), title: 'New conversation', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    setConversations([fresh]);
    setActiveId(fresh.id);
    setPendingClearAll(false);
    setSection('chat');
    setToast('All conversations cleared.');
  }, []);

  const askAbout = useCallback((prompt: string) => {
    const conv: Conversation = { id: uid(), title: 'New conversation', messages: [], createdAt: Date.now(), updatedAt: Date.now() };
    setConversations((prev) => [conv, ...prev]);
    setActiveId(conv.id);
    setSection('chat');
    setSeedDraft(prompt);
  }, []);

  const onDocumentAnalysed = useCallback((name: string, content: string) => {
    setDocContext({ name, content });
    setLibrary((prev) => [{ id: uid(), name, addedAt: Date.now(), content }, ...prev].slice(0, 30));
    pushAssistant(`Document tool loaded “${name}” (${Math.round(content.length / 1024)} KB of text extracted on-device, also saved to your Library). Ask me about it — e.g. “Summarise this document”.`, { kind: 'tool', tools: ['document-analysis'] });
    setSection('chat');
  }, [pushAssistant, setLibrary]);

  const askAboutLibraryItem = useCallback((item: LibraryItem) => {
    setDocContext({ name: item.name, content: item.content });
    askAbout(`Summarise the document ${item.name}`);
  }, [askAbout]);

  const applyModelPreset = useCallback((presetId: string) => {
    setModelMenuOpen(false);
    if (presetId === 'local') {
      setSettings((s) => ({ ...s, configured: false }));
      return;
    }
    const p = PROVIDER_PRESETS.find((x) => x.id === presetId);
    if (!p) return;
    setSettings((s) => ({ ...s, providerName: p.name, baseUrl: p.baseUrl, model: p.defaultModel, contextWindow: p.contextWindow, configured: true }));
    setSection('settings');
    setToast(`${p.name} selected. Add your API key in Settings, then test the connection.`);
  }, [setSettings]);

  /* Ambient cursor glow: a soft indigo aura trailing the pointer
     (transform-only, spring-smoothed; fine pointers only). */
  const glowX = useMotionValue(-600);
  const glowY = useMotionValue(-600);
  const glowSpringX = useSpring(glowX, { stiffness: 120, damping: 20, mass: 0.5 });
  const glowSpringY = useSpring(glowY, { stiffness: 120, damping: 20, mass: 0.5 });
  useEffect(() => {
    if (!window.matchMedia('(pointer: fine)').matches) return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    const onMove = (e: PointerEvent) => { glowX.set(e.clientX); glowY.set(e.clientY); };
    window.addEventListener('pointermove', onMove, { passive: true });
    return () => window.removeEventListener('pointermove', onMove);
  }, [glowX, glowY]);

  const memoryCount = memories.length;
  const headerTitle = section === 'chat'
    ? (activeConversation?.title ?? 'New conversation')
    : ({ library: 'Library', skills: 'Skills', mcp: 'MCP Servers', tools: 'Tools', memory: 'Memory', graph: 'Knowledge Graph', settings: 'Settings', profile: 'Profile', voice: 'Voice Assistant', image: 'Image Studio', video: 'Video Studio', login: 'Sign in', register: 'Patient Registration', 'book-appointment': 'Book Appointment', doctors: 'Doctor Directory', 'hospital-info': 'Hospital Information', pharmacy: 'Pharmacy & Medicines', 'my-appointments': 'My Appointments', 'patient-dashboard': 'Patient Dashboard', 'doctor-dashboard': 'Doctor Dashboard', 'admin-dashboard': 'Admin Dashboard', analytics: 'Chatbot Analytics' } as Record<string, string>)[section] || 'AarogyaCare';

  return (
    <div className="app-layout">
      <a className="skip-link" href="#main">Skip to main content</a>
      <motion.div aria-hidden className="cursor-glow" style={{ x: glowSpringX, y: glowSpringY }} />
      <Sidebar
        section={section} onSection={setSection}
        conversations={conversations} activeId={activeId}
        onSelect={selectConversation} onNewChat={newChat}
        onRename={renameConversation} onDeleteRequest={setPendingDeleteConv}
        collapsed={collapsed} onToggleCollapse={() => setCollapsed((v) => !v)}
        mobileOpen={mobileOpen} onCloseMobile={() => setMobileOpen(false)}
        user={hosp.user}
        onLogout={() => { void hosp.logout(); setToast('Signed out. You are browsing as a guest.'); }}
      />

      <div className="main-col">
        <header className="top-header">
          <button type="button" className="icon-btn header-menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open navigation">
            <Menu size={18} />
          </button>
          <h1 className="header-title" title={headerTitle}>{headerTitle}</h1>
          <div className="header-actions">
            <div className="model-selector">
              <button type="button" className="model-selector-btn" onClick={() => setModelMenuOpen((v) => !v)}
                aria-haspopup="menu" aria-expanded={modelMenuOpen} aria-label="Select AI model">
                <span className={`model-dot ${settings.configured ? 'model-dot--on' : ''}`} aria-hidden />
                <span className="model-selector-text">
                  {settings.configured ? `${settings.providerName} · ${settings.model || 'no model set'}` : 'Local mode'}
                </span>
                <ChevronDown size={15} aria-hidden />
              </button>
              <AnimatePresence>
                {modelMenuOpen && (
                  <>
                    <button type="button" className="menu-backdrop" aria-label="Close model menu" onClick={() => setModelMenuOpen(false)} />
                    <motion.div className="model-menu" role="menu" aria-label="AI models"
                      initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: -4 }} transition={{ duration: 0.16, ease: 'easeOut' }}>
                      <button type="button" role="menuitem" className="model-menu-item" onClick={() => applyModelPreset('local')}>
                        <span>Local mode<small>No provider — identity, memory, graph, tools &amp; search only</small></span>
                        {!settings.configured && <Check size={15} aria-hidden />}
                      </button>
                      {PROVIDER_PRESETS.filter((p) => p.id !== 'custom').map((p) => (
                        <button key={p.id} type="button" role="menuitem" className="model-menu-item" onClick={() => applyModelPreset(p.id)}>
                          <span>{p.name}<small>{p.defaultModel}</small></span>
                          {settings.configured && settings.providerName === p.name && <Check size={15} aria-hidden />}
                        </button>
                      ))}
                      <button type="button" role="menuitem" className="model-menu-item" onClick={() => { setModelMenuOpen(false); setSection('settings'); }}>
                        <span>Configure custom endpoint<small>API key, base URL, streaming…</small></span>
                      </button>
                    </motion.div>
                  </>
                )}
              </AnimatePresence>
            </div>
            <button type="button" className="icon-btn" onClick={newChat} aria-label="New chat" title="New chat (Ctrl+Shift+O)">
              <SquarePen size={17} />
            </button>
            <button type="button" className="icon-btn"
              onClick={() => setSettings((s) => ({ ...s, theme: s.theme === 'light' ? 'dark' : 'light' }))}
              aria-label={settings.theme === 'light' ? 'Switch to dark theme' : 'Switch to light theme'} title="Toggle theme">
              {settings.theme === 'light' ? <Moon size={17} /> : <Sun size={17} />}
            </button>
            <button type="button" className="icon-btn" onClick={() => setSection('settings')} aria-label="Open settings" title="Settings">
              <SettingsIcon size={17} />
            </button>
          </div>
        </header>

        {!online && (
          <p className="offline-banner" role="alert"><WifiOff size={14} aria-hidden /> You appear to be offline — local memory, graph and history still work; model and search requests will fail until reconnected.</p>
        )}

        <main id="main" className="main-area">
          {section === 'chat' && (
            <ChatView
              messages={messages} onSend={(t) => void send(t)} coreState={coreState} settings={settings} voice={voiceUi}
              onToggleListen={() => void toggleListen()} onInterruptSpeech={() => { voice.stopSpeaking(); if (voiceUi.conversation) void voiceRef.current.startListening(); }}
              onAttachText={onDocumentAnalysed}
              busy={busy} onStop={stopGeneration} onRegenerate={regenerate}
              onSpeakMessage={(t) => voice.speak(t)}
              seedDraft={seedDraft} onSeedConsumed={() => setSeedDraft(null)}
              userName={hosp.user?.name ?? null}
              onMcqSelect={(m, oid) => void submitMcq(m, oid)}
              onFeedback={handleFeedback}
              onSectionAction={(s) => setSection(s as MainSection)}
            />
          )}
          {section !== 'chat' && (
            <div className="page-scroll">
              <div className="page-inner">
                {section === 'library' && (
                  <LibraryView items={library}
                    onDelete={(id) => setLibrary((prev) => prev.filter((x) => x.id !== id))}
                    onAsk={askAboutLibraryItem} />
                )}
                {section === 'skills' && <SkillsView />}
                {section === 'mcp' && <McpView settings={settings} onSettings={setSettings} />}
                {section === 'tools' && <ToolsView settings={settings} onSettings={setSettings} onDocumentAnalysed={onDocumentAnalysed} />}
                {section === 'memory' && (
                  <MemoryView memories={memories} onChange={setMemories}
                    autoMemory={settings.autoMemory} onAutoMemoryChange={(v) => setSettings((s) => ({ ...s, autoMemory: v }))}
                    onDeleteRequest={(m) => setPendingDelete([m])} />
                )}
                {section === 'graph' && <GraphView nodes={nodes} edges={edges} onChange={(n, e) => { setNodes(n); setEdges(e); }} />}
                {section === 'settings' && (
                  <ModelView settings={settings} onSettings={setSettings} stats={stats}
                    onClearConversations={() => setPendingClearAll(true)}
                    onOpenSection={(s) => setSection(s)} />
                )}
                {section === 'profile' && <ProfileView memories={memories} onOpenMemory={() => setSection('memory')} />}
                {section === 'voice' && (
                  <ErrorBoundary fallback={(
                    <div className="glass-panel">
                      <h2>Voice Assistant</h2>
                      <p className="error-text" role="alert">The voice panel hit an error. Your chats and settings are unaffected.</p>
                      <button type="button" className="btn btn--secondary btn--sm" onClick={() => window.location.reload()}>Try again</button>
                    </div>
                  )}>
                    <VoiceAssistantView voice={voiceUi} busy={busy} voiceError={voiceError}
                      lastUserText={[...messages].reverse().find((m) => m.role === 'user')?.text}
                      lastAssistantText={[...messages].reverse().find((m) => m.role === 'assistant' && m.text.trim())?.text}
                      settings={settings} onSettings={setSettings}
                      onToggleListen={() => void toggleListen()}
                      onInterruptSpeech={() => { voice.stopSpeaking(); if (voiceUi.conversation) void voiceRef.current.startListening(); }} />
                  </ErrorBoundary>
                )}
                {section === 'login' && <AuthView hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'register' && <PatientRegistrationForm hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'book-appointment' && <AppointmentForm hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'doctors' && <DoctorDirectory hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'hospital-info' && <HospitalInfoView hosp={hosp} />}
                {section === 'pharmacy' && <PharmacyView hosp={hosp} />}
                {section === 'my-appointments' && <MyAppointmentsView hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'patient-dashboard' && <PatientDashboard hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'doctor-dashboard' && <DoctorDashboard hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'admin-dashboard' && <AdminDashboard hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'analytics' && <AnalyticsView hosp={hosp} onNavigate={(s) => setSection(s)} />}
                {section === 'image' && <ImageStudioView settings={settings} onSettings={setSettings} />}
                {section === 'video' && <VideoStudioView settings={settings} onSettings={setSettings} />}
              </div>
            </div>
          )}
        </main>
      </div>

      <MediaPanel panel={mediaPanel} onClose={() => setMediaPanel(null)} />
      <ActionSheet sheet={actionSheet} />

      {toast && (
        <div className="toast" role="alert">
          <span>{toast}</span>
          <button type="button" className="mini-btn" onClick={() => setToast(null)} aria-label="Dismiss notification">✕</button>
        </div>
      )}

      <ConfirmDialog
        open={!!pendingConfirm}
        title="Open this website?"
        body={pendingConfirm ? (
          <><p>VICTUS wants to open:</p>
            <p className="mono">{pendingConfirm.host}</p>
            <p className="field-hint">{pendingConfirm.url}</p>
            <p className="field-hint">Nothing has been opened yet. Only confirm sites you recognize.</p></>
        ) : null}
        confirmLabel="Open website"
        onConfirm={() => {
          if (pendingConfirm) {
            const res = tryOpenUrl(pendingConfirm.url, preopenedTabRef.current);
            if (res.opened) {
              preopenedTabRef.current = null;
              showActionSheet(`Opening ${pendingConfirm.host}`, 'Opening your browser…');
            } else {
              showActionSheet(`Opening ${pendingConfirm.host}`, 'Pop-up blocked — tap Open', { href: pendingConfirm.url, sticky: true });
            }
          }
          setPendingConfirm(null);
        }}
        onCancel={() => setPendingConfirm(null)}
      />

      <ConfirmDialog
        open={!!pendingDelete}
        title={pendingDelete && pendingDelete.length > 1 ? `Delete ${pendingDelete.length} memories?` : 'Delete this memory?'}
        body={pendingDelete ? (
          <><p>This permanently removes the following saved {pendingDelete.length === 1 ? 'memory' : 'memories'}:</p>
            <ul>{pendingDelete.map((m) => <li key={m.id}><strong>{m.title}</strong> — {m.detail.slice(0, 140)}</li>)}</ul>
            <p className="field-hint">This cannot be undone. Export first from Memory if unsure.</p></>
        ) : null}
        confirmLabel={pendingDelete && pendingDelete.length > 1 ? `Delete ${pendingDelete.length} memories` : 'Delete memory'}
        onConfirm={confirmDeleteMemories}
        onCancel={() => setPendingDelete(null)}
      />

      <ConfirmDialog
        open={pendingClearAll}
        title="Clear all conversations?"
        body={<><p>This permanently deletes <strong>all {conversations.length} saved conversations</strong> on this device.</p>
          <p className="field-hint">Memories, settings and your library are not affected. This cannot be undone.</p></>}
        confirmLabel="Clear all conversations"
        onConfirm={confirmClearAll}
        onCancel={() => setPendingClearAll(false)}
      />

      <ConfirmDialog
        open={!!pendingDeleteConv}
        title="Delete this conversation?"
        body={pendingDeleteConv ? (
          <><p>This permanently deletes <strong>“{pendingDeleteConv.title}”</strong> ({pendingDeleteConv.messages.length} messages).</p>
            <p className="field-hint">This cannot be undone. Memories VICTUS saved from this chat are kept in Memory.</p></>
        ) : null}
        confirmLabel="Delete conversation"
        onConfirm={confirmDeleteConversation}
        onCancel={() => setPendingDeleteConv(null)}
      />
    </div>
  );
}
