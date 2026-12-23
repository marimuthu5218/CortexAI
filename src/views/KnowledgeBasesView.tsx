import React, { useCallback, useEffect, useState } from 'react';
import { BookOpen, MessageSquareText, Plus, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api } from '../lib/api';
import { formatShortDate } from '../lib/format';
import type { DocumentRecord, KnowledgeBaseRecord } from '../shared/types';

interface KnowledgeBasesViewProps {
  workspaceId: string;
  onAskKnowledgeBase: (kbId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function KnowledgeBasesView({
  workspaceId,
  onAskKnowledgeBase,
  onNotify,
}: KnowledgeBasesViewProps) {
  const [kbs, setKbs] = useState<KnowledgeBaseRecord[]>([]);
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [selectedDocs, setSelectedDocs] = useState<string[]>([]);
  const [creating, setCreating] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<KnowledgeBaseRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [kRes, dRes] = await Promise.all([api.listKnowledgeBases(), api.listDocuments()]);
      setKbs(kRes.knowledgeBases);
      setDocuments(dRes.documents);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to load knowledge bases.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    load();
  }, [workspaceId, load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    try {
      const res = await api.createKnowledgeBase({
        name: name.trim(),
        description: description.trim() || undefined,
        isShared: true,
        documentIds: selectedDocs,
      });
      setKbs((prev) => [res.knowledgeBase, ...prev]);
      setName('');
      setDescription('');
      setSelectedDocs([]);
      onNotify('success', `Created "${res.knowledgeBase.name}".`);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not create knowledge base.');
    } finally {
      setCreating(false);
    }
  };

  const toggleDocInKb = async (kb: KnowledgeBaseRecord, docId: string) => {
    const nextIds = kb.documentIds.includes(docId)
      ? kb.documentIds.filter((id) => id !== docId)
      : [...kb.documentIds, docId];
    try {
      const res = await api.updateKnowledgeBase(kb.id, { documentIds: nextIds });
      setKbs((prev) => prev.map((item) => (item.id === kb.id ? res.knowledgeBase : item)));
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to update collection.');
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteKnowledgeBase(deleteTarget.id);
      setKbs((prev) => prev.filter((item) => item.id !== deleteTarget.id));
      setDeleteTarget(null);
      onNotify('success', 'Knowledge base deleted.');
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to delete knowledge base.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-cx-text">Knowledge Bases</h2>
        <p className="mt-1 text-sm text-cx-text-secondary">
          Group related documents into curated collections to keep RAG answers sharply scoped.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        <form
          onSubmit={handleCreate}
          className="space-y-4 self-start rounded-xl border border-cx-border bg-cx-card p-5 lg:col-span-4"
        >
          <h3 className="text-sm font-semibold text-cx-text">Create collection</h3>
          <div>
            <label htmlFor="kb-name" className="mb-1 block text-xs font-medium text-cx-text-secondary">
              Name
            </label>
            <input
              id="kb-name"
              type="text"
              required
              minLength={2}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Security & Compliance"
              className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
            />
          </div>
          <div>
            <label htmlFor="kb-desc" className="mb-1 block text-xs font-medium text-cx-text-secondary">
              Description
            </label>
            <textarea
              id="kb-desc"
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary of what belongs here..."
              className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
            />
          </div>
          {documents.length > 0 && (
            <div>
              <div className="mb-1.5 text-xs font-medium text-cx-text-secondary">Include documents</div>
              <div className="max-h-36 space-y-1 overflow-y-auto rounded-lg border border-cx-border bg-cx-surface p-2">
                {documents.map((doc) => (
                  <label
                    key={doc.id}
                    className="flex cursor-pointer items-center gap-2 rounded px-1.5 py-1 text-xs text-cx-text-secondary hover:bg-cx-elevated"
                  >
                    <input
                      type="checkbox"
                      checked={selectedDocs.includes(doc.id)}
                      onChange={() =>
                        setSelectedDocs((prev) =>
                          prev.includes(doc.id) ? prev.filter((i) => i !== doc.id) : [...prev, doc.id]
                        )
                      }
                      className="rounded accent-cx-primary"
                    />
                    <span className="truncate">{doc.title}</span>
                  </label>
                ))}
              </div>
            </div>
          )}
          <button
            type="submit"
            disabled={creating}
            className="flex w-full items-center justify-center gap-2 rounded-lg bg-cx-primary px-4 py-2 text-sm font-semibold text-cx-primary-contrast hover:bg-cx-primary-hover disabled:opacity-60"
          >
            <Plus className="h-4 w-4" />
            {creating ? 'Creating...' : 'Create knowledge base'}
          </button>
        </form>

        <div className="space-y-4 lg:col-span-8">
          {loading ? (
            <div className="cx-skeleton h-36 w-full rounded-xl" />
          ) : kbs.length === 0 ? (
            <div className="rounded-xl border border-cx-border bg-cx-card p-10 text-center text-sm text-cx-muted">
              No knowledge bases created yet.
            </div>
          ) : (
            kbs.map((kb) => (
              <article
                key={kb.id}
                className="rounded-xl border border-cx-border bg-cx-card p-5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <BookOpen className="h-4 w-4 text-cx-primary" />
                      <h3 className="text-base font-semibold text-cx-text">{kb.name}</h3>
                    </div>
                    {kb.description && (
                      <p className="mt-1 text-xs text-cx-text-secondary">{kb.description}</p>
                    )}
                    <p className="mt-1 font-mono text-[11px] text-cx-muted tabular-nums">
                      {kb.documentCount} {kb.documentCount === 1 ? 'document' : 'documents'} · Updated {formatShortDate(kb.updatedAt)}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => onAskKnowledgeBase(kb.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-cx-primary-soft px-3 py-1.5 text-xs font-semibold text-cx-primary hover:bg-cx-primary hover:text-cx-primary-contrast"
                    >
                      <MessageSquareText className="h-3.5 w-3.5" />
                      Chat with KB
                    </button>
                    <button
                      type="button"
                      onClick={() => setDeleteTarget(kb)}
                      className="rounded-lg p-1.5 text-cx-muted hover:bg-cx-danger-soft hover:text-cx-danger"
                      aria-label={`Delete ${kb.name}`}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                {documents.length > 0 && (
                  <div className="mt-4 border-t border-cx-border pt-3">
                    <div className="mb-2 text-[11px] font-semibold text-cx-muted uppercase">
                      Assigned documents
                    </div>
                    <div className="flex flex-wrap gap-2">
                      {documents.map((doc) => {
                        const included = kb.documentIds.includes(doc.id);
                        return (
                          <button
                            key={doc.id}
                            type="button"
                            onClick={() => toggleDocInKb(kb, doc.id)}
                            className={`rounded-md border px-2.5 py-1 text-xs font-medium transition-colors ${
                              included
                                ? 'border-cx-primary/50 bg-cx-primary-soft text-cx-primary'
                                : 'border-cx-border bg-cx-surface text-cx-text-secondary hover:bg-cx-elevated'
                            }`}
                          >
                            {included ? '✓ ' : '+ '}
                            {doc.title}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </article>
            ))
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete knowledge base?"
        description={`Remove "${deleteTarget?.name}"? Underlying documents remain in your workspace library.`}
        confirmLabel="Delete"
        destructive
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
