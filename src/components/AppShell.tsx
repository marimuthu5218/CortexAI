import React, { useEffect, useRef, useState } from 'react';
import {
  Bell,
  BookOpen,
  CheckCheck,
  ChevronDown,
  FileSearch,
  FileText,
  LayoutDashboard,
  LogOut,
  Menu,
  MessageSquareText,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  ShieldCheck,
  Sun,
  UserCircle,
  Users,
  X,
} from 'lucide-react';
import type { AuthUser, NotificationItem, WorkspaceSummary } from '../shared/types';
import { formatRelativeTime } from '../lib/format';

export type AppRoute =
  | 'dashboard'
  | 'documents'
  | 'chat'
  | 'resumes'
  | 'knowledge-bases'
  | 'team'
  | 'admin'
  | 'profile';

interface NavItem {
  id: AppRoute;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const PRIMARY_NAV: NavItem[] = [
  { id: 'dashboard', label: 'Overview', icon: LayoutDashboard },
  { id: 'documents', label: 'Documents', icon: FileText },
  { id: 'chat', label: 'AI Chat', icon: MessageSquareText },
  { id: 'resumes', label: 'Resume Analyzer', icon: FileSearch },
  { id: 'knowledge-bases', label: 'Knowledge Bases', icon: BookOpen },
];

const SECONDARY_NAV: NavItem[] = [
  { id: 'team', label: 'Team & Workspaces', icon: Users },
  { id: 'admin', label: 'System Health', icon: ShieldCheck },
  { id: 'profile', label: 'Profile', icon: UserCircle },
];

const ROUTE_TITLES: Record<AppRoute, string> = {
  dashboard: 'Overview',
  documents: 'Documents',
  chat: 'AI Document Chat',
  resumes: 'Resume Analyzer',
  'knowledge-bases': 'Knowledge Bases',
  team: 'Team & Workspaces',
  admin: 'System Health',
  profile: 'Profile & Settings',
};

interface AppShellProps {
  route: AppRoute;
  onNavigate: (route: AppRoute) => void;
  user: AuthUser;
  workspaces: WorkspaceSummary[];
  activeWorkspace: WorkspaceSummary;
  onSwitchWorkspace: (workspaceId: string) => void;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  notifications: NotificationItem[];
  unreadCount: number;
  onMarkNotificationRead: (id: string) => void;
  onMarkAllRead: () => void;
  onLogout: () => void;
  children: React.ReactNode;
}

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5">
      <svg
        width="28"
        height="28"
        viewBox="0 0 32 32"
        className="shrink-0"
        aria-hidden="true"
      >
        <rect width="32" height="32" rx="8" fill="#5E4BE6" />
        <path
          d="M16 7L24 12V20L16 25L8 20V12L16 7Z"
          stroke="white"
          strokeWidth="2.2"
          fill="none"
          strokeLinejoin="round"
        />
        <circle cx="16" cy="16" r="3" fill="#42D6B5" />
      </svg>
      {!compact && (
        <span className="whitespace-nowrap text-[15px] font-bold tracking-tight text-cx-text">
          Cortex<span className="text-cx-primary">AI</span>
        </span>
      )}
    </div>
  );
}

