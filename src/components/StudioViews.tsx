import { useState } from 'react';
import { motion } from 'framer-motion';
import { ImagePlus, Clapperboard, Download, Loader2, Sparkles } from 'lucide-react';
import type { Settings } from '../types';
import { Panel, fadeUp } from './ui';

/* Image + Video studios. Real calls against the configured provider's
   OpenAI-compatible endpoints — if the provider doesn't expose them,
   the real error is shown (never a fake result). */

function authHeaders(settings: Settings): Record<string, string> {
  const h: Record<string, string> = { 'Content-Type': 'application/json' };
  if (settings.apiKey) h.Authorization = `Bearer ${settings.apiKey}`;
  return h;
}

const apiBase = (s: Settings) => s.baseUrl.replace(/\/$/, '');

/* ------------------------------- Image Studio ------------------------------- */

export function ImageStudioView({ settings, onSettings }: {
  settings: Settings; onSettings: (s: Settings) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState('1024x1024');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<string | null>(null);
  const model = settings.imageModel || settings.model;

  const generate = async () => {
    setError(null); setResult(null);
    if (!settings.baseUrl.trim()) { setError('Connect a model in Settings first.'); return; }
    if (!model.trim()) { setError('Enter an image model name.'); return; }
    if (!prompt.trim()) { setError('Describe the image first.'); return; }
    setBusy(true);
    try {
      const res = await fetch(`${apiBase(settings)}/images/generations`, {
        method: 'POST',
        headers: authHeaders(settings),
        body: JSON.stringify({ model: model.trim(), prompt: prompt.trim(), n: 1, size, response_format: 'b64_json' }),
        signal: AbortSignal.timeout(180000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 200)}`);
      const json = JSON.parse(text) as { data?: { b64_json?: string; url?: string }[] };
      const first = json.data?.[0];
      if (first?.b64_json) setResult(`data:image/png;base64,${first.b64_json}`);
      else if (first?.url) setResult(first.url);
      else throw new Error('Provider returned no image data.');
    } catch (e) {
      setError(`Image generation failed: ${e instanceof Error ? e.message : 'network error'}`);
    } finally { setBusy(false); }
  };

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Image Studio" sub="Generate images with your configured provider.">
        <div className="field">
          <label htmlFor="img-prompt">Prompt</label>
          <textarea id="img-prompt" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)}
            placeholder="A futuristic assistant avatar portrait, violet rim light…" />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="img-model">Image model</label>
            <input id="img-model" value={settings.imageModel} onChange={(e) => onSettings({ ...settings, imageModel: e.target.value })}
              placeholder={settings.model || 'e.g. black-forest-labs/flux-dev'} />
          </div>
          <div className="field">
            <label htmlFor="img-size">Size</label>
            <select id="img-size" value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="1024x1024">Square · 1024×1024</option>
              <option value="1792x1024">Wide · 1792×1024</option>
              <option value="1024x1792">Tall · 1024×1792</option>
            </select>
          </div>
        </div>
        <button type="button" className="btn btn--primary" onClick={() => void generate()} disabled={busy || !prompt.trim()}>
          {busy ? <Loader2 size={15} className="spin" /> : <Sparkles size={15} />} Generate image
        </button>
        {error && <p className="error-text" role="alert">{error}</p>}
        {busy && <p className="field-hint" role="status">Generating…</p>}
        {result && (
          <div className="studio-result">
            <img src={result} alt={prompt || 'Generated image'} />
            <a className="btn btn--secondary btn--sm" href={result} download="victus-image.png"><Download size={14} /> Download</a>
          </div>
        )}
        {!result && !busy && !error && (
          <p className="studio-empty"><ImagePlus size={18} aria-hidden /> Your image will appear here.</p>
        )}
      </Panel>
    </motion.div>
  );
}

/* ------------------------------- Video Studio ------------------------------- */

export function VideoStudioView({ settings, onSettings }: {
  settings: Settings; onSettings: (s: Settings) => void;
}) {
  const [prompt, setPrompt] = useState('');
  const [size, setSize] = useState('1280x720');
  const [seconds, setSeconds] = useState('4');
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [videoUrl, setVideoUrl] = useState<string | null>(null);
  const model = settings.videoModel || settings.model;

  const poll = async (id: string): Promise<string> => {
    for (let attempt = 0; attempt < 45; attempt++) {
      await new Promise((r) => setTimeout(r, 4000));
      const res = await fetch(`${apiBase(settings)}/videos/${id}`, {
        headers: authHeaders(settings),
        signal: AbortSignal.timeout(30000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 160)}`);
      const job = JSON.parse(text) as { status?: string; error?: { message?: string } };
      setStatus(job.status ? `Status: ${job.status}` : 'Rendering…');
      if (job.status === 'completed' || job.status === 'succeeded') return id;
      if (job.status === 'failed' || job.status === 'error') {
        throw new Error(job.error?.message ?? 'Video generation failed on the provider.');
      }
    }
    throw new Error('Timed out waiting for the video. Check the provider later.');
  };

  const generate = async () => {
    setError(null); setVideoUrl(null); setStatus(null);
    if (!settings.baseUrl.trim()) { setError('Connect a model in Settings first.'); return; }
    if (!model.trim()) { setError('Enter a video model name.'); return; }
    if (!prompt.trim()) { setError('Describe the video first.'); return; }
    setBusy(true);
    setStatus('Queuing…');
    try {
      const res = await fetch(`${apiBase(settings)}/videos`, {
        method: 'POST',
        headers: authHeaders(settings),
        body: JSON.stringify({ model: model.trim(), prompt: prompt.trim(), size, seconds }),
        signal: AbortSignal.timeout(60000),
      });
      const text = await res.text();
      if (!res.ok) throw new Error(`HTTP ${res.status} — ${text.slice(0, 200)}`);
      const job = JSON.parse(text) as { id?: string; status?: string };
      if (!job.id) throw new Error('Provider returned no video job id.');
      setStatus(`Status: ${job.status ?? 'queued'}`);
      const doneId = await poll(job.id);
      const content = await fetch(`${apiBase(settings)}/videos/${doneId}/content`, {
        headers: settings.apiKey ? { Authorization: `Bearer ${settings.apiKey}` } : {},
        signal: AbortSignal.timeout(120000),
      });
      if (!content.ok) throw new Error(`Could not download the video (HTTP ${content.status}).`);
      const blob = await content.blob();
      setVideoUrl(URL.createObjectURL(blob));
      setStatus('Done');
    } catch (e) {
      setError(`Video generation failed: ${e instanceof Error ? e.message : 'network error'}`);
      setStatus(null);
    } finally { setBusy(false); }
  };

  return (
    <motion.div {...fadeUp} className="view-stack">
      <Panel title="Video Studio" sub="Generate videos with a video-capable provider.">
        <div className="field">
          <label htmlFor="vid-prompt">Prompt</label>
          <textarea id="vid-prompt" rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)}
            placeholder="A 3D assistant waves hello, cinematic violet light…" />
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="vid-model">Video model</label>
            <input id="vid-model" value={settings.videoModel} onChange={(e) => onSettings({ ...settings, videoModel: e.target.value })}
              placeholder="e.g. sora-2" />
          </div>
          <div className="field">
            <label htmlFor="vid-size">Size</label>
            <select id="vid-size" value={size} onChange={(e) => setSize(e.target.value)}>
              <option value="1280x720">Wide · 1280×720</option>
              <option value="720x1280">Tall · 720×1280</option>
              <option value="1024x1024">Square · 1024×1024</option>
            </select>
          </div>
        </div>
        <div className="field-row">
          <div className="field">
            <label htmlFor="vid-seconds">Length</label>
            <select id="vid-seconds" value={seconds} onChange={(e) => setSeconds(e.target.value)}>
              <option value="4">4 seconds</option>
              <option value="8">8 seconds</option>
              <option value="12">12 seconds</option>
            </select>
          </div>
          <div className="field" aria-hidden="true" />
        </div>
        <button type="button" className="btn btn--primary" onClick={() => void generate()} disabled={busy || !prompt.trim()}>
          {busy ? <Loader2 size={15} className="spin" /> : <Clapperboard size={15} />} Generate video
        </button>
        {error && <p className="error-text" role="alert">{error}</p>}
        {status && <p className="field-hint" role="status">{status}</p>}
        {videoUrl && (
          <div className="studio-result">
            <video src={videoUrl} controls playsInline />
            <a className="btn btn--secondary btn--sm" href={videoUrl} download="victus-video.mp4"><Download size={14} /> Download</a>
          </div>
        )}
        {!videoUrl && !busy && !error && (
          <p className="studio-empty"><Clapperboard size={18} aria-hidden /> Your video will appear here.</p>
        )}
      </Panel>
    </motion.div>
  );
}
