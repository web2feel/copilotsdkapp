import { NextRequest } from "next/server";
import { db, schema } from "@/db";
import { eq, asc } from "drizzle-orm";

type RouteParams = { params: Promise<{ id: string }> };

// GET /api/conversations/[id] - Get conversation with messages
export async function GET(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;

    const conversation = await db
      .select()
      .from(schema.conversations)
      .where(eq(schema.conversations.id, id))
      .get();

    if (!conversation) {
      return Response.json(
        { error: "Conversation not found" },
        { status: 404 },
      );
    }

    const messagesList = await db
      .select()
      .from(schema.messages)
      .where(eq(schema.messages.conversationId, id))
      .orderBy(asc(schema.messages.timestamp));

    return Response.json({
      ...conversation,
      messages: messagesList,
    });
  } catch (error) {
    console.error("Error fetching conversation:", error);
    return Response.json(
      { error: "Failed to fetch conversation" },
      { status: 500 },
    );
  }
}

// DELETE /api/conversations/[id] - Delete conversation
export async function DELETE(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;

    await db
      .delete(schema.conversations)
      .where(eq(schema.conversations.id, id));

    return Response.json({ success: true });
  } catch (error) {
    console.error("Error deleting conversation:", error);
    return Response.json(
      { error: "Failed to delete conversation" },
      { status: 500 },
    );
  }
}

// PATCH /api/conversations/[id] - Update conversation
export async function PATCH(request: NextRequest, { params }: RouteParams) {
  try {
    const { id } = await params;
    const body = await request.json();
    const { title, copilotSessionId } = body;

    const updates: Record<string, unknown> = { updatedAt: new Date() };
    if (title !== undefined) updates.title = title;
    if (copilotSessionId !== undefined)
      updates.copilotSessionId = copilotSessionId;

    const [updated] = await db
      .update(schema.conversations)
      .set(updates)
      .where(eq(schema.conversations.id, id))
      .returning();

    return Response.json(updated);
  } catch (error) {
    console.error("Error updating conversation:", error);
    return Response.json(
      { error: "Failed to update conversation" },
      { status: 500 },
    );
  }
}
