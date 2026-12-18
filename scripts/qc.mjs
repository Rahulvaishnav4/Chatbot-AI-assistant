/* VICTUS rendered-UI QC v5 — restored previous chat shell + LARGE central orb.
   Sidebar + header + conversation layout + suggestion cards (previous chat
   section), with the big blue/violet plasma orb as the stage hero.
   Drives installed Chrome (fresh profile) against the preview server:
   orb size/center, chat lifecycle (create/switch/rename/search/delete/
   persist), collapse, model selector, theme, sections via Settings,
   genuine SSE streaming (thinking -> tokens, orb states), stop/regenerate,
   Markdown code, voice, mobile drawer/overflow. */
import puppeteer from 'puppeteer-core';
import http from 'node:http';

const CHROME = 'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe';
const BASE = process.env.QC_BASE || 'http://127.0.0.1:4175/';
const OUT = 'C:\\Users\\Rahul Vaishnav\\AppData\\Local\\Temp\\opencode';
const results = [];
const check = (name, ok, detail = '') => { results.push({ name, ok, detail }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? ' — ' + detail : ''}`); };

/* Mock OpenAI-compatible server: genuine SSE token streaming with delays.
   A prompt containing "code please" returns Markdown with a fenced block. */
const TOKENS = ['Hello ', 'from ', 'a ', 'streaming ', 'model. ', 'This ', 'arrived ', 'token ', 'by ', 'token.'];
const CODE_TOKENS = ['Here is code:\n\n```ts\n', 'const answer = 42;\n', 'console.log(answer);\n```\n\nDone.'];
const mockServer = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization, X-Title');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let raw = '';
  req.on('data', (c) => { raw += c; });
  req.on('end', async () => {
    let body = {};
    try { body = JSON.parse(raw || '{}'); } catch { body = {}; }
    const wantsCode = JSON.stringify(body).includes('code please');
    if (JSON.stringify(body).includes('action router')) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ action: 'open', url: 'https://www.youtube.com', speak: 'Opening YouTube for you' }) } }] }));
      return;
    }
    if (body.stream) {
      const toks = wantsCode ? CODE_TOKENS : TOKENS;
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
      for (let i = 0; i < toks.length; i++) {
        if (res.writableEnded) return;
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: toks[i] } }] })}\n\n`);
        await new Promise((r) => setTimeout(r, i === 0 ? 900 : 150));
      }
      res.write('data: [DONE]\n\n');
      res.end();
    } else {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ choices: [{ message: { content: wantsCode ? CODE_TOKENS.join('') : 'Non-streamed complete answer.' } }], usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }));
    }
  });
});
await new Promise((resolve) => mockServer.listen(8791, '127.0.0.1', resolve));

