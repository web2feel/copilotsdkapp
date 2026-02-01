'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import CodeBlock from './CodeBlock';
import { useToast } from '@/contexts/ToastContext';

interface Message {
    id: string;
    role: 'user' | 'assistant';
    content: string;
    timestamp: number | Date;
    status?: 'sending' | 'sent' | 'failed';
    error?: string;
}

interface StreamChunk {
    type: 'delta' | 'done' | 'error';
    content?: string;
    sessionId?: string;
    conversationId?: string;
    error?: string;
}

interface ChatProps {
    conversationId: string | null;
    onConversationCreated?: (id: string) => void;
}

// User-friendly error messages
function getUserFriendlyError(error: string): string {
    if (error.includes('fetch') || error.includes('network') || error.includes('Failed to fetch')) {
        return 'Connection failed. Please check your internet connection.';
    }
    if (error.includes('timeout') || error.includes('Timeout')) {
        return 'Request timed out. Please try again.';
    }
    if (error.includes('401') || error.includes('Unauthorized')) {
        return 'Authentication failed. Please check your credentials.';
    }
    if (error.includes('429') || error.includes('rate limit')) {
        return 'Too many requests. Please wait a moment and try again.';
    }
    if (error.includes('500') || error.includes('Internal')) {
        return 'Server error. Please try again later.';
    }
    if (error.includes('Failed to list models')) {
        return 'AI service temporarily unavailable. Please try again.';
    }
    return 'Something went wrong. Please try again.';
}

