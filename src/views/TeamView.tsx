import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Trash2, UserPlus } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import type { AuditLogItem, WorkspaceMember, WorkspaceRole, WorkspaceSummary } from '../shared/types';

interface TeamViewProps {
  activeWorkspace: WorkspaceSummary;
  onWorkspaceCreated: (ws: WorkspaceSummary) => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function TeamView({ activeWorkspace, onWorkspaceCreated, onNotify }: TeamViewProps) {
  const [members, setMembers] = useState<WorkspaceMember[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLogItem[]>([]);
  const [loading, setLoading] = useState(true);

  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<Exclude<WorkspaceRole, 'OWNER'>>('MEMBER');
  const [inviting, setInviting] = useState(false);

  const [newWsName, setNewWsName] = useState('');
  const [newWsDesc, setNewWsDesc] = useState('');
  const [creatingWs, setCreatingWs] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<WorkspaceMember | null>(null);
  const [removing, setRemoving] = useState(false);

  const canManage = activeWorkspace.role === 'OWNER' || activeWorkspace.role === 'ADMIN';

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api.getWorkspaceMembers(activeWorkspace.id);
      setMembers(res.members);
      setAuditLogs(res.auditLogs);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to load team details.');
    } finally {
      setLoading(false);
    }
  }, [activeWorkspace.id, onNotify]);

  useEffect(() => {
    load();
  }, [load]);

  const handleInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setInviting(true);
    try {
      const res = await api.inviteMember(activeWorkspace.id, {
        email: inviteEmail.trim(),
        role: inviteRole,
      });
      setMembers((prev) => [...prev, res.member]);
      setInviteEmail('');
      onNotify('success', `Invited ${res.member.email}.`);
      load();
    } catch (err) {
      onNotify('error', (err as Error).message || 'Invitation failed.');
    } finally {
      setInviting(false);
    }
  };

  const handleRoleChange = async (member: WorkspaceMember, role: Exclude<WorkspaceRole, 'OWNER'>) => {
    try {
      await api.updateMemberRole(activeWorkspace.id, member.id, role);
      setMembers((prev) => prev.map((m) => (m.id === member.id ? { ...m, role } : m)));
      onNotify('success', `Updated ${member.fullName}'s role to ${role}.`);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Role update failed.');
    }
  };

  const handleRemove = async () => {
    if (!removeTarget) return;
    setRemoving(true);
    try {
      await api.removeMember(activeWorkspace.id, removeTarget.id);
      setMembers((prev) => prev.filter((m) => m.id !== removeTarget.id));
      setRemoveTarget(null);
      onNotify('success', 'Member removed.');
    } catch (err) {
      onNotify('error', (err as Error).message || 'Remove failed.');
    } finally {
      setRemoving(false);
    }
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingWs(true);
    try {
      const res = await api.createWorkspace(newWsName.trim(), newWsDesc.trim() || undefined);
      setNewWsName('');
      setNewWsDesc('');
      onWorkspaceCreated(res.workspace);
      onNotify('success', `Workspace "${res.workspace.name}" created.`);
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not create workspace.');
    } finally {
      setCreatingWs(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-cx-text">Team & Workspaces</h2>
        <p className="mt-1 text-sm text-cx-text-secondary">
          Manage members, RBAC permissions, and tenant boundaries for {activeWorkspace.name}.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <div className="min-w-0 space-y-5 lg:col-span-8">
          <section className="w-full overflow-x-auto rounded-xl border border-cx-border bg-cx-card">
            <div className="border-b border-cx-border px-5 py-3.5">
              <h3 className="text-sm font-semibold text-cx-text">
                Members ({members.length})
              </h3>
            </div>
            <table className="w-full min-w-[480px] border-collapse text-left text-sm">
              <thead>
                <tr className="border-b border-cx-border text-xs font-medium text-cx-muted">
                  <th className="px-5 py-2.5">Member</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Role</th>
                  <th className="px-5 py-2.5 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-cx-border">
                {loading ? (
                  <tr>
                    <td colSpan={4} className="p-5">
                      <div className="cx-skeleton h-10 w-full" />
                    </td>
                  </tr>
                ) : (
                  members.map((m) => (
                    <tr key={m.id}>
                      <td className="px-5 py-3">
                        <div className="font-medium text-cx-text">{m.fullName}</div>
                        <div className="text-xs text-cx-muted">{m.email}</div>
                      </td>
                      <td className="px-3 py-3 font-mono text-xs text-cx-text-secondary">
                        {m.status === 'ACTIVE' ? 'Active' : 'Invited'}
                      </td>
                      <td className="px-3 py-3">
                        {canManage && m.role !== 'OWNER' ? (
                          <select
                            value={m.role}
                            onChange={(e) =>
                              handleRoleChange(m, e.target.value as Exclude<WorkspaceRole, 'OWNER'>)
                            }
                            className="rounded-md border border-cx-border bg-cx-surface px-2 py-1 text-xs text-cx-text"
                          >
                            <option value="ADMIN">ADMIN</option>
                            <option value="MEMBER">MEMBER</option>
                            <option value="VIEWER">VIEWER</option>
                          </select>
                        ) : (
                          <span className="font-mono text-xs font-medium text-cx-primary">{m.role}</span>
                        )}
                      </td>
                      <td className="px-5 py-3 text-right">
                        {canManage && m.role !== 'OWNER' && (
                          <button
                            type="button"
                            onClick={() => setRemoveTarget(m)}
                            className="rounded p-1.5 text-cx-muted hover:bg-cx-danger-soft hover:text-cx-danger"
                            aria-label={`Remove ${m.fullName}`}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </section>

          <section className="rounded-xl border border-cx-border bg-cx-card">
            <div className="border-b border-cx-border px-5 py-3.5">
              <h3 className="text-sm font-semibold text-cx-text">Recent workspace audit events</h3>
            </div>
            <div className="divide-y divide-cx-border">
              {auditLogs.length === 0 ? (
                <p className="px-5 py-6 text-center text-xs text-cx-muted">No events recorded yet.</p>
              ) : (
                auditLogs.slice(0, 10).map((log) => (
                  <div key={log.id} className="flex items-center justify-between gap-3 px-5 py-3 text-xs">
                    <div>
                      <span className="font-medium text-cx-text">{log.actorName}</span>{' '}
                      <span className="font-mono text-cx-muted">{log.action}</span>
                    </div>
                    <span className="shrink-0 font-mono text-[11px] text-cx-muted tabular-nums">
                      {formatRelativeTime(log.createdAt)}
                    </span>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>

        <div className="space-y-5 lg:col-span-4">
          {canManage && (
            <form
              onSubmit={handleInvite}
              className="space-y-3 rounded-xl border border-cx-border bg-cx-card p-5"
            >
              <h3 className="flex items-center gap-2 text-sm font-semibold text-cx-text">
                <UserPlus className="h-4 w-4 text-cx-primary" />
                Invite member
              </h3>
              <input
                type="email"
                required
                value={inviteEmail}
                onChange={(e) => setInviteEmail(e.target.value)}
                placeholder="colleague@company.com"
                className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
              />
              <select
                value={inviteRole}
                onChange={(e) => setInviteRole(e.target.value as Exclude<WorkspaceRole, 'OWNER'>)}
                className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
              >
                <option value="MEMBER">Member (upload & analyze)</option>
                <option value="ADMIN">Admin (manage team & docs)</option>
                <option value="VIEWER">Viewer (read-only)</option>
              </select>
              <button
                type="submit"
                disabled={inviting}
                className="w-full rounded-lg bg-cx-primary px-4 py-2 text-sm font-semibold text-cx-primary-contrast hover:bg-cx-primary-hover disabled:opacity-60"
              >
                {inviting ? 'Sending...' : 'Send invitation'}
              </button>
            </form>
          )}

          <form
            onSubmit={handleCreateWorkspace}
            className="space-y-3 rounded-xl border border-cx-border bg-cx-card p-5"
          >
            <h3 className="flex items-center gap-2 text-sm font-semibold text-cx-text">
              <Plus className="h-4 w-4 text-cx-accent" />
              New workspace
            </h3>
            <input
              type="text"
              required
              minLength={2}
              value={newWsName}
              onChange={(e) => setNewWsName(e.target.value)}
              placeholder="People Ops & Recruiting"
              className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
            />
            <input
              type="text"
              value={newWsDesc}
              onChange={(e) => setNewWsDesc(e.target.value)}
              placeholder="Optional description"
              className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
            />
            <button
              type="submit"
              disabled={creatingWs}
              className="w-full rounded-lg border border-cx-border-strong bg-cx-surface px-4 py-2 text-sm font-semibold text-cx-text hover:bg-cx-elevated disabled:opacity-60"
            >
              {creatingWs ? 'Creating...' : 'Create workspace'}
            </button>
          </form>
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(removeTarget)}
        title="Remove member?"
        description={`Revoke ${removeTarget?.fullName}'s access to ${activeWorkspace.name}?`}
        confirmLabel="Remove"
        destructive
        loading={removing}
        onConfirm={handleRemove}
        onCancel={() => setRemoveTarget(null)}
      />
    </div>
  );
}
