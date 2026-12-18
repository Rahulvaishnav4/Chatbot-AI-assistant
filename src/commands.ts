/* Voice/text command actions — "Hey Victus, open YouTube" actually does it.
   Pure parsing here; App performs the side effects (window.open, navigation,
   theme, voice session). Unknown phrasing falls through to normal chat. */

export type CommandAction =
  | 'dark' | 'light' | 'newchat' | 'settings' | 'profile' | 'memory'
  | 'voice' | 'image' | 'video' | 'stopvoice'
  | 'home' | 'back' | 'scrolldown' | 'scrollup' | 'scrolltop' | 'scrollbottom' | 'clearall';

export interface ParsedCommand {
  url?: string;
  /** In-app interface to open (e.g. embedded YouTube player) instead of a new tab. */
  panel?: { title: string; embedUrl: string; openUrl: string };
  /** Sensitive action (unknown domain / AI-decided URL): user must confirm first. */
  confirm?: boolean;
  text?: string;
  action?: CommandAction;
}

/* Strip a wake-word prefix so "Hey Victus, open YouTube" becomes "open YouTube". */
export function stripWake(text: string): string {
  const stripped = text.replace(/^\s*(hey|hi|ok|okay|hello)\s+victus\b[\s,:-]*/i, '').trim();
  return stripped || text;
}

const SITES: Record<string, { name: string; url: string }> = {
  youtube: { name: 'YouTube', url: 'https://www.youtube.com' },
  google: { name: 'Google', url: 'https://www.google.com' },
  gmail: { name: 'Gmail', url: 'https://mail.google.com' },
  youtubecom: { name: 'YouTube', url: 'https://www.youtube.com' },
  github: { name: 'GitHub', url: 'https://github.com' },
  facebook: { name: 'Facebook', url: 'https://www.facebook.com' },
  instagram: { name: 'Instagram', url: 'https://www.instagram.com' },
  twitter: { name: 'X (Twitter)', url: 'https://x.com' },
  x: { name: 'X', url: 'https://x.com' },
  linkedin: { name: 'LinkedIn', url: 'https://www.linkedin.com' },
  reddit: { name: 'Reddit', url: 'https://www.reddit.com' },
  amazon: { name: 'Amazon', url: 'https://www.amazon.in' },
  spotify: { name: 'Spotify', url: 'https://open.spotify.com' },
  netflix: { name: 'Netflix', url: 'https://www.netflix.com' },
  chatgpt: { name: 'ChatGPT', url: 'https://chatgpt.com' },
  wikipedia: { name: 'Wikipedia', url: 'https://www.wikipedia.org' },
  maps: { name: 'Google Maps', url: 'https://maps.google.com' },
  'google maps': { name: 'Google Maps', url: 'https://maps.google.com' },
  news: { name: 'Google News', url: 'https://news.google.com' },
  whatsapp: { name: 'WhatsApp Web', url: 'https://web.whatsapp.com' },
  telegram: { name: 'Telegram Web', url: 'https://web.telegram.org' },
  drive: { name: 'Google Drive', url: 'https://drive.google.com' },
  'google drive': { name: 'Google Drive', url: 'https://drive.google.com' },
  flipkart: { name: 'Flipkart', url: 'https://www.flipkart.com' },
  myntra: { name: 'Myntra', url: 'https://www.myntra.com' },
  zomato: { name: 'Zomato', url: 'https://www.zomato.com' },
  swiggy: { name: 'Swiggy', url: 'https://www.swiggy.com' },
  hotstar: { name: 'Disney+ Hotstar', url: 'https://www.hotstar.com' },
  'disney plus': { name: 'Disney+', url: 'https://www.disneyplus.com' },
  'prime video': { name: 'Prime Video', url: 'https://www.primevideo.com' },
  coursera: { name: 'Coursera', url: 'https://www.coursera.org' },
  udemy: { name: 'Udemy', url: 'https://www.udemy.com' },
  'stack overflow': { name: 'Stack Overflow', url: 'https://stackoverflow.com' },
  discord: { name: 'Discord', url: 'https://discord.com/app' },
  notion: { name: 'Notion', url: 'https://www.notion.so' },
  figma: { name: 'Figma', url: 'https://www.figma.com' },
  zoom: { name: 'Zoom', url: 'https://zoom.us/join' },
  weather: { name: 'The Weather Channel', url: 'https://weather.com' },
  booking: { name: 'Booking.com', url: 'https://www.booking.com' },
};