const browser = await puppeteer.launch({ executablePath: CHROME, headless: 'new', args: ['--no-sandbox', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream'] });
const page = await browser.newPage();
page.on('pageerror', (e) => console.log('PAGEERROR:', e.message));
const bodyText = () => page.evaluate(() => document.body.innerText);
const waitText = (needle, timeout = 15000) => page.waitForFunction((n) => document.body.innerText.includes(n), { timeout }, needle);
const clickAria = (label, prefix = false) => page.evaluate((l, p) => {
  const b = [...document.querySelectorAll('button')].find((x) => { const a = x.getAttribute('aria-label') ?? ''; return p ? a.startsWith(l) : a === l; });
  if (b) { b.click(); return true; } return false;
}, label, prefix);
const waitIdle = () => page.waitForFunction(() => !document.querySelector('button[aria-label="Stop generating"]'), { timeout: 20000 }).catch(() => {});

await page.setViewport({ width: 1440, height: 950 });
await page.goto(BASE, { waitUntil: 'networkidle0', timeout: 60000 });
await page.waitForSelector('#chat-input', { timeout: 15000 });
await new Promise((r) => setTimeout(r, 2500));

/* --- previous shell first paint + LARGE central orb --- */
const home = await bodyText();
check('sidebar visible with branding + New Chat', home.includes('New Chat') && !!(await page.$('.sidebar')));
check('header present (model selector + new chat)', !!(await page.$('.top-header .model-selector')) && !!(await page.$('.top-header')));
check('greeting restored: Hello, Rahul + subline', home.includes('Hello, Rahul') && home.includes('How can I help you today?'));
check('suggestion cards restored', (await page.$$('.suggestion-card')).length === 4);
check('3D orb canvas (or fallback) present', !!(await page.$('.core3d-wrap canvas')) || !!(await page.$('.core-fallback')));
const orbBox = await page.evaluate(() => {
  const el = document.querySelector('.chat-stage--empty .core3d-wrap') || document.querySelector('.chat-stage--empty .core-fallback');
  if (!el) return null;
  const r = el.getBoundingClientRect();
  return { w: Math.round(r.width), h: Math.round(r.height), cx: Math.round(r.left + r.width / 2), vw: window.innerWidth };
});
check('orb is LARGE in empty hero (>=300px tall)', !!orbBox && orbBox.h >= 300, JSON.stringify(orbBox));
const scrollStyle = await page.evaluate(() => {
  const el = document.querySelector('.chat-scroll');
  const orb = document.querySelector('.chat-stage .core3d-wrap') || document.querySelector('.chat-stage .core-fallback');
  return { scrollbar: el ? getComputedStyle(el).scrollbarWidth : null, orbTransition: orb ? getComputedStyle(orb).transitionDuration : null };
});
check('chat scrollbar hidden', scrollStyle.scrollbar === 'none', JSON.stringify(scrollStyle));
check('orb resize instant (no squash transition)', scrollStyle.orbTransition === '0s', JSON.stringify(scrollStyle));
check('sidebar tools present (Voice/Image/Video)', ['Voice Assistant', 'Image Studio', 'Video Studio'].every((t) => home.includes(t)));
const greetingBox = await page.evaluate(() => {
  const sub = document.querySelector('.chat-sub')?.getBoundingClientRect();
  const card = document.querySelector('.suggestion-card')?.getBoundingClientRect();
  return sub && card ? { subBottom: Math.round(sub.bottom), cardTop: Math.round(card.top) } : null;
});
check('greeting subline fully visible (no overlap with cards)', !!greetingBox && greetingBox.subBottom <= greetingBox.cardTop + 2, JSON.stringify(greetingBox));
check('cursor ambience glow present', !!(await page.$('.cursor-glow')));
const ovD = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('desktop: no horizontal overflow', ovD <= 1, `overflow=${ovD}px`);
await page.screenshot({ path: `${OUT}\\victus-home.png` });

const sendText = async (text) => { await page.focus('#chat-input'); await page.keyboard.type(text, { delay: 20 }); await page.keyboard.press('Enter'); };

/* --- conversation 1: identity --- */
await sendText('Who are you?');
await waitText("Rahul Vaishnav's personal AI assistant").then(() => check('identity answer renders', true)).catch(() => check('identity answer renders', false));
await waitIdle();
const aiPad = await page.evaluate(() => {
  const el = document.querySelector('.ai-body');
  const stage = document.querySelector('.chat-stage:not(.chat-stage--empty)') || document.querySelector('.chat-stage');
  return { padL: el ? parseFloat(getComputedStyle(el).paddingLeft) : 0, stagePos: stage ? getComputedStyle(stage).position : null };
});
check('AI card text clears edge-light (padding >= 20px)', aiPad.padL >= 20, JSON.stringify(aiPad));
check('assistant stage scrolls naturally (not sticky)', aiPad.stagePos !== 'sticky' && aiPad.stagePos === 'static', JSON.stringify(aiPad));
const orbActiveH = await page.evaluate(() => Math.round((document.querySelector('.chat-stage .core3d-wrap') || document.querySelector('.chat-stage .core-fallback'))?.getBoundingClientRect().height ?? 0));
check('orb stays prominent in active chat (>=180px)', orbActiveH >= 180, `h=${orbActiveH}`);
await page.screenshot({ path: `${OUT}\\victus-chat.png` });

/* --- new chat via sidebar --- */
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('New Chat'))?.click());
await new Promise((r) => setTimeout(r, 700));
check('New Chat returns to large-orb hero', (await bodyText()).includes('Hello, Rahul'));
/* empty chats must never appear in history — even after repeated New Chat */
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('New Chat'))?.click());
await new Promise((r) => setTimeout(r, 500));
const titlesAfterEmpty = await page.evaluate(() => [...document.querySelectorAll('.sidebar-conv-title')].map((e) => e.textContent));
check('empty chats excluded from history', !titlesAfterEmpty.includes('New conversation'), JSON.stringify(titlesAfterEmpty));
await sendText('What projects am I working on?');
await waitText('Current (ongoing) projects').then(() => check('memory-backed answer renders', true)).catch(() => check('memory-backed answer renders', false));
await waitIdle();

