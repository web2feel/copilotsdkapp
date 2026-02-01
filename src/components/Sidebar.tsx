'use client';

import { useState, useEffect } from 'react';

interface Conversation {
    id: string;
    title: string;
    model: string;
    createdAt: string;
    updatedAt: string;
}

interface SidebarProps {
    selectedId: string | null;
    onSelect: (id: string) => void;
    onNew: () => void;
}

export default function Sidebar({ selectedId, onSelect, onNew }: SidebarProps) {
    const [conversations, setConversations] = useState<Conversation[]>([]);
    const [isLoading, setIsLoading] = useState(true);

    useEffect(() => {
        fetchConversations();
    }, []);

    const fetchConversations = async () => {
        try {
            const res = await fetch('/api/conversations');
            if (res.ok) {
                const data = await res.json();
                setConversations(data);
            }
        } catch (error) {
            console.error('Error fetching conversations:', error);
        } finally {
            setIsLoading(false);
        }
    };

    const handleDelete = async (id: string, e: React.MouseEvent) => {
        e.stopPropagation();
        if (!confirm('Delete this conversation?')) return;

        try {
            const res = await fetch(`/api/conversations/${id}`, { method: 'DELETE' });
            if (res.ok) {
                setConversations((prev) => prev.filter((c) => c.id !== id));
                if (selectedId === id) {
                    onNew();
                }
            }
        } catch (error) {
            console.error('Error deleting conversation:', error);
        }
    };

    const formatDate = (dateStr: string) => {
        const date = new Date(dateStr);
        const now = new Date();
        const diff = now.getTime() - date.getTime();
        const days = Math.floor(diff / (1000 * 60 * 60 * 24));

        if (days === 0) return 'Today';
        if (days === 1) return 'Yesterday';
        if (days < 7) return `${days} days ago`;
        return date.toLocaleDateString();
    };

    return (
        <aside className="sidebar">
            <div className="sidebar-header">
                <h2>Conversations</h2>
                <button className="new-chat-btn" onClick={onNew} title="New conversation">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M12 5v14M5 12h14" />
                    </svg>
                </button>
            </div>

            <div className="sidebar-content">
                {isLoading ? (
                    <div className="sidebar-loading">Loading...</div>
                ) : conversations.length === 0 ? (
                    <div className="sidebar-empty">No conversations yet</div>
                ) : (
                    <ul className="conversation-list">
                        {conversations.map((conv) => (
                            <li
                                key={conv.id}
                                className={`conversation-item ${selectedId === conv.id ? 'active' : ''}`}
                                onClick={() => onSelect(conv.id)}
                            >
                                <div className="conversation-info">
                                    <span className="conversation-title">{conv.title}</span>
                                    <span className="conversation-date">{formatDate(conv.updatedAt)}</span>
                                </div>
                                <button
                                    className="delete-btn"
                                    onClick={(e) => handleDelete(conv.id, e)}
                                    title="Delete"
                                >
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M3 6h18M19 6v14a2 2 0 01-2 2H7a2 2 0 01-2-2V6m3 0V4a2 2 0 012-2h4a2 2 0 012 2v2" />
                                    </svg>
                                </button>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            <div className="sidebar-footer">
                <button className="refresh-btn" onClick={fetchConversations} title="Refresh">
                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                        <path d="M23 4v6h-6M1 20v-6h6" />
                        <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
                    </svg>
                    Refresh
                </button>
            </div>
        </aside>
    );
}
