import { useEffect, useState } from 'react';
import { motion } from 'framer-motion';
import { Mic, MicOff, Square, Volume2, VolumeX } from 'lucide-react';
import type { Settings } from '../types';
import type { VoiceUiState } from './ChatView';
import { recognitionSupported, synthesisSupported, listVoices } from '../voice';
import { Panel, fadeUp } from './ui';
import VoiceBars from './VoiceBars';

/* Dedicated voice assistant surface — the ONE place for voice controls:
   big talk button with live state stage, real-time transcript, last reply,
   language/voice/speed/replies settings, and microphone permission status.
   Renders correctly even when mic is denied or voice APIs are unavailable. */
export default function VoiceAssistantView({ voice, busy = false, voiceError, lastUserText, lastAssistantText, settings, onSettings, onToggleListen, onInterruptSpeech }: {
  voice: VoiceUiState;
  busy?: boolean;
  voiceError?: string | null;
  lastUserText?: string;
  lastAssistantText?: string;
  settings: Settings;
  onSettings: (s: Settings) => void;
  onToggleListen: () => void;
  onInterruptSpeech: () => void;
}) {
  const [recOk] = useState(() => { try { return recognitionSupported(); } catch { return false; } });
  const [synOk] = useState(() => { try { return synthesisSupported(); } catch { return false; } });
  const [voices, setVoices] = useState<SpeechSynthesisVoice[]>(() => listVoices());
  const [perm, setPerm] = useState<string>('unknown');

  useEffect(() => {
    if (!synOk) return;
    const refresh = () => setVoices(listVoices());
    window.speechSynthesis.addEventListener('voiceschanged', refresh);
    return () => window.speechSynthesis.removeEventListener('voiceschanged', refresh);
  }, [synOk]);

  useEffect(() => {
    let cancelled = false;
    const query = async () => {
      try {
        const status = await navigator.permissions.query({ name: 'microphone' } as PermissionDescriptor);
        if (cancelled) return;
        setPerm(status.state);
        status.onchange = () => { if (!cancelled) setPerm(status.state); };
      } catch { if (!cancelled) setPerm('unavailable'); }
    };
    void query();
    return () => { cancelled = true; };
  }, []);

  const sessionOn = voice.conversation || voice.listening;
  const stageKey = voice.speaking ? 'speaking' : voice.listening ? 'listening' : busy ? 'processing' : 'idle';
  const status = voice.speaking
    ? 'Speaking — tap the square to interrupt'
    : voice.listening
      ? 'Listening…'
      : busy
        ? 'Processing your command…'
        : voice.conversation
          ? 'Voice session on'
          : 'Ready';
  const permLabel = perm === 'granted' ? 'Granted' : perm === 'denied' ? 'Denied — allow mic access in your browser' : perm === 'prompt' ? 'Not asked yet' : perm === 'unavailable' ? 'Unavailable here' : 'Unknown';

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Voice Assistant">
        <div className={`voice-stage voice-stage--${stageKey}`}>
          <span className="voice-big-btn-wrap">
            {voice.speaking ? (
              <button type="button" className="voice-big-btn voice-big-btn--live" onClick={onInterruptSpeech}
                aria-label="Interrupt VICTUS speech" title="Interrupt speech">
                <Square size={30} fill="currentColor" />
              </button>
            ) : (
              <button type="button" className={`voice-big-btn ${voice.listening ? 'voice-big-btn--live' : ''} ${voice.conversation && !voice.listening ? 'voice-big-btn--session' : ''}`}
                onClick={onToggleListen} disabled={!recOk}
                aria-pressed={sessionOn}
                aria-label={sessionOn ? 'Stop voice conversation' : 'Start voice conversation'}
                title={recOk ? (sessionOn ? 'Stop voice conversation' : 'Start talking') : 'Voice input is not supported in this browser'}>
                {voice.listening ? <MicOff size={32} /> : <Mic size={32} />}
              </button>
            )}
          </span>
          <p className="voice-assistant-status" role="status">
            <span className={`rec-dot ${stageKey === 'speaking' ? 'rec-dot--speaking' : ''} ${stageKey === 'idle' ? 'rec-dot--idle' : ''}`} aria-hidden />
            {status}
          </p>
          <div className="voice-bars-wrap">
            <VoiceBars mode={voice.speaking ? 'speaking' : voice.listening ? 'listening' : 'idle'} large />
          </div>
          {voice.interim ? (
            <p className="voice-transcript">“{voice.interim}”</p>
          ) : lastUserText ? (
            <p className="voice-transcript voice-transcript--last">You: {lastUserText}</p>
          ) : null}
          {voiceError && <p className="voice-error" role="alert">{voiceError}</p>}
          {!recOk && <p className="field-hint">Voice input needs Chrome or Edge on desktop. Text chat keeps working.</p>}
        </div>

        {lastAssistantText && (
          <div className="voice-response">
            <span className="voice-response-label">VICTUS</span>
            <p>{lastAssistantText}</p>
          </div>
        )}

        <div className="field-row voice-settings-grid">
          <div className="field">
            <label htmlFor="voice-lang">Language</label>
            <select id="voice-lang" value={settings.voiceLang}
              onChange={(e) => onSettings({ ...settings, voiceLang: e.target.value as Settings['voiceLang'] })}>
              <option value="en-IN">English (India)</option>
              <option value="hi-IN">Hindi / Hinglish</option>
              <option value="en-US">English (US)</option>
            </select>
          </div>
          <div className="field">
            <label htmlFor="voice-picker">Voice</label>
            <select id="voice-picker" value={settings.voiceName} disabled={!synOk}
              onChange={(e) => onSettings({ ...settings, voiceName: e.target.value })}>
              <option value="">Auto — best male voice</option>
              {voices.map((v) => (
                <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>
              ))}
            </select>
          </div>
        </div>
        <div className="field-row voice-settings-grid">
          <div className="field">
            <label htmlFor="voice-rate">Speech speed · {Math.round((settings.speechRate || 1) * 100)}%</label>
            <input id="voice-rate" type="range" min={0.8} max={1.25} step={0.05} disabled={!synOk}
              value={settings.speechRate || 1}
              onChange={(e) => onSettings({ ...settings, speechRate: Number(e.target.value) })} />
          </div>
          <div className="field">
            <label htmlFor="voiceover-toggle">Voice replies</label>
            <span className="voice-toggle-row">
              <button type="button" id="voiceover-toggle" className="icon-btn" disabled={!synOk}
                aria-pressed={settings.speakReplies}
                aria-label="Toggle voiceover"
                title={settings.speakReplies ? 'Voiceover on — click to mute' : 'Voiceover off — click to read replies aloud'}
                onClick={() => onSettings({ ...settings, speakReplies: !settings.speakReplies })}>
                {settings.speakReplies ? <Volume2 size={17} /> : <VolumeX size={17} />}
              </button>
              <span className="field-hint">{settings.speakReplies ? 'On — replies are spoken aloud' : 'Off — replies are text only'}</span>
            </span>
          </div>
        </div>
        <p className="field-hint voice-permission">
          Microphone: {permLabel}{!synOk ? ' · Speech output unavailable in this browser' : ''}
        </p>
      </Panel>
    </motion.div>
  );
}
