import 'dotenv/config';
import bcrypt from 'bcryptjs';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import helmet from 'helmet';
import multer from 'multer';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { chunkPages, rankChunks } from './src/shared/ragEngine';
import { analyzeResumeDeterministic } from './src/shared/resumeScorer';
import type {
  DocumentChunkRecord,
  MessageCitation,
  ResumeAnalysisRecord,
  WorkspaceRole,
} from './src/shared/types';
import {
  CHAT_MODEL,
  EMBEDDING_MODEL,
  generateGroundedRagAnswer,
  generateResumeAiGuidance,
  generateTextEmbeddings,
  isGeminiConfigured,
} from './src/server/gemini';
import { detectAndValidateFileType, parseDocumentBuffer } from './src/server/parser';
import { buildResumeReportPdf } from './src/server/pdfReport';
import {
  DEMO_USER_EMAIL,
  DEMO_USER_PASSWORD,
  UPLOADS_DIR,
  generateOpaqueToken,
  hashToken,
  slugifyWorkspace,
  store,
  type StoredDocument,
  type StoredUser,
} from './src/server/store';

const PORT = Number(process.env.PORT || 3000);
const MAX_UPLOAD_MB = Number(process.env.MAX_UPLOAD_SIZE_MB || 25);
const MAX_UPLOAD_BYTES = Math.max(1, MAX_UPLOAD_MB) * 1024 * 1024;
const SESSION_SECRET =
  process.env.SESSION_SECRET && process.env.SESSION_SECRET.length >= 16
    ? process.env.SESSION_SECRET
    : randomBytes(32).toString('hex');
const REFRESH_COOKIE_NAME = 'cortexai_rt';
const ACCESS_TOKEN_TTL_SECONDS = 60 * 60; // 1 hour
const REFRESH_TOKEN_TTL_MS = 14 * 24 * 60 * 60 * 1000; // 14 days
const BOOT_TIME = Date.now();

interface AccessTokenPayload {
  sub: string;
  email: string;
  role: 'USER' | 'SUPER_ADMIN';
  iat: number;
  exp: number;
}

interface AuthedRequest extends Request {
  authUser?: StoredUser;
  workspaceId?: string;
  workspaceRole?: WorkspaceRole;
}

function base64UrlEncode(input: string | Buffer): string {
  return Buffer.from(input).toString('base64url');
}

function signAccessToken(user: StoredUser): string {
  const now = Math.floor(Date.now() / 1000);
  const header = base64UrlEncode(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
  const payload = base64UrlEncode(
    JSON.stringify({
      sub: user.id,
      email: user.email,
      role: user.platformRole,
      iat: now,
      exp: now + ACCESS_TOKEN_TTL_SECONDS,
    } satisfies AccessTokenPayload)
  );
  const signature = createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  return `${header}.${payload}.${signature}`;
}

function verifyAccessToken(token: string): AccessTokenPayload | null {
  const parts = token.split('.');
  if (parts.length !== 3) return null;
  const [header, payload, signature] = parts;
  const expected = createHmac('sha256', SESSION_SECRET)
    .update(`${header}.${payload}`)
    .digest('base64url');
  const sigBuf = Buffer.from(signature);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) {
    return null;
  }
  try {
    const parsed = JSON.parse(Buffer.from(payload, 'base64url').toString('utf-8')) as AccessTokenPayload;
    if (!parsed.sub || !parsed.exp || parsed.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.headers['x-forwarded-proto'];
  if (typeof forwardedProto === 'string') {
    return forwardedProto.split(',')[0].trim() === 'https';
  }
  return req.secure;
}

function setRefreshCookie(req: Request, res: Response, rawToken: string): void {
  const isHttps = isHttpsRequest(req);
  res.cookie(REFRESH_COOKIE_NAME, rawToken, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/api/v1/auth',
    maxAge: REFRESH_TOKEN_TTL_MS,
  });
}

function clearRefreshCookie(req: Request, res: Response): void {
  const isHttps = isHttpsRequest(req);
  res.clearCookie(REFRESH_COOKIE_NAME, {
    httpOnly: true,
    secure: isHttps,
    sameSite: isHttps ? 'none' : 'lax',
    path: '/api/v1/auth',
  });
}

function issueSession(req: Request, res: Response, user: StoredUser, familyId?: string): string {
  const rawRefresh = generateOpaqueToken(36);
  const sessionFamily = familyId ?? randomUUID();
  store.db.sessions.push({
    id: randomUUID(),
    userId: user.id,
    refreshTokenHash: hashToken(rawRefresh),
    familyId: sessionFamily,
    expiresAt: new Date(Date.now() + REFRESH_TOKEN_TTL_MS).toISOString(),
    revokedAt: null,
    createdAt: new Date().toISOString(),
  });
  // Keep sessions bounded
  if (store.db.sessions.length > 500) {
    store.db.sessions = store.db.sessions.slice(-500);
  }
  setRefreshCookie(req, res, rawRefresh);
  store.save();
  return signAccessToken(user);
}

// Simple fixed-window in-memory rate limiter for auth endpoints
const rateBuckets = new Map<string, { count: number; resetAt: number }>();
function authRateLimit(maxPerWindow = 40, windowMs = 60_000) {
  return (req: Request, res: Response, next: NextFunction) => {
    const key = `${req.ip || 'local'}:${req.path}`;
    const now = Date.now();
    const bucket = rateBuckets.get(key);
    if (!bucket || now > bucket.resetAt) {
      rateBuckets.set(key, { count: 1, resetAt: now + windowMs });
      return next();
    }
    bucket.count += 1;
    if (bucket.count > maxPerWindow) {
      return res.status(429).json({
        error: 'Too many requests. Please wait a moment and try again.',
      });
    }
    return next();
  };
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Authentication required.' });
  }
  const token = authHeader.slice('Bearer '.length).trim();
  const payload = verifyAccessToken(token);
  if (!payload) {
    return res.status(401).json({ error: 'Access token expired or invalid.' });
  }
  const user = store.db.users.find((u) => u.id === payload.sub && !u.deletedAt);
  if (!user) {
    return res.status(401).json({ error: 'User account not found.' });
  }
  req.authUser = user;
  return next();
}

function resolveWorkspaceMembership(
  req: AuthedRequest,
  res: Response,
  allowedRoles?: WorkspaceRole[],
  explicitWorkspaceId?: string
): boolean {
  const user = req.authUser;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.' });
    return false;
  }

  const headerWs = typeof req.headers['x-workspace-id'] === 'string'
    ? req.headers['x-workspace-id'].trim()
    : '';
  let workspaceId = explicitWorkspaceId || headerWs;

  if (!workspaceId) {
    const first = store.getUserWorkspaces(user.id)[0];
    if (!first) {
      res.status(403).json({ error: 'No active workspace found for this account.' });
      return false;
    }
    workspaceId = first.id;
  }

  const ws = store.db.workspaces.find((w) => w.id === workspaceId && !w.deletedAt);
  if (!ws) {
    res.status(404).json({ error: 'Workspace not found.' });
    return false;
  }

  const membership = store.db.workspaceMembers.find(
    (m) => m.workspaceId === workspaceId && m.userId === user.id && m.status === 'ACTIVE'
  );
  if (!membership) {
    res.status(403).json({ error: 'You do not have access to this workspace.' });
    return false;
  }

  if (allowedRoles && !allowedRoles.includes(membership.role)) {
    res.status(403).json({ error: 'Insufficient workspace permissions for this action.' });
    return false;
  }

  req.workspaceId = workspaceId;
  req.workspaceRole = membership.role;
  return true;
}

