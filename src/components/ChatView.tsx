import { Suspense, lazy, useEffect, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  Mic, MicOff, SendHorizontal, Square, Volume2, Paperclip,
  Copy, Check, RotateCcw, Sparkles, ThumbsUp, ThumbsDown, ArrowRight, Siren,
} from 'lucide-react';
import type { ChatMessage, CoreState, Settings } from '../types';
import { DomFallbackOrb } from './CoreFallback';
import VoiceBars from './VoiceBars';
import { readDocument, recognitionSupported, synthesisSupported } from '../voice';

const Core3D = lazy(() => import('./Core3D'));

export interface VoiceUiState {
  listening: boolean;
  speaking: boolean;
  conversation: boolean;
  interim: string;
}

const STATE_PILL: Record<CoreState, string> = {
  idle: 'Calm & ready',
  listening: 'Listening to you',
  thinking: 'Thinking',
  responding: 'Speaking',
  error: 'Needs attention',
};

const SUGGESTIONS = [
  { title: 'Mere pet mein dard ho raha hai', sub: 'Answer a few questions' },
  { title: 'Which doctors are available today?', sub: 'Timings & fees' },
  { title: 'How many ICU beds are free?', sub: 'Live bed availability' },
  { title: 'What is the consultation fee of Dr. Sharma?', sub: 'Hospital charges' },
];

/* ------------------------- tiny Markdown + highlight ------------------------- */

const KEYWORDS = new Set('const let var function return import from export if else for while class interface type await async new def print True False None public private static void int string bool true false null this switch case break try catch finally throw extends'.split(' '));

