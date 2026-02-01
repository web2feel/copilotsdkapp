'use client';

import { useState, useCallback } from 'react';
import Chat from '@/components/Chat';
import Sidebar from '@/components/Sidebar';

export default function Home() {
  const [selectedConversationId, setSelectedConversationId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  const handleNewConversation = useCallback(() => {
    setSelectedConversationId(null);
  }, []);

  const handleConversationCreated = useCallback((id: string) => {
    setSelectedConversationId(id);
    // Trigger sidebar refresh
    setRefreshKey((prev) => prev + 1);
  }, []);

  return (
    <main className="app-layout">
      <Sidebar
        key={refreshKey}
        selectedId={selectedConversationId}
        onSelect={setSelectedConversationId}
        onNew={handleNewConversation}
      />
      <Chat
        conversationId={selectedConversationId}
        onConversationCreated={handleConversationCreated}
      />
    </main>
  );
}