export default function Chat({ conversationId, onConversationCreated }: ChatProps) {
    const [messages, setMessages] = useState<Message[]>([]);
    const [input, setInput] = useState('');
    const [isLoading, setIsLoading] = useState(false);
    const [isLoadingMessages, setIsLoadingMessages] = useState(false);
    const [failedMessageContent, setFailedMessageContent] = useState<string | null>(null);
    const messagesEndRef = useRef<HTMLDivElement>(null);
    const justCreatedConversationRef = useRef<string | null>(null);
    const { showToast } = useToast();

    const scrollToBottom = () => {
        messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    };

    useEffect(() => {
        scrollToBottom();
    }, [messages]);

    // Load messages when conversation changes
    const loadMessages = useCallback(async () => {
        if (!conversationId) {
            setMessages([]);
            return;
        }

        // Skip loading if we just created this conversation (we already have the messages in state)
        if (justCreatedConversationRef.current === conversationId) {
            justCreatedConversationRef.current = null;
            return;
        }

        setIsLoadingMessages(true);
        try {
            const res = await fetch(`/api/conversations/${conversationId}/messages`);
            if (res.ok) {
                const data = await res.json();
                setMessages(data.map((m: Message) => ({
                    ...m,
                    status: 'sent',
                    timestamp: typeof m.timestamp === 'string' ? new Date(m.timestamp).getTime() : m.timestamp,
                })));
            } else {
                showToast('Failed to load messages', 'error');
            }
        } catch (error) {
            console.error('Error loading messages:', error);
            showToast('Failed to load messages. Please refresh.', 'error');
        } finally {
            setIsLoadingMessages(false);
        }
    }, [conversationId, showToast]);

    useEffect(() => {
        loadMessages();
    }, [loadMessages]);

    const ensureConversation = async (): Promise<string> => {
        if (conversationId) return conversationId;

        const res = await fetch('/api/conversations', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ title: 'New Conversation' }),
        });

        if (!res.ok) throw new Error('Failed to create conversation');

        const conv = await res.json();
        // Mark this conversation as just created so loadMessages doesn't refetch
        justCreatedConversationRef.current = conv.id;
        onConversationCreated?.(conv.id);
        return conv.id;
    };

    const sendMessageWithContent = async (messageContent: string) => {
        if (!messageContent.trim() || isLoading) return;

        const userMessage: Message = {
            id: `msg_${Date.now()}`,
            role: 'user',
            content: messageContent.trim(),
            timestamp: Date.now(),
            status: 'sending',
        };

        // Clear any previous failed message
        setFailedMessageContent(null);

        setMessages((prev) => [...prev, userMessage]);
        setInput('');
        setIsLoading(true);

        // Create placeholder for assistant message
        const assistantMessageId = `msg_${Date.now()}_assistant`;
        const assistantMessage: Message = {
            id: assistantMessageId,
            role: 'assistant',
            content: '',
            timestamp: Date.now(),
            status: 'sending',
        };
        setMessages((prev) => [...prev, assistantMessage]);

        try {
            const convId = await ensureConversation();

            const response = await fetch('/api/chat', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ message: userMessage.content, conversationId: convId }),
            });

            if (!response.ok) {
                const errorData = await response.json().catch(() => ({}));
                throw new Error(errorData.error || `HTTP ${response.status}`);
            }

            const reader = response.body?.getReader();
            const decoder = new TextDecoder();

            if (!reader) {
                throw new Error('No response stream');
            }

            // Mark user message as sent
            setMessages((prev) =>
                prev.map((msg) =>
                    msg.id === userMessage.id ? { ...msg, status: 'sent' } : msg
                )
            );

            let buffer = '';
            let hasContent = false;

            while (true) {
                const { done, value } = await reader.read();
                if (done) break;

                buffer += decoder.decode(value, { stream: true });
                const lines = buffer.split('\n\n');
                buffer = lines.pop() || '';

                for (const line of lines) {
                    if (line.startsWith('data: ')) {
                        try {
                            const chunk: StreamChunk = JSON.parse(line.slice(6));

                            if (chunk.type === 'delta' && chunk.content) {
                                hasContent = true;
                                setMessages((prev) =>
                                    prev.map((msg) =>
                                        msg.id === assistantMessageId
                                            ? { ...msg, content: msg.content + chunk.content, status: 'sending' }
                                            : msg
                                    )
                                );
                            }

                            if (chunk.type === 'done') {
                                setMessages((prev) =>
                                    prev.map((msg) =>
                                        msg.id === assistantMessageId ? { ...msg, status: 'sent' } : msg
                                    )
                                );
                            }

                            if (chunk.type === 'error') {
                                throw new Error(chunk.error || 'Unknown error');
                            }
                        } catch (e) {
                            if (e instanceof SyntaxError) {
                                console.error('Failed to parse chunk:', e);
                            } else {
                                throw e;
                            }
                        }
                    }
                }
            }

            // If we got here without content and without done, mark as sent anyway
            if (!hasContent) {
                setMessages((prev) =>
                    prev.map((msg) =>
                        msg.id === assistantMessageId
                            ? { ...msg, content: 'I apologize, but I could not generate a response.', status: 'sent' }
                            : msg
                    )
                );
            }

        } catch (error) {
            console.error('Chat error:', error);
            const errorMessage = error instanceof Error ? error.message : 'Unknown error';
            const userFriendlyError = getUserFriendlyError(errorMessage);

            // Show toast notification
            showToast(userFriendlyError, 'error');

            // Store failed message content for retry
            setFailedMessageContent(messageContent);

            // Mark messages as failed
            setMessages((prev) =>
                prev.map((msg) => {
                    if (msg.id === userMessage.id) {
                        return { ...msg, status: 'failed', error: userFriendlyError };
                    }
                    if (msg.id === assistantMessageId) {
                        return { ...msg, status: 'failed', content: '', error: userFriendlyError };
                    }
                    return msg;
                })
            );
        } finally {
            setIsLoading(false);
        }
    };

    const sendMessage = async () => {
        await sendMessageWithContent(input);
    };

    const handleRetry = async () => {
        if (!failedMessageContent) return;

        // Remove failed messages
        setMessages((prev) => prev.filter((msg) => msg.status !== 'failed'));

        // Retry with the failed message content
        await sendMessageWithContent(failedMessageContent);
    };

    const handleKeyDown = (e: React.KeyboardEvent) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    };

    // Check if there are any failed messages
    const hasFailedMessages = messages.some((msg) => msg.status === 'failed');

    return (
        <div className="chat-container">
            <div className="chat-header">
                <div className="header-content">
                    <div className="logo">
                        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                            <path d="M12 2L2 7L12 12L22 7L12 2Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            <path d="M2 17L12 22L22 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            <path d="M2 12L12 17L22 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                        </svg>
                    </div>
                    <div className="title">
                        <h1>Copilot Chat</h1>
                        <span className="subtitle">Powered by GitHub Copilot SDK</span>
                    </div>
                </div>
            </div>

            <div className="messages-container">
                {isLoadingMessages ? (
                    <div className="loading-messages">Loading messages...</div>
                ) : messages.length === 0 ? (
                    <div className="empty-state">
                        <div className="empty-icon">
                            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M21 15C21 15.5304 20.7893 16.0391 20.4142 16.4142C20.0391 16.7893 19.5304 17 19 17H7L3 21V5C3 4.46957 3.21071 3.96086 3.58579 3.58579C3.96086 3.21071 4.46957 3 5 3H19C19.5304 3 20.0391 3.21071 20.4142 3.58579C20.7893 3.96086 21 4.46957 21 5V15Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                        </div>
                        <h2>Start a conversation</h2>
                        <p>Ask me anything. I am powered by GitHub Copilot.</p>
                    </div>
                ) : (
                    <>
                        {messages.map((message) => (
                            <div
                                key={message.id}
                                className={`message ${message.role} ${message.status === 'failed' ? 'failed' : ''}`}
                            >
                                <div className="message-avatar">
                                    {message.role === 'user' ? (
                                        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                            <path d="M20 21V19C20 17.9391 19.5786 16.9217 18.8284 16.1716C18.0783 15.4214 17.0609 15 16 15H8C6.93913 15 5.92172 15.4214 5.17157 16.1716C4.42143 16.9217 4 17.9391 4 19V21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                            <circle cx="12" cy="7" r="4" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    ) : (
                                        <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                            <path d="M12 2L2 7L12 12L22 7L12 2Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                            <path d="M2 17L12 22L22 17" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                            <path d="M2 12L12 17L22 12" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                        </svg>
                                    )}
                                </div>
                                <div className="message-content">
                                    <div className={`message-text ${message.role === 'assistant' ? 'prose prose-invert prose-p:leading-relaxed prose-pre:p-0 prose-pre:bg-transparent max-w-none' : ''}`}>
                                        {message.content ? (
                                            message.role === 'assistant' ? (
                                                <ReactMarkdown
                                                    remarkPlugins={[remarkGfm]}
                                                    components={{
                                                        code({ className, children, ...props }) {
                                                            const match = /language-(\w+)/.exec(className || '');
                                                            const codeString = String(children).replace(/\n$/, '');
                                                            return match ? (
                                                                <CodeBlock
                                                                    language={match[1]}
                                                                    code={codeString}
                                                                />
                                                            ) : (
                                                                <code className={className} {...props}>
                                                                    {children}
                                                                </code>
                                                            );
                                                        },
                                                    }}
                                                >
                                                    {message.content}
                                                </ReactMarkdown>
                                            ) : (
                                                message.content
                                            )
                                        ) : message.status === 'failed' ? null : (
                                            <span className="typing-indicator"><span></span><span></span><span></span></span>
                                        )}
                                    </div>
                                    {message.status === 'failed' && message.role === 'user' && (
                                        <div className="message-error">
                                            <span>{message.error}</span>
                                            <button className="retry-btn" onClick={handleRetry} disabled={isLoading}>
                                                <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                                    <path d="M23 4v6h-6M1 20v-6h6" />
                                                    <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
                                                </svg>
                                                Retry
                                            </button>
                                        </div>
                                    )}
                                </div>
                            </div>
                        ))}
                        {hasFailedMessages && messages[messages.length - 1]?.role === 'assistant' && messages[messages.length - 1]?.status === 'failed' && (
                            <div className="message-error" style={{ marginLeft: '56px', marginTop: '-8px' }}>
                                <button className="retry-btn" onClick={handleRetry} disabled={isLoading}>
                                    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
                                        <path d="M23 4v6h-6M1 20v-6h6" />
                                        <path d="M3.51 9a9 9 0 0114.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0020.49 15" />
                                    </svg>
                                    Retry
                                </button>
                            </div>
                        )}
                    </>
                )}
                <div ref={messagesEndRef} />
            </div>

            <div className="input-container">
                <div className="input-wrapper">
                    <textarea
                        value={input}
                        onChange={(e) => setInput(e.target.value)}
                        onKeyDown={handleKeyDown}
                        placeholder="Type your message..."
                        disabled={isLoading}
                        rows={1}
                    />
                    <button onClick={sendMessage} disabled={isLoading || !input.trim()}>
                        {isLoading ? (
                            <div className="loading-spinner" />
                        ) : (
                            <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg">
                                <path d="M22 2L11 13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                                <path d="M22 2L15 22L11 13L2 9L22 2Z" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                            </svg>
                        )}
                    </button>
                </div>
                <p className="input-hint">Press Enter to send, Shift+Enter for new line</p>
            </div>
        </div>
    );
}
