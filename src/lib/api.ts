import type {
  AuditLogItem,
  AuthUser,
  ChatMessage,
  ConversationSummary,
  DocumentRecord,
  ExtractedPage,
  KnowledgeBaseRecord,
  NotificationItem,
  ResumeAnalysisRecord,
  ScoringWeights,
  SystemHealthSnapshot,
  WorkspaceMember,
  WorkspaceMetrics,
  WorkspaceRole,
  WorkspaceSummary,
} from '../shared/types';

export interface AuthResponse {
  accessToken: string;
  user: AuthUser;
  workspaces: WorkspaceSummary[];
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

let inMemoryAccessToken: string | null = null;
let activeWorkspaceId: string | null = null;
let refreshInFlight: Promise<AuthResponse | null> | null = null;

export function setAccessToken(token: string | null): void {
  inMemoryAccessToken = token;
}

export function setActiveWorkspaceId(workspaceId: string | null): void {
  activeWorkspaceId = workspaceId;
}

export function getActiveWorkspaceId(): string | null {
  return activeWorkspaceId;
}

async function performRefresh(): Promise<AuthResponse | null> {
  if (!refreshInFlight) {
    refreshInFlight = fetch('/api/v1/auth/refresh', {
      method: 'POST',
      credentials: 'include',
    })
      .then(async (res) => {
        if (!res.ok) {
          inMemoryAccessToken = null;
          return null;
        }
        const data = (await res.json()) as AuthResponse;
        inMemoryAccessToken = data.accessToken;
        return data;
      })
      .catch(() => null)
      .finally(() => {
        refreshInFlight = null;
      });
  }
  return refreshInFlight;
}

async function request<T>(
  path: string,
  options: RequestInit = {},
  allowRetry = true
): Promise<T> {
  const headers = new Headers(options.headers);
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  if (activeWorkspaceId) {
    headers.set('X-Workspace-Id', activeWorkspaceId);
  }
  const isFormData = options.body instanceof FormData;
  if (!isFormData && options.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`/api/v1${path}`, {
    ...options,
    headers,
    credentials: 'include',
  });

  if (res.status === 401 && allowRetry && !path.startsWith('/auth/')) {
    const refreshed = await performRefresh();
    if (refreshed) {
      return request<T>(path, options, false);
    }
  }

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const payload = (await res.json()) as { error?: string };
      if (payload.error) message = payload.error;
    } catch {
      // keep default message
    }
    throw new ApiError(message, res.status);
  }

  return (await res.json()) as T;
}