function requireWorkspaceMember(...allowedRoles: WorkspaceRole[]) {
  return (req: AuthedRequest, res: Response, next: NextFunction) => {
    const ok = resolveWorkspaceMembership(
      req,
      res,
      allowedRoles.length > 0 ? allowedRoles : undefined
    );
    if (!ok) return;
    return next();
  };
}

function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 120) || 'document';
}

function isInsideUploadsDir(targetPath: string): boolean {
  const resolved = path.resolve(targetPath);
  return resolved.startsWith(path.resolve(UPLOADS_DIR) + path.sep);
}

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
});

const registerSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(8).max(128),
  fullName: z.string().min(2).max(120),
});

const loginSchema = z.object({
  email: z.string().email().max(180),
  password: z.string().min(1).max(128),
});

const updateProfileSchema = z.object({
  fullName: z.string().min(2).max(120).optional(),
  themePreference: z.enum(['dark', 'light']).optional(),
});

const changePasswordSchema = z.object({
  currentPassword: z.string().min(1).max(128),
  newPassword: z.string().min(8).max(128),
});

const createWorkspaceSchema = z.object({
  name: z.string().min(2).max(100),
  description: z.string().max(300).optional(),
});

const inviteMemberSchema = z.object({
  email: z.string().email().max(180),
  fullName: z.string().min(2).max(120).optional(),
  role: z.enum(['ADMIN', 'MEMBER', 'VIEWER']),
});

const updateMemberRoleSchema = z.object({
  role: z.enum(['ADMIN', 'MEMBER', 'VIEWER']),
});

const pasteDocumentSchema = z.object({
  title: z.string().min(2).max(160),
  content: z.string().min(10).max(500_000),
  format: z.enum(['md', 'txt']).default('md'),
});

const createKbSchema = z.object({
  name: z.string().min(2).max(120),
  description: z.string().max(360).optional(),
  isShared: z.boolean().default(true),
  documentIds: z.array(z.string()).default([]),
});

const updateKbSchema = z.object({
  name: z.string().min(2).max(120).optional(),
  description: z.string().max(360).nullable().optional(),
  isShared: z.boolean().optional(),
  documentIds: z.array(z.string()).optional(),
});

const createConversationSchema = z.object({
  title: z.string().min(1).max(160).optional(),
  knowledgeBaseId: z.string().nullable().optional(),
  selectedDocumentIds: z.array(z.string()).default([]),
});

const sendMessageSchema = z.object({
  question: z.string().min(2).max(2000),
  selectedDocumentIds: z.array(z.string()).optional(),
  knowledgeBaseId: z.string().nullable().optional(),
});

const weightsSchema = z.object({
  technicalSkills: z.number().min(0).max(1),
  experience: z.number().min(0).max(1),
  projectRelevance: z.number().min(0).max(1),
  education: z.number().min(0).max(1),
  resumeQuality: z.number().min(0).max(1),
});

const resumeAnalyzeSchema = z.object({
  resumeDocumentId: z.string().nullable().optional(),
  resumeText: z.string().max(150_000).optional(),
  resumeTitle: z.string().max(160).optional(),
  jobTitle: z.string().min(2).max(140),
  companyName: z.string().max(140).optional(),
  targetRole: z.string().max(140).optional(),
  experienceLevel: z.string().max(60).optional(),
  jobDescription: z.string().min(20).max(50_000),
  weights: weightsSchema.optional(),
  enhanceWithAi: z.boolean().default(false),
});