/* --- switch back to conversation 1 --- */
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.sidebar-conv-main')].find((x) => x.textContent.includes('Who are you?'));
  b?.click();
});
await new Promise((r) => setTimeout(r, 700));
check('switching conversations restores messages', (await bodyText()).includes("Rahul Vaishnav's personal AI assistant"));
check('assistant actions (Copy) present', (await bodyText()).includes('Copy'));

/* fast local reply (ChatGPT-like reveal, no multi-second typewriter) */
const tFast0 = Date.now();
await sendText('Who is Rahul Vaishnav?');
await waitText('stored personal profile', 10000).catch(() => {});
await page.waitForFunction(() => !document.querySelector('button[aria-label="Stop generating"]'), { timeout: 15000 }).catch(() => {});
const fastMs = Date.now() - tFast0;
check('local reply reveals fast (<2200ms)', fastMs < 2200, `${fastMs}ms`);

/* voice/text command performs a real action: Hey Victus, open YouTube */
const seenUrls = [];
const onTarget = (t) => { seenUrls.push(t.url()); };
browser.on('targetcreated', onTarget);
await sendText('Hey Victus, play lofi beats on YouTube');
await page.waitForFunction(() => !!document.querySelector('.media-panel iframe'), { timeout: 10000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 1200));
browser.off('targetcreated', onTarget);
const cmdTextSeen = (await bodyText()).includes('Opening YouTube');
const panelSrc = await page.evaluate(() => document.querySelector('.media-panel iframe')?.getAttribute('src') ?? '');
check('command: play on YouTube opens in-app player panel', panelSrc.includes('youtube-nocookie.com/embed'), `src=${panelSrc.slice(0, 60)} text=${cmdTextSeen}`);
await page.screenshot({ path: `${OUT}\\victus-media-panel.png` });
/* "go back" closes the media panel instead of navigating away */
await sendText('go back');
await page.waitForFunction(() => !document.querySelector('.media-panel'), { timeout: 10000 })
  .then(() => check('command: go back closes media panel', true))
  .catch(() => check('command: go back closes media panel', false));
await waitIdle();
/* scroll command executes + confirms */
await sendText('scroll down');
await page.waitForFunction(() => document.body.innerText.includes('Scrolling down'), { timeout: 10000 })
  .then(() => check('command: scroll down executes', true))
  .catch(() => check('command: scroll down executes', false));
await waitIdle();
/* unknown domain requires confirmation (sensitive action) */
await sendText('open example.com');
await page.waitForFunction(() => document.body.innerText.includes('Open this website?'), { timeout: 10000 })
  .then(() => check('command: unknown domain asks confirmation', true))
  .catch(() => check('command: unknown domain asks confirmation', false));
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')?.click());
await new Promise((r) => setTimeout(r, 500));
check('command: cancelled confirmation opens nothing', !(await page.evaluate(() => document.body.innerText.includes('Open this website?'))));
await waitIdle();
for (const t of browser.targets()) {
  if (t.type() === 'page' && t.url().includes('youtube.com')) {
    const p = await t.page().catch(() => null);
    await p?.close().catch(() => {});
  }
}

/* --- rename + search in sidebar --- */
await page.evaluate(() => {
  const li = [...document.querySelectorAll('.sidebar-conv')].find((x) => x.textContent.includes('Who are you?'));
  li?.querySelector('button[aria-label^="Rename conversation"]')?.click();
});
await page.waitForSelector('.conv-rename-form input', { timeout: 8000 }).catch(() => {});
await page.keyboard.down('Control'); await page.keyboard.press('a'); await page.keyboard.up('Control');
await page.keyboard.type('Identity chat');
await page.keyboard.press('Enter');
await new Promise((r) => setTimeout(r, 600));
check('rename conversation works', (await bodyText()).includes('Identity chat'));
await page.type('#conv-search', 'Identity');
await new Promise((r) => setTimeout(r, 500));
const searchShown = await page.evaluate(() => [...document.querySelectorAll('.sidebar-conv-title')].map((e) => e.textContent));
check('search chats filters list', searchShown.length === 1 && searchShown[0].includes('Identity chat'), JSON.stringify(searchShown));
await page.evaluate(() => document.querySelector('button[aria-label="Clear search"]')?.click());
await new Promise((r) => setTimeout(r, 400));

