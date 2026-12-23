import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ChevronLeft,
  ChevronRight,
  Download,
  Eye,
  FilePlus2,
  MessageSquareText,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api } from '../lib/api';
import { formatBytes, formatShortDate } from '../lib/format';
import type { DocumentRecord, ExtractedPage } from '../shared/types';

interface DocumentsViewProps {
  workspaceId: string;
  initialPreviewDocId?: string | null;
  initialPreviewPage?: number | null;
  onClearPreviewTarget?: () => void;
  onAskAboutDocument: (documentId: string) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function DocumentsView({
  workspaceId,
  initialPreviewDocId,
  initialPreviewPage,
  onClearPreviewTarget,
  onAskAboutDocument,
  onNotify,
}: DocumentsViewProps) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [typeFilter, setTypeFilter] = useState('ALL');
  const [dragging, setDragging] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [previewDoc, setPreviewDoc] = useState<DocumentRecord | null>(null);
  const [previewPages, setPreviewPages] = useState<ExtractedPage[]>([]);
  const [previewPageIdx, setPreviewPageIdx] = useState(0);
  const [previewLoading, setPreviewLoading] = useState(false);

  const [pasteOpen, setPasteOpen] = useState(false);
  const [pasteTitle, setPasteTitle] = useState('');
  const [pasteFormat, setPasteFormat] = useState<'md' | 'txt'>('md');
  const [pasteContent, setPasteContent] = useState('');
  const [pasteSaving, setPasteSaving] = useState(false);

  const [deleteTarget, setDeleteTarget] = useState<DocumentRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement>(null);

