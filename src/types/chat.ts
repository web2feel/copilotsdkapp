// Types for chat messages and sessions

export interface Message {
  id: string;
  role: "user" | "assistant";
  content: string;
  timestamp: number;
}

export interface ChatSession {
  id: string;
  messages: Message[];
  createdAt: number;
}

export interface ChatRequest {
  message: string;
  sessionId?: string;
  model?: "gpt-5" | "claude-sonnet-4" | "claude-sonnet-4.5";
}

export interface ChatResponse {
  content: string;
  sessionId: string;
}

export interface StreamChunk {
  type: "delta" | "done" | "error";
  content?: string;
  sessionId?: string;
  error?: string;
}