/* --- persistence after reload --- */
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('#chat-input', { timeout: 15000 });
await new Promise((r) => setTimeout(r, 1200));
const afterReload = await bodyText();
check('conversations persist after refresh', afterReload.includes('Identity chat') && afterReload.includes('What projects am I working on?'));

/* --- delete requires confirmation (cancel keeps chat) --- */
await page.evaluate(() => {
  const li = [...document.querySelectorAll('.sidebar-conv')].find((x) => x.textContent.includes('What projects am I working on?'));
  li?.querySelector('button[aria-label^="Delete conversation"]')?.click();
});
await page.waitForFunction(() => document.body.innerText.includes('Delete this conversation?'), { timeout: 8000 }).catch(() => {});
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent === 'Cancel')?.click());
await new Promise((r) => setTimeout(r, 500));
check('delete requires confirmation (cancel keeps chat)', (await bodyText()).includes('What projects am I working on?'));

/* --- sidebar collapse / expand --- */
await clickAria('Collapse sidebar');
await new Promise((r) => setTimeout(r, 600));
const collapsedW = await page.evaluate(() => document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 0);
check('sidebar collapses to icon rail', collapsedW > 0 && collapsedW < 110, `width=${Math.round(collapsedW)}px`);
await clickAria('Expand sidebar');
await new Promise((r) => setTimeout(r, 600));
const expandedW = await page.evaluate(() => document.querySelector('.sidebar')?.getBoundingClientRect().width ?? 0);
check('sidebar expands again', expandedW > 250, `width=${Math.round(expandedW)}px`);

