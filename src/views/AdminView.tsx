import { useEffect, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { api } from '../lib/api';
import { formatBytes, formatRelativeTime, formatUptime } from '../lib/format';
import type { AuditLogItem, SystemHealthSnapshot } from '../shared/types';

interface AdminViewProps {
  workspaceId: string;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function AdminView({ workspaceId, onNotify }: AdminViewProps) {
  const [health, setHealth] = useState<SystemHealthSnapshot | null>(null);
  const [storageBytes, setStorageBytes] = useState(0);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);

  const load = async () => {
    setLoading(true);
    try {
      const res = await api.getAdminAnalytics();
      setHealth(res.health);
      setStorageBytes(res.storageBytes);
      setAuditLogs(res.auditLogs);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to load platform analytics.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    load();
  }, [workspaceId]);

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-xl font-bold tracking-tight text-cx-text">System Health & Audit</h2>
          <p className="mt-1 text-sm text-cx-text-secondary">
            Live runtime status, AI model configuration state, and security audit logs.
          </p>
        </div>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-2 rounded-lg border border-cx-border bg-cx-card px-3.5 py-2 text-xs font-semibold text-cx-text hover:bg-cx-elevated"
        >
          <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {[
          { label: 'Service status', value: health?.status === 'healthy' ? 'Healthy' : 'Checking' },
          { label: 'Gemini API', value: health ? (health.geminiConfigured ? 'Configured' : 'Key missing') : '—' },
          { label: 'Uptime', value: health ? formatUptime(health.uptimeSeconds) : '—' },
          { label: 'Total storage', value: formatBytes(storageBytes) },
        ].map((card) => (
          <div key={card.label} className="rounded-xl border border-cx-border bg-cx-card p-5">
            <div className="text-xs font-medium text-cx-muted">{card.label}</div>
            <div className="mt-2 font-mono text-xl font-semibold text-cx-text tabular-nums">
              {card.value}
            </div>
          </div>
        ))}
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="min-w-0 rounded-xl border border-cx-border bg-cx-card p-5 lg:col-span-4">
          <h3 className="text-sm font-semibold text-cx-text">Runtime totals</h3>
          <dl className="mt-4 space-y-3 text-sm">
            {[
              ['Users', health?.totals.users ?? 0],
              ['Workspaces', health?.totals.workspaces ?? 0],
              ['Documents', health?.totals.documents ?? 0],
              ['Indexed chunks', health?.totals.chunks ?? 0],
              ['Resume analyses', health?.totals.analyses ?? 0],
              ['Conversations', health?.totals.conversations ?? 0],
            ].map(([label, val]) => (
              <div key={label} className="flex items-center justify-between border-b border-cx-border pb-2 last:border-b-0 last:pb-0">
                <dt className="text-cx-text-secondary">{label}</dt>
                <dd className="font-mono font-semibold text-cx-text tabular-nums">{val}</dd>
              </div>
            ))}
          </dl>
          <div className="mt-5 border-t border-cx-border pt-4 text-xs text-cx-muted">
            <div>Chat model: <span className="font-mono text-cx-text-secondary">{health?.chatModel || '—'}</span></div>
            <div className="mt-1">Embedding model: <span className="font-mono text-cx-text-secondary">{health?.embeddingModel || '—'}</span></div>
            <div className="mt-1">Persistence: <span className="text-cx-text-secondary">{health?.storageMode || '—'}</span></div>
          </div>
        </section>

        <section className="w-full min-w-0 overflow-x-auto rounded-xl border border-cx-border bg-cx-card lg:col-span-8">
          <div className="border-b border-cx-border px-5 py-3.5">
            <h3 className="text-sm font-semibold text-cx-text">Audit log</h3>
          </div>
          <table className="w-full min-w-[480px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-cx-border font-medium text-cx-muted">
                <th className="px-5 py-2.5">Actor</th>
                <th className="px-3 py-2.5">Action</th>
                <th className="px-3 py-2.5">Resource</th>
                <th className="px-5 py-2.5 text-right">Time</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-cx-border">
              {auditLogs.map((log) => (
                <tr key={log.id}>
                  <td className="px-5 py-3 font-medium text-cx-text">{log.actorName}</td>
                  <td className="px-3 py-3 font-mono text-cx-primary">{log.action}</td>
                  <td className="px-3 py-3 font-mono text-cx-text-secondary">{log.resourceType}</td>
                  <td className="px-5 py-3 text-right font-mono text-cx-muted tabular-nums">
                    {formatRelativeTime(log.createdAt)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>
    </div>
  );
}
