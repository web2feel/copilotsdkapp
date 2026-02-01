import { NextRequest } from "next/server";
import { db, schema } from "@/db";
import { eq, asc } from "drizzle-orm";
import { nanoid } from "nanoid";

type RouteParams = { params: Promise<{ id: string }> };

// GET /api/conversations/[id]/messages - Get messages for a conversation
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;

    const messagesList = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.conversationId, id))
      .orderBy(asc(schema.messages.timestamp));

    return Response.json(messagesList);
  } catch (error) {
    console.error("Error fetching messages:", error);
    return Response.json(
      { error: "Failed to fetch messages" },
      { status: 500 },
    );
  }
}

// POST /api/conversations/[id]/messages - Add a message
export async function POST(request: NextRequest, { params }: RouteParams) {
  try {
    const { id: conversationId } = await params;
    const body = await request.json();
    const { role, content } = body;

    if (!role || !content) {
      return Response.json(
        { error: "Role and content are required" },
        { status: 400 },
      );
    }

    const [message] = await db
      .insert(schema.messages)
      .values({
        id: nanoid(),
        conversationId,
        role,
        content,
        timestamp: new Date(),
      })
      .returning();

    // Update conversation's updatedAt timestamp
    await db
      .update(schema.conversations)
      .set({ updatedAt: new Date() })
      .where(eq(schema.conversations.id, conversationId));

    return Response.json(message, { status: 201 });
  } catch (error) {
    console.error("Error adding message:", error);
    return Response.json({ error: "Failed to add message" }, { status: 500 });
  }
}