/* --- model selector + theme toggle (header) --- */
await clickAria('Select AI model');
await new Promise((r) => setTimeout(r, 500));
const menuText = await bodyText();
check('model selector menu opens (Local mode listed)', menuText.includes('Local mode') && menuText.includes('OpenAI'));
await page.screenshot({ path: `${OUT}\\victus-model-menu.png` });
await page.evaluate(() => document.querySelector('.menu-backdrop')?.click?.());
await new Promise((r) => setTimeout(r, 400));
await clickAria('Switch to light theme');
await new Promise((r) => setTimeout(r, 500));
check('theme toggle switches to light', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
await page.screenshot({ path: `${OUT}\\victus-light.png` });
await clickAria('Switch to dark theme');
await new Promise((r) => setTimeout(r, 400));
check('theme toggle switches back to dark', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');

/* --- consolidated voice controls: no duplicates in header/composer --- */
check('no duplicate voiceover button in header', !(await page.$('.top-header button[aria-label="Toggle voiceover"]')));
const composerDupes = await page.evaluate(() => ({
  headphones: !!document.querySelector('.composer .orb-icon-btn[aria-label="Toggle hands-free conversation mode"]'),
  volume: !!document.querySelector('.composer .orb-icon-btn[aria-label="Toggle voiceover"]'),
  mic: !!document.querySelector('.composer .orb-icon-btn[aria-label^="Talk to VICTUS"]'),
}));
check('single mic entry point in composer (no headphone/volume dupes)', composerDupes.mic && !composerDupes.headphones && !composerDupes.volume, JSON.stringify(composerDupes));

/* --- sections via Settings -> Privacy & Data; Profile via sidebar foot --- */
const openSettings = async () => {
  await page.evaluate(() => [...document.querySelectorAll('.sidebar-foot .sidebar-nav-item')].find((x) => x.textContent.includes('Settings'))?.click());
  await new Promise((r) => setTimeout(r, 800));
};
const gotoViaSettings = async (label, needle) => {
  await openSettings();
  await page.evaluate(() => [...document.querySelectorAll('.settings-nav-item')].find((x) => x.textContent.includes('Privacy & Data'))?.click());
  await new Promise((r) => setTimeout(r, 400));
  await page.evaluate((l) => {
    const b = [...document.querySelectorAll('.data-link-row')].find((x) => x.textContent.includes(l));
    b?.click();
  }, label);
  await new Promise((r) => setTimeout(r, 900));
  check(`section via Settings: ${label}`, (await bodyText()).includes(needle));
};
await gotoViaSettings('Memory', 'Add memory');
await page.screenshot({ path: `${OUT}\\victus-memory.png` });
await gotoViaSettings('Knowledge Graph', 'Knowledge Graph');
await page.screenshot({ path: `${OUT}\\victus-graph.png` });
await gotoViaSettings('Library', 'Nothing here yet');
await gotoViaSettings('Skills', 'threejs-react-three-fiber');
await gotoViaSettings('MCP Servers', 'No servers yet');
await gotoViaSettings('Tools', 'Try the calculator');
await page.evaluate(() => [...document.querySelectorAll('.sidebar-foot .sidebar-nav-item')].find((x) => x.textContent.includes('Profile'))?.click());
await new Promise((r) => setTimeout(r, 800));
check('section: Profile', (await bodyText()).includes('Rahul Vaishnav'));
await page.screenshot({ path: `${OUT}\\victus-profile.png` });

/* --- sidebar tools: Image Studio, Video Studio, Voice Assistant --- */
const clickSidebarNav = async (label) => {
  await page.evaluate((l) => {
    const b = [...document.querySelectorAll('.sidebar-nav .sidebar-nav-item')].find((x) => x.textContent.trim() === l) ?? [...document.querySelectorAll('.sidebar-nav-item')].find((x) => x.textContent.trim() === l);
    b?.click();
  }, label);
  await new Promise((r) => setTimeout(r, 800));
};
await clickSidebarNav('Image Studio');
check('Image Studio page opens', (await bodyText()).includes('Generate image'));
await page.focus('#img-prompt');
await page.keyboard.type('a blue orb', { delay: 15 });
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Generate image'))?.click());
await page.waitForFunction(() => /Connect a model in Settings first/.test(document.body.innerText), { timeout: 10000 })
  .then(() => check('Image Studio: honest no-provider error', true))
  .catch(() => check('Image Studio: honest no-provider error', false));
await page.screenshot({ path: `${OUT}\\victus-image-studio.png` });
await clickSidebarNav('Video Studio');
check('Video Studio page opens', (await bodyText()).includes('Generate video'));
await page.focus('#vid-prompt');
await page.keyboard.type('an orb glowing', { delay: 15 });
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('Generate video'))?.click());
await page.waitForFunction(() => /Connect a model in Settings first/.test(document.body.innerText), { timeout: 10000 })
  .then(() => check('Video Studio: honest no-provider error', true))
  .catch(() => check('Video Studio: honest no-provider error', false));
await page.screenshot({ path: `${OUT}\\victus-video-studio.png` });
await clickSidebarNav('Voice Assistant');
const voicePageText = await bodyText();
check('Voice Assistant page opens with status', voicePageText.includes('Voice Assistant') && /Ready|Listening|Voice session on/.test(voicePageText));
await page.screenshot({ path: `${OUT}\\victus-voice-page.png` });