const NAV_ACTIONS: Record<string, CommandAction> = {
  settings: 'settings', profile: 'profile', memory: 'memory', memories: 'memory',
  'voice assistant': 'voice', voice: 'voice',
  'image studio': 'image', 'image generator': 'image', images: 'image',
  'video studio': 'video', 'video generator': 'video', videos: 'video',
};

function siteKey(raw: string): string {
  return raw.trim().toLowerCase().replace(/\s+please$/i, '').replace(/\.com$/, '').replace(/\s+/g, ' ');
}

export function parseCommand(rawText: string): ParsedCommand | null {
  const t = stripWake(rawText).trim();
  const lower = t.toLowerCase();

  /* YouTube search / play — opens the in-app YouTube player interface */
  let m = /^(?:play|search(?:\s+on)?\s+youtube(?:\s+for)?|youtube\s+(?:search|play)(?:\s+for)?)\s+(.+)$/i.exec(t);
  if (m) {
    const q = m[1].trim().replace(/\s+please$/i, '');
    return {
      panel: {
        title: `YouTube — ${q}`,
        embedUrl: `https://www.youtube-nocookie.com/embed?listType=search&list=${encodeURIComponent(q)}`,
        openUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
      },
      text: `Opening YouTube results for “${q}”…`,
    };
  }

  /* "Search <query> on YouTube/Google" (query-first phrasing) */
  m = /^search\s+(.+?)\s+on\s+(youtube|google)$/i.exec(t);
  if (m) {
    const q = m[1].trim().replace(/\s+please$/i, '').replace(/^for\s+/i, '');
    if (m[2].toLowerCase() === 'youtube') {
      return {
        panel: {
          title: `YouTube — ${q}`,
          embedUrl: `https://www.youtube-nocookie.com/embed?listType=search&list=${encodeURIComponent(q)}`,
          openUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(q)}`,
        },
        text: `Opening YouTube results for “${q}”…`,
      };
    }
    return { url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, text: `Searching Google for “${q}”…` };
  }

  /* Google / web search (explicit engines only; plain "search for" stays a chat tool) */
  m = /^search\s+(?:on\s+)?(?:google|the web|web)\s+(?:for\s+)?(.+)$/i.exec(t);
  if (m) {
    const q = m[1].trim().replace(/\s+please$/i, '');
    return { url: `https://www.google.com/search?q=${encodeURIComponent(q)}`, text: `Searching Google for “${q}”…` };
  }

  /* Navigation: scroll, back, home (checked before generic "go to") */
  if (/^scroll\s+(down|up)$/.test(lower) || lower === 'scroll down please' || lower === 'scroll up please') {
    return lower.includes('up')
      ? { action: 'scrollup', text: 'Scrolling up…' }
      : { action: 'scrolldown', text: 'Scrolling down…' };
  }
  if (/^(scroll|go|move)\s+(to\s+)?(the\s+)?(top|bottom)$/.test(lower) || lower === 'back to top') {
    return lower.includes('bottom')
      ? { action: 'scrollbottom', text: 'Scrolling to the bottom…' }
      : { action: 'scrolltop', text: 'Scrolling to the top…' };
  }
  if (/^(go\s+)?back$/.test(lower) || lower === 'previous page' || lower === 'go to previous page') {
    return { action: 'back', text: 'Going back…' };
  }
  if (/^(go\s+)?home$/.test(lower) || lower === 'go to homepage' || lower === 'homepage' || lower === 'home page' || lower === 'go to home page') {
    return { action: 'home', text: 'Back to homepage.' };
  }

  /* Sensitive: clearing all conversations always goes through the existing confirmation dialog */
  if (/\b(clear|delete)\s+(all\s+)?(chats|conversations|history)\b/.test(lower)) {
    return { action: 'clearall', confirm: true, text: 'Clearing all conversations needs your confirmation.' };
  }

  /* Open / go to a known site or app page */
  m = /^(?:open|go to|visit|launch|start)\s+(.+)$/i.exec(t);
  if (m) {
    const key = siteKey(m[1]);
    const nav = NAV_ACTIONS[key];
    if (nav) return { action: nav, text: 'Opening…' };
    const site = SITES[key];
    if (site) return { url: site.url, text: `Opening ${site.name}…` };
    /* Generic domain typed/spoken explicitly (e.g. "open example.com"):
       https only, never credentials/IPs/localhost — and it is SENSITIVE,
       so App requires user confirmation before opening. */
    const domain = m[1].trim().toLowerCase().replace(/\s+please$/i, '').replace(/^https?:\/\//, '').replace(/\/.*$/, '');
    if (/^[a-z0-9][a-z0-9-]*(\.[a-z0-9][a-z0-9-]*)+$/.test(domain) && !domain.includes('@') && !/^\d+\./.test(domain)) {
      return { url: `https://${domain}`, confirm: true, text: `Opening ${domain}…` };
    }
    return null;
  }

  /* Theme */
  if (/^(dark|light)\s+mode$/.test(lower)) {
    return { action: lower.startsWith('dark') ? 'dark' : 'light', text: `Switching to ${lower.startsWith('dark') ? 'dark' : 'light'} mode.` };
  }

  /* New chat */
  if (/^new chat$/.test(lower)) return { action: 'newchat', text: 'Starting a new chat.' };

  /* Stop voice session */
  if (/^(stop|close|end)\s+(voice|listening|mic|microphone|voice mode|voice assistant)$/.test(lower) || lower === 'stop listening') {
    return { action: 'stopvoice', text: 'Voice session stopped.' };
  }

  /* Standalone navigation words */
  const navWord = NAV_ACTIONS[lower];
  if (navWord) return { action: navWord, text: 'Opening…' };

  /* Time / date */
  if (/\b(what time|what'?s the time|current time|tell me the time)\b/.test(lower)) {
    return { text: `It's ${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })} right now.` };
  }
  if (/\b(what(?:'s| is) (?:the )?date|what day is (?:it|today)|today'?s date|tell me the date)\b/.test(lower)) {
    return { text: `Today is ${new Date().toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}.` };
  }

  return null;
}

/* ---------------- AI intent router (OpenRouter, voice commands) ----------------
   For natural phrasing the deterministic parser missed ("take me to my
   LinkedIn", "put on some jazz", "show me the weather in Mumbai"), ask the
   configured model for a STRICT JSON action decision. The returned URL is
   validated here: https only, public hosts only, no credentials/IPs/local.
   Nothing else the model returns is ever executed — no code, no shell. */

const TRUSTED_SUFFIXES = [
  'google.', 'youtube.com', 'youtu.be', 'wikipedia.org', 'spotify.com', 'github.com',
  'amazon.', 'duckduckgo.com', 'bing.com', 'gmail.com', 'linkedin.com', 'facebook.com',
  'instagram.com', 'x.com', 'twitter.com', 'reddit.com', 'netflix.com', 'chatgpt.com',
  'openai.com', 'weather.com', 'accuweather.com', 'booking.com', 'zomato.com', 'swiggy.com',
  'flipkart.com', 'coursera.org', 'udemy.com', 'stackoverflow.com', 'discord.com',
  'notion.so', 'figma.com', 'zoom.us', 'teams.microsoft.com', 'whatsapp.com', 'telegram.org',
  'bbc.com', 'ndtv.com', 'indiatoday.in', 'disneyplus.com', 'hotstar.com', 'primevideo.com',
];

export function isTrustedUrl(urlStr: string): boolean {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'https:') return false;
    if (u.username || u.password) return false;
    const h = u.hostname.toLowerCase();
    if (h === 'localhost' || h.endsWith('.local') || h.endsWith('.internal') || /^\d+\.\d+\.\d+\.\d+$/.test(h)) return false;
    if (!h.includes('.')) return false;
    return TRUSTED_SUFFIXES.some((s) => h === s || h.endsWith(`.${s}`) || h.startsWith(s));
  } catch { return false; }
}

/* ---------------- Action executor ----------------
   Actually opens a URL and REPORTS whether it genuinely succeeded, so UI
   text never claims "Opening…" for a blocked pop-up. Strategies in order:
   1. Navigate a pre-opened tab (primed during a trusted mic/button click —
      speech callbacks carry no user activation, so window.open there is
      popup-blocked; navigating an existing tab needs no activation).
   2. window.open() and verify a real handle came back. NOTE: passing
      'noopener' in the features string makes window.open return null in
      Chrome — so no features are passed (target=_blank is noopener by
      default in modern browsers).
   3. Report blocked — caller shows a tappable Open link instead. */
export interface OpenResult { opened: boolean; via: 'preopened' | 'window' | 'blocked' }

export function tryOpenUrl(url: string, preopened?: Window | null): OpenResult {
  let valid = false;
  try {
    const u = new URL(url);
    valid = u.protocol === 'https:' || u.protocol === 'http:';
    if (u.username || u.password) valid = false;
  } catch { valid = false; }
  if (!valid) return { opened: false, via: 'blocked' };
  if (preopened && !preopened.closed) {
    try {
      preopened.location.href = url;
      return { opened: true, via: 'preopened' };
    } catch { /* fall through to window.open */ }
  }
  try {
    const w = window.open(url, '_blank');
    if (w) return { opened: true, via: 'window' };
  } catch { /* blocked */ }
  return { opened: false, via: 'blocked' };
}

export interface AiActionDecision { url: string; speak: string; trusted: boolean }

export async function decideActionWithAI(
  userText: string,
  settings: { baseUrl: string; apiKey: string; model: string },
  signal?: AbortSignal,
): Promise<AiActionDecision | null> {
  if (!settings.baseUrl || !settings.model) return null;
  const ctrl = new AbortController();
  const timer = window.setTimeout(() => ctrl.abort(), 9000);
  const onAbort = () => ctrl.abort();
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (settings.apiKey) headers.Authorization = `Bearer ${settings.apiKey}`;
    const res = await fetch(`${settings.baseUrl.replace(/\/$/, '')}/chat/completions`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: settings.model,
        temperature: 0,
        max_tokens: 160,
        messages: [
          {
            role: 'system',
            content: 'You are an action router inside a voice assistant. The user spoke a command. Decide ONLY if they want to open a well-known public website or search on a well-known site (YouTube, Google, Spotify, Wikipedia, weather, maps, shopping, social media, etc.). Reply with ONLY one JSON object, no other text: {"action":"open","url":"https://...","speak":"short confirmation under 12 words"} or {"action":"none"}. Use only https URLs on well-known public domains. Never output code, shell commands, localhost, IP addresses, or credentials. Questions and chat return {"action":"none"}.',
          },
          { role: 'user', content: userText },
        ],
      }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const json = await res.json() as { choices?: { message?: { content?: string } }[] };
    const content = json.choices?.[0]?.message?.content ?? '';
    const match = /\{[\s\S]*\}/.exec(content);
    if (!match) return null;
    const parsed = JSON.parse(match[0]) as { action?: string; url?: string; speak?: string };
    if (parsed.action !== 'open' || !parsed.url) return null;
    let url: URL;
    try { url = new URL(parsed.url); } catch { return null; }
    if (url.protocol !== 'https:' || url.username || url.password) return null;
    const host = url.hostname.toLowerCase();
    if (!host.includes('.') || host === 'localhost' || host.endsWith('.local') || host.endsWith('.internal') || /^\d+\.\d+\.\d+\.\d+$/.test(host)) return null;
    const speak = (parsed.speak ?? 'Opening it for you.').replace(/\s+/g, ' ').trim().slice(0, 160);
    return { url: url.toString(), speak: speak || 'Opening it for you.', trusted: isTrustedUrl(url.toString()) };
  } catch {
    return null;
  } finally {
    window.clearTimeout(timer);
    signal?.removeEventListener('abort', onAbort);
  }
}