function highlightLine(line: string, keyPrefix: string): ReactNode[] {
  const re = /(\/\/.*$|#.*$)|("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(\d+(?:\.\d+)?)\b|([A-Za-z_$][\w$]*)/g;
  const out: ReactNode[] = [];
  let last = 0; let m: RegExpExecArray | null; let i = 0;
  while ((m = re.exec(line)) !== null) {
    if (m.index > last) out.push(<span key={`${keyPrefix}t${i++}`}>{line.slice(last, m.index)}</span>);
    const [full, comment, str, num, word] = m;
    if (comment) out.push(<span key={`${keyPrefix}c${i++}`} className="tok-com">{full}</span>);
    else if (str) out.push(<span key={`${keyPrefix}s${i++}`} className="tok-str">{full}</span>);
    else if (num) out.push(<span key={`${keyPrefix}n${i++}`} className="tok-num">{full}</span>);
    else if (word && KEYWORDS.has(word)) out.push(<span key={`${keyPrefix}k${i++}`} className="tok-kw">{full}</span>);
    else if (word && line[re.lastIndex] === '(') out.push(<span key={`${keyPrefix}f${i++}`} className="tok-fn">{full}</span>);
    else out.push(<span key={`${keyPrefix}w${i++}`}>{full}</span>);
    last = re.lastIndex;
    if (comment) break;
  }
  if (last < line.length) out.push(<span key={`${keyPrefix}z`}>{line.slice(last)}</span>);
  return out;
}

function renderInline(text: string, keyPrefix: string): ReactNode[] {
  const parts = text.split(/(\*\*[^*]+\*\*|\*[^*\n]+\*|`[^`]+`|\[[^\]]+\]\(https?:\/\/[^\s)]+\))/g).filter(Boolean);
  return parts.map((p, i) => {
    if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={`${keyPrefix}-${i}`}>{p.slice(2, -2)}</strong>;
    if (p.startsWith('`') && p.endsWith('`')) return <code key={`${keyPrefix}-${i}`} className="inline-code">{p.slice(1, -1)}</code>;
    const link = /^\[([^\]]+)\]\((https?:\/\/[^\s)]+)\)$/.exec(p);
    if (link) return <a key={`${keyPrefix}-${i}`} href={link[2]} target="_blank" rel="noreferrer noopener" className="msg-link">{link[1]}</a>;
    if (p.startsWith('*') && p.endsWith('*') && p.length > 2) return <em key={`${keyPrefix}-${i}`}>{p.slice(1, -1)}</em>;
    return <span key={`${keyPrefix}-${i}`}>{p}</span>;
  });
}

function RichText({ text }: { text: string }) {
  const blocks = text.split(/```(\w*)\n?([\s\S]*?)```/g);
  const nodes: ReactNode[] = [];
  for (let i = 0; i < blocks.length; i += 3) {
    const chunk = blocks[i] ?? '';
    const lang = blocks[i + 1] ?? '';
    const code = blocks[i + 2] ?? '';
    if (chunk.trim()) {
      chunk.split('\n').forEach((line, j) => {
        if (line.trim() === '') return;
        const heading = /^(#{1,3})\s+(.*)/.exec(line);
        if (heading) {
          nodes.push(<p key={`${i}-${j}`} className={`msg-heading msg-heading--${heading[1].length}`}>{renderInline(heading[2], `${i}-${j}`)}</p>);
        } else if (/^\s*[-•*]\s+/.test(line)) {
          nodes.push(<p key={`${i}-${j}`} className="msg-line msg-bullet">{renderInline(line.replace(/^\s*[-•*]\s+/, ''), `${i}-${j}`)}</p>);
        } else if (/^\s*\d+[.)]\s+/.test(line)) {
          nodes.push(<p key={`${i}-${j}`} className="msg-line msg-bullet">{renderInline(line.replace(/^\s*(\d+[.)])\s+/, '$1 '), `${i}-${j}`)}</p>);
        } else {
          nodes.push(<p key={`${i}-${j}`} className="msg-line">{renderInline(line, `${i}-${j}`)}</p>);
        }
      });
    }
    if (i + 2 < blocks.length) {
      const lines = code.replace(/\n$/, '').split('\n');
      nodes.push(
        <pre key={`c${i}`} className="code-block" tabIndex={0} aria-label={lang ? `${lang} code block` : 'Code block'}>
          <code>{lines.map((ln, li) => <span key={li} className="code-line">{highlightLine(ln, `${i}-${li}`)}{'\n'}</span>)}</code>
        </pre>,
      );
    }
  }
  return <>{nodes}</>;
}

/* ---------------------------------- view ---------------------------------- */

export default function ChatView({
  messages, onSend, coreState, settings, voice, onToggleListen, onInterruptSpeech,
  onAttachText, busy, onStop, onRegenerate, onSpeakMessage, seedDraft, onSeedConsumed,
  userName, onMcqSelect, onFeedback, onSectionAction,
}: {
  messages: ChatMessage[];
  onSend: (text: string) => void;
  coreState: CoreState;
  settings: Settings;
  voice: VoiceUiState;
  onToggleListen: () => void;
  onInterruptSpeech: () => void;
  onAttachText: (name: string, content: string) => void;
  busy: boolean;
  onStop: () => void;
  onRegenerate: () => void;
  onSpeakMessage: (text: string) => void;
  seedDraft: string | null;
  onSeedConsumed: () => void;
  userName?: string | null;
  onMcqSelect?: (msg: ChatMessage, optionId: string) => void;
  onFeedback?: (msgId: string, sentiment: 'positive' | 'negative') => void;
  onSectionAction?: (section: string) => void;
}) {
  const [draft, setDraft] = useState('');
  const [attachErr, setAttachErr] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const areaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const stickRef = useRef(true);
  const recOk = recognitionSupported();
  const synOk = synthesisSupported();
  const empty = messages.length === 0;
  const lastAssistantId = [...messages].reverse().find((m) => m.role === 'assistant')?.id;
  const lastMsg = messages[messages.length - 1];
  const showTyping = busy && (!lastMsg || lastMsg.role === 'user' || !lastMsg.text.trim());

  useEffect(() => {
    if (seedDraft != null) { setDraft(seedDraft); onSeedConsumed(); areaRef.current?.focus(); }
  }, [seedDraft, onSeedConsumed]);

  useEffect(() => {
    const el = scrollRef.current;
    if (el && stickRef.current && settings.autoScroll !== false) el.scrollTop = el.scrollHeight;
  }, [messages, voice.interim, settings.autoScroll]);

  const autosize = () => {
    const ta = areaRef.current;
    if (!ta) return;
    ta.style.height = 'auto';
    ta.style.height = Math.min(172, ta.scrollHeight) + 'px';
  };

  const submit = (e?: React.FormEvent) => {
    e?.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;
    setDraft('');
    requestAnimationFrame(autosize);
    stickRef.current = true;
    onSend(text);
  };

  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setAttachErr(null);
    try {
      const content = await readDocument(f);
      onAttachText(f.name, content.slice(0, 60000));
    } catch (err) {
      setAttachErr(err instanceof Error ? err.message : 'Could not read that file.');
    }
  };

  const copy = async (id: string, text: string) => {
    try { await navigator.clipboard.writeText(text); setCopiedId(id); setTimeout(() => setCopiedId(null), 1600); } catch { /* clipboard unavailable */ }
  };

  return (
    <div className={`chatview${voice.listening || voice.speaking ? ' chatview--voice' : ''}`}>
      <div className="chat-scroll" ref={scrollRef} role="log" aria-label="Conversation"
        onScroll={(e) => {
          const el = e.currentTarget;
          stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
        }}>
        <motion.div
          className={`chat-stage ${empty ? 'chat-stage--empty' : 'chat-stage--active'}`}
          initial={{ opacity: 0, scale: 0.94, y: 12 }}
          animate={{ opacity: 1, scale: 1, y: 0 }}
          transition={{ type: 'spring', stiffness: 120, damping: 20, mass: 0.9 }}
        >
          <Suspense fallback={<DomFallbackOrb state={coreState} />}>
            <Core3D state={coreState} forceFallback={settings.forceFallbackCore} hero={empty} attentive={draft.trim().length > 0} />
          </Suspense>
          {empty && (
            <motion.div className="chat-welcome"
              initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.18, duration: 0.5, ease: [0.22, 1, 0.36, 1] }}>
              <h1 className="chat-hello">Hello{userName ? `, ${userName.split(' ')[0]}` : ''}</h1>
              <p className="chat-sub">I&apos;m Aarogya, your hospital assistant. How can I help you today?</p>
            </motion.div>
          )}
          <div className="orb-state-row" aria-live="polite">
            <AnimatePresence mode="wait" initial={false}>
              <motion.span
                key={coreState}
                className={`orb-state-pill orb-state-pill--${coreState}`}
                initial={{ opacity: 0, y: 6, scale: 0.92 }}
                animate={{ opacity: 1, y: 0, scale: 1 }}
                exit={{ opacity: 0, y: -6, scale: 0.92 }}
                transition={{ duration: 0.22, ease: 'easeOut' }}
              >
                <span className="orb-state-dot" aria-hidden />
                {STATE_PILL[coreState]}
              </motion.span>
            </AnimatePresence>
          </div>
        </motion.div>

        <div className="chat-thread">
          <AnimatePresence initial={false}>
            {messages.map((m) => m.role === 'user' ? (
              <motion.div key={m.id} initial={{ opacity: 0, y: 16, scale: 0.96, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} transition={{ type: 'spring', stiffness: 320, damping: 28, mass: 0.7 }} className="row-user">
                <div className="bubble-user">{m.text}</div>
                <button type="button" className="msg-action msg-action--user" onClick={() => void copy(m.id, m.text)} aria-label="Copy message">
                  {copiedId === m.id ? <Check size={13} /> : <Copy size={13} />}
                </button>
              </motion.div>
            ) : (
              <motion.div key={m.id} initial={{ opacity: 0, y: 16, scale: 0.97, filter: 'blur(4px)' }} animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }} transition={{ type: 'spring', stiffness: 300, damping: 28, mass: 0.75 }} className="row-ai">
                <div className={`ai-body ${m.kind === 'error' ? 'ai-body--error' : ''} ${m.emergency ? 'ai-body--emergency' : ''}`}>
                  <RichText text={m.text} />
                  {m.emergency && (
                    <p className="h-emergency-banner" role="alert"><Siren size={14} aria-hidden /> Urgent guidance above — please follow it now. Emergency is open 24x7.</p>
                  )}
                  {m.mcq && (
                    <div className="h-mcq" aria-label="Question options">
                      <p className="h-mcq-q">{m.mcq.question} <span className="field-hint">({m.mcq.stepIndex + 1} of {m.mcq.totalSteps})</span></p>
                      <div className="h-mcq-options">
                        {m.mcq.options.map((o) => (
                          <button
                            key={o.id} type="button"
                            className={`h-mcq-option ${m.mcq!.selectedId === o.id ? 'h-mcq-option--selected' : ''}`}
                            disabled={busy || m.mcq!.selectedId === o.id}
                            aria-pressed={m.mcq!.selectedId === o.id}
                            onClick={() => onMcqSelect?.(m, o.id)}
                          >
                            {o.label}
                          </button>
                        ))}
                      </div>
                      {m.mcq.selectedId && <p className="field-hint">Answer recorded — tap a different option above to change it.</p>}
                    </div>
                  )}
                  {!!m.actions?.length && (
                    <div className="h-action-chips">
                      {m.actions.map((a) => (
                        <button key={a.section} type="button" className="btn btn--secondary btn--sm" onClick={() => onSectionAction?.(a.section)}>
                          {a.label} <ArrowRight size={13} aria-hidden />
                        </button>
                      ))}
                    </div>
                  )}
                  {busy && m.id === lastAssistantId && m.text.trim() && <span className="stream-pulse" aria-hidden />}
                  {(m.tools?.length || m.retrievedMemoryIds?.length) ? (
                    <p className="ai-meta">
                      {m.tools?.map((t) => <span key={t} className="badge badge--accent">tool: {t}</span>)}
                      {!!m.retrievedMemoryIds?.length && <span className="badge">used {m.retrievedMemoryIds.length} saved {m.retrievedMemoryIds.length === 1 ? 'memory' : 'memories'}</span>}
                    </p>
                  ) : null}
                </div>
                {m.text.trim() && (
                  <div className="ai-actions">
                    <button type="button" className="msg-action" onClick={() => void copy(m.id, m.text)} aria-label="Copy response">
                      {copiedId === m.id ? <Check size={13} /> : <Copy size={13} />}<span>{copiedId === m.id ? 'Copied' : 'Copy'}</span>
                    </button>
                    {synOk && (
                      <button type="button" className="msg-action" onClick={() => onSpeakMessage(m.text)} aria-label="Read response aloud">
                        <Volume2 size={13} /><span>Listen</span>
                      </button>
                    )}
                    {m.eventId && onFeedback && (
                      <>
                        <button type="button" className={`msg-action ${m.feedback === 'positive' ? 'msg-action--on' : ''}`} aria-pressed={m.feedback === 'positive'}
                          onClick={() => onFeedback(m.id, 'positive')} aria-label="Helpful response">
                          <ThumbsUp size={13} /><span>{m.feedback === 'positive' ? 'Thanks' : 'Helpful'}</span>
                        </button>
                        <button type="button" className={`msg-action ${m.feedback === 'negative' ? 'msg-action--on-bad' : ''}`} aria-pressed={m.feedback === 'negative'}
                          onClick={() => onFeedback(m.id, 'negative')} aria-label="Not helpful response">
                          <ThumbsDown size={13} /><span>{m.feedback === 'negative' ? 'Noted' : 'Not helpful'}</span>
                        </button>
                      </>
                    )}
                    {m.id === lastAssistantId && !busy && (
                      <button type="button" className="msg-action" onClick={onRegenerate} aria-label="Regenerate response">
                        <RotateCcw size={13} /><span>Regenerate</span>
                      </button>
                    )}
                  </div>
                )}
              </motion.div>
            ))}
          </AnimatePresence>

          {showTyping && (
            <div className="row-ai" role="status" aria-label="Aarogya is thinking">
              <span className="vi-thinking">
                <span className="vi-thinking-mark" aria-hidden><Sparkles size={13} /></span>
                <span className="think-dots" aria-hidden><i /><i /><i /></span>
                <span className="vi-thinking-label">Thinking...</span>
              </span>
            </div>
          )}
          {voice.listening && (
            <p className="voice-heard" role="status">
              <span className="rec-dot" aria-hidden /> Listening{voice.interim ? ` — “${voice.interim}”` : '…'}
            </p>
          )}
          {voice.speaking && (
            <p className="voice-heard voice-speaking" role="status">
              <span className="rec-dot rec-dot--speaking" aria-hidden /> Speaking — tap the square button to interrupt
            </p>
          )}
          {voice.conversation && busy && !showTyping && (
            <p className="voice-heard voice-processing" role="status">
              <span className="rec-dot rec-dot--speaking" aria-hidden /> Processing your command…
            </p>
          )}
          {voice.conversation && (
            <div className="voice-status-row">
              <VoiceBars mode={voice.speaking ? 'speaking' : voice.listening ? 'listening' : 'idle'} />
            </div>
          )}
        </div>
      </div>

      <div className="composer-wrap">
        {empty && (
          <div className="suggestions" aria-label="Suggested prompts">
            {SUGGESTIONS.map((s, i) => (
              <motion.button
                key={s.title} type="button" className="suggestion-card"
                onClick={() => onSend(s.title)} disabled={busy}
                initial={{ opacity: 0, y: 18 }} animate={{ opacity: 1, y: 0 }}
                transition={{ delay: 0.3 + i * 0.08, duration: 0.45, ease: [0.22, 1, 0.36, 1] }}
                whileHover={busy ? undefined : { y: -3 }}
                whileTap={busy ? undefined : { scale: 0.97 }}
              >
                <strong>{s.title}</strong><span>{s.sub}</span>
              </motion.button>
            ))}
          </div>
        )}
        {attachErr && <p className="error-text composer-error" role="alert">{attachErr}</p>}
        <form className={`composer${voice.conversation ? ' composer--voice' : ''}`} onSubmit={submit}>
          <input ref={fileRef} type="file" accept=".pdf,.txt,.md,.json,.csv,.ts,.tsx,.js,.jsx,.py,.html,.css" className="visually-hidden" aria-label="Attach document to analyse"
            onChange={(e) => void onFile(e.target.files?.[0])} />
          <button type="button" className="orb-icon-btn" onClick={() => fileRef.current?.click()} aria-label="Attach a document" title="Attach document">
            <Paperclip size={17} />
          </button>
          <label className="visually-hidden" htmlFor="chat-input">Message Aarogya</label>
          <textarea
            id="chat-input" ref={areaRef} value={draft} rows={1}
            onChange={(e) => { setDraft(e.target.value); autosize(); }}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              if (settings.enterToSend !== false) {
                if (!e.shiftKey) { e.preventDefault(); submit(); }
              } else if (e.ctrlKey || e.metaKey) {
                e.preventDefault(); submit();
              }
            }}
            placeholder="Message Aarogya…" autoComplete="off"
          />
          {voice.speaking ? (
            <button type="button" className="orb-icon-btn orb-icon-btn--accent" onClick={onInterruptSpeech} aria-label="Interrupt VICTUS speech" title="Interrupt speech">
              <Square size={16} />
            </button>
          ) : (
            <button type="button" className={`orb-icon-btn ${voice.listening ? 'orb-icon-btn--live' : voice.conversation ? 'orb-icon-btn--accent' : ''}`} onClick={onToggleListen} disabled={!recOk || (busy && !voice.conversation)}
              aria-pressed={voice.listening || voice.conversation} aria-label={voice.listening ? 'Stop listening' : voice.conversation ? 'Stop voice conversation' : 'Talk to VICTUS (microphone)'} title={recOk ? (voice.conversation ? 'Voice conversation on — click to stop' : 'Voice conversation — talk hands-free') : 'Voice input is not supported in this browser'}>
              {voice.listening ? <MicOff size={17} /> : <Mic size={17} />}
            </button>
          )}
          {busy ? (
            <button type="button" className="orb-send-btn orb-send-btn--stop" onClick={onStop} aria-label="Stop generating" title="Stop generating">
              <Square size={15} fill="currentColor" />
            </button>
          ) : (
            <button type="submit" className="orb-send-btn" disabled={!draft.trim()} aria-label="Send message">
              <SendHorizontal size={18} />
            </button>
          )}
        </form>
        <p className="composer-note">
          {settings.enterToSend !== false ? 'Enter to send · Shift+Enter for a new line' : 'Enter for a new line · Ctrl+Enter to send'}
          {!recOk ? ' · Voice input needs Chrome/Edge on desktop' : ''}
          {settings.configured ? '' : ' · Local mode: connect a model in Settings for full answers.'}
        </p>
        <p className="medical-note" role="note">Medical disclaimer: Aarogya provides hospital information only and cannot diagnose illness or prescribe medicines. For serious symptoms, please contact Emergency (24x7) or visit the hospital.</p>
      </div>
    </div>
  );
}