/* --- Settings: Appearance theme/accent apply --- */
await openSettings();
const settingsText = await bodyText();
check('Settings shows five categories', ['AI & Model', 'Appearance', 'Chat Preferences', 'Privacy & Data', 'About VICTUS'].every((t) => settingsText.includes(t)));
await page.screenshot({ path: `${OUT}\\victus-settings.png` });
const clickSettingsCat = async (label) => {
  await page.evaluate((l) => [...document.querySelectorAll('.settings-nav-item')].find((x) => x.textContent.includes(l))?.click(), label);
  await new Promise((r) => setTimeout(r, 450));
};
await clickSettingsCat('Appearance');
await page.evaluate(() => [...document.querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Light Mode')?.click());
await new Promise((r) => setTimeout(r, 400));
check('Appearance: Light Mode applies', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'light');
await page.evaluate(() => [...document.querySelectorAll('.seg-btn')].find((b) => b.textContent === 'Dark Mode')?.click());
await new Promise((r) => setTimeout(r, 300));
check('Appearance: Dark Mode applies', (await page.evaluate(() => document.documentElement.dataset.theme)) === 'dark');
await page.evaluate(() => document.querySelector('button[aria-label="Accent Muted Violet"]')?.click());
await new Promise((r) => setTimeout(r, 300));
const accentNow = await page.evaluate(() => document.documentElement.style.getPropertyValue('--color-accent').trim());
check('Appearance: Accent Muted Violet applies', accentNow === '#c4b5fd', accentNow);
await page.evaluate(() => document.querySelector('button[aria-label="Accent Silver"]')?.click());
await new Promise((r) => setTimeout(r, 300));

/* --- AI & Model: configure mock model, staged save persists --- */
await clickSettingsCat('AI & Model');
await page.select('#settings-provider', 'custom');
await page.waitForSelector('#settings-base-url', { timeout: 8000 });
await page.click('#settings-base-url', { clickCount: 3 });
await page.type('#settings-base-url', 'http://127.0.0.1:8791/v1');
await page.click('#settings-model', { clickCount: 3 });
await page.type('#settings-model', 'mock-stream');
await page.click('#settings-save');
await new Promise((r) => setTimeout(r, 600));
check('Save updates header model', (await bodyText()).includes('mock-stream'));
await page.reload({ waitUntil: 'networkidle0' });
await page.waitForSelector('#chat-input', { timeout: 15000 });
await new Promise((r) => setTimeout(r, 1000));
check('configuration persists after reload', (await bodyText()).includes('mock-stream'));

/* --- back to chat, fresh conversation for streaming --- */
await page.evaluate(() => [...document.querySelectorAll('.sidebar-conv-main')][0]?.click());
await new Promise((r) => setTimeout(r, 700));
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('New Chat'))?.click());
await new Promise((r) => setTimeout(r, 700));
await waitIdle();

const lastAiText = () => page.evaluate(() => {
  const bodies = [...document.querySelectorAll('.ai-body')];
  return bodies.length ? bodies[bodies.length - 1].innerText : '';
});

/* record orb state transitions + Thinking visibility in-page */
await page.evaluate(() => {
  window.__orbStates = [];
  const el = document.querySelector('.core3d-wrap');
  if (el) new MutationObserver(() => window.__orbStates.push(el.getAttribute('aria-label'))).observe(el, { attributes: true, attributeFilter: ['aria-label'] });
  window.__thinkingSeen = false;
  window.__thinkTimer = setInterval(() => { if (document.body.innerText.includes('Thinking...')) window.__thinkingSeen = true; }, 25);
});
await sendText('stream please');
const streamSamples = [];
for (let i = 0; i < 90; i++) {
  const txt = await lastAiText();
  streamSamples.push(txt.length);
  if (txt.includes('token by token.')) break;
  await new Promise((r) => setTimeout(r, 120));
}
const thinkingSeen = await page.evaluate(() => { clearInterval(window.__thinkTimer); return window.__thinkingSeen; }).catch(() => false);
const orbSeen = await page.evaluate(() => (window.__orbStates || []).join(' | '));
const distinctLens = [...new Set(streamSamples)].filter((n) => n > 0);
check('streaming: Thinking indicator before first token', thinkingSeen);
check('streaming: orb reflects thinking state', /Thinking/.test(orbSeen), orbSeen);
check('streaming: orb reflects responding state', /Responding/.test(orbSeen));
check('streaming: tokens grow progressively (genuine SSE)', distinctLens.length >= 3, `distinct=${distinctLens.length}`);
check('streaming: full mock response received', (await lastAiText()).includes('token by token.'));
await waitIdle();

/* --- stop mid-stream, then regenerate --- */
await sendText('stream again please');
for (let i = 0; i < 60; i++) { if ((await lastAiText()).length > 0) break; await new Promise((r) => setTimeout(r, 120)); }
await new Promise((r) => setTimeout(r, 350));
await page.evaluate(() => document.querySelector('button[aria-label="Stop generating"]')?.click());
await waitIdle();
const stoppedText = await lastAiText();
check('streaming: Stop keeps partial + stopped note', stoppedText.includes('stopped') && !stoppedText.includes('token by token.'));
await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.row-ai')];
  const last = rows[rows.length - 1];
  [...(last?.querySelectorAll('button') ?? [])].find((b) => b.textContent.includes('Regenerate'))?.click();
});
await page.waitForFunction(() => {
  const bodies = [...document.querySelectorAll('.ai-body')];
  return bodies.length && bodies[bodies.length - 1].innerText.includes('token by token.');
}, { timeout: 20000 }).then(() => check('streaming: Regenerate produces fresh full response', true)).catch(() => check('streaming: Regenerate produces fresh full response', false));
await waitIdle();

