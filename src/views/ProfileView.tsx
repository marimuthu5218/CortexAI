import React, { useState } from 'react';
import { Moon, Sun } from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api } from '../lib/api';
import type { AuthUser } from '../shared/types';

interface ProfileViewProps {
  user: AuthUser;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onUserUpdated: (user: AuthUser) => void;
  onAccountDeleted: () => void;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

export function ProfileView({
  user,
  theme,
  onToggleTheme,
  onUserUpdated,
  onAccountDeleted,
  onNotify,
}: ProfileViewProps) {
  const [fullName, setFullName] = useState(user.fullName);
  const [savingProfile, setSavingProfile] = useState(false);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);

  const [confirmDelete, setConfirmDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const res = await api.updateMe({ fullName: fullName.trim() });
      onUserUpdated(res.user);
      onNotify('success', 'Profile updated.');
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not update profile.');
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPassword(true);
    try {
      await api.changePassword(currentPassword, newPassword);
      setCurrentPassword('');
      setNewPassword('');
      onNotify('success', 'Password changed.');
    } catch (err) {
      onNotify('error', (err as Error).message || 'Password change failed.');
    } finally {
      setSavingPassword(false);
    }
  };

  const handleDeleteAccount = async () => {
    setDeleting(true);
    try {
      await api.deleteAccount();
      setConfirmDelete(false);
      onAccountDeleted();
    } catch (err) {
      onNotify('error', (err as Error).message || 'Could not delete account.');
      setDeleting(false);
      setConfirmDelete(false);
    }
  };

  return (
    <div className="mx-auto max-w-3xl space-y-6 p-4 lg:p-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-cx-text">Profile & Preferences</h2>
        <p className="mt-1 text-sm text-cx-text-secondary">
          Manage your identity, appearance, and account security.
        </p>
      </div>

      <form onSubmit={handleSaveProfile} className="space-y-4 rounded-xl border border-cx-border bg-cx-card p-5">
        <h3 className="text-sm font-semibold text-cx-text">Profile details</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label htmlFor="prof-name" className="mb-1 block text-xs font-medium text-cx-text-secondary">
              Full name
            </label>
            <input
              id="prof-name"
              type="text"
              required
              minLength={2}
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-cx-text-secondary">Email</label>
            <input
              type="email"
              readOnly
              value={user.email}
              className="w-full rounded-lg border border-cx-border bg-cx-elevated px-3 py-2 text-sm text-cx-muted"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={savingProfile}
          className="rounded-lg bg-cx-primary px-4 py-2 text-sm font-semibold text-cx-primary-contrast hover:bg-cx-primary-hover disabled:opacity-60"
        >
          {savingProfile ? 'Saving...' : 'Save changes'}
        </button>
      </form>

      <section className="flex items-center justify-between rounded-xl border border-cx-border bg-cx-card p-5">
        <div>
          <h3 className="text-sm font-semibold text-cx-text">Appearance</h3>
          <p className="mt-0.5 text-xs text-cx-text-secondary">
            Current theme: <span className="font-medium text-cx-text capitalize">{theme}</span>
          </p>
        </div>
        <button
          type="button"
          onClick={onToggleTheme}
          className="inline-flex items-center gap-2 rounded-lg border border-cx-border bg-cx-surface px-3.5 py-2 text-xs font-semibold text-cx-text hover:bg-cx-elevated"
        >
          {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
          Switch to {theme === 'dark' ? 'light' : 'dark'}
        </button>
      </section>

      <form onSubmit={handleChangePassword} className="space-y-4 rounded-xl border border-cx-border bg-cx-card p-5">
        <h3 className="text-sm font-semibold text-cx-text">Change password</h3>
        <div className="grid gap-4 sm:grid-cols-2">
          <input
            type="password"
            required
            value={currentPassword}
            onChange={(e) => setCurrentPassword(e.target.value)}
            placeholder="Current password"
            className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
          />
          <input
            type="password"
            required
            minLength={8}
            value={newPassword}
            onChange={(e) => setNewPassword(e.target.value)}
            placeholder="New password (min 8 chars)"
            className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
          />
        </div>
        <button
          type="submit"
          disabled={savingPassword}
          className="rounded-lg border border-cx-border-strong bg-cx-surface px-4 py-2 text-sm font-semibold text-cx-text hover:bg-cx-elevated disabled:opacity-60"
        >
          {savingPassword ? 'Updating...' : 'Update password'}
        </button>
      </form>

      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-cx-danger/30 bg-cx-danger-soft/40 p-5">
        <div>
          <h3 className="text-sm font-semibold text-cx-danger">Delete account</h3>
          <p className="mt-0.5 text-xs text-cx-text-secondary">
            Deactivates your profile and signs out all active sessions.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setConfirmDelete(true)}
          className="rounded-lg border border-cx-danger/50 px-3.5 py-2 text-xs font-semibold text-cx-danger hover:bg-cx-danger hover:text-white"
        >
          Delete account
        </button>
      </section>

      <ConfirmDialog
        open={confirmDelete}
        title="Delete your account?"
        description="Your account will be deactivated immediately. The built-in demo account is protected from deletion."
        confirmLabel="Delete account"
        destructive
        loading={deleting}
        onConfirm={handleDeleteAccount}
        onCancel={() => setConfirmDelete(false)}
      />
    </div>
  );
}
