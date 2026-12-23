/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { useCallback, useEffect, useState } from 'react';
import { AppShell, type AppRoute } from './components/AppShell';
import { ToastStack, type ToastMessage } from './components/Toast';
import { api, setActiveWorkspaceId, type AuthResponse } from './lib/api';
import type { AuthUser, NotificationItem, WorkspaceSummary } from './shared/types';
import { AdminView } from './views/AdminView';
import { AuthView } from './views/AuthView';
import { ChatView } from './views/ChatView';
import { DashboardView } from './views/DashboardView';
import { DocumentsView } from './views/DocumentsView';
import { KnowledgeBasesView } from './views/KnowledgeBasesView';
import { ProfileView } from './views/ProfileView';
import { ResumeAnalyzerView } from './views/ResumeAnalyzerView';
import { TeamView } from './views/TeamView';

const VALID_ROUTES = new Set<AppRoute>([
  'dashboard',
  'documents',
  'chat',
  'resumes',
  'knowledge-bases',
  'team',
  'admin',
  'profile',
]);

function readInitialRoute(): AppRoute {
  const hash = window.location.hash.replace(/^#\/?/, '').trim() as AppRoute;
  return VALID_ROUTES.has(hash) ? hash : 'dashboard';
}

function readInitialTheme(): 'dark' | 'light' {
  try {
    const saved = localStorage.getItem('cortexai-theme');
    if (saved === 'light' || saved === 'dark') return saved;
  } catch {
    // ignore storage errors
  }
  return 'dark';
}

export default function App() {
  const [booting, setBooting] = useState(true);
  const [user, setUser] = useState<AuthUser | null>(null);
  const [workspaces, setWorkspaces] = useState<WorkspaceSummary[]>([]);
  const [activeWorkspaceId, setActiveWsId] = useState<string | null>(null);
  const [route, setRoute] = useState<AppRoute>(readInitialRoute);
  const [theme, setTheme] = useState<'dark' | 'light'>(readInitialTheme);

  const [notifications, setNotifications] = useState<NotificationItem[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Deep-link states between views
  const [previewDocTarget, setPreviewDocTarget] = useState<{ id: string; page?: number } | null>(null);
  const [chatDocScope, setChatDocScope] = useState<string[]>([]);
  const [chatKbScope, setChatKbScope] = useState<string | null>(null);

  const notify = useCallback((tone: ToastMessage['tone'], text: string) => {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setToasts((prev) => [...prev.slice(-3), { id, tone, text }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 4500);
  }, []);

  // Keep DOM dark class synced with theme state
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    try {
      localStorage.setItem('cortexai-theme', theme);
    } catch {
      // ignore
    }
  }, [theme]);

  const navigate = useCallback((nextRoute: AppRoute) => {
    setRoute(nextRoute);
    if (window.location.hash !== `#/${nextRoute}`) {
      window.location.hash = `#/${nextRoute}`;
    }
  }, []);

  useEffect(() => {
    const onHash = () => setRoute(readInitialRoute());
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const applyAuth = useCallback((auth: AuthResponse) => {
    setUser(auth.user);
    setWorkspaces(auth.workspaces);
    const savedWs = (() => {
      try {
        return localStorage.getItem('cortexai-workspace');
      } catch {
        return null;
      }
    })();
    const chosen =
      auth.workspaces.find((w) => w.id === savedWs)?.id ?? auth.workspaces[0]?.id ?? null;
    setActiveWsId(chosen);
    setActiveWorkspaceId(chosen);
  }, []);

  // Bootstrap session via rotating refresh cookie, or ?autostart=1 for instant demo entry
  useEffect(() => {
    let active = true;
    const params = new URLSearchParams(window.location.search);
    const autoStart = params.get('autostart') === '1';

    (async () => {
      const refreshed = await api.checkSession();
      if (!active) return;
      if (refreshed) {
        applyAuth(refreshed);
      } else if (autoStart) {
        try {
          const demo = await api.demoLogin();
          if (active) applyAuth(demo);
        } catch {
          // stay on AuthView
        }
      }
      if (active) setBooting(false);
    })();
    return () => {
      active = false;
    };
  }, [applyAuth]);

  const refreshNotifications = useCallback(async () => {
    if (!user || !activeWorkspaceId) return;
    try {
      const res = await api.listNotifications();
      setNotifications(res.notifications);
      setUnreadCount(res.unreadCount);
    } catch {
      // silent
    }
  }, [user, activeWorkspaceId]);

  useEffect(() => {
    refreshNotifications();
  }, [refreshNotifications, route]);

  const handleToggleTheme = () => {
    const next = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    if (user) {
      api.updateMe({ themePreference: next }).catch(() => undefined);
    }
  };

  const handleSwitchWorkspace = (wsId: string) => {
    setActiveWsId(wsId);
    setActiveWorkspaceId(wsId);
    try {
      localStorage.setItem('cortexai-workspace', wsId);
    } catch {
      // ignore
    }
    setPreviewDocTarget(null);
    setChatDocScope([]);
    setChatKbScope(null);
  };

  const handleLogout = async () => {
    await api.logout();
    setUser(null);
    setWorkspaces([]);
    setActiveWsId(null);
    setNotifications([]);
    setUnreadCount(0);
    window.location.hash = '';
  };

  const handleMarkRead = async (id: string) => {
    try {
      await api.markNotificationRead(id);
      setNotifications((prev) => prev.map((n) => (n.id === id ? { ...n, isRead: true } : n)));
      setUnreadCount((c) => Math.max(0, c - 1));
    } catch {
      // ignore
    }
  };

  const handleMarkAllRead = async () => {
    try {
      await api.markAllNotificationsRead();
      setNotifications((prev) => prev.map((n) => ({ ...n, isRead: true })));
      setUnreadCount(0);
    } catch {
      // ignore
    }
  };

  if (booting) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-cx-bg text-cx-text">
        <div className="text-center">
          <div className="mx-auto h-7 w-7 animate-spin rounded-full border-2 border-cx-border border-t-cx-primary" />
          <p className="mt-3 text-xs text-cx-muted">Loading CortexAI...</p>
        </div>
      </div>
    );
  }

  if (!user || !activeWorkspaceId) {
    return (
      <>
        <AuthView
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onAuthenticated={(auth) => {
            applyAuth(auth);
            navigate('dashboard');
          }}
        />
        <ToastStack
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const activeWorkspace =
    workspaces.find((w) => w.id === activeWorkspaceId) ?? workspaces[0];

  return (
    <>
      <AppShell
        route={route}
        onNavigate={navigate}
        user={user}
        workspaces={workspaces}
        activeWorkspace={activeWorkspace}
        onSwitchWorkspace={handleSwitchWorkspace}
        theme={theme}
        onToggleTheme={handleToggleTheme}
        notifications={notifications}
        unreadCount={unreadCount}
        onMarkNotificationRead={handleMarkRead}
        onMarkAllRead={handleMarkAllRead}
        onLogout={handleLogout}
      >
        {route === 'dashboard' && (
          <DashboardView
            workspaceId={activeWorkspace.id}
            workspaceName={activeWorkspace.name}
            onNavigate={navigate}
            onOpenDocument={(docId) => {
              setPreviewDocTarget({ id: docId, page: 1 });
              navigate('documents');
            }}
          />
        )}

        {route === 'documents' && (
          <DocumentsView
            workspaceId={activeWorkspace.id}
            initialPreviewDocId={previewDocTarget?.id ?? null}
            initialPreviewPage={previewDocTarget?.page ?? null}
            onClearPreviewTarget={() => setPreviewDocTarget(null)}
            onAskAboutDocument={(docId) => {
              setChatDocScope([docId]);
              setChatKbScope(null);
              navigate('chat');
            }}
            onNotify={notify}
          />
        )}

        {route === 'chat' && (
          <ChatView
            workspaceId={activeWorkspace.id}
            initialDocumentIds={chatDocScope}
            initialKnowledgeBaseId={chatKbScope}
            onClearChatContext={() => {
              setChatDocScope([]);
              setChatKbScope(null);
            }}
            onOpenSourcePage={(docId, page) => {
              setPreviewDocTarget({ id: docId, page });
              navigate('documents');
            }}
            onNotify={notify}
          />
        )}

        {route === 'resumes' && (
          <ResumeAnalyzerView workspaceId={activeWorkspace.id} onNotify={notify} />
        )}

        {route === 'knowledge-bases' && (
          <KnowledgeBasesView
            workspaceId={activeWorkspace.id}
            onAskKnowledgeBase={(kbId) => {
              setChatKbScope(kbId);
              setChatDocScope([]);
              navigate('chat');
            }}
            onNotify={notify}
          />
        )}

        {route === 'team' && (
          <TeamView
            activeWorkspace={activeWorkspace}
            onWorkspaceCreated={(ws) => {
              setWorkspaces((prev) => [...prev, ws]);
              handleSwitchWorkspace(ws.id);
            }}
            onNotify={notify}
          />
        )}

        {route === 'admin' && (
          <AdminView workspaceId={activeWorkspace.id} onNotify={notify} />
        )}

        {route === 'profile' && (
          <ProfileView
            user={user}
            theme={theme}
            onToggleTheme={handleToggleTheme}
            onUserUpdated={setUser}
            onAccountDeleted={() => {
              handleLogout();
              notify('info', 'Your account has been deactivated.');
            }}
            onNotify={notify}
          />
        )}
      </AppShell>

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </>
  );
}