/* --- Markdown code block (fresh chat, explicit focus) --- */
await page.evaluate(() => [...document.querySelectorAll('button')].find((b) => b.textContent.includes('New Chat'))?.click());
await new Promise((r) => setTimeout(r, 700));
await page.focus('#chat-input');
await page.keyboard.type('code please', { delay: 60 });
await page.waitForFunction(() => {
  const b = document.querySelector('button[aria-label="Send message"]');
  return b && !b.disabled;
}, { timeout: 10000 }).then(() => check('code step: draft registered (Send enabled)', true)).catch(() => check('code step: draft registered (Send enabled)', false));
await clickAria('Send message');
await page.waitForFunction(() => !!document.querySelector('.code-block'), { timeout: 20000 })
  .then(() => check('Markdown fenced code block renders', true))
  .catch(async () => check('Markdown fenced code block renders', false, (await lastAiText()).slice(0, 160)));
await waitIdle();
await page.screenshot({ path: `${OUT}\\victus-code.png` });

/* deterministic open genuinely navigates (real popup target, not just text) */
const openUrls = [];
const onOpenTarget = (t) => { openUrls.push(t.url()); };
browser.on('targetcreated', onOpenTarget);
await sendText('open YouTube');
await page.waitForFunction(() => document.body.innerText.includes('Opening YouTube'), { timeout: 10000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 1000));
browser.off('targetcreated', onOpenTarget);
check('command: open YouTube genuinely opens youtube.com', openUrls.some((u) => u.includes('youtube.com')) || browser.targets().some((t) => t.type() === 'page' && t.url().includes('youtube.com')), JSON.stringify(openUrls.slice(0, 4)));
await waitIdle();

/* AI intent router: natural phrasing decided by the configured model (mock here) */
const routerUrls = [];
const onTarget2 = (t) => { routerUrls.push(t.url()); };
browser.on('targetcreated', onTarget2);
await sendText('take me to YouTube please');
await page.waitForFunction(() => document.body.innerText.includes('Opening YouTube for you'), { timeout: 15000 }).catch(() => {});
await new Promise((r) => setTimeout(r, 1200));
browser.off('targetcreated', onTarget2);
check('AI router: natural command opens YouTube', routerUrls.some((u) => u.includes('youtube.com')) || (await bodyText()).includes('Opening YouTube for you'), JSON.stringify(routerUrls.slice(0, 4)));
await waitIdle();
for (const t of browser.targets()) {
  if (t.type() === 'page' && t.url().includes('youtube.com')) {
    const p = await t.page().catch(() => null);
    await p?.close().catch(() => {});
  }
}

/* Voice Assistant page always renders, even when the mic is denied */
await page.evaluate(() => {
  window.__origGUM = navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices);
  navigator.mediaDevices.getUserMedia = async () => { throw new DOMException('Permission denied', 'NotAllowedError'); };
});
await clickSidebarNav('Voice Assistant');
const deniedText = await bodyText();
check('voice page renders with mic denied (no blank screen)', deniedText.includes('Voice Assistant') && !!(await page.$('#voice-lang')));
check('voice settings consolidated on assistant page', !!(await page.$('#voice-picker')) && !!(await page.$('#voice-rate')));
await page.screenshot({ path: `${OUT}\\victus-voice-denied.png` });
await page.evaluate(() => { navigator.mediaDevices.getUserMedia = window.__origGUM; });
await page.evaluate(() => [...document.querySelectorAll('.sidebar-conv-main')][0]?.click());
await new Promise((r) => setTimeout(r, 700));
/* spy on speech so intro-once can be asserted exactly */
await page.evaluate(() => {
  window.__spoken = [];
  const s = window.speechSynthesis;
  const orig = s.speak.bind(s);
  s.speak = (u) => { window.__spoken.push(u.text); return orig(u); };
});

