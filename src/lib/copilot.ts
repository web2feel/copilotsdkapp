import { CopilotClient } from "@github/copilot-sdk";

// Global client instance for reuse
let clientInstance: CopilotClient | null = null;

export async function getCopilotClient(): Promise<CopilotClient> {
  if (clientInstance) {
    return clientInstance;
  }

  console.log("[Copilot] Creating new CopilotClient...");
  const client = new CopilotClient({
    autoStart: true,
    autoRestart: true,
    useStdio: true,
    // Use token from environment if available
    githubToken: process.env.GITHUB_TOKEN,
  });

  console.log("[Copilot] Starting client...");
  await client.start();
  console.log("[Copilot] Client started successfully");

  clientInstance = client;
  return client;
}

// Session storage (in-memory for now)
type Session = Awaited<ReturnType<CopilotClient["createSession"]>>;
const sessions = new Map<string, Session>();

export async function getOrCreateSession(
  client: CopilotClient,
  sessionId?: string,
  model: "gpt-5" | "claude-sonnet-4" | "claude-sonnet-4.5" = "gpt-5",
) {
  if (sessionId && sessions.has(sessionId)) {
    console.log("[Copilot] Reusing existing session:", sessionId);
    return { session: sessions.get(sessionId)!, isNew: false };
  }

  console.log("[Copilot] Creating new session with model:", model);
  const session = await client.createSession({
    model,
    streaming: true,
    // Custom system message to prevent tool-heavy behavior
    systemMessage: {
      mode: "append",
      content: `
You are a helpful AI assistant in a chat interface. 
Answer questions directly and conversationally.
Do NOT use tools to fetch documentation or browse the web unless explicitly asked.
For general questions, respond from your knowledge directly.
Keep responses concise and helpful.
`,
    },
    // Disable tools that can cause long timeouts
    excludedTools: [
      "web_search",
      "fetch_url",
      "read_file",
      "write_file",
      "shell",
    ],
  });

  console.log("[Copilot] Session created:", session.sessionId);
  sessions.set(session.sessionId, session);
  return { session, isNew: true };
}

export function generateMessageId(): string {
  return `msg_${Date.now()}_${Math.random().toString(36).substring(2, 9)}`;
}
