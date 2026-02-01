import { NextRequest } from "next/server";
import { getCopilotClient, getOrCreateSession } from "@/lib/copilot";
import { db, schema } from "@/db";
import { eq, asc } from "drizzle-orm";
import { nanoid } from "nanoid";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface ChatRequest {
  message: string;
  conversationId: string;
  model?: "gpt-5" | "claude-sonnet-4" | "claude-sonnet-4.5";
}

interface StreamChunk {
  type: "delta" | "done" | "error";
  content?: string;
  sessionId?: string;
  conversationId?: string;
  error?: string;
}

// Build prompt with conversation history for context
function buildPromptWithHistory(
  history: Array<{ role: string; content: string }>,
  newMessage: string,
): string {
  if (history.length === 0) {
    return newMessage;
  }

  // Keep only recent messages to avoid token limits (last 10 exchanges)
  const recentHistory = history.slice(-20);

  // Build simple conversation format
  const contextLines = recentHistory.map(
    (msg) => `${msg.role === "user" ? "Human" : "AI"}: ${msg.content}`,
  );

  // Simple format - just append new message with the conversation
  return `${contextLines.join("\n\n")}\n\nHuman: ${newMessage}`;
}

export async function POST(request: NextRequest) {
  console.log("[API] Received chat request");

  try {
    const body: ChatRequest = await request.json();
    const { message, conversationId, model = "claude-sonnet-4.5" } = body;

    console.log("[API] Message:", message?.substring(0, 50));
    console.log("[API] ConversationId:", conversationId);
    console.log("[API] Model:", model);

    if (!message?.trim()) {
      return Response.json({ error: "Message is required" }, { status: 400 });
    }

    if (!conversationId) {
      return Response.json(
        { error: "Conversation ID is required" },
        { status: 400 },
      );
    }

    // Verify conversation exists
    const conversation = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, conversationId))
      .get();

    if (!conversation) {
      return Response.json(
        { error: "Conversation not found" },
        { status: 404 },
      );
    }

    // Get conversation history from database
    const history = await db
      .select({ role: schema.messages.role, content: schema.messages.content })
      .from(schema.messages)
      .where(eq(schema.messages.conversationId, conversationId))
      .orderBy(asc(schema.messages.timestamp));

    console.log("[API] History messages:", history.length);

    // Save user message to database
    await db.insert(schema.messages).values({
      id: nanoid(),
      conversationId,
      role: "user",
      content: message,
      timestamp: new Date(),
    });

    // Update conversation timestamp
    await db
      .update(schema.conversations)
      .set({ updatedAt: new Date() })
      .where(eq(schema.conversations.id, conversationId));

    console.log("[API] Getting Copilot client...");
    const client = await getCopilotClient();

    console.log("[API] Getting/creating session...");
    // Always create a fresh session to avoid stale state
    const { session } = await getOrCreateSession(client, undefined, model);

    // Store session ID in conversation
    await db
      .update(schema.conversations)
      .set({ copilotSessionId: session.sessionId })
      .where(eq(schema.conversations.id, conversationId));

    console.log("[API] Setting up SSE stream...");

    let fullResponse = "";

    // Build prompt with history
    const promptWithHistory = buildPromptWithHistory(history, message);
    console.log("[API] Prompt includes", history.length, "historical messages");

    // Create a readable stream for SSE
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        let isClosed = false;

        const sendChunk = (chunk: StreamChunk) => {
          if (isClosed) return;
          try {
            const data = `data: ${JSON.stringify(chunk)}\n\n`;
            controller.enqueue(encoder.encode(data));
          } catch (error) {
            console.error("[API] Error sending chunk:", error);
          }
        };

        const closeStream = async () => {
          if (isClosed) return;
          isClosed = true;

          // Save assistant response to database
          if (fullResponse.trim()) {
            try {
              await db.insert(schema.messages).values({
                id: nanoid(),
                conversationId,
                role: "assistant",
                content: fullResponse,
                timestamp: new Date(),
              });

              // Auto-generate title from first user message if still default
              if (conversation.title === "New Conversation") {
                const title =
                  message.substring(0, 50) + (message.length > 50 ? "..." : "");
                await db
                  .update(schema.conversations)
                  .set({ title })
                  .where(eq(schema.conversations.id, conversationId));
              }
            } catch (error) {
              console.error("[API] Error saving assistant response:", error);
            }
          }

          try {
            controller.close();
          } catch (error) {
            console.error("[API] Error closing stream:", error);
          }
        };

        // Set up event listeners for streaming
        const cleanup = session.on((event) => {
          if (isClosed) return;

          // Handle streaming delta events
          if (event.type === "assistant.message_delta") {
            fullResponse += event.data.deltaContent;
            sendChunk({
              type: "delta",
              content: event.data.deltaContent,
              sessionId: session.sessionId,
              conversationId,
            });
          }

          // Handle session idle (response complete)
          if (event.type === "session.idle") {
            sendChunk({
              type: "done",
              sessionId: session.sessionId,
              conversationId,
            });
            cleanup();
            closeStream();
          }

          // Handle errors
          if (event.type === "session.error") {
            console.error("[API] Session error:", event.data.message);
            sendChunk({
              type: "error",
              error: event.data.message,
            });
            cleanup();
            closeStream();
          }
        });

        // Send the message with history context
        try {
          console.log("[API] Sending message with history to session...");
          await session.send({ prompt: promptWithHistory });
          console.log("[API] Message sent successfully");
        } catch (error) {
          console.error("[API] Error sending message:", error);
          sendChunk({
            type: "error",
            error: error instanceof Error ? error.message : "Unknown error",
          });
          cleanup();
          closeStream();
        }
      },
    });

    return new Response(stream, {
      headers: {
        "Content-Type": "text/event-stream",
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
      },
    });
  } catch (error) {
    console.error("[API] Chat API error:", error);
    return Response.json(
      {
        error: error instanceof Error ? error.message : "Internal server error",
      },
      { status: 500 },
    );
  }
}
