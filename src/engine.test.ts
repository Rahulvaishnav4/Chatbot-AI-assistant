import { describe, expect, it } from 'vitest';
import { SEED_MEMORIES, SEED_NODES, DEFAULT_SETTINGS } from './store';
import { evaluateExpression, handleLocalIntent, makeMemory, type IntentContext } from './engine';
import type { ChatMessage } from './types';

const ctx = (over: Partial<IntentContext> = {}): IntentContext => ({
  settings: DEFAULT_SETTINGS,
  memories: SEED_MEMORIES,
  nodes: SEED_NODES,
  history: [],
  pastSessions: [],
  ...over,
});

describe('TEST 1 — Who are you?', () => {
  it('introduces VICTUS as Rahul personal assistant with truthful model info', () => {
    const r = handleLocalIntent('Who are you?', ctx());
    expect(r?.text).toContain('VICTUS');
    expect(r?.text).toContain("Rahul Vaishnav's personal AI assistant");
    expect(r?.text).toContain('Not configured');
  });
  it('reports configured model exactly (TEST 8)', () => {
    const c = ctx({ settings: { ...DEFAULT_SETTINGS, configured: true, providerName: 'OpenAI', model: 'gpt-4o-mini', contextWindow: 128000 } });
    const r = handleLocalIntent('What AI model are you using?', c);
    expect(r?.text).toContain('OpenAI');
    expect(r?.text).toContain('gpt-4o-mini');
    expect(r?.text.replace(/,/g, '')).toContain('128000');
  });
});

describe('TEST 2 — Who is Rahul Vaishnav?', () => {
  it('retrieves stored profile, not invented facts', () => {
    const r = handleLocalIntent('Who is Rahul Vaishnav?', ctx());
    expect(r?.text).toContain('Rahul Vaishnav');
    expect(r?.text).toContain('stored personal profile');
    expect(r?.retrievedIds?.length).toBeGreaterThan(0);
  });
});

describe('TEST 3 — What projects am I working on?', () => {
  it('lists WEBADDICTED.IN as current and distinguishes historical', () => {
    const r = handleLocalIntent('What projects am I working on?', ctx());
    expect(r?.text).toContain('Current (ongoing) projects');
    expect(r?.text).toContain('WEBADDICTED.IN');
    expect(r?.text).toContain('Historical');
  });
});

describe('TEST 4 — preferred style explanation', () => {
  it('uses saved Hinglish preference in local mode', () => {
    const r = handleLocalIntent('Explain recursion in my preferred style', ctx());
    expect(r?.text).toContain('Hinglish');
    expect(r?.text.toLowerCase()).toContain('recursion');
  });
});

describe('TEST 5 — Remember a new project', () => {
  it('returns a saveMemory payload confirmed to the user', () => {
    const r = handleLocalIntent('Remember this new project: TestApp analytics dashboard', ctx());
    expect(r?.saveMemory).toBeTruthy();
    expect(r?.saveMemory?.category).toBe('project');
    expect(r?.text).toContain('Saved to long-term memory');
    expect(r?.text).toContain('TestApp analytics dashboard');
  });
  it('makeMemory yields confirmed kind at 0.95', () => {
    const m = makeMemory('Alpha project', 'direct instruction', 'confirmed', 0.95);
    expect(m.kind).toBe('confirmed');
    expect(m.confidence).toBe(0.95);
  });
});

describe('TEST 6 — previous conversation', () => {
  it('summarises saved history when present, says none when empty', () => {
    const empty = handleLocalIntent('What did we discuss in our previous conversation?', ctx());
    expect(empty?.text).toContain('no saved conversation history');
    const hist: ChatMessage[] = [
      { id: '1', role: 'user', text: 'Let us plan the portfolio', at: 1 },
      { id: '2', role: 'assistant', text: 'Sure, here is the plan', at: 2 },
    ];
    const r = handleLocalIntent('What did we discuss in our previous conversation?', ctx({ history: hist }));
    expect(r?.text).toContain('plan the portfolio');
  });
});

describe('TEST 9 — delete memory requires identification', () => {
  it('returns candidates, never deletes directly', () => {
    const r = handleLocalIntent('Delete memory about WEBADDICTED.IN', ctx());
    expect(r?.deleteCandidates?.length).toBe(1);
    expect(r?.saveMemory).toBeUndefined();
  });
});

describe('calculator tool', () => {
  it('evaluates safely with precedence and parentheses', () => {
    expect(evaluateExpression('234 * 17 + 9')).toBe(3987);
    expect(evaluateExpression('(2+3)*4')).toBe(20);
    expect(evaluateExpression('10/4')).toBe(2.5);
  });
  it('routes “Calculate …” through the local intent', () => {
    const r = handleLocalIntent('Calculate 234 * 17 + 9', ctx());
    expect(r?.text).toContain('3,987');
    expect(r?.tools).toContain('calculator');
  });
});

describe('identity edge cases', () => {
  it('does not claim self-creation', () => {
    const r = handleLocalIntent('Who created you?', ctx());
    expect(r?.text).toContain('built for Rahul Vaishnav');
  });
  it('answers memory-how-it-works with real count', () => {
    const r = handleLocalIntent('How does your memory work?', ctx());
    expect(r?.text).toContain(`${SEED_MEMORIES.length} saved`);
  });
});