  const fetchDocuments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.listDocuments({
        search: search.trim() || undefined,
        type: typeFilter !== 'ALL' ? typeFilter : undefined,
      });
      setDocuments(res.documents);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to load documents.');
    } finally {
      setLoading(false);
    }
  }, [search, typeFilter, onNotify]);

  useEffect(() => {
    const timer = setTimeout(fetchDocuments, 150);
    return () => clearTimeout(timer);
  }, [fetchDocuments, workspaceId]);

  const openPreview = useCallback(
    async (docId: string, pageNum?: number | null) => {
      setPreviewLoading(true);
      try {
        const res = await api.getDocumentContent(docId);
        setPreviewDoc(res.document);
        setPreviewPages(res.pages);
        const targetIdx =
          pageNum && pageNum >= 1 && pageNum <= res.pages.length ? pageNum - 1 : 0;
        setPreviewPageIdx(targetIdx);
      } catch (err) {
        onNotify('error', (err as Error).message || 'Could not load document preview.');
      } finally {
        setPreviewLoading(false);
      }
    },
    [onNotify]
  );

  useEffect(() => {
    if (initialPreviewDocId) {
      openPreview(initialPreviewDocId, initialPreviewPage);
      onClearPreviewTarget?.();
    }
  }, [initialPreviewDocId, initialPreviewPage, openPreview, onClearPreviewTarget]);

  const handleFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setUploading(true);
    try {
      for (const file of Array.from(files)) {
        const { document } = await api.uploadDocument(file);
        onNotify('success', `Indexed "${document.title}" (${document.chunkCount} chunks).`);
      }
      await fetchDocuments();
    } catch (err) {
      onNotify('error', (err as Error).message || 'Upload failed.');
    } finally {
      setUploading(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const handlePasteSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasteSaving(true);
    try {
      const { document } = await api.pasteDocument(
        pasteTitle.trim(),
        pasteContent.trim(),
        pasteFormat
      );
      onNotify('success', `Saved & indexed "${document.title}".`);
      setPasteOpen(false);
      setPasteTitle('');
      setPasteContent('');
      await fetchDocuments();
      openPreview(document.id, 1);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not save document.');
    } finally {
      setPasteSaving(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteDocument(deleteTarget.id);
      if (previewDoc?.id === deleteTarget.id) {
        setPreviewDoc(null);
        setPreviewPages([]);
      }
      onNotify('success', `Deleted "${deleteTarget.title}".`);
      setDeleteTarget(null);
      await fetchDocuments();
    } catch (err) {
      onNotify('error', (err as Error).message || 'Delete failed.');
    } finally {
      setDeleting(false);
    }
  };

  const currentPage = previewPages[previewPageIdx];

  return (
    <div className="mx-auto max-w-7xl space-y-5 p-4 lg:p-6">
      {/* Header */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-cx-text">Document Library</h2>
          <p className="mt-1 text-sm text-cx-text-secondary">
            Upload PDF, DOCX, TXT, or Markdown files to parse pages, extract headings, and index chunks for RAG search.
          </p>
        </div>
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setPasteOpen(true)}
            className="inline-flex items-center gap-2 rounded-lg border border-cx-border bg-cx-card px-3.5 py-2 text-sm font-medium text-cx-text transition-colors hover:bg-cx-elevated"
          >
            <FilePlus2 className="h-4 w-4 text-cx-accent" />
            Paste text
          </button>
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            className="inline-flex items-center gap-2 rounded-lg bg-cx-primary px-3.5 py-2 text-sm font-semibold text-cx-primary-contrast transition-colors hover:bg-cx-primary-hover disabled:opacity-60"
          >
            <Upload className="h-4 w-4" />
            {uploading ? 'Indexing...' : 'Upload file'}
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,.docx,.txt,.md"
            multiple
            className="hidden"
            onChange={(e) => handleFiles(e.target.files)}
          />
        </div>
      </div>

      {/* Drag & Drop Zone */}
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDragging(false);
          handleFiles(e.dataTransfer.files);
        }}
        className={`flex flex-col items-center justify-center rounded-xl border border-dashed px-6 py-7 text-center transition-colors ${
          dragging
            ? 'border-cx-primary bg-cx-primary-soft'
            : 'border-cx-border-strong bg-cx-card/60 hover:bg-cx-card'
        }`}
      >
        <Upload className="h-5 w-5 text-cx-primary" />
        <p className="mt-2 text-sm font-medium text-cx-text">
          {uploading ? 'Parsing and indexing uploaded files...' : 'Drop PDF, DOCX, TXT, or MD files here'}
        </p>
        <p className="mt-1 text-xs text-cx-muted">
          Binary signature validation · Automatic page splitting · Sliding chunk indexing
        </p>
      </div>

      {/* Split Layout: Library Table + Optional Preview */}
      <div className={`grid grid-cols-1 gap-5 ${previewDoc ? 'lg:grid-cols-12' : ''}`}>
        <div className={`min-w-0 space-y-3 ${previewDoc ? 'lg:col-span-6' : ''}`}>
          {/* Filters */}
          <div className="flex flex-col gap-2.5 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-cx-muted" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search title, filename, uploader..."
                className="w-full rounded-lg border border-cx-border bg-cx-card py-2 pr-3 pl-9 text-sm text-cx-text placeholder:text-cx-muted focus:border-cx-primary focus:outline-none"
              />
            </div>
            <div className="flex max-w-full shrink-0 self-start overflow-x-auto rounded-lg border border-cx-border bg-cx-surface p-0.5 sm:self-auto">
              {['ALL', 'PDF', 'DOCX', 'MD', 'TXT'].map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => setTypeFilter(t)}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1.5 font-mono text-[11px] font-medium transition-colors ${
                    typeFilter === t
                      ? 'bg-cx-card text-cx-text shadow-sm'
                      : 'text-cx-muted hover:text-cx-text'
                  }`}
                >
                  {t}
                </button>
              ))}
            </div>
          </div>

          {/* Table */}
          <div className="w-full max-w-full overflow-x-auto rounded-xl border border-cx-border bg-cx-card">
            <table className="w-full min-w-[520px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-cx-border text-xs font-medium text-cx-muted">
                  <th className="px-4 py-3">Document</th>
                  <th className="px-3 py-3">Meta</th>
                  <th className="px-3 py-3">Status</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cx-border">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="p-5">
                      <div className="space-y-2.5">
                        <div className="cx-skeleton h-9 w-full" />
                        <div className="cx-skeleton h-9 w-full" />
                      </div>
                    </td>
                  </tr>
                ) : documents.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="px-4 py-10 text-center text-sm text-cx-muted">
                      No matching documents found.
                    </td>
                  </tr>
                ) : (
                  documents.map((doc) => {
                    const selected = previewDoc?.id === doc.id;
                    return (
                      <tr
                        key={doc.id}
                        className={`transition-colors ${
                          selected ? 'bg-cx-primary-soft/60' : 'hover:bg-cx-elevated/40'
                        }`}
                      >
                        <td className="px-4 py-3">
                          <button
                            type="button"
                            onClick={() => openPreview(doc.id, 1)}
                            className="text-left font-medium text-cx-text hover:text-cx-primary"
                          >
                            {doc.title}
                          </button>
                          <div className="mt-0.5 font-mono text-[11px] text-cx-muted">
                            {doc.originalFileName} · {formatShortDate(doc.createdAt)}
                          </div>
                        </td>
                        <td className="px-3 py-3 font-mono text-xs text-cx-text-secondary tabular-nums">
                          {doc.documentType} · {doc.pageCount}p · {doc.chunkCount}ch · {formatBytes(doc.fileSizeBytes)}
                        </td>
                        <td className="px-3 py-3">
                          <span className="font-mono text-xs font-medium text-cx-accent">
                            {doc.status === 'COMPLETED' ? 'Indexed' : doc.status}
                          </span>
                          {doc.metadata.needsOcr && (
                            <div className="mt-0.5 flex items-center gap-1 text-[11px] text-cx-warning">
                              <AlertTriangle className="h-3 w-3" />
                              Needs OCR
                            </div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex items-center justify-end gap-1">
                            <button
                              type="button"
                              onClick={() => openPreview(doc.id, 1)}
                              className="rounded-md p-1.5 text-cx-muted hover:bg-cx-elevated hover:text-cx-text"
                              title="Preview extracted text"
                              aria-label={`Preview ${doc.title}`}
                            >
                              <Eye className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onAskAboutDocument(doc.id)}
                              className="rounded-md p-1.5 text-cx-muted hover:bg-cx-primary-soft hover:text-cx-primary"
                              title="Ask AI about this document"
                              aria-label={`Ask AI about ${doc.title}`}
                            >
                              <MessageSquareText className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                api
                                  .downloadDocument(doc.id, doc.originalFileName)
                                  .catch((e) => onNotify('error', (e as Error).message))
                              }
                              className="rounded-md p-1.5 text-cx-muted hover:bg-cx-elevated hover:text-cx-text"
                              title="Download file"
                              aria-label={`Download ${doc.title}`}
                            >
                              <Download className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => setDeleteTarget(doc)}
                              className="rounded-md p-1.5 text-cx-muted hover:bg-cx-danger-soft hover:text-cx-danger"
                              title="Delete document"
                              aria-label={`Delete ${doc.title}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Split-Screen Preview Panel */}
        {previewDoc && (
          <aside className="flex min-w-0 flex-col rounded-xl border border-cx-border bg-cx-card lg:col-span-6">
            <div className="flex items-start justify-between gap-3 border-b border-cx-border px-4 py-3.5">
              <div className="min-w-0 flex-1">
                <h3 className="truncate text-sm font-semibold text-cx-text">{previewDoc.title}</h3>
                <p className="mt-0.5 break-words font-mono text-[11px] text-cx-muted tabular-nums">
                  {previewDoc.wordCount} words · {previewDoc.metadata.embeddingStatus === 'INDEXED' ? 'Vector + Lexical' : 'Lexical index'} · {previewDoc.uploadedByName}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onAskAboutDocument(previewDoc.id)}
                  className="inline-flex items-center gap-1.5 rounded-md bg-cx-primary-soft px-2.5 py-1.5 text-xs font-semibold text-cx-primary hover:bg-cx-primary hover:text-cx-primary-contrast"
                >
                  <MessageSquareText className="h-3.5 w-3.5" />
                  Ask AI
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPreviewDoc(null);
                    setPreviewPages([]);
                  }}
                  className="rounded-md p-1.5 text-cx-muted hover:bg-cx-elevated hover:text-cx-text"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            {previewDoc.metadata.warnings.length > 0 && (
              <div className="border-b border-cx-warning/30 bg-cx-warning-soft px-4 py-2 text-xs text-cx-warning">
                {previewDoc.metadata.warnings.join(' ')}
              </div>
            )}

            <div className="flex items-center justify-between border-b border-cx-border bg-cx-surface px-4 py-2">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={previewPageIdx <= 0}
                  onClick={() => setPreviewPageIdx((i) => Math.max(0, i - 1))}
                  className="rounded border border-cx-border bg-cx-card p-1 text-cx-text-secondary hover:bg-cx-elevated disabled:opacity-40"
                  aria-label="Previous page"
                >
                  <ChevronLeft className="h-3.5 w-3.5" />
                </button>
                <span className="font-mono text-xs text-cx-text tabular-nums">
                  {previewDoc.metadata.paginationSource === 'physical' ? 'Page' : 'Section'}{' '}
                  {previewPages.length > 0 ? previewPageIdx + 1 : 0} / {previewPages.length}
                </span>
                <button
                  type="button"
                  disabled={previewPageIdx >= previewPages.length - 1}
                  onClick={() => setPreviewPageIdx((i) => Math.min(previewPages.length - 1, i + 1))}
                  className="rounded border border-cx-border bg-cx-card p-1 text-cx-text-secondary hover:bg-cx-elevated disabled:opacity-40"
                  aria-label="Next page"
                >
                  <ChevronRight className="h-3.5 w-3.5" />
                </button>
              </div>
              <span className="font-mono text-[11px] text-cx-muted tabular-nums">
                {currentPage?.wordCount ?? 0} words
              </span>
            </div>

            <div className="max-h-[520px] flex-1 overflow-y-auto p-4">
              {previewLoading ? (
                <div className="space-y-3">
                  <div className="cx-skeleton h-5 w-48" />
                  <div className="cx-skeleton h-28 w-full" />
                </div>
              ) : (
                <>
                  {currentPage?.headings && currentPage.headings.length > 0 && (
                    <div className="mb-4 border-b border-cx-border pb-3">
                      <div className="text-[11px] font-semibold tracking-wider text-cx-muted uppercase">
                        Detected headings
                      </div>
                      <div className="mt-1.5 flex flex-wrap gap-x-3 gap-y-1 text-xs text-cx-text-secondary">
                        {currentPage.headings.map((h, i) => (
                          <span key={i}>{h}</span>
                        ))}
                      </div>
                    </div>
                  )}
                  <pre className="whitespace-pre-wrap font-sans text-sm leading-relaxed text-cx-text">
                    {currentPage?.text || 'No extractable text on this page.'}
                  </pre>
                </>
              )}
            </div>
          </aside>
        )}
      </div>

      {/* Paste Document Modal */}
      {pasteOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <form
            onSubmit={handlePasteSubmit}
            className="w-full max-w-xl rounded-xl border border-cx-border bg-cx-card p-6 shadow-xl"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-cx-text">Create document from text</h3>
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded-md p-1 text-cx-muted hover:bg-cx-elevated hover:text-cx-text"
                aria-label="Close modal"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="mt-4 grid gap-4 sm:grid-cols-4">
              <div className="sm:col-span-3">
                <label htmlFor="paste-title" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                  Title
                </label>
                <input
                  id="paste-title"
                  type="text"
                  required
                  minLength={2}
                  value={pasteTitle}
                  onChange={(e) => setPasteTitle(e.target.value)}
                  placeholder="API Reliability Runbook"
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="paste-fmt" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                  Format
                </label>
                <select
                  id="paste-fmt"
                  value={pasteFormat}
                  onChange={(e) => setPasteFormat(e.target.value as 'md' | 'txt')}
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                >
                  <option value="md">Markdown</option>
                  <option value="txt">Plain text</option>
                </select>
              </div>
            </div>
            <div className="mt-4">
              <label htmlFor="paste-body" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                Content
              </label>
              <textarea
                id="paste-body"
                required
                minLength={10}
                rows={8}
                value={pasteContent}
                onChange={(e) => setPasteContent(e.target.value)}
                placeholder="Paste specification notes, policies, or meeting transcripts..."
                className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
              />
            </div>
            <div className="mt-5 flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setPasteOpen(false)}
                className="rounded-lg border border-cx-border bg-cx-surface px-4 py-2 text-sm font-medium text-cx-text hover:bg-cx-elevated"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pasteSaving}
                className="rounded-lg bg-cx-primary px-4 py-2 text-sm font-semibold text-cx-primary-contrast hover:bg-cx-primary-hover disabled:opacity-60"
              >
                {pasteSaving ? 'Indexing...' : 'Save & index'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete document?"
        description={`"${deleteTarget?.title}" and all of its indexed chunks will be permanently removed from this workspace.`}
        confirmLabel="Delete document"
        destructive
        loading={deleting}
        onConfirm={handleConfirmDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