/* --- voice: mic starts a continuous hands-free session --- */
const primedUrls = [];
const onPrimeTarget = (t) => { if (t.type() === 'page') primedUrls.push(t.url()); };
browser.on('targetcreated', onPrimeTarget);
await page.click('button[aria-label^="Talk to VICTUS"]');
await new Promise((r) => setTimeout(r, 2500));
browser.off('targetcreated', onPrimeTarget);
check('voice: trusted mic click primes a navigation tab', primedUrls.some((u) => u === '' || u === 'about:blank'), JSON.stringify(primedUrls.slice(0, 4)));
const vt = await bodyText();
check('voice: listening state or honest error', /Listening|Speaking|Processing|Microphone|Speech recognition|not supported/i.test(vt));
const readSessionPressed = () => page.evaluate(() => {
  const btn = [...document.querySelectorAll('.composer button')].find((b) => /Talk to VICTUS|Stop listening|Stop voice conversation/.test(b.getAttribute('aria-label') || ''));
  if (btn) return btn.getAttribute('aria-pressed');
  if (document.querySelector('.composer button[aria-label="Interrupt VICTUS speech"]')) return 'true';
  return null;
});
const sessionOn = await readSessionPressed();
check('voice: mic starts hands-free session (no repeat clicks needed)', sessionOn === 'true', `pressed=${sessionOn}`);
check('voice: audio visualizer renders during session', !!(await page.$('canvas.voice-bars')));
await page.evaluate(() => {
  const c = document.querySelector('.core3d-wrap canvas');
  c?.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, clientX: 820, clientY: 200 }));
});
await new Promise((r) => setTimeout(r, 500));
check('robot tap reaction does not crash', !!(await page.$('.core3d-wrap canvas')));
await page.screenshot({ path: `${OUT}\\victus-voice.png` });
const stoppedViaMic = await clickAria('Stop listening');
if (!stoppedViaMic) await clickAria('Stop voice conversation');
await new Promise((r) => setTimeout(r, 600));
const sessionOff = await readSessionPressed();
check('voice: stopping releases the session', sessionOff === 'false', `pressed=${sessionOff}`);
/* restart the session: the introduction must NOT repeat */
await page.evaluate(() => document.querySelector('button[aria-label^="Talk to VICTUS"]')?.click());
await new Promise((r) => setTimeout(r, 1800));
const introCount = await page.evaluate(() => (window.__spoken || []).filter((t) => t.includes("I'm VICTUS")).length);
check('voice intro spoken only once per app session', introCount === 1, `introCount=${introCount} spoken=${JSON.stringify(await page.evaluate(() => window.__spoken || []))}`);
const stopped2 = await clickAria('Stop listening');
if (!stopped2) await clickAria('Stop voice conversation');
await new Promise((r) => setTimeout(r, 500));

/* --- restore Local mode via header selector --- */
await clickAria('Select AI model');
await new Promise((r) => setTimeout(r, 400));
await page.evaluate(() => [...document.querySelectorAll('.model-menu-item')].find((b) => b.textContent.includes('Local mode'))?.click());
await new Promise((r) => setTimeout(r, 500));
check('restored to Local mode after streaming tests', (await bodyText()).includes('Local mode'));

/* --- mobile drawer --- */
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await new Promise((r) => setTimeout(r, 900));
const menuVisible = await page.evaluate(() => {
  const b = document.querySelector('button[aria-label="Open navigation"]');
  return !!b && getComputedStyle(b).display !== 'none';
});
check('mobile: hamburger menu visible', menuVisible);
await clickAria('Open navigation');
await new Promise((r) => setTimeout(r, 700));
const drawerOpen = await page.evaluate(() => document.querySelector('.sidebar')?.classList.contains('sidebar--mobile-open'));
check('mobile: navigation drawer opens', !!drawerOpen);
await page.screenshot({ path: `${OUT}\\victus-mobile.png` });
await clickAria('Close navigation');
await new Promise((r) => setTimeout(r, 500));
const ovM = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
check('mobile 390px: no horizontal overflow', ovM <= 1, `overflow=${ovM}px`);
const mobileChrome = await page.evaluate(() => {
  const b = document.querySelector('.composer .orb-icon-btn[aria-label="Toggle hands-free conversation mode"]');
  return b ? getComputedStyle(b).display : 'missing';
});
check('mobile: composer streamlined (no duplicate voice buttons)', mobileChrome === 'none' || mobileChrome === 'missing', mobileChrome);

mockServer.close();
await browser.close();
const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
process.exit(failed.length ? 1 : 0);