export async function downloadAuthorizedBlob(path: string, fallbackName: string): Promise<void> {
  const headers = new Headers();
  if (inMemoryAccessToken) {
    headers.set('Authorization', `Bearer ${inMemoryAccessToken}`);
  }
  if (activeWorkspaceId) {
    headers.set('X-Workspace-Id', activeWorkspaceId);
  }
  const res = await fetch(`/api/v1${path}`, { headers, credentials: 'include' });
  if (!res.ok) {
    let msg = `Download failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data.error) msg = data.error;
    } catch {
      // ignore
    }
    throw new ApiError(msg, res.status);
  }
  const blob = await res.blob();
  const disposition = res.headers.get('Content-Disposition') || '';
  const match = disposition.match(/filename="([^"]+)"/);
  const filename = match ? match[1] : fallbackName;
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export const api = {
  // Auth
  refresh: () => performRefresh(),
  checkSession: async (): Promise<AuthResponse | null> => {
    try {
      const res = await fetch('/api/v1/auth/session', { credentials: 'include' });
      if (!res.ok) return null;
      const data = (await res.json()) as { authenticated: boolean } & Partial<AuthResponse>;
      if (!data.authenticated || !data.accessToken || !data.user || !data.workspaces) {
        return null;
      }
      inMemoryAccessToken = data.accessToken;
      return {
        accessToken: data.accessToken,
        user: data.user,
        workspaces: data.workspaces,
      };
    } catch {
      return null;
    }
  },
  demoLogin: async (): Promise<AuthResponse> => {
    const data = await request<AuthResponse>('/auth/demo', { method: 'POST' }, false);
    inMemoryAccessToken = data.accessToken;
    return data;
  },
  login: async (email: string, password: string): Promise<AuthResponse> => {
    const data = await request<AuthResponse>(
      '/auth/login',
      { method: 'POST', body: JSON.stringify({ email, password }) },
      false
    );
    inMemoryAccessToken = data.accessToken;
    return data;
  },
  register: async (fullName: string, email: string, password: string): Promise<AuthResponse> => {
    const data = await request<AuthResponse>(
      '/auth/register',
      { method: 'POST', body: JSON.stringify({ fullName, email, password }) },
      false
    );
    inMemoryAccessToken = data.accessToken;
    return data;
  },
  logout: async () => {
    try {
      await request('/auth/logout', { method: 'POST' }, false);
    } finally {
      inMemoryAccessToken = null;
      activeWorkspaceId = null;
    }
  },

  // User
  getMe: () => request<{ user: AuthUser; workspaces: WorkspaceSummary[] }>('/users/me'),
  updateMe: (body: { fullName?: string; themePreference?: 'dark' | 'light' }) =>
    request<{ user: AuthUser }>('/users/me', { method: 'PATCH', body: JSON.stringify(body) }),
  changePassword: (currentPassword: string, newPassword: string) =>
    request<{ ok: boolean }>('/users/me/password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    }),
  deleteAccount: () => request<{ ok: boolean }>('/users/me', { method: 'DELETE' }),

  // Workspaces
  listWorkspaces: () => request<{ workspaces: WorkspaceSummary[] }>('/workspaces'),
  createWorkspace: (name: string, description?: string) =>
    request<{ workspace: WorkspaceSummary }>('/workspaces', {
      method: 'POST',
      body: JSON.stringify({ name, description }),
    }),
  getWorkspaceMembers: (workspaceId: string) =>
    request<{ members: WorkspaceMember[]; auditLogs: AuditLogItem[] }>(
      `/workspaces/${workspaceId}/members`
    ),
  inviteMember: (
    workspaceId: string,
    payload: { email: string; fullName?: string; role: Exclude<WorkspaceRole, 'OWNER'> }
  ) =>
    request<{ member: WorkspaceMember }>(`/workspaces/${workspaceId}/invitations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateMemberRole: (
    workspaceId: string,
    memberId: string,
    role: Exclude<WorkspaceRole, 'OWNER'>
  ) =>
    request<{ member: WorkspaceMember }>(`/workspaces/${workspaceId}/members/${memberId}`, {
      method: 'PATCH',
      body: JSON.stringify({ role }),
    }),
  removeMember: (workspaceId: string, memberId: string) =>
    request<{ ok: boolean }>(`/workspaces/${workspaceId}/members/${memberId}`, {
      method: 'DELETE',
    }),
  getWorkspaceMetrics: (workspaceId: string) =>
    request<WorkspaceMetrics>(`/workspaces/${workspaceId}/metrics`),

  // Documents
  listDocuments: (params?: { search?: string; status?: string; type?: string }) => {
    const qs = new URLSearchParams();
    if (params?.search) qs.set('search', params.search);
    if (params?.status) qs.set('status', params.status);
    if (params?.type) qs.set('type', params.type);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ documents: DocumentRecord[]; total: number }>(`/documents${suffix}`);
  },
  uploadDocument: (file: File, title?: string) => {
    const form = new FormData();
    form.append('file', file);
    if (title?.trim()) form.append('title', title.trim());
    return request<{ document: DocumentRecord }>('/documents/upload', {
      method: 'POST',
      body: form,
    });
  },
  pasteDocument: (title: string, content: string, format: 'md' | 'txt' = 'md') =>
    request<{ document: DocumentRecord }>('/documents/paste', {
      method: 'POST',
      body: JSON.stringify({ title, content, format }),
    }),
  getDocumentContent: (id: string) =>
    request<{ document: DocumentRecord; pages: ExtractedPage[] }>(`/documents/${id}/content`),
  deleteDocument: (id: string) =>
    request<{ ok: boolean }>(`/documents/${id}`, { method: 'DELETE' }),
  downloadDocument: (id: string, filename: string) =>
    downloadAuthorizedBlob(`/documents/${id}/download`, filename),

  // Knowledge Bases
  listKnowledgeBases: () =>
    request<{ knowledgeBases: KnowledgeBaseRecord[] }>('/knowledge-bases'),
  createKnowledgeBase: (payload: {
    name: string;
    description?: string;
    isShared?: boolean;
    documentIds?: string[];
  }) =>
    request<{ knowledgeBase: KnowledgeBaseRecord }>('/knowledge-bases', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  updateKnowledgeBase: (
    id: string,
    payload: {
      name?: string;
      description?: string | null;
      isShared?: boolean;
      documentIds?: string[];
    }
  ) =>
    request<{ knowledgeBase: KnowledgeBaseRecord }>(`/knowledge-bases/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(payload),
    }),
  deleteKnowledgeBase: (id: string) =>
    request<{ ok: boolean }>(`/knowledge-bases/${id}`, { method: 'DELETE' }),

  // Chat
  listConversations: () => request<{ conversations: ConversationSummary[] }>('/chat/conversations'),
  createConversation: (payload?: {
    title?: string;
    knowledgeBaseId?: string | null;
    selectedDocumentIds?: string[];
  }) =>
    request<{ conversation: ConversationSummary }>('/chat/conversations', {
      method: 'POST',
      body: JSON.stringify(payload ?? {}),
    }),
  getMessages: (conversationId: string) =>
    request<{ conversation: ConversationSummary; messages: ChatMessage[] }>(
      `/chat/conversations/${conversationId}/messages`
    ),
  sendMessage: (
    conversationId: string,
    payload: {
      question: string;
      selectedDocumentIds?: string[];
      knowledgeBaseId?: string | null;
    }
  ) =>
    request<{
      userMessage: ChatMessage;
      assistantMessage: ChatMessage;
      retrievedCount: number;
    }>(`/chat/conversations/${conversationId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteConversation: (conversationId: string) =>
    request<{ ok: boolean }>(`/chat/conversations/${conversationId}`, { method: 'DELETE' }),

  // Resumes
  listAnalyses: () => request<{ analyses: ResumeAnalysisRecord[] }>('/resumes/analyses'),
  analyzeResume: (payload: {
    resumeDocumentId?: string | null;
    resumeText?: string;
    resumeTitle?: string;
    jobTitle: string;
    companyName?: string;
    targetRole?: string;
    experienceLevel?: string;
    jobDescription: string;
    weights?: ScoringWeights;
    enhanceWithAi?: boolean;
  }) =>
    request<{ analysis: ResumeAnalysisRecord; aiWarning?: string }>('/resumes/analyze', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  deleteAnalysis: (id: string) =>
    request<{ ok: boolean }>(`/resumes/analyses/${id}`, { method: 'DELETE' }),
  downloadResumeReport: (id: string, jobTitle: string) =>
    downloadAuthorizedBlob(
      `/resumes/analyses/${id}/report`,
      `cortexai-resume-report-${jobTitle.replace(/\s+/g, '-').toLowerCase()}.pdf`
    ),

  // Notifications
  listNotifications: () =>
    request<{ notifications: NotificationItem[]; unreadCount: number }>('/notifications'),
  markNotificationRead: (id: string) =>
    request<{ notification: NotificationItem }>(`/notifications/${id}/read`, { method: 'PATCH' }),
  markAllNotificationsRead: () =>
    request<{ ok: boolean }>('/notifications/read-all', { method: 'POST' }),

  // Admin
  getAdminAnalytics: () =>
    request<{
      health: SystemHealthSnapshot;
      storageBytes: number;
      auditLogs: AuditLogItem[];
    }>('/admin/analytics'),
  getReady: () => request<SystemHealthSnapshot>('/ready'),
};
