import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  Plus,
  RotateCcw,
  Send,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { MarkdownText } from '../components/MarkdownText';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type {
  ChatMessage,
  ConversationSummary,
  DocumentRecord,
  KnowledgeBaseRecord,
  MessageCitation,
} from '../shared/types';

interface ChatViewProps {
  workspaceId: string;
  initialDocumentIds?: string[];
  initialKnowledgeBaseId?: string | null;
  onClearChatContext?: () => void;
  onOpenSourcePage: (documentId: string, pageNumber: number) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const SUGGESTED_PROMPTS = [
  'How does CortexAI enforce tenant isolation and prevent cross-tenant access?',
  'Explain the document ingestion pipeline and prompt injection defense.',
  'How are refresh tokens stored and rotated on each session exchange?',
];

export function ChatView({
  workspaceId,
  initialDocumentIds,
  initialKnowledgeBaseId,
  onClearChatContext,
  onOpenSourcePage,
  onNotify,
}: ChatViewProps) {
  const [conversations, setConversations] = useState<ConversationSummary[]>([]);
  const [activeConvId, setActiveConvId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [knowledgeBases, setKnowledgeBases] = useState<KnowledgeBaseRecord[]>([]);

  const [selectedDocIds, setSelectedDocIds] = useState<string[]>([]);
  const [selectedKbId, setSelectedKbId] = useState<string | null>(null);
  const [question, setQuestion] = useState('');
  const [sending, setSending] = useState(false);
  const [loadingConv, setLoadingConv] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [activeCitation, setActiveCitation] = useState<number | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ConversationSummary | null>(null);
  const [deleting, setDeleting] = useState(false);

  const endRef = useRef<HTMLDivElement>(null);

  const loadWorkspaceData = useCallback(async () => {
    try {
      const [cRes, dRes, kRes] = await Promise.all([
        api.listConversations(),
        api.listDocuments(),
        api.listKnowledgeBases(),
      ]);
      setConversations(cRes.conversations);
      setDocuments(dRes.documents);
      setKnowledgeBases(kRes.knowledgeBases);

      if (initialDocumentIds && initialDocumentIds.length > 0) {
        const created = await api.createConversation({
          title: 'Scoped document Q&A',
          selectedDocumentIds: initialDocumentIds,
        });
        setConversations((prev) => [created.conversation, ...prev]);
        setActiveConvId(created.conversation.id);
        setSelectedDocIds(initialDocumentIds);
        setSelectedKbId(null);
        setMessages([]);
        onClearChatContext?.();
      } else if (initialKnowledgeBaseId) {
        const created = await api.createConversation({
          title: 'Knowledge base Q&A',
          knowledgeBaseId: initialKnowledgeBaseId,
        });
        setConversations((prev) => [created.conversation, ...prev]);
        setActiveConvId(created.conversation.id);
        setSelectedKbId(initialKnowledgeBaseId);
        setSelectedDocIds([]);
        setMessages([]);
        onClearChatContext?.();
      } else if (cRes.conversations.length > 0) {
        setActiveConvId((prev) => prev ?? cRes.conversations[0].id);
      } else {
        setActiveConvId(null);
        setMessages([]);
      }
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to load chat workspace.');
    }
  }, [initialDocumentIds, initialKnowledgeBaseId, onClearChatContext, onNotify]);

  useEffect(() => {
    loadWorkspaceData();
  }, [workspaceId, loadWorkspaceData]);

  useEffect(() => {
    if (!activeConvId) return;
    let active = true;
    setLoadingConv(true);
    setErrorBanner(null);
    setActiveCitation(null);
    api
      .getMessages(activeConvId)
      .then((res) => {
        if (!active) return;
        setMessages(res.messages);
        setSelectedDocIds(res.conversation.selectedDocumentIds);
        setSelectedKbId(res.conversation.knowledgeBaseId);
      })
      .catch((err) => {
        if (!active) return;
        onNotify('error', (err as Error).message || 'Failed to load messages.');
      })
      .finally(() => {
        if (active) setLoadingConv(false);
      });
    return () => {
      active = false;
    };
  }, [activeConvId, onNotify]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages.length, sending]);

  const handleNewConversation = async () => {
    try {
      const { conversation } = await api.createConversation({
        title: 'New Document Conversation',
        selectedDocumentIds: [],
        knowledgeBaseId: null,
      });
      setConversations((prev) => [conversation, ...prev]);
      setActiveConvId(conversation.id);
      setMessages([]);
      setSelectedDocIds([]);
      setSelectedKbId(null);
      setErrorBanner(null);
      setActiveCitation(null);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not start conversation.');
    }
  };

  const submitQuestion = async (promptText: string) => {
    const trimmed = promptText.trim();
    if (!trimmed || sending) return;

    setErrorBanner(null);
    setSending(true);
    try {
      let convId = activeConvId;
      if (!convId) {
        const { conversation } = await api.createConversation({
          title: trimmed.slice(0, 64),
          selectedDocumentIds: selectedDocIds,
          knowledgeBaseId: selectedKbId,
        });
        convId = conversation.id;
        setConversations((prev) => [conversation, ...prev]);
        setActiveConvId(convId);
      }

      const res = await api.sendMessage(convId, {
        question: trimmed,
        selectedDocumentIds: selectedDocIds,
        knowledgeBaseId: selectedKbId,
      });
      setMessages((prev) => [...prev, res.userMessage, res.assistantMessage]);
      setQuestion('');
      setActiveCitation(res.assistantMessage.citations[0]?.citationIndex ?? null);
      setConversations((prev) =>
        prev.map((c) =>
          c.id === convId
            ? {
                ...c,
                title: c.messageCount === 0 ? trimmed.slice(0, 64) : c.title,
                messageCount: c.messageCount + 2,
                updatedAt: res.assistantMessage.createdAt,
              }
            : c
        )
      );
    } catch (err) {
      setErrorBanner((err as Error).message || 'Unable to generate answer.');
    } finally {
      setSending(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteConversation(deleteTarget.id);
      const remaining = conversations.filter((c) => c.id !== deleteTarget.id);
      setConversations(remaining);
      if (activeConvId === deleteTarget.id) {
        setActiveConvId(remaining[0]?.id ?? null);
        if (remaining.length === 0) setMessages([]);
      }
      setDeleteTarget(null);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not delete conversation.');
    } finally {
      setDeleting(false);
    }
  };

  const handleCopy = (msg: ChatMessage) => {
    navigator.clipboard?.writeText(msg.content).catch(() => undefined);
    setCopiedId(msg.id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const toggleDocSelection = (docId: string) => {
    setSelectedKbId(null);
    setSelectedDocIds((prev) =>
      prev.includes(docId) ? prev.filter((id) => id !== docId) : [...prev, docId]
    );
  };

  // Collect citations from latest assistant message (or active citation fallback)
  const latestCitations: MessageCitation[] = (() => {
    const withCitations = [...messages].reverse().find((m) => m.citations.length > 0);
    return withCitations?.citations ?? [];
  })();

  const lastUserPrompt = [...messages].reverse().find((m) => m.role === 'USER')?.content ?? '';

  return (
    <div className="grid h-[calc(100vh-3.75rem)] min-h-[560px] grid-cols-1 lg:grid-cols-12">
      {/* Left Column: Conversations */}
      <aside className="hidden flex-col border-r border-cx-border bg-cx-surface lg:col-span-3 lg:flex">
        <div className="flex items-center justify-between border-b border-cx-border px-4 py-3">
          <span className="text-xs font-semibold tracking-wider text-cx-muted uppercase">
            Conversations
          </span>
          <button
            type="button"
            onClick={handleNewConversation}
            className="inline-flex items-center gap-1 rounded-md bg-cx-primary-soft px-2.5 py-1 text-xs font-semibold text-cx-primary hover:bg-cx-primary hover:text-cx-primary-contrast"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>
        <div className="flex-1 divide-y divide-cx-border overflow-y-auto">
          {conversations.length === 0 ? (
            <p className="px-4 py-8 text-center text-xs text-cx-muted">
              Start a conversation to ask cited questions across your workspace.
            </p>
          ) : (
            conversations.map((conv) => {
              const active = conv.id === activeConvId;
              return (
                <div
                  key={conv.id}
                  className={`group flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                    active ? 'bg-cx-primary-soft/60' : 'hover:bg-cx-elevated/40'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setActiveConvId(conv.id)}
                    className="min-w-0 flex-1 text-left"
                  >
                    <div className="truncate text-xs font-semibold text-cx-text">{conv.title}</div>
                    <div className="mt-0.5 font-mono text-[10px] text-cx-muted tabular-nums">
                      {conv.messageCount} msgs · {formatRelativeTime(conv.updatedAt)}
                    </div>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDeleteTarget(conv)}
                    className="rounded p-1 text-cx-muted opacity-0 transition-opacity hover:bg-cx-danger-soft hover:text-cx-danger group-hover:opacity-100"
                    aria-label={`Delete ${conv.title}`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              );
            })
          )}
        </div>
      </aside>

      {/* Center Column: Grounded Q&A Stream */}
      <section className="flex min-h-0 flex-col bg-cx-bg lg:col-span-6">
        <div className="flex items-center justify-between border-b border-cx-border bg-cx-surface/80 px-4 py-2.5 lg:hidden">
          <span className="truncate text-xs font-semibold text-cx-text">
            {conversations.find((c) => c.id === activeConvId)?.title || 'AI Document Chat'}
          </span>
          <button
            type="button"
            onClick={handleNewConversation}
            className="inline-flex items-center gap-1 rounded-md bg-cx-primary-soft px-2 py-1 text-xs font-semibold text-cx-primary"
          >
            <Plus className="h-3.5 w-3.5" />
            New
          </button>
        </div>

        <div className="flex-1 space-y-4 overflow-y-auto px-4 py-5 lg:px-6">
          {loadingConv ? (
            <div className="space-y-4">
              <div className="cx-skeleton h-16 w-3/4" />
              <div className="cx-skeleton ml-auto h-12 w-2/3" />
            </div>
          ) : messages.length === 0 ? (
            <div className="mx-auto max-w-lg py-10">
              <h2 className="text-lg font-semibold text-cx-text">
                Ask grounded questions across your documents
              </h2>
              <p className="mt-1.5 text-sm text-cx-text-secondary">
                Every response is strictly scoped to the selected documents or knowledge base and cites exact source pages.
              </p>
              <div className="mt-6 space-y-2">
                {SUGGESTED_PROMPTS.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => submitQuestion(p)}
                    className="block w-full rounded-lg border border-cx-border bg-cx-card px-4 py-3 text-left text-sm text-cx-text transition-colors hover:border-cx-primary hover:bg-cx-elevated/40"
                  >
                    {p}
                  </button>
                ))}
              </div>
            </div>
          ) : (
            messages.map((msg) => {
              const isUser = msg.role === 'USER';
              return (
                <div
                  key={msg.id}
                  className={`flex flex-col ${isUser ? 'items-end' : 'items-start'}`}
                >
                  <div
                    className={`max-w-[90%] rounded-xl px-4 py-3 ${
                      isUser
                        ? 'bg-cx-primary text-cx-primary-contrast'
                        : 'border border-cx-border bg-cx-card text-cx-text'
                    }`}
                  >
                    {isUser ? (
                      <p className="whitespace-pre-wrap text-sm leading-relaxed">{msg.content}</p>
                    ) : (
                      <MarkdownText
                        content={msg.content}
                        onCitationClick={(idx) => setActiveCitation(idx)}
                        activeCitationIndex={activeCitation}
                      />
                    )}
                  </div>

                  {!isUser && (
                    <div className="mt-1.5 flex flex-wrap items-center gap-3 px-1 text-[11px] text-cx-muted">
                      <span className="font-mono">
                        {msg.modelName === 'seeded-grounded-example'
                          ? 'Seeded grounded example'
                          : msg.modelName || 'assistant'}
                      </span>
                      {msg.latencyMs != null && (
                        <span className="font-mono tabular-nums">{msg.latencyMs}ms</span>
                      )}
                      {msg.citations.length > 0 && (
                        <span className="font-mono text-cx-accent tabular-nums">
                          {msg.citations.length} {msg.citations.length === 1 ? 'citation' : 'citations'}
                        </span>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCopy(msg)}
                        className="inline-flex items-center gap-1 hover:text-cx-text"
                      >
                        {copiedId === msg.id ? <Check className="h-3 w-3 text-cx-accent" /> : <Copy className="h-3 w-3" />}
                        {copiedId === msg.id ? 'Copied' : 'Copy'}
                      </button>
                      {lastUserPrompt && msg.id === messages[messages.length - 1]?.id && (
                        <button
                          type="button"
                          onClick={() => submitQuestion(lastUserPrompt)}
                          disabled={sending}
                          className="inline-flex items-center gap-1 hover:text-cx-text disabled:opacity-50"
                        >
                          <RotateCcw className="h-3 w-3" />
                          Retry
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })
          )}

          {sending && (
            <div className="max-w-[75%] rounded-xl border border-cx-border bg-cx-card px-4 py-3.5">
              <div className="cx-skeleton h-4 w-48" />
              <div className="cx-skeleton mt-2 h-4 w-64" />
            </div>
          )}

          {errorBanner && (
            <div className="rounded-lg border border-cx-danger/30 bg-cx-danger-soft px-4 py-3 text-xs leading-relaxed text-cx-danger">
              {errorBanner}
            </div>
          )}
          <div ref={endRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submitQuestion(question);
          }}
          className="border-t border-cx-border bg-cx-surface p-3 lg:p-4"
        >
          <div className="flex items-end gap-2 rounded-xl border border-cx-border bg-cx-card p-2 focus-within:border-cx-primary">
            <textarea
              rows={2}
              value={question}
              onChange={(e) => setQuestion(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
                  e.preventDefault();
                  submitQuestion(question);
                }
              }}
              placeholder="Ask a question about your selected documents... (Ctrl+Enter to send)"
              className="max-h-36 flex-1 resize-none bg-transparent px-2 py-1 text-sm text-cx-text placeholder:text-cx-muted focus:outline-none"
            />
            <button
              type="submit"
              disabled={sending || !question.trim()}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-cx-primary text-cx-primary-contrast transition-colors hover:bg-cx-primary-hover disabled:opacity-40"
              aria-label="Send question"
            >
              <Send className="h-4 w-4" />
            </button>
          </div>
        </form>
      </section>

      {/* Right Column: Scoping & Active Citations */}
      <aside className="flex flex-col border-t border-cx-border bg-cx-surface lg:col-span-3 lg:border-t-0 lg:border-l">
        <div className="border-b border-cx-border px-4 py-3">
          <div className="text-xs font-semibold tracking-wider text-cx-muted uppercase">
            Source Scope
          </div>
          {knowledgeBases.length > 0 && (
            <div className="mt-2">
              <label htmlFor="chat-kb-scope" className="sr-only">
                Knowledge base filter
              </label>
              <select
                id="chat-kb-scope"
                value={selectedKbId ?? ''}
                onChange={(e) => {
                  const val = e.target.value || null;
                  setSelectedKbId(val);
                  if (val) setSelectedDocIds([]);
                }}
                className="w-full rounded-lg border border-cx-border bg-cx-card px-2.5 py-1.5 text-xs text-cx-text focus:border-cx-primary focus:outline-none"
              >
                <option value="">All workspace documents</option>
                {knowledgeBases.map((kb) => (
                  <option key={kb.id} value={kb.id}>
                    KB: {kb.name} ({kb.documentCount})
                  </option>
                ))}
              </select>
            </div>
          )}

          <div className="mt-3 max-h-40 space-y-1 overflow-y-auto">
            {documents.map((doc) => {
              const checked = selectedDocIds.includes(doc.id);
              return (
                <label
                  key={doc.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-1.5 py-1 text-xs text-cx-text-secondary hover:bg-cx-elevated"
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleDocSelection(doc.id)}
                    className="rounded border-cx-border accent-cx-primary"
                  />
                  <span className="truncate">{doc.title}</span>
                </label>
              );
            })}
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-4">
          <div className="text-xs font-semibold tracking-wider text-cx-muted uppercase">
            Citations
          </div>
          {latestCitations.length === 0 ? (
            <p className="mt-3 text-xs leading-relaxed text-cx-muted">
              Retrieved passages with page numbers and similarity scores will appear here when grounded answers are returned.
            </p>
          ) : (
            <div className="mt-3 space-y-3">
              {latestCitations.map((cit) => {
                const isActive = activeCitation === cit.citationIndex;
                return (
                  <div
                    key={cit.id}
                    onClick={() => setActiveCitation(cit.citationIndex)}
                    className={`cursor-pointer rounded-lg border p-3 transition-colors ${
                      isActive
                        ? 'border-cx-primary bg-cx-primary-soft/50'
                        : 'border-cx-border bg-cx-card hover:border-cx-border-strong'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-[11px] font-semibold text-cx-primary tabular-nums">
                        [{cit.citationIndex}] Page {cit.pageNumber}
                      </span>
                      <span className="font-mono text-[10px] text-cx-muted tabular-nums">
                        {Math.round(cit.similarityScore * 100)}% · {cit.retrievalMethod}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-xs font-semibold text-cx-text">
                      {cit.documentTitle}
                    </div>
                    {cit.sectionHeading && (
                      <div className="mt-0.5 truncate text-[11px] text-cx-muted">
                        {cit.sectionHeading}
                      </div>
                    )}
                    <p className="mt-2 line-clamp-4 text-xs leading-relaxed text-cx-text-secondary">
                      {cit.excerpt}
                    </p>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onOpenSourcePage(cit.documentId, cit.pageNumber);
                      }}
                      className="mt-2.5 inline-flex items-center gap-1 text-[11px] font-medium text-cx-primary hover:underline"
                    >
                      Open in preview
                      <ExternalLink className="h-3 w-3" />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </aside>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete conversation?"
        description={`"${deleteTarget?.title}" and its message history will be removed.`}
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
