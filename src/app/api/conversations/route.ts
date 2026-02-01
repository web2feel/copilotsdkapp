import { NextRequest } from "next/server";
import { db, schema } from "@/db";
import { desc, eq } from "drizzle-orm";
import { nanoid } from "nanoid";

// GET /api/conversations - List all conversations
export async function GET() {
  try {
    const conversationsList = await db
      .select()
      .from(schema.conversations)
      .orderBy(desc(schema.conversations.updatedAt));

    return Response.json(conversationsList);
  } catch (error) {
    console.error("Error fetching conversations:", error);
    return Response.json(
      { error: "Failed to fetch conversations" },
      { status: 500 },
    );
  }
}

// POST /api/conversations - Create a new conversation
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { title, model = "gpt-5" } = body;

    const id = nanoid();
    const now = new Date();

    const [conversation] = await db
      .insert(schema.conversations)
      .values({
        id,
        title: title || "New Conversation",
        model,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    return Response.json(conversation, { status: 201 });
  } catch (error) {
    console.error("Error creating conversation:", error);
    return Response.json(
      { error: "Failed to create conversation" },
      { status: 500 },
    );
  }
}