export function AppShell({
  route,
  onNavigate,
  user,
  workspaces,
  activeWorkspace,
  onSwitchWorkspace,
  theme,
  onToggleTheme,
  notifications,
  unreadCount,
  onMarkNotificationRead,
  onMarkAllRead,
  onLogout,
  children,
}: AppShellProps) {
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [wsOpen, setWsOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  const notifRef = useRef<HTMLDivElement>(null);
  const wsRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onClickOutside = (e: MouseEvent) => {
      if (notifRef.current && !notifRef.current.contains(e.target as Node)) {
        setNotifOpen(false);
      }
      if (wsRef.current && !wsRef.current.contains(e.target as Node)) {
        setWsOpen(false);
      }
    };
    document.addEventListener('mousedown', onClickOutside);
    return () => document.removeEventListener('mousedown', onClickOutside);
  }, []);

  const initials = user.fullName
    .split(' ')
    .map((part) => part[0])
    .join('')
    .slice(0, 2)
    .toUpperCase();

  const renderNavSection = (items: NavItem[], label?: string, closeDrawer = false) => (
    <div className="space-y-1">
      {label && !collapsed && (
        <div className="px-3 pt-4 pb-1.5 text-[11px] font-semibold tracking-wider text-cx-muted uppercase">
          {label}
        </div>
      )}
      {items.map((item) => {
        const Icon = item.icon;
        const active = route === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => {
              onNavigate(item.id);
              if (closeDrawer) setMobileOpen(false);
            }}
            title={collapsed ? item.label : undefined}
            className={`group flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors ${
              active
                ? 'bg-cx-primary-soft text-cx-primary'
                : 'text-cx-text-secondary hover:bg-cx-elevated hover:text-cx-text'
            } ${collapsed ? 'justify-center px-2' : ''}`}
          >
            <Icon className={`h-4.5 w-4.5 shrink-0 ${active ? 'text-cx-primary' : 'text-cx-muted group-hover:text-cx-text'}`} />
            {!collapsed && <span className="truncate whitespace-nowrap">{item.label}</span>}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="flex min-h-screen bg-cx-bg text-cx-text">
      {/* Desktop Sidebar */}
      <aside
        className={`hidden shrink-0 flex-col border-r border-cx-border bg-cx-surface transition-[width] duration-200 lg:flex ${
          collapsed ? 'w-[72px]' : 'w-[248px]'
        }`}
      >
        <div className={`flex h-15 items-center border-b border-cx-border px-4 ${collapsed ? 'justify-center px-2' : 'justify-between'}`}>
          <BrandMark compact={collapsed} />
          {!collapsed && (
            <button
              type="button"
              onClick={() => setCollapsed(true)}
              className="rounded-md p-1.5 text-cx-muted transition-colors hover:bg-cx-elevated hover:text-cx-text"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          )}
        </div>

        {/* Workspace Switcher */}
        <div className="relative border-b border-cx-border p-3" ref={wsRef}>
          <button
            type="button"
            onClick={() => setWsOpen((v) => !v)}
            className={`flex w-full items-center gap-2.5 rounded-lg border border-cx-border bg-cx-card px-2.5 py-2 text-left transition-colors hover:bg-cx-elevated ${
              collapsed ? 'justify-center px-1.5' : 'justify-between'
            }`}
            aria-label="Switch workspace"
          >
            <div className="flex min-w-0 items-center gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-cx-primary-soft text-xs font-bold text-cx-primary">
                {activeWorkspace.name.charAt(0).toUpperCase()}
              </div>
              {!collapsed && (
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-cx-text">
                    {activeWorkspace.name}
                  </div>
                  <div className="truncate text-[11px] text-cx-muted">
                    {activeWorkspace.role} · {activeWorkspace.plan}
                  </div>
                </div>
              )}
            </div>
            {!collapsed && <ChevronDown className="h-3.5 w-3.5 shrink-0 text-cx-muted" />}
          </button>

          {wsOpen && (
            <div className="absolute left-3 right-3 z-40 mt-1.5 min-w-[200px] rounded-lg border border-cx-border bg-cx-card p-1.5 shadow-xl">
              <div className="px-2 py-1 text-[11px] font-semibold text-cx-muted uppercase">
                Workspaces
              </div>
              {workspaces.map((ws) => (
                <button
                  key={ws.id}
                  type="button"
                  onClick={() => {
                    onSwitchWorkspace(ws.id);
                    setWsOpen(false);
                  }}
                  className={`flex w-full items-center justify-between rounded-md px-2 py-1.5 text-left text-xs transition-colors ${
                    ws.id === activeWorkspace.id
                      ? 'bg-cx-primary-soft font-semibold text-cx-primary'
                      : 'text-cx-text hover:bg-cx-elevated'
                  }`}
                >
                  <span className="truncate">{ws.name}</span>
                  <span className="ml-2 shrink-0 text-[10px] text-cx-muted">{ws.role}</span>
                </button>
              ))}
              <div className="mt-1 border-t border-cx-border pt-1">
                <button
                  type="button"
                  onClick={() => {
                    setWsOpen(false);
                    onNavigate('team');
                  }}
                  className="w-full rounded-md px-2 py-1.5 text-left text-xs font-medium text-cx-primary hover:bg-cx-elevated"
                >
                  Manage workspaces
                </button>
              </div>
            </div>
          )}
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Primary">
          {renderNavSection(PRIMARY_NAV)}
          {renderNavSection(SECONDARY_NAV, 'Organization')}
        </nav>

        <div className="border-t border-cx-border p-3">
          {collapsed ? (
            <button
              type="button"
              onClick={() => setCollapsed(false)}
              className="flex w-full items-center justify-center rounded-lg p-2 text-cx-muted hover:bg-cx-elevated hover:text-cx-text"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          ) : (
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onNavigate('profile')}
                className="flex min-w-0 flex-1 items-center gap-2.5 rounded-lg p-1 text-left transition-colors hover:bg-cx-elevated"
              >
                <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-cx-elevated text-xs font-semibold text-cx-text">
                  {initials}
                </div>
                <div className="min-w-0">
                  <div className="truncate text-xs font-semibold text-cx-text">{user.fullName}</div>
                  <div className="truncate text-[11px] text-cx-muted">{user.email}</div>
                </div>
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="rounded-lg p-2 text-cx-muted transition-colors hover:bg-cx-danger-soft hover:text-cx-danger"
                title="Sign out"
                aria-label="Sign out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          )}
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex lg:hidden" role="dialog" aria-modal="true">
          <div
            className="fixed inset-0 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
          <div className="relative flex w-72 max-w-[85vw] flex-col border-r border-cx-border bg-cx-surface shadow-2xl">
            <div className="flex h-15 items-center justify-between border-b border-cx-border px-4">
              <BrandMark />
              <button
                type="button"
                onClick={() => setMobileOpen(false)}
                className="rounded-md p-1.5 text-cx-muted hover:bg-cx-elevated hover:text-cx-text"
                aria-label="Close navigation menu"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="border-b border-cx-border px-4 py-3">
              <div className="text-xs font-semibold text-cx-text">{activeWorkspace.name}</div>
              <div className="text-[11px] text-cx-muted">
                {activeWorkspace.role} · {activeWorkspace.plan}
              </div>
            </div>
            <nav className="flex-1 overflow-y-auto px-3 py-3" aria-label="Mobile navigation">
              {renderNavSection(PRIMARY_NAV, undefined, true)}
              {renderNavSection(SECONDARY_NAV, 'Organization', true)}
            </nav>
            <div className="border-t border-cx-border p-3">
              <button
                type="button"
                onClick={onLogout}
                className="flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium text-cx-danger hover:bg-cx-danger-soft"
              >
                <LogOut className="h-4 w-4" />
                Sign out
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-30 flex h-15 shrink-0 items-center justify-between gap-3 border-b border-cx-border bg-cx-surface/95 px-4 backdrop-blur lg:px-6">
          <div className="flex min-w-0 items-center gap-3">
            <button
              type="button"
              onClick={() => setMobileOpen(true)}
              className="rounded-lg p-1.5 text-cx-text-secondary hover:bg-cx-elevated lg:hidden"
              aria-label="Open navigation menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex min-w-0 items-center gap-2 text-sm">
              <span className="hidden whitespace-nowrap text-cx-muted sm:inline">
                {activeWorkspace.name}
              </span>
              <span className="hidden text-cx-border-strong sm:inline">/</span>
              <h1 className="truncate whitespace-nowrap text-[15px] font-semibold text-cx-text">
                {ROUTE_TITLES[route]}
              </h1>
            </div>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={onToggleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-lg border border-cx-border bg-cx-card text-cx-text-secondary transition-colors hover:bg-cx-elevated hover:text-cx-text"
              title={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
              aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} theme`}
            >
              {theme === 'dark' ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            <div className="relative" ref={notifRef}>
              <button
                type="button"
                onClick={() => setNotifOpen((v) => !v)}
                className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-cx-border bg-cx-card text-cx-text-secondary transition-colors hover:bg-cx-elevated hover:text-cx-text"
                aria-label="Notifications"
              >
                <Bell className="h-4 w-4" />
                {unreadCount > 0 && (
                  <span className="absolute -top-1 -right-1 flex h-4.5 min-w-[18px] items-center justify-center rounded-full bg-cx-primary px-1 font-mono text-[10px] font-bold text-cx-primary-contrast tabular-nums">
                    {unreadCount > 9 ? '9+' : unreadCount}
                  </span>
                )}
              </button>

              {notifOpen && (
                <div className="absolute right-0 z-40 mt-2 w-80 max-w-[90vw] rounded-xl border border-cx-border bg-cx-card shadow-xl">
                  <div className="flex items-center justify-between border-b border-cx-border px-4 py-3">
                    <span className="text-sm font-semibold text-cx-text">Notifications</span>
                    {unreadCount > 0 && (
                      <button
                        type="button"
                        onClick={onMarkAllRead}
                        className="flex items-center gap-1 text-xs font-medium text-cx-primary hover:underline"
                      >
                        <CheckCheck className="h-3.5 w-3.5" />
                        Mark all read
                      </button>
                    )}
                  </div>
                  <div className="max-h-80 divide-y divide-cx-border overflow-y-auto">
                    {notifications.length === 0 ? (
                      <p className="px-4 py-6 text-center text-xs text-cx-muted">
                        No notifications yet.
                      </p>
                    ) : (
                      notifications.slice(0, 12).map((n) => (
                        <button
                          key={n.id}
                          type="button"
                          onClick={() => {
                            if (!n.isRead) onMarkNotificationRead(n.id);
                          }}
                          className={`block w-full px-4 py-3 text-left transition-colors hover:bg-cx-elevated ${
                            n.isRead ? 'opacity-70' : ''
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="truncate text-xs font-semibold text-cx-text">
                              {n.title}
                            </span>
                            <span className="shrink-0 font-mono text-[10px] text-cx-muted tabular-nums">
                              {formatRelativeTime(n.createdAt)}
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs leading-relaxed text-cx-text-secondary">
                            {n.message}
                          </p>
                        </button>
                      ))
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </header>

        <main className="min-w-0 flex-1 overflow-x-hidden">
          {children}
        </main>
      </div>
    </div>
  );
}
