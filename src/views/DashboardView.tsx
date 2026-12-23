import { useEffect, useState } from 'react';
import {
  ArrowRight,
  FileSearch,
  FileText,
  MessageSquareText,
  Upload,
} from 'lucide-react';
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { api } from '../lib/api';
import { formatBytes, formatRelativeTime } from '../lib/format';
import type { DocumentRecord, ResumeAnalysisRecord, WorkspaceMetrics } from '../shared/types';
import type { AppRoute } from '../components/AppShell';

interface DashboardViewProps {
  workspaceId: string;
  workspaceName: string;
  onNavigate: (route: AppRoute) => void;
  onOpenDocument: (documentId: string) => void;
}

export function DashboardView({
  workspaceId,
  workspaceName,
  onNavigate,
  onOpenDocument,
}: DashboardViewProps) {
  const [metrics, setMetrics] = useState<WorkspaceMetrics | null>(null);
  const [recentDocs, setRecentDocs] = useState<DocumentRecord[]>([]);
  const [recentAnalyses, setRecentAnalyses] = useState<ResumeAnalysisRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    Promise.all([
      api.getWorkspaceMetrics(workspaceId),
      api.listDocuments(),
      api.listAnalyses(),
    ])
      .then(([m, d, a]) => {
        if (!active) return;
        setMetrics(m);
        setRecentDocs(d.documents.slice(0, 5));
        setRecentAnalyses(a.analyses.slice(0, 4));
      })
      .catch((err) => {
        if (!active) return;
        setError((err as Error).message || 'Failed to load workspace overview.');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [workspaceId]);

  const storagePct = metrics
    ? Math.min(100, Math.max(metrics.storageUsedBytes > 0 ? 1 : 0, (metrics.storageUsedBytes / Math.max(1, metrics.storageLimitBytes)) * 100))
    : 0;

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      {/* Header Row */}
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-cx-text">{workspaceName}</h2>
          <p className="mt-1 text-sm text-cx-text-secondary">
            Live indexing metrics, grounded conversations, and explainable resume reports.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onNavigate('documents')}
            className="inline-flex items-center gap-2 rounded-lg border border-cx-border bg-cx-card px-3.5 py-2 text-sm font-medium text-cx-text transition-colors hover:bg-cx-elevated"
          >
            <Upload className="h-4 w-4 text-cx-primary" />
            Upload document
          </button>
          <button
            type="button"
            onClick={() => onNavigate('resumes')}
            className="inline-flex items-center gap-2 rounded-lg bg-cx-primary px-3.5 py-2 text-sm font-semibold text-cx-primary-contrast transition-colors hover:bg-cx-primary-hover"
          >
            <FileSearch className="h-4 w-4" />
            Analyze resume
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg border border-cx-danger/30 bg-cx-danger-soft px-4 py-3 text-sm text-cx-danger">
          {error}
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          {
            label: 'Total documents',
            value: metrics?.totalDocuments ?? 0,
            sub: `${metrics?.totalChunks ?? 0} indexed chunks`,
            route: 'documents' as AppRoute,
          },
          {
            label: 'Processed & ready',
            value: metrics?.processedDocuments ?? 0,
            sub: `${metrics?.totalDocuments ? Math.round(((metrics.processedDocuments || 0) / metrics.totalDocuments) * 100) : 0}% pipeline completion`,
            route: 'documents' as AppRoute,
          },
          {
            label: 'Resume analyses',
            value: metrics?.totalAnalyses ?? 0,
            sub: 'Deterministic 5-factor rubrics',
            route: 'resumes' as AppRoute,
          },
          {
            label: 'AI conversations',
            value: metrics?.totalConversations ?? 0,
            sub: `${metrics?.totalMessages ?? 0} messages stored`,
            route: 'chat' as AppRoute,
          },
        ].map((kpi) => (
          <button
            key={kpi.label}
            type="button"
            onClick={() => onNavigate(kpi.route)}
            className="group rounded-xl border border-cx-border bg-cx-card p-5 text-left transition-colors hover:border-cx-border-strong hover:bg-cx-elevated/40"
          >
            <div className="text-xs font-medium text-cx-muted">{kpi.label}</div>
            {loading ? (
              <div className="cx-skeleton mt-3 h-8 w-20" />
            ) : (
              <div className="mt-2 font-mono text-3xl font-semibold tracking-tight text-cx-text tabular-nums">
                {kpi.value}
              </div>
            )}
            <div className="mt-2 flex items-center justify-between text-xs text-cx-text-secondary">
              <span>{kpi.sub}</span>
              <ArrowRight className="h-3.5 w-3.5 text-cx-muted transition-transform group-hover:translate-x-0.5 group-hover:text-cx-primary" />
            </div>
          </button>
        ))}
      </div>

      {/* Activity Chart & Storage Panel */}
      <div className="grid gap-6 lg:grid-cols-12">
        <section className="rounded-xl border border-cx-border bg-cx-card p-5 lg:col-span-8">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-cx-text">Workspace activity (7 days)</h3>
              <p className="text-xs text-cx-muted">
                Documents uploaded, RAG questions asked, and resume reports generated.
              </p>
            </div>
            <div className="flex items-center gap-4 text-xs text-cx-text-secondary">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#8b7cff]" />
                Documents
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#42d6b5]" />
                Queries
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#6ea8ff]" />
                Analyses
              </span>
            </div>
          </div>

          <div className="mt-4 h-64 w-full">
            {loading ? (
              <div className="cx-skeleton h-full w-full" />
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <AreaChart data={metrics?.activitySeries ?? []} margin={{ top: 8, right: 8, left: -24, bottom: 0 }}>
                  <defs>
                    <linearGradient id="cxDocGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#8b7cff" stopOpacity={0.28} />
                      <stop offset="95%" stopColor="#8b7cff" stopOpacity={0} />
                    </linearGradient>
                    <linearGradient id="cxQueryGrad" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="5%" stopColor="#42d6b5" stopOpacity={0.25} />
                      <stop offset="95%" stopColor="#42d6b5" stopOpacity={0} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--cx-border)" vertical={false} />
                  <XAxis
                    dataKey="label"
                    tick={{ fill: 'var(--cx-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis
                    allowDecimals={false}
                    tick={{ fill: 'var(--cx-muted)', fontSize: 11 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'var(--cx-card)',
                      border: '1px solid var(--cx-border)',
                      borderRadius: '8px',
                      color: 'var(--cx-text)',
                      fontSize: '12px',
                    }}
                  />
                  <Area
                    type="monotone"
                    dataKey="documents"
                    name="Documents"
                    stroke="#8b7cff"
                    strokeWidth={2}
                    dot={{ r: 3, strokeWidth: 0, fill: '#8b7cff' }}
                    activeDot={{ r: 5 }}
                    fill="url(#cxDocGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="queries"
                    name="RAG Queries"
                    stroke="#42d6b5"
                    strokeWidth={2}
                    dot={{ r: 3, strokeWidth: 0, fill: '#42d6b5' }}
                    activeDot={{ r: 5 }}
                    fill="url(#cxQueryGrad)"
                  />
                  <Area
                    type="monotone"
                    dataKey="analyses"
                    name="Analyses"
                    stroke="#6ea8ff"
                    strokeWidth={2}
                    dot={{ r: 3, strokeWidth: 0, fill: '#6ea8ff' }}
                    activeDot={{ r: 5 }}
                    fillOpacity={0}
                  />
                </AreaChart>
              </ResponsiveContainer>
            )}
          </div>
        </section>

        <section className="flex flex-col justify-between rounded-xl border border-cx-border bg-cx-card p-5 lg:col-span-4">
          <div>
            <h3 className="text-sm font-semibold text-cx-text">Storage & quick launch</h3>
            <p className="mt-1 text-xs text-cx-muted">
              Private file vault scoped to {workspaceName}.
            </p>

            <div className="mt-5">
              <div className="flex items-baseline justify-between text-xs">
                <span className="font-mono font-semibold text-cx-text tabular-nums">
                  {formatBytes(metrics?.storageUsedBytes ?? 0)}
                </span>
                <span className="font-mono text-cx-muted tabular-nums">
                  of {formatBytes(metrics?.storageLimitBytes ?? 0)}
                </span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-cx-elevated">
                <div
                  className="h-full rounded-full bg-cx-primary transition-all duration-300"
                  style={{ width: `${storagePct}%` }}
                />
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-2 border-t border-cx-border pt-4">
            <button
              type="button"
              onClick={() => onNavigate('chat')}
              className="flex w-full items-center justify-between rounded-lg border border-cx-border bg-cx-surface px-3.5 py-2.5 text-sm font-medium text-cx-text transition-colors hover:bg-cx-elevated"
            >
              <span className="flex items-center gap-2.5">
                <MessageSquareText className="h-4 w-4 text-cx-primary" />
                Open AI Document Chat
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-cx-muted" />
            </button>
            <button
              type="button"
              onClick={() => onNavigate('knowledge-bases')}
              className="flex w-full items-center justify-between rounded-lg border border-cx-border bg-cx-surface px-3.5 py-2.5 text-sm font-medium text-cx-text transition-colors hover:bg-cx-elevated"
            >
              <span className="flex items-center gap-2.5">
                <FileText className="h-4 w-4 text-cx-accent" />
                Organize knowledge bases
              </span>
              <ArrowRight className="h-3.5 w-3.5 text-cx-muted" />
            </button>
          </div>
        </section>
      </div>

      {/* Recent Records */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-xl border border-cx-border bg-cx-card">
          <div className="flex items-center justify-between border-b border-cx-border px-5 py-3.5">
            <h3 className="text-sm font-semibold text-cx-text">Recent documents</h3>
            <button
              type="button"
              onClick={() => onNavigate('documents')}
              className="text-xs font-medium text-cx-primary hover:underline"
            >
              View all
            </button>
          </div>
          <div className="divide-y divide-cx-border">
            {loading ? (
              <div className="space-y-3 p-5">
                <div className="cx-skeleton h-10 w-full" />
                <div className="cx-skeleton h-10 w-full" />
              </div>
            ) : recentDocs.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-cx-muted">
                No documents uploaded yet. Upload a PDF, DOCX, TXT, or Markdown file to begin.
              </p>
            ) : (
              recentDocs.map((doc) => (
                <button
                  key={doc.id}
                  type="button"
                  onClick={() => onOpenDocument(doc.id)}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-cx-elevated/50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-cx-text">{doc.title}</div>
                    <div className="mt-0.5 font-mono text-[11px] text-cx-muted tabular-nums">
                      {doc.documentType} · {doc.pageCount} {doc.pageCount === 1 ? 'page' : 'pages'} · {doc.chunkCount} chunks · {formatRelativeTime(doc.createdAt)}
                    </div>
                  </div>
                  <span className="shrink-0 font-mono text-[11px] font-medium text-cx-accent">
                    {doc.status === 'COMPLETED' ? 'Ready' : doc.status}
                  </span>
                </button>
              ))
            )}
          </div>
        </section>

        <section className="rounded-xl border border-cx-border bg-cx-card">
          <div className="flex items-center justify-between border-b border-cx-border px-5 py-3.5">
            <h3 className="text-sm font-semibold text-cx-text">Recent resume analyses</h3>
            <button
              type="button"
              onClick={() => onNavigate('resumes')}
              className="text-xs font-medium text-cx-primary hover:underline"
            >
              Open analyzer
            </button>
          </div>
          <div className="divide-y divide-cx-border">
            {loading ? (
              <div className="space-y-3 p-5">
                <div className="cx-skeleton h-10 w-full" />
                <div className="cx-skeleton h-10 w-full" />
              </div>
            ) : recentAnalyses.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-cx-muted">
                No resume analyses yet. Compare a resume against any job description for an explainable score.
              </p>
            ) : (
              recentAnalyses.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onNavigate('resumes')}
                  className="flex w-full items-center justify-between gap-3 px-5 py-3.5 text-left transition-colors hover:bg-cx-elevated/50"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium text-cx-text">{item.jobTitle}</div>
                    <div className="mt-0.5 truncate text-xs text-cx-muted">
                      {item.resumeTitle} · {formatRelativeTime(item.createdAt)}
                    </div>
                  </div>
                  <div className="shrink-0 font-mono text-sm font-semibold text-cx-primary tabular-nums">
                    {item.overallScore.toFixed(1)}%
                  </div>
                </button>
              ))
            )}
          </div>
        </section>
      </div>
    </div>
  );
}
