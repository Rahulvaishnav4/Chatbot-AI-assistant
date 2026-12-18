export type CoreState = 'idle' | 'listening' | 'thinking' | 'responding' | 'error';

export type MemoryKind = 'confirmed' | 'historical' | 'temporary' | 'assumption';
export type MemoryCategory =
  | 'profile' | 'education' | 'skill' | 'project' | 'internship'
  | 'business' | 'creator' | 'goal' | 'interest' | 'preference' | 'activity' | 'general';

export interface Memory {
  id: string;
  title: string;
  detail: string;
  category: MemoryCategory;
  kind: MemoryKind;
  /** current = ongoing now · historical = past/completed · temporary = short-lived */
  temporal: 'current' | 'historical' | 'temporary';
  confidence: number; // 0..1
  source: string; // e.g. "direct instruction", "seed profile", "auto-extraction", "manual entry"
  createdAt: number;
  updatedAt: number;
}

export interface GraphNode {
  id: string;
  label: string;
  category: MemoryCategory | 'personal';
  detail: string;
  x: number;
  y: number;
  seed?: boolean;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  label: string;
}

export interface ChatMessage {
  id: string;
  role: 'user' | 'assistant' | 'system';
  text: string;
  at: number;
  tools?: string[];
  retrievedMemoryIds?: string[];
  kind?: 'greeting' | 'answer' | 'tool' | 'memory' | 'error' | 'info';
}

export interface ProviderPreset {
  id: string;
  name: string;
  baseUrl: string;
  defaultModel: string;
  contextWindow: number; // 0 = not available / unknown
  note: string;
}

export interface Conversation {
  id: string;
  title: string;
  messages: ChatMessage[];
  createdAt: number;
  updatedAt: number;
}

export interface LibraryItem {
  id: string;
  name: string;
  addedAt: number;
  content: string;
}

export interface Settings {
  theme: 'dark' | 'light';
  providerName: string;
  baseUrl: string;
  apiKey: string;
  model: string;
  contextWindow: number; // 0 = Not available
  streaming: boolean;
  configured: boolean;
  autoMemory: boolean;
  voiceLang: 'en-IN' | 'hi-IN' | 'en-US';
  speakReplies: boolean;
  /** Preferred system voice name; '' = auto (best natural male voice). */
  voiceName: string;
  /** Speech rate multiplier 0.8–1.25 (1 = default pace). */
  speechRate: number;
  searchKey: string;
  searchProvider: 'duckduckgo' | 'tavily' | 'brave';
  imageModel: string;
  videoModel: string;
  mcpServers: { id: string; name: string; url: string }[];
  forceFallbackCore: boolean;
  /* --- simplified Settings (all functional) --- */
  accent: string; // hex accent color
  responseStyle: 'concise' | 'balanced' | 'detailed';
  enterToSend: boolean;
  autoScroll: boolean;
  saveHistory: boolean;
  reduceMotion: boolean;
  startCollapsed: boolean;
}

export interface RuntimeStats {
  lastLatencyMs: number | null;
  lastStatus: 'idle' | 'ready' | 'error' | 'not-configured';
  lastError: string | null;
  lastUsage: { promptTokens?: number; completionTokens?: number; totalTokens?: number } | null;
  lastRetrievedCount: number;
  streamingUsed: boolean | null;
  apiCheckedAt: number | null;
  apiReachable: boolean | null;
}

export interface ToolDef {
  id: string;
  name: string;
  description: string;
  permission: 'read' | 'write-confirm' | 'external';
  available: boolean;
  status: string;
}
