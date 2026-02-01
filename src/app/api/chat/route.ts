import { NextRequest } from "next/server";
import { getCopilotClient, getOrCreateSession } from "@/lib/copilot";
import { ChatRequest, StreamChunk } from "@/types/chat";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  console.log("[API] Received chat request");

  try {
    const body: ChatRequest = await request.json();
    const { message, sessionId, model = "gpt-5" } = body;

    console.log("[API] Message:", message?.substring(0, 50));
    console.log("[API] Model:", model);

    if (!message?.trim()) {
      return Response.json({ error: "Message is required" }, { status: 400 });
    }

    console.log("[API] Getting Copilot client...");
    const client = await getCopilotClient();

    console.log("[API] Getting/creating session...");
    const { session } = await getOrCreateSession(client, sessionId, model);

    console.log("[API] Setting up SSE stream...");

    // Create a readable stream for SSE
    const stream = new ReadableStream({
      async start(controller) {
        const encoder = new TextEncoder();
        let isClosed = false;

        const sendChunk = (chunk: StreamChunk) => {
          if (isClosed) return;
          try {
            const data = `data: ${JSON.stringify(chunk)}\n\n`;
            console.log("[API] Sending chunk:", chunk.type);
            controller.enqueue(encoder.encode(data));
          } catch (error) {
            console.error("[API] Error sending chunk:", error);
          }
        };

        const closeStream = () => {
          if (isClosed) return;
          isClosed = true;
          try {
            controller.close();
          } catch (error) {
            console.error("[API] Error closing stream:", error);
          }
        };

        // Set up event listeners for streaming
        console.log("[API] Setting up event listeners...");
        const cleanup = session.on((event) => {
          if (isClosed) return;

          console.log("[API] Event received:", event.type);

          // Handle streaming delta events
          if (event.type === "assistant.message_delta") {
            sendChunk({
              type: "delta",
              content: event.data.deltaContent,
              sessionId: session.sessionId,
            });
          }

          // Handle session idle (response complete)
          if (event.type === "session.idle") {
            sendChunk({
              type: "done",
              sessionId: session.sessionId,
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

        // Send the message
        try {
          console.log("[API] Sending message to session...");
          await session.send({ prompt: message });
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