async function ingestParsedDocument(params: {
  workspaceId: string;
  user: StoredUser;
  buffer: Buffer;
  originalFileName: string;
  customTitle?: string;
  saveRawBinary: boolean;
}): Promise<StoredDocument> {
  const { workspaceId, user, buffer, originalFileName, customTitle, saveRawBinary } = params;
  const { documentType, mimeType, extension } = detectAndValidateFileType(buffer, originalFileName);
  const parsed = await parseDocumentBuffer(buffer, documentType, mimeType);

  const docId = randomUUID();
  const storageKey = saveRawBinary ? `${docId}.${extension}` : null;
  if (storageKey) {
    const dest = path.join(UPLOADS_DIR, storageKey);
    if (!isInsideUploadsDir(dest)) {
      throw new Error('Invalid storage path.');
    }
    fs.writeFileSync(dest, buffer);
  }

  const chunkPayloads = chunkPages(parsed.pages, 800, 120);
  const embeddings = await generateTextEmbeddings(chunkPayloads.map((c) => c.content));
  const embeddingStatus = embeddings ? 'INDEXED' : 'LEXICAL_FALLBACK';

  const now = new Date().toISOString();
  const title =
    customTitle?.trim() ||
    parsed.title?.trim() ||
    path.basename(originalFileName, path.extname(originalFileName)).replace(/[-_]+/g, ' ').trim() ||
    'Untitled Document';

  const chunkRecords: DocumentChunkRecord[] = chunkPayloads.map((c, idx) => ({
    id: randomUUID(),
    workspaceId,
    documentId: docId,
    chunkIndex: c.chunkIndex,
    content: c.content,
    tokenCount: c.tokenCount,
    pageNumber: c.pageNumber,
    pageEnd: c.pageEnd,
    sectionHeading: c.sectionHeading,
    embedding: embeddings ? embeddings[idx] : undefined,
    embeddingModel: embeddings ? EMBEDDING_MODEL : undefined,
  }));

  const storedDoc: StoredDocument = {
    id: docId,
    workspaceId,
    uploadedById: user.id,
    uploadedByName: user.fullName,
    title,
    originalFileName: safeFileName(originalFileName),
    mimeType,
    documentType,
    fileSizeBytes: buffer.byteLength,
    sha256Checksum: hashToken(buffer.toString('base64')),
    status: 'COMPLETED',
    processingProgress: 100,
    processingError: null,
    pageCount: parsed.pageCount,
    wordCount: parsed.wordCount,
    chunkCount: chunkRecords.length,
    ocrApplied: false,
    metadata: {
      pdfTitle: parsed.title,
      author: parsed.author,
      paginationSource: parsed.paginationSource,
      needsOcr: parsed.needsOcr,
      warnings: parsed.warnings,
      headings: parsed.pages.flatMap((p) => p.headings).slice(0, 32),
      embeddingStatus,
      embeddingModel: embeddings ? EMBEDDING_MODEL : undefined,
      embeddingDimensions: embeddings && embeddings[0] ? embeddings[0].length : undefined,
    },
    processedAt: now,
    createdAt: now,
    updatedAt: now,
    storageKey,
    deletedAt: null,
    pages: parsed.pages,
  };

  store.db.documents.unshift(storedDoc);
  store.db.documentChunks.push(...chunkRecords);
  store.db.notifications.unshift({
    id: randomUUID(),
    workspaceId,
    type: 'DOCUMENT_COMPLETED',
    title: 'Document indexed',
    message: `"${title}" (${parsed.pageCount} ${parsed.pageCount === 1 ? 'page' : 'pages'}, ${chunkRecords.length} chunks) is ready for Q&A.`,
    resourceUrl: `/documents/${docId}`,
    isRead: false,
    createdAt: now,
  });
  store.addAuditLog({
    workspaceId,
    actorName: user.fullName,
    action: 'DOCUMENT_UPLOADED',
    resourceType: 'document',
    resourceId: docId,
  });
  store.save();
  return storedDoc;
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginEmbedderPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
    })
  );
  app.use(cookieParser());
  app.use(express.json({ limit: '2mb' }));

  const api = express.Router();

  // ---- Health & Readiness ----
  api.get('/health', (_req, res) => {
    res.json({
      status: 'healthy',
      uptimeSeconds: Math.floor((Date.now() - BOOT_TIME) / 1000),
      timestamp: new Date().toISOString(),
    });
  });

  api.get('/ready', (_req, res) => {
    const geminiConfigured = isGeminiConfigured();
    res.json({
      status: 'healthy',
      uptimeSeconds: Math.floor((Date.now() - BOOT_TIME) / 1000),
      timestamp: new Date().toISOString(),
      geminiConfigured,
      chatModel: CHAT_MODEL,
      embeddingModel: EMBEDDING_MODEL,
      storageMode: 'Persistent local JSON store',
      totals: {
        users: store.db.users.filter((u) => !u.deletedAt).length,
        workspaces: store.db.workspaces.filter((w) => !w.deletedAt).length,
        documents: store.db.documents.filter((d) => !d.deletedAt).length,
        chunks: store.db.documentChunks.length,
        analyses: store.db.resumeAnalyses.length,
        conversations: store.db.conversations.filter((c) => !c.deletedAt).length,
      },
    });
  });

  // ---- Authentication ----
  api.post('/auth/register', authRateLimit(25), (req, res) => {
    const parsed = registerSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid registration data.' });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const existing = store.db.users.find((u) => u.email === email && !u.deletedAt);
    if (existing) {
      return res.status(409).json({ error: 'An account with this email already exists.' });
    }

    const now = new Date().toISOString();
    const user: StoredUser = {
      id: randomUUID(),
      email,
      passwordHash: bcrypt.hashSync(parsed.data.password, 12),
      fullName: parsed.data.fullName.trim(),
      platformRole: 'USER',
      isEmailVerified: true,
      themePreference: 'dark',
      createdAt: now,
      lastLoginAt: now,
      deletedAt: null,
    };
    const wsId = randomUUID();
    const wsName = `${user.fullName.split(' ')[0]}'s Workspace`;
    store.db.users.push(user);
    store.db.workspaces.push({
      id: wsId,
      name: wsName,
      slug: slugifyWorkspace(wsName),
      description: 'Personal document intelligence and resume analysis workspace.',
      plan: 'FREE',
      storageLimitBytes: 512 * 1024 * 1024,
      createdAt: now,
      deletedAt: null,
    });
    store.db.workspaceMembers.push({
      id: randomUUID(),
      workspaceId: wsId,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role: 'OWNER',
      status: 'ACTIVE',
      joinedAt: now,
    });
    store.addAuditLog({
      workspaceId: wsId,
      actorName: user.fullName,
      action: 'USER_REGISTERED',
      resourceType: 'user',
      resourceId: user.id,
    });

    const accessToken = issueSession(req, res, user);
    return res.status(201).json({
      accessToken,
      user: store.sanitizeUser(user),
      workspaces: store.getUserWorkspaces(user.id),
    });
  });

  api.post('/auth/login', authRateLimit(30), (req, res) => {
    const parsed = loginSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Enter a valid email address and password.' });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const user = store.db.users.find((u) => u.email === email && !u.deletedAt);
    if (!user || !bcrypt.compareSync(parsed.data.password, user.passwordHash)) {
      return res.status(401).json({ error: 'Invalid email or password.' });
    }
    user.lastLoginAt = new Date().toISOString();
    const accessToken = issueSession(req, res, user);
    return res.json({
      accessToken,
      user: store.sanitizeUser(user),
      workspaces: store.getUserWorkspaces(user.id),
    });
  });

  api.post('/auth/demo', authRateLimit(60), (req, res) => {
    let demoUser = store.db.users.find((u) => u.email === DEMO_USER_EMAIL && !u.deletedAt);
    if (!demoUser) {
      demoUser = store.db.users.find((u) => !u.deletedAt);
    }
    if (!demoUser) {
      return res.status(404).json({ error: 'Demo workspace user is unavailable.' });
    }
    demoUser.lastLoginAt = new Date().toISOString();
    const accessToken = issueSession(req, res, demoUser);
    return res.json({
      accessToken,
      user: store.sanitizeUser(demoUser),
      workspaces: store.getUserWorkspaces(demoUser.id),
      demoCredentialsHint: { email: DEMO_USER_EMAIL, password: DEMO_USER_PASSWORD },
    });
  });

  api.get('/auth/session', (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawCookie || typeof rawCookie !== 'string') {
      return res.json({ authenticated: false });
    }
    const tokenHash = hashToken(rawCookie);
    const session = store.db.sessions.find((s) => s.refreshTokenHash === tokenHash);
    if (!session || session.revokedAt || new Date(session.expiresAt).getTime() < Date.now()) {
      return res.json({ authenticated: false });
    }
    const user = store.db.users.find((u) => u.id === session.userId && !u.deletedAt);
    if (!user) {
      return res.json({ authenticated: false });
    }
    session.revokedAt = new Date().toISOString();
    const accessToken = issueSession(req, res, user, session.familyId);
    return res.json({
      authenticated: true,
      accessToken,
      user: store.sanitizeUser(user),
      workspaces: store.getUserWorkspaces(user.id),
    });
  });

  api.post('/auth/refresh', (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (!rawCookie || typeof rawCookie !== 'string') {
      return res.status(401).json({ error: 'No active session.' });
    }
    const tokenHash = hashToken(rawCookie);
    const session = store.db.sessions.find((s) => s.refreshTokenHash === tokenHash);
    if (!session) {
      clearRefreshCookie(req, res);
      return res.status(401).json({ error: 'Session not recognized.' });
    }
    if (session.revokedAt) {
      // Reuse detected: revoke entire session family.
      const now = new Date().toISOString();
      for (const s of store.db.sessions) {
        if (s.familyId === session.familyId && !s.revokedAt) {
          s.revokedAt = now;
        }
      }
      store.save();
      clearRefreshCookie(req, res);
      return res.status(401).json({ error: 'Session revoked due to token reuse.' });
    }
    if (new Date(session.expiresAt).getTime() < Date.now()) {
      clearRefreshCookie(req, res);
      return res.status(401).json({ error: 'Session expired.' });
    }
    const user = store.db.users.find((u) => u.id === session.userId && !u.deletedAt);
    if (!user) {
      clearRefreshCookie(req, res);
      return res.status(401).json({ error: 'Account no longer active.' });
    }
    session.revokedAt = new Date().toISOString();
    const accessToken = issueSession(req, res, user, session.familyId);
    return res.json({
      accessToken,
      user: store.sanitizeUser(user),
      workspaces: store.getUserWorkspaces(user.id),
    });
  });

  api.post('/auth/logout', (req, res) => {
    const rawCookie = req.cookies?.[REFRESH_COOKIE_NAME];
    if (rawCookie && typeof rawCookie === 'string') {
      const tokenHash = hashToken(rawCookie);
      const session = store.db.sessions.find((s) => s.refreshTokenHash === tokenHash);
      if (session) {
        const now = new Date().toISOString();
        for (const s of store.db.sessions) {
          if (s.familyId === session.familyId && !s.revokedAt) {
            s.revokedAt = now;
          }
        }
        store.save();
      }
    }
    clearRefreshCookie(req, res);
    res.json({ ok: true });
  });

  // ---- Current User ----
  api.get('/users/me', requireAuth, (req: AuthedRequest, res) => {
    return res.json({
      user: store.sanitizeUser(req.authUser!),
      workspaces: store.getUserWorkspaces(req.authUser!.id),
    });
  });

  api.patch('/users/me', requireAuth, (req: AuthedRequest, res) => {
    const parsed = updateProfileSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid profile update.' });
    }
    const user = req.authUser!;
    if (parsed.data.fullName) {
      user.fullName = parsed.data.fullName.trim();
      for (const m of store.db.workspaceMembers) {
        if (m.userId === user.id) {
          m.fullName = user.fullName;
        }
      }
    }
    if (parsed.data.themePreference) {
      user.themePreference = parsed.data.themePreference;
    }
    store.save();
    return res.json({ user: store.sanitizeUser(user) });
  });

  api.post('/users/me/password', requireAuth, (req: AuthedRequest, res) => {
    const parsed = changePasswordSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid password input.' });
    }
    const user = req.authUser!;
    if (!bcrypt.compareSync(parsed.data.currentPassword, user.passwordHash)) {
      return res.status(400).json({ error: 'Current password is incorrect.' });
    }
    user.passwordHash = bcrypt.hashSync(parsed.data.newPassword, 12);
    store.addAuditLog({
      actorName: user.fullName,
      action: 'PASSWORD_CHANGED',
      resourceType: 'user',
      resourceId: user.id,
    });
    store.save();
    return res.json({ ok: true });
  });

  api.delete('/users/me', requireAuth, (req: AuthedRequest, res) => {
    const user = req.authUser!;
    if (user.email === DEMO_USER_EMAIL) {
      return res.status(400).json({ error: 'The built-in demo account cannot be deleted.' });
    }
    user.deletedAt = new Date().toISOString();
    store.save();
    clearRefreshCookie(req, res);
    return res.json({ ok: true });
  });

  // ---- Workspaces ----
  api.get('/workspaces', requireAuth, (req: AuthedRequest, res) => {
    return res.json({ workspaces: store.getUserWorkspaces(req.authUser!.id) });
  });

  api.post('/workspaces', requireAuth, (req: AuthedRequest, res) => {
    const parsed = createWorkspaceSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid workspace details.' });
    }
    const user = req.authUser!;
    const now = new Date().toISOString();
    const id = randomUUID();
    store.db.workspaces.push({
      id,
      name: parsed.data.name.trim(),
      slug: slugifyWorkspace(parsed.data.name),
      description: parsed.data.description?.trim() || null,
      plan: 'TEAM',
      storageLimitBytes: 1024 * 1024 * 1024,
      createdAt: now,
      deletedAt: null,
    });
    store.db.workspaceMembers.push({
      id: randomUUID(),
      workspaceId: id,
      userId: user.id,
      email: user.email,
      fullName: user.fullName,
      role: 'OWNER',
      status: 'ACTIVE',
      joinedAt: now,
    });
    store.addAuditLog({
      workspaceId: id,
      actorName: user.fullName,
      action: 'WORKSPACE_CREATED',
      resourceType: 'workspace',
      resourceId: id,
    });
    store.save();
    const created = store.getUserWorkspaces(user.id).find((w) => w.id === id);
    return res.status(201).json({ workspace: created });
  });

  api.get('/workspaces/:id/members', requireAuth, (req: AuthedRequest, res) => {
    if (!resolveWorkspaceMembership(req, res, undefined, String(req.params.id))) return;
    const members = store.db.workspaceMembers.filter((m) => m.workspaceId === req.workspaceId);
    const auditLogs = store.db.auditLogs
      .filter((a) => a.workspaceId === req.workspaceId)
      .slice(0, 20);
    return res.json({ members, auditLogs });
  });

  api.post('/workspaces/:id/invitations', requireAuth, (req: AuthedRequest, res) => {
    if (!resolveWorkspaceMembership(req, res, ['OWNER', 'ADMIN'], String(req.params.id))) return;
    const parsed = inviteMemberSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid invitation.' });
    }
    const email = parsed.data.email.trim().toLowerCase();
    const exists = store.db.workspaceMembers.find(
      (m) => m.workspaceId === req.workspaceId && m.email === email
    );
    if (exists) {
      return res.status(409).json({ error: 'This email is already a member or invited.' });
    }
    const now = new Date().toISOString();
    const member = {
      id: randomUUID(),
      workspaceId: req.workspaceId!,
      userId: randomUUID(),
      email,
      fullName: parsed.data.fullName?.trim() || email.split('@')[0],
      role: parsed.data.role,
      status: 'INVITED' as const,
      joinedAt: now,
    };
    store.db.workspaceMembers.push(member);
    store.db.notifications.unshift({
      id: randomUUID(),
      workspaceId: req.workspaceId!,
      type: 'WORKSPACE_INVITATION',
      title: 'Member invited',
      message: `Invitation sent to ${email} as ${parsed.data.role}.`,
      resourceUrl: '/team',
      isRead: false,
      createdAt: now,
    });
    store.addAuditLog({
      workspaceId: req.workspaceId!,
      actorName: req.authUser!.fullName,
      action: 'MEMBER_INVITED',
      resourceType: 'workspace_member',
      resourceId: member.id,
    });
    store.save();
    return res.status(201).json({ member });
  });

  api.patch('/workspaces/:id/members/:memberId', requireAuth, (req: AuthedRequest, res) => {
    if (!resolveWorkspaceMembership(req, res, ['OWNER', 'ADMIN'], String(req.params.id))) return;
    const parsed = updateMemberRoleSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid role selection.' });
    }
    const member = store.db.workspaceMembers.find(
      (m) => m.id === String(req.params.memberId) && m.workspaceId === req.workspaceId
    );
    if (!member) return res.status(404).json({ error: 'Member not found.' });
    if (member.role === 'OWNER') {
      return res.status(400).json({ error: 'Cannot change the workspace owner role.' });
    }
    member.role = parsed.data.role;
    store.addAuditLog({
      workspaceId: req.workspaceId!,
      actorName: req.authUser!.fullName,
      action: 'MEMBER_ROLE_UPDATED',
      resourceType: 'workspace_member',
      resourceId: member.id,
    });
    store.save();
    return res.json({ member });
  });

  api.delete('/workspaces/:id/members/:memberId', requireAuth, (req: AuthedRequest, res) => {
    if (!resolveWorkspaceMembership(req, res, ['OWNER', 'ADMIN'], String(req.params.id))) return;
    const idx = store.db.workspaceMembers.findIndex(
      (m) => m.id === String(req.params.memberId) && m.workspaceId === req.workspaceId
    );
    if (idx === -1) return res.status(404).json({ error: 'Member not found.' });
    const member = store.db.workspaceMembers[idx];
    if (member.role === 'OWNER') {
      return res.status(400).json({ error: 'Cannot remove the workspace owner.' });
    }
    store.db.workspaceMembers.splice(idx, 1);
    store.addAuditLog({
      workspaceId: req.workspaceId!,
      actorName: req.authUser!.fullName,
      action: 'MEMBER_REMOVED',
      resourceType: 'workspace_member',
      resourceId: member.id,
    });
    store.save();
    return res.json({ ok: true });
  });

  api.get('/workspaces/:id/metrics', requireAuth, (req: AuthedRequest, res) => {
    if (!resolveWorkspaceMembership(req, res, undefined, String(req.params.id))) return;
    const wsId = req.workspaceId!;
    const ws = store.db.workspaces.find((w) => w.id === wsId)!;
    const docs = store.db.documents.filter((d) => d.workspaceId === wsId && !d.deletedAt);
    const chunks = store.db.documentChunks.filter((c) => c.workspaceId === wsId);
    const analyses = store.db.resumeAnalyses.filter((a) => a.workspaceId === wsId);
    const convs = store.db.conversations.filter((c) => c.workspaceId === wsId && !c.deletedAt);
    const convIds = new Set(convs.map((c) => c.id));
    const messages = store.db.messages.filter((m) => convIds.has(m.conversationId));
    const unread = store.db.notifications.filter((n) => n.workspaceId === wsId && !n.isRead).length;

    // Build honest 7-day activity series from real record timestamps
    const activitySeries: Array<{ label: string; documents: number; queries: number; analyses: number }> = [];
    const now = new Date();
    for (let i = 6; i >= 0; i -= 1) {
      const day = new Date(now.getTime() - i * 86400 * 1000);
      const dayKey = day.toISOString().slice(0, 10);
      const label = day.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
      activitySeries.push({
        label,
        documents: docs.filter((d) => d.createdAt.slice(0, 10) === dayKey).length,
        queries: messages.filter((m) => m.role === 'USER' && m.createdAt.slice(0, 10) === dayKey).length,
        analyses: analyses.filter((a) => a.createdAt.slice(0, 10) === dayKey).length,
      });
    }

    return res.json({
      totalDocuments: docs.length,
      processedDocuments: docs.filter((d) => d.status === 'COMPLETED').length,
      totalChunks: chunks.length,
      totalAnalyses: analyses.length,
      totalConversations: convs.length,
      totalMessages: messages.length,
      storageUsedBytes: docs.reduce((sum, d) => sum + d.fileSizeBytes, 0),
      storageLimitBytes: ws.storageLimitBytes,
      unreadNotifications: unread,
      activitySeries,
    });
  });

  // ---- Documents ----
  api.post(
    '/documents/upload',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res: Response, next: NextFunction) => {
      upload.single('file')(req, res, (err: unknown) => {
        if (err) {
          const message =
            err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE'
              ? `File exceeds the ${MAX_UPLOAD_MB} MB upload limit.`
              : 'File upload failed.';
          return res.status(400).json({ error: message });
        }
        return next();
      });
    },
    async (req: AuthedRequest, res: Response) => {
      const file = req.file;
      if (!file) {
        return res.status(400).json({ error: 'Attach a PDF, DOCX, TXT, or MD file.' });
      }
      try {
        const customTitle = typeof req.body?.title === 'string' ? req.body.title : undefined;
        const storedDoc = await ingestParsedDocument({
          workspaceId: req.workspaceId!,
          user: req.authUser!,
          buffer: file.buffer,
          originalFileName: file.originalname,
          customTitle,
          saveRawBinary: true,
        });
        return res.status(201).json({ document: store.serializeDocument(storedDoc) });
      } catch (err) {
        return res.status(400).json({
          error: (err as Error).message || 'Could not process document.',
        });
      }
    }
  );

  api.post(
    '/documents/paste',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    async (req: AuthedRequest, res: Response) => {
      const parsed = pasteDocumentSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid document input.' });
      }
      try {
        const ext = parsed.data.format === 'md' ? 'md' : 'txt';
        const fileName = `${safeFileName(parsed.data.title)}.${ext}`;
        const buffer = Buffer.from(parsed.data.content, 'utf-8');
        const storedDoc = await ingestParsedDocument({
          workspaceId: req.workspaceId!,
          user: req.authUser!,
          buffer,
          originalFileName: fileName,
          customTitle: parsed.data.title,
          saveRawBinary: true,
        });
        return res.status(201).json({ document: store.serializeDocument(storedDoc) });
      } catch (err) {
        return res.status(400).json({ error: (err as Error).message || 'Could not save document.' });
      }
    }
  );

  api.get('/documents', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const search = typeof req.query.search === 'string' ? req.query.search.trim().toLowerCase() : '';
    const status = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
    const type = typeof req.query.type === 'string' ? req.query.type.trim().toUpperCase() : '';

    let docs = store.db.documents.filter((d) => d.workspaceId === req.workspaceId && !d.deletedAt);
    if (search) {
      docs = docs.filter(
        (d) =>
          d.title.toLowerCase().includes(search) ||
          d.originalFileName.toLowerCase().includes(search) ||
          d.uploadedByName.toLowerCase().includes(search)
      );
    }
    if (status && status !== 'ALL') {
      docs = docs.filter((d) => d.status === status);
    }
    if (type && type !== 'ALL') {
      docs = docs.filter((d) => d.documentType === type);
    }

    return res.json({
      documents: docs.map((d) => store.serializeDocument(d)),
      total: docs.length,
    });
  });

  api.get('/documents/:id', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const doc = store.db.documents.find(
      (d) => d.id === String(req.params.id) && d.workspaceId === req.workspaceId && !d.deletedAt
    );
    if (!doc) return res.status(404).json({ error: 'Document not found.' });
    return res.json({ document: store.serializeDocument(doc) });
  });

  api.get('/documents/:id/content', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const doc = store.db.documents.find(
      (d) => d.id === String(req.params.id) && d.workspaceId === req.workspaceId && !d.deletedAt
    );
    if (!doc) return res.status(404).json({ error: 'Document not found.' });
    return res.json({
      document: store.serializeDocument(doc),
      pages: doc.pages,
    });
  });

  api.get('/documents/:id/download', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const doc = store.db.documents.find(
      (d) => d.id === String(req.params.id) && d.workspaceId === req.workspaceId && !d.deletedAt
    );
    if (!doc) return res.status(404).json({ error: 'Document not found.' });
    if (doc.storageKey) {
      const filePath = path.join(UPLOADS_DIR, doc.storageKey);
      if (isInsideUploadsDir(filePath) && fs.existsSync(filePath)) {
        res.setHeader('Content-Type', doc.mimeType);
        res.setHeader('Content-Disposition', `attachment; filename="${safeFileName(doc.originalFileName)}"`);
        return res.sendFile(filePath);
      }
    }
    // Fallback for seeded text docs stored inline
    const text = doc.pages.map((p) => p.text).join('\n\n---\n\n');
    res.setHeader('Content-Type', doc.mimeType || 'text/plain; charset=utf-8');
    res.setHeader('Content-Disposition', `attachment; filename="${safeFileName(doc.originalFileName)}"`);
    return res.send(text);
  });

  api.delete(
    '/documents/:id',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res) => {
      const doc = store.db.documents.find(
        (d) => d.id === String(req.params.id) && d.workspaceId === req.workspaceId && !d.deletedAt
      );
      if (!doc) return res.status(404).json({ error: 'Document not found.' });
      doc.deletedAt = new Date().toISOString();
      store.db.documentChunks = store.db.documentChunks.filter((c) => c.documentId !== doc.id);
      for (const kb of store.db.knowledgeBases) {
        if (kb.workspaceId === req.workspaceId && kb.documentIds.includes(doc.id)) {
          kb.documentIds = kb.documentIds.filter((id) => id !== doc.id);
          kb.documentCount = kb.documentIds.length;
        }
      }
      if (doc.storageKey) {
        const filePath = path.join(UPLOADS_DIR, doc.storageKey);
        if (isInsideUploadsDir(filePath) && fs.existsSync(filePath)) {
          try {
            fs.unlinkSync(filePath);
          } catch {
            // ignore unlink errors
          }
        }
      }
      store.addAuditLog({
        workspaceId: req.workspaceId!,
        actorName: req.authUser!.fullName,
        action: 'DOCUMENT_DELETED',
        resourceType: 'document',
        resourceId: doc.id,
      });
      store.save();
      return res.json({ ok: true });
    }
  );

  // ---- Knowledge Bases ----
  api.get('/knowledge-bases', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const kbs = store.db.knowledgeBases.filter((kb) => kb.workspaceId === req.workspaceId);
    return res.json({ knowledgeBases: kbs });
  });

  api.post(
    '/knowledge-bases',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res) => {
      const parsed = createKbSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid knowledge base.' });
      }
      const validDocIds = new Set(
        store.db.documents
          .filter((d) => d.workspaceId === req.workspaceId && !d.deletedAt)
          .map((d) => d.id)
      );
      const documentIds = Array.from(new Set(parsed.data.documentIds.filter((id) => validDocIds.has(id))));
      const now = new Date().toISOString();
      const kb = {
        id: randomUUID(),
        workspaceId: req.workspaceId!,
        name: parsed.data.name.trim(),
        description: parsed.data.description?.trim() || null,
        isShared: parsed.data.isShared,
        documentIds,
        documentCount: documentIds.length,
        createdAt: now,
        updatedAt: now,
      };
      store.db.knowledgeBases.unshift(kb);
      store.addAuditLog({
        workspaceId: req.workspaceId!,
        actorName: req.authUser!.fullName,
        action: 'KNOWLEDGE_BASE_CREATED',
        resourceType: 'knowledge_base',
        resourceId: kb.id,
      });
      store.save();
      return res.status(201).json({ knowledgeBase: kb });
    }
  );

  api.patch(
    '/knowledge-bases/:id',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res) => {
      const kb = store.db.knowledgeBases.find(
        (item) => item.id === String(req.params.id) && item.workspaceId === req.workspaceId
      );
      if (!kb) return res.status(404).json({ error: 'Knowledge base not found.' });
      const parsed = updateKbSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid update.' });
      }
      if (parsed.data.name !== undefined) kb.name = parsed.data.name.trim();
      if (parsed.data.description !== undefined) kb.description = parsed.data.description;
      if (parsed.data.isShared !== undefined) kb.isShared = parsed.data.isShared;
      if (parsed.data.documentIds !== undefined) {
        const validDocIds = new Set(
          store.db.documents
            .filter((d) => d.workspaceId === req.workspaceId && !d.deletedAt)
            .map((d) => d.id)
        );
        kb.documentIds = Array.from(new Set(parsed.data.documentIds.filter((id) => validDocIds.has(id))));
        kb.documentCount = kb.documentIds.length;
      }
      kb.updatedAt = new Date().toISOString();
      store.save();
      return res.json({ knowledgeBase: kb });
    }
  );

  api.delete(
    '/knowledge-bases/:id',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res) => {
      const idx = store.db.knowledgeBases.findIndex(
        (item) => item.id === String(req.params.id) && item.workspaceId === req.workspaceId
      );
      if (idx === -1) return res.status(404).json({ error: 'Knowledge base not found.' });
      const [removed] = store.db.knowledgeBases.splice(idx, 1);
      store.addAuditLog({
        workspaceId: req.workspaceId!,
        actorName: req.authUser!.fullName,
        action: 'KNOWLEDGE_BASE_DELETED',
        resourceType: 'knowledge_base',
        resourceId: removed.id,
      });
      store.save();
      return res.json({ ok: true });
    }
  );

  api.post(
    '/knowledge-bases/:id/documents',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res) => {
      const kb = store.db.knowledgeBases.find(
        (item) => item.id === String(req.params.id) && item.workspaceId === req.workspaceId
      );
      if (!kb) return res.status(404).json({ error: 'Knowledge base not found.' });
      const docId = typeof req.body?.documentId === 'string' ? req.body.documentId : '';
      const doc = store.db.documents.find(
        (d) => d.id === docId && d.workspaceId === req.workspaceId && !d.deletedAt
      );
      if (!doc) return res.status(404).json({ error: 'Document not found.' });
      if (!kb.documentIds.includes(docId)) {
        kb.documentIds.push(docId);
        kb.documentCount = kb.documentIds.length;
        kb.updatedAt = new Date().toISOString();
        store.save();
      }
      return res.json({ knowledgeBase: kb });
    }
  );

  api.delete(
    '/knowledge-bases/:id/documents/:documentId',
    requireAuth,
    requireWorkspaceMember('OWNER', 'ADMIN', 'MEMBER'),
    (req: AuthedRequest, res) => {
      const kb = store.db.knowledgeBases.find(
        (item) => item.id === String(req.params.id) && item.workspaceId === req.workspaceId
      );
      if (!kb) return res.status(404).json({ error: 'Knowledge base not found.' });
      kb.documentIds = kb.documentIds.filter((id) => id !== String(req.params.documentId));
      kb.documentCount = kb.documentIds.length;
      kb.updatedAt = new Date().toISOString();
      store.save();
      return res.json({ knowledgeBase: kb });
    }
  );

  // ---- AI Chat & Grounded RAG ----
  api.get('/chat/conversations', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const convs = store.db.conversations
      .filter((c) => c.workspaceId === req.workspaceId && !c.deletedAt)
      .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
      .map(({ userId: _u, deletedAt: _d, ...rest }) => rest);
    return res.json({ conversations: convs });
  });

  api.post('/chat/conversations', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const parsed = createConversationSchema.safeParse(req.body ?? {});
    if (!parsed.success) {
      return res.status(400).json({ error: 'Invalid conversation request.' });
    }
    const now = new Date().toISOString();
    const conv = {
      id: randomUUID(),
      workspaceId: req.workspaceId!,
      userId: req.authUser!.id,
      title: parsed.data.title?.trim() || 'New Document Conversation',
      knowledgeBaseId: parsed.data.knowledgeBaseId ?? null,
      selectedDocumentIds: parsed.data.selectedDocumentIds,
      messageCount: 0,
      createdAt: now,
      updatedAt: now,
      deletedAt: null,
    };
    store.db.conversations.unshift(conv);
    store.save();
    const { userId: _u, deletedAt: _d, ...summary } = conv;
    return res.status(201).json({ conversation: summary });
  });

  api.get(
    '/chat/conversations/:id/messages',
    requireAuth,
    requireWorkspaceMember(),
    (req: AuthedRequest, res) => {
      const conv = store.db.conversations.find(
        (c) => c.id === String(req.params.id) && c.workspaceId === req.workspaceId && !c.deletedAt
      );
      if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
      const messages = store.db.messages
        .filter((m) => m.conversationId === conv.id)
        .sort((a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime());
      const { userId: _u, deletedAt: _d, ...summary } = conv;
      return res.json({ conversation: summary, messages });
    }
  );

  api.post(
    '/chat/conversations/:id/messages',
    requireAuth,
    requireWorkspaceMember(),
    async (req: AuthedRequest, res) => {
      const conv = store.db.conversations.find(
        (c) => c.id === String(req.params.id) && c.workspaceId === req.workspaceId && !c.deletedAt
      );
      if (!conv) return res.status(404).json({ error: 'Conversation not found.' });

      const parsed = sendMessageSchema.safeParse(req.body);
      if (!parsed.success) {
        return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Enter a question.' });
      }

      const startTime = Date.now();
      const question = parsed.data.question.trim();

      if (parsed.data.selectedDocumentIds !== undefined) {
        conv.selectedDocumentIds = parsed.data.selectedDocumentIds;
      }
      if (parsed.data.knowledgeBaseId !== undefined) {
        conv.knowledgeBaseId = parsed.data.knowledgeBaseId;
      }

      const activeDocs = store.db.documents.filter(
        (d) => d.workspaceId === req.workspaceId && !d.deletedAt && d.status === 'COMPLETED'
      );
      const docTitleMap = new Map(activeDocs.map((d) => [d.id, d.title]));

      // Determine document scoping: explicit selection > KB > all workspace docs
      let scopedDocIds: Set<string>;
      if (conv.selectedDocumentIds.length > 0) {
        scopedDocIds = new Set(conv.selectedDocumentIds.filter((id) => docTitleMap.has(id)));
      } else if (conv.knowledgeBaseId) {
        const kb = store.db.knowledgeBases.find(
          (k) => k.id === conv.knowledgeBaseId && k.workspaceId === req.workspaceId
        );
        scopedDocIds = new Set((kb?.documentIds ?? []).filter((id) => docTitleMap.has(id)));
      } else {
        scopedDocIds = new Set(activeDocs.map((d) => d.id));
      }

      const candidateChunks = store.db.documentChunks
        .filter((c) => c.workspaceId === req.workspaceId && scopedDocIds.has(c.documentId))
        .map((c) => ({
          chunkId: c.id,
          documentId: c.documentId,
          documentTitle: docTitleMap.get(c.documentId) ?? 'Document',
          pageNumber: c.pageNumber,
          sectionHeading: c.sectionHeading,
          content: c.content,
          embedding: c.embedding,
        }));

      const hasAnyEmbeddings = candidateChunks.some((c) => c.embedding && c.embedding.length > 0);
      const queryEmbeddings = hasAnyEmbeddings ? await generateTextEmbeddings([question]) : null;

      const ranked = rankChunks({
        query: question,
        queryEmbedding: queryEmbeddings?.[0],
        chunks: candidateChunks,
        topK: 6,
        minSimilarity: 0.06,
      });

      const history = store.db.messages
        .filter((m) => m.conversationId === conv.id)
        .slice(-6)
        .map((m) => ({ role: m.role, content: m.content }));

      const userMsg = {
        id: randomUUID(),
        conversationId: conv.id,
        role: 'USER' as const,
        content: question,
        modelName: null,
        latencyMs: null,
        isGrounded: null,
        createdAt: new Date().toISOString(),
        citations: [] as MessageCitation[],
      };

      try {
        const aiResult = await generateGroundedRagAnswer({
          question,
          chunks: ranked,
          history,
        });

        const citations: MessageCitation[] = [];
        for (const idx of aiResult.citedIndices) {
          const match = ranked.find((r) => r.index === idx);
          if (!match) continue;
          citations.push({
            id: randomUUID(),
            citationIndex: idx,
            documentId: match.documentId,
            documentTitle: match.documentTitle,
            chunkId: match.chunkId,
            pageNumber: match.pageNumber,
            sectionHeading: match.sectionHeading,
            excerpt: match.content.slice(0, 360),
            similarityScore: match.similarityScore,
            retrievalMethod: match.retrievalMethod,
          });
        }

        const assistantMsg = {
          id: randomUUID(),
          conversationId: conv.id,
          role: 'ASSISTANT' as const,
          content: aiResult.answer,
          modelName: aiResult.modelName,
          latencyMs: Date.now() - startTime,
          isGrounded: aiResult.grounded,
          createdAt: new Date().toISOString(),
          citations,
        };

        store.db.messages.push(userMsg, assistantMsg);
        if (conv.messageCount === 0) {
          conv.title = question.slice(0, 64);
        }
        conv.messageCount += 2;
        conv.updatedAt = assistantMsg.createdAt;
        store.addAuditLog({
          workspaceId: req.workspaceId!,
          actorName: req.authUser!.fullName,
          action: 'RAG_QUERY_EXECUTED',
          resourceType: 'conversation',
          resourceId: conv.id,
        });
        store.save();

        return res.status(201).json({
          userMessage: userMsg,
          assistantMessage: assistantMsg,
          retrievedCount: ranked.length,
        });
      } catch (err) {
        return res.status(503).json({
          error:
            (err as Error).message ||
            'Unable to generate AI answer. Check Gemini configuration.',
        });
      }
    }
  );

  api.delete(
    '/chat/conversations/:id',
    requireAuth,
    requireWorkspaceMember(),
    (req: AuthedRequest, res) => {
      const conv = store.db.conversations.find(
        (c) => c.id === String(req.params.id) && c.workspaceId === req.workspaceId && !c.deletedAt
      );
      if (!conv) return res.status(404).json({ error: 'Conversation not found.' });
      conv.deletedAt = new Date().toISOString();
      store.save();
      return res.json({ ok: true });
    }
  );

  // ---- Resume Analyzer ----
  api.post('/resumes/analyze', requireAuth, requireWorkspaceMember(), async (req: AuthedRequest, res) => {
    const parsed = resumeAnalyzeSchema.safeParse(req.body);
    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.issues[0]?.message || 'Invalid analysis input.' });
    }

    let resumeText = parsed.data.resumeText?.trim() || '';
    let resumeTitle = parsed.data.resumeTitle?.trim() || 'Pasted Resume';
    let resumeDocumentId: string | null = null;

    if (parsed.data.resumeDocumentId) {
      const doc = store.db.documents.find(
        (d) =>
          d.id === parsed.data.resumeDocumentId &&
          d.workspaceId === req.workspaceId &&
          !d.deletedAt
      );
      if (!doc) {
        return res.status(404).json({ error: 'Selected resume document was not found.' });
      }
      resumeDocumentId = doc.id;
      resumeTitle = doc.title;
      resumeText = doc.pages.map((p) => p.text).join('\n\n').trim();
    }

    if (resumeText.length < 25) {
      return res.status(400).json({
        error: 'Provide a resume document or paste at least 25 characters of resume text.',
      });
    }

    const det = analyzeResumeDeterministic({
      resumeText,
      jobDescription: parsed.data.jobDescription,
      targetRole: parsed.data.targetRole || parsed.data.jobTitle,
      weights: parsed.data.weights,
    });

    let recommendations = det.recommendations;
    let interviewQuestions = det.interviewQuestions;
    let aiEnhanced = false;
    let aiWarning: string | undefined;

    if (parsed.data.enhanceWithAi) {
      try {
        const aiGuidance = await generateResumeAiGuidance({
          jobDescription: parsed.data.jobDescription,
          targetRole: parsed.data.targetRole || parsed.data.jobTitle,
          matchedSkills: det.keywordAnalysis.matchedKeywords,
          missingSkills: det.keywordAnalysis.missingKeywords,
        });
        if (aiGuidance.recommendations.length > 0) {
          recommendations = aiGuidance.recommendations;
        }
        if (aiGuidance.interviewQuestions.length > 0) {
          interviewQuestions = aiGuidance.interviewQuestions;
        }
        aiEnhanced = true;
      } catch (err) {
        aiWarning = (err as Error).message;
      }
    }

    const now = new Date().toISOString();
    const record: ResumeAnalysisRecord = {
      id: randomUUID(),
      workspaceId: req.workspaceId!,
      userId: req.authUser!.id,
      resumeDocumentId,
      resumeTitle,
      jobTitle: parsed.data.jobTitle.trim(),
      companyName: parsed.data.companyName?.trim() || null,
      targetRole: parsed.data.targetRole?.trim() || parsed.data.jobTitle.trim(),
      experienceLevel: parsed.data.experienceLevel?.trim() || null,
      jobDescriptionText: parsed.data.jobDescription.trim(),
      ...det,
      recommendations,
      interviewQuestions,
      aiEnhanced,
      createdAt: now,
    };

    store.db.resumeAnalyses.unshift(record);
    store.db.notifications.unshift({
      id: randomUUID(),
      workspaceId: req.workspaceId!,
      type: 'ANALYSIS_COMPLETED',
      title: 'Resume analysis completed',
      message: `${resumeTitle} scored ${record.overallScore.toFixed(1)}% for ${record.jobTitle}.`,
      resourceUrl: '/resumes',
      isRead: false,
      createdAt: now,
    });
    store.addAuditLog({
      workspaceId: req.workspaceId!,
      actorName: req.authUser!.fullName,
      action: 'RESUME_ANALYZED',
      resourceType: 'resume_analysis',
      resourceId: record.id,
    });
    store.save();

    return res.status(201).json({ analysis: record, aiWarning });
  });

  api.get('/resumes/analyses', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const items = store.db.resumeAnalyses
      .filter((a) => a.workspaceId === req.workspaceId)
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
    return res.json({ analyses: items });
  });

  api.get('/resumes/analyses/:id', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const item = store.db.resumeAnalyses.find(
      (a) => a.id === String(req.params.id) && a.workspaceId === req.workspaceId
    );
    if (!item) return res.status(404).json({ error: 'Resume analysis not found.' });
    return res.json({ analysis: item });
  });

  api.get(
    '/resumes/analyses/:id/report',
    requireAuth,
    requireWorkspaceMember(),
    async (req: AuthedRequest, res) => {
      const item = store.db.resumeAnalyses.find(
        (a) => a.id === String(req.params.id) && a.workspaceId === req.workspaceId
      );
      if (!item) return res.status(404).json({ error: 'Resume analysis not found.' });
      try {
        const pdfBuffer = await buildResumeReportPdf(item);
        const filename = safeFileName(`cortexai-resume-report-${item.jobTitle}.pdf`);
        res.setHeader('Content-Type', 'application/pdf');
        res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
        return res.send(pdfBuffer);
      } catch (err) {
        return res.status(500).json({ error: (err as Error).message || 'Failed to generate PDF report.' });
      }
    }
  );

  api.delete('/resumes/analyses/:id', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const idx = store.db.resumeAnalyses.findIndex(
      (a) => a.id === String(req.params.id) && a.workspaceId === req.workspaceId
    );
    if (idx === -1) return res.status(404).json({ error: 'Resume analysis not found.' });
    const [removed] = store.db.resumeAnalyses.splice(idx, 1);
    store.addAuditLog({
      workspaceId: req.workspaceId!,
      actorName: req.authUser!.fullName,
      action: 'RESUME_ANALYSIS_DELETED',
      resourceType: 'resume_analysis',
      resourceId: removed.id,
    });
    store.save();
    return res.json({ ok: true });
  });

  // ---- Notifications ----
  api.get('/notifications', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const notifications = store.db.notifications
      .filter((n) => n.workspaceId === req.workspaceId || n.workspaceId === null)
      .slice(0, 40);
    return res.json({
      notifications,
      unreadCount: notifications.filter((n) => !n.isRead).length,
    });
  });

  api.patch('/notifications/:id/read', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const item = store.db.notifications.find(
      (n) =>
        n.id === String(req.params.id) &&
        (n.workspaceId === req.workspaceId || n.workspaceId === null)
    );
    if (!item) return res.status(404).json({ error: 'Notification not found.' });
    item.isRead = true;
    store.save();
    return res.json({ notification: item });
  });

  api.post('/notifications/read-all', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    for (const n of store.db.notifications) {
      if (n.workspaceId === req.workspaceId || n.workspaceId === null) {
        n.isRead = true;
      }
    }
    store.save();
    return res.json({ ok: true });
  });

  // ---- Admin & Platform Analytics ----
  api.get('/admin/analytics', requireAuth, requireWorkspaceMember(), (req: AuthedRequest, res) => {
    const health = {
      status: 'healthy' as const,
      uptimeSeconds: Math.floor((Date.now() - BOOT_TIME) / 1000),
      timestamp: new Date().toISOString(),
      geminiConfigured: isGeminiConfigured(),
      chatModel: CHAT_MODEL,
      embeddingModel: EMBEDDING_MODEL,
      storageMode: 'Persistent local JSON store',
      totals: {
        users: store.db.users.filter((u) => !u.deletedAt).length,
        workspaces: store.db.workspaces.filter((w) => !w.deletedAt).length,
        documents: store.db.documents.filter((d) => !d.deletedAt).length,
        chunks: store.db.documentChunks.length,
        analyses: store.db.resumeAnalyses.length,
        conversations: store.db.conversations.filter((c) => !c.deletedAt).length,
      },
    };
    const storageBytes = store.db.documents
      .filter((d) => !d.deletedAt)
      .reduce((sum, d) => sum + d.fileSizeBytes, 0);
    const auditLogs = store.db.auditLogs
      .filter((log) => log.workspaceId === req.workspaceId || req.authUser!.platformRole === 'SUPER_ADMIN')
      .slice(0, 40);

    return res.json({
      health,
      storageBytes,
      auditLogs,
    });
  });

  api.use((_req, res) => {
    res.status(404).json({ error: 'API endpoint not found.' });
  });

  app.use('/api/v1', api);

  // Centralized error handler
  app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
    console.error('[CortexAI API Error]', err.message);
    if (!res.headersSent) {
      res.status(500).json({ error: 'An unexpected server error occurred.' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true, hmr: false, watch: null },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`CortexAI server listening on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start CortexAI server:', err);
  process.exit(1);
});
