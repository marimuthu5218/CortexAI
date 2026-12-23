import bcrypt from 'bcryptjs';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { chunkPages } from '../shared/ragEngine';
import { analyzeResumeDeterministic } from '../shared/resumeScorer';
import type {
  AuditLogItem,
  ChatMessage,
  ConversationSummary,
  DocumentChunkRecord,
  DocumentRecord,
  ExtractedPage,
  KnowledgeBaseRecord,
  NotificationItem,
  PlatformRole,
  ResumeAnalysisRecord,
  WorkspaceMember,
  WorkspaceRole,
} from '../shared/types';

export interface StoredUser {
  id: string;
  email: string;
  passwordHash: string;
  fullName: string;
  platformRole: PlatformRole;
  isEmailVerified: boolean;
  themePreference: 'dark' | 'light';
  createdAt: string;
  lastLoginAt?: string;
  deletedAt: string | null;
}

export interface StoredWorkspace {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  plan: 'FREE' | 'PRO' | 'TEAM' | 'ENTERPRISE';
  storageLimitBytes: number;
  createdAt: string;
  deletedAt: string | null;
}

export interface StoredSession {
  id: string;
  userId: string;
  refreshTokenHash: string;
  familyId: string;
  expiresAt: string;
  revokedAt: string | null;
  createdAt: string;
}

export interface StoredDocument extends DocumentRecord {
  storageKey: string | null;
  deletedAt: string | null;
  pages: ExtractedPage[];
}

export interface StoredConversation extends ConversationSummary {
  userId: string;
  deletedAt: string | null;
}

export interface CortexDatabase {
  users: StoredUser[];
  workspaces: StoredWorkspace[];
  workspaceMembers: WorkspaceMember[];
  sessions: StoredSession[];
  documents: StoredDocument[];
  documentChunks: DocumentChunkRecord[];
  knowledgeBases: KnowledgeBaseRecord[];
  conversations: StoredConversation[];
  messages: ChatMessage[];
  resumeAnalyses: ResumeAnalysisRecord[];
  notifications: NotificationItem[];
  auditLogs: AuditLogItem[];
}

const DATA_DIR = path.resolve(process.cwd(), 'data');
export const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
const STORE_PATH = path.join(DATA_DIR, 'cortexai-store.json');

export const DEMO_USER_EMAIL = 'alex@cortexai.dev';
export const DEMO_USER_PASSWORD = 'Password123';

export function hashToken(raw: string): string {
  return createHash('sha256').update(raw).digest('hex');
}

export function generateOpaqueToken(bytes = 36): string {
  return randomBytes(bytes).toString('base64url');
}

export function slugifyWorkspace(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40);
  return `${base || 'workspace'}-${randomBytes(3).toString('hex')}`;
}

function buildSeedDatabase(): CortexDatabase {
  const now = new Date();
  const daysAgo = (d: number) => new Date(now.getTime() - d * 86400 * 1000).toISOString();

  const userId = '11111111-1111-4111-8111-111111111101';
  const member2Id = '11111111-1111-4111-8111-111111111102';
  const workspaceId = '22222222-2222-4222-8222-222222222201';
  const doc1Id = '33333333-3333-4333-8333-333333333301';
  const doc2Id = '33333333-3333-4333-8333-333333333302';
  const kbId = '44444444-4444-4444-8444-444444444401';
  const convId = '55555555-5555-4555-8555-555555555501';

  const doc1Pages: ExtractedPage[] = [
    {
      pageNumber: 1,
      wordCount: 118,
      headings: ['CortexAI Platform Architecture', 'Tenant Isolation'],
      text: `CortexAI Platform Architecture

CortexAI is a multi-tenant enterprise document intelligence and explainable resume analysis platform. Every workspace acts as a strict logical tenant boundary enforced on the server before querying metadata, document chunks, conversations, or resume analyses.

Tenant Isolation
Every request carrying a workspace identifier is verified against active workspace_members records. Denormalizing workspace_id onto document chunks ensures semantic similarity search filters by tenant before ranking candidates. Binary document artifacts are stored privately using opaque UUID keys rather than user-supplied filenames, preventing path traversal and cross-tenant disclosure.`,
    },
    {
      pageNumber: 2,
      wordCount: 124,
      headings: ['Retrieval-Augmented Generation Pipeline', 'Prompt Injection Defense'],
      text: `Retrieval-Augmented Generation Pipeline

Uploaded PDF, DOCX, TXT, and MD documents proceed through a deterministic multi-stage pipeline: binary signature validation, page-aware text extraction, sentence-aware sliding chunking (default 800 tokens with 120-token overlap), batched embedding generation, and vector/lexical retrieval indexing.

Prompt Injection Defense
All retrieved document text is treated strictly as untrusted data and delimited inside XML <document_evidence> tags separate from system instructions. Returned citation indices are programmatically sanitized against the exact set of retrieved chunk indices so the assistant can never fabricate a page reference or cite an unretrieved document.`,
    },
    {
      pageNumber: 3,
      wordCount: 105,
      headings: ['Security & Session Rotation', 'Audit Trail'],
      text: `Security & Session Rotation

User credentials are hashed with bcrypt cost factor 12. Short-lived access tokens remain in client memory while opaque refresh tokens are delivered inside HttpOnly, SameSite=Lax cookies and persisted SHA-256 hashed in storage. Refresh tokens rotate on every exchange; presenting a revoked token revokes the entire session family and records an audit event.

Audit Trail
Security-critical operations including registration, sign-in failures, workspace creation, member invitations, document uploads, deletions, and resume analyses emit structured, immutable audit log entries scoped to the workspace.`,
    },
  ];

  const resumePages: ExtractedPage[] = [
    {
      pageNumber: 1,
      wordCount: 175,
      headings: ['Summary', 'Technical Skills', 'Experience', 'Projects', 'Education', 'Certifications'],
      text: `Jordan Patel — Senior Full-Stack Engineer
jordan.patel@example.com | +1 (415) 555-0194 | linkedin.com/in/jordan-patel | github.com/jordanpatel

Summary
Senior full-stack engineer with 6 years of experience architecting reliable TypeScript, React, Node.js, and Python SaaS systems with PostgreSQL, Redis, and Docker.

Technical Skills
TypeScript, JavaScript, React, Angular, Node.js, Express, Python, FastAPI, PostgreSQL, pgvector, Redis, Docker, REST API, Tailwind CSS, Git, CI/CD, Playwright

Experience
Staff Engineer, Meridian Cloud (2022–Present)
Architected multi-tenant REST API services using Node.js, TypeScript, and PostgreSQL, reducing p95 latency by 44% across 180k+ daily requests.
Automated background document processing with Redis and Docker, improving throughput by 3x and lowering worker error rate by 62%.

Projects
Semantic Knowledge Portal
Built an enterprise LLM / RAG assistant with FastAPI, pgvector, and React, indexing 12,000+ technical specification pages with verifiable source citations.

Education
Bachelor of Science in Computer Science, University of Washington

Certifications
AWS Certified Solutions Architect`,
    },
  ];

  const doc1Chunks = chunkPages(doc1Pages, 220, 40).map((c) => ({
    id: randomUUID(),
    workspaceId,
    documentId: doc1Id,
    chunkIndex: c.chunkIndex,
    content: c.content,
    tokenCount: c.tokenCount,
    pageNumber: c.pageNumber,
    pageEnd: c.pageEnd,
    sectionHeading: c.sectionHeading,
  }));

  const doc2Chunks = chunkPages(resumePages, 320, 40).map((c) => ({
    id: randomUUID(),
    workspaceId,
    documentId: doc2Id,
    chunkIndex: c.chunkIndex,
    content: c.content,
    tokenCount: c.tokenCount,
    pageNumber: c.pageNumber,
    pageEnd: c.pageEnd,
    sectionHeading: c.sectionHeading,
  }));

  const sampleJd = `Senior Full-Stack AI Engineer
Company: Northstar Systems

We are hiring a Senior Full-Stack Engineer with 5+ years of experience building multi-tenant SaaS products.

Required Technical Skills:
- TypeScript, React, Node.js, Express
- Python, FastAPI
- PostgreSQL, pgvector, Redis
- Docker, Kubernetes, CI/CD
- Experience designing REST APIs and production LLM / RAG workflows with strong observability and security.`;

  const detResult = analyzeResumeDeterministic({
    resumeText: resumePages[0].text,
    jobDescription: sampleJd,
    targetRole: 'Senior Full-Stack AI Engineer',
  });

  const sampleAnalysis: ResumeAnalysisRecord = {
    id: '66666666-6666-4666-8666-666666666601',
    workspaceId,
    userId,
    resumeDocumentId: doc2Id,
    resumeTitle: 'Jordan Patel — Senior Full-Stack Resume',
    jobTitle: 'Senior Full-Stack AI Engineer',
    companyName: 'Northstar Systems',
    targetRole: 'Senior Full-Stack AI Engineer',
    experienceLevel: 'Senior',
    jobDescriptionText: sampleJd,
    ...detResult,
    aiEnhanced: false,
    createdAt: daysAgo(1),
  };

  const firstChunk = doc1Chunks[0];
  const secondChunk = doc1Chunks.find((c) => c.pageNumber === 2) ?? doc1Chunks[0];

  const messages: ChatMessage[] = [
    {
      id: randomUUID(),
      conversationId: convId,
      role: 'USER',
      content: 'How does CortexAI enforce tenant isolation and prevent hallucinated citations?',
      modelName: null,
      latencyMs: null,
      isGrounded: null,
      createdAt: daysAgo(2),
      citations: [],
    },
    {
      id: randomUUID(),
      conversationId: convId,
      role: 'ASSISTANT',
      content:
        'CortexAI enforces strict workspace-level isolation by verifying active `workspace_members` records on every request and filtering chunk retrieval by `workspace_id` before ranking candidates [1]. Uploaded files are stored privately under opaque UUID keys to block path traversal [1].\n\nTo prevent fabricated citations and prompt injection, all retrieved evidence is wrapped inside untrusted `<document_evidence>` XML delimiters separate from system instructions, and citation indices returned by the model are sanitized strictly against the exact retrieved chunk indices [2].',
      modelName: 'seeded-grounded-example',
      latencyMs: 640,
      isGrounded: true,
      createdAt: daysAgo(2),
      citations: [
        {
          id: randomUUID(),
          citationIndex: 1,
          documentId: doc1Id,
          documentTitle: 'CortexAI Architecture & Security Spec',
          chunkId: firstChunk.id,
          pageNumber: firstChunk.pageNumber,
          sectionHeading: firstChunk.sectionHeading,
          excerpt: firstChunk.content.slice(0, 320),
          similarityScore: 0.91,
          retrievalMethod: 'lexical',
        },
        {
          id: randomUUID(),
          citationIndex: 2,
          documentId: doc1Id,
          documentTitle: 'CortexAI Architecture & Security Spec',
          chunkId: secondChunk.id,
          pageNumber: secondChunk.pageNumber,
          sectionHeading: secondChunk.sectionHeading,
          excerpt: secondChunk.content.slice(0, 320),
          similarityScore: 0.87,
          retrievalMethod: 'lexical',
        },
      ],
    },
  ];

  const doc1Text = doc1Pages.map((p) => p.text).join('\n\n');
  const doc2Text = resumePages[0].text;

  return {
    users: [
      {
        id: userId,
        email: DEMO_USER_EMAIL,
        passwordHash: bcrypt.hashSync(DEMO_USER_PASSWORD, 10),
        fullName: 'Alex Rivera',
        platformRole: 'SUPER_ADMIN',
        isEmailVerified: true,
        themePreference: 'dark',
        createdAt: daysAgo(14),
        lastLoginAt: daysAgo(0),
        deletedAt: null,
      },
      {
        id: member2Id,
        email: 'maya.chen@cortexai.dev',
        passwordHash: bcrypt.hashSync(DEMO_USER_PASSWORD, 10),
        fullName: 'Maya Chen',
        platformRole: 'USER',
        isEmailVerified: true,
        themePreference: 'dark',
        createdAt: daysAgo(10),
        lastLoginAt: daysAgo(1),
        deletedAt: null,
      },
    ],
    workspaces: [
      {
        id: workspaceId,
        name: 'Acme Engineering',
        slug: 'acme-engineering',
        description: 'Primary engineering specifications, policies, and technical hiring workspace.',
        plan: 'TEAM',
        storageLimitBytes: 1024 * 1024 * 1024,
        createdAt: daysAgo(14),
        deletedAt: null,
      },
    ],
    workspaceMembers: [
      {
        id: randomUUID(),
        workspaceId,
        userId,
        email: DEMO_USER_EMAIL,
        fullName: 'Alex Rivera',
        role: 'OWNER',
        status: 'ACTIVE',
        joinedAt: daysAgo(14),
      },
      {
        id: randomUUID(),
        workspaceId,
        userId: member2Id,
        email: 'maya.chen@cortexai.dev',
        fullName: 'Maya Chen',
        role: 'ADMIN',
        status: 'ACTIVE',
        joinedAt: daysAgo(10),
      },
    ],
    sessions: [],
    documents: [
      {
        id: doc1Id,
        workspaceId,
        uploadedById: userId,
        uploadedByName: 'Alex Rivera',
        title: 'CortexAI Architecture & Security Spec',
        originalFileName: 'cortexai-architecture-spec.md',
        mimeType: 'text/markdown',
        documentType: 'MD',
        fileSizeBytes: Buffer.byteLength(doc1Text, 'utf-8'),
        sha256Checksum: hashToken(doc1Text),
        status: 'COMPLETED',
        processingProgress: 100,
        processingError: null,
        pageCount: doc1Pages.length,
        wordCount: doc1Pages.reduce((sum, p) => sum + p.wordCount, 0),
        chunkCount: doc1Chunks.length,
        ocrApplied: false,
        metadata: {
          pdfTitle: 'CortexAI Platform Architecture',
          author: 'Alex Rivera',
          paginationSource: 'logical',
          needsOcr: false,
          warnings: [],
          headings: doc1Pages.flatMap((p) => p.headings),
          embeddingStatus: 'LEXICAL_FALLBACK',
        },
        processedAt: daysAgo(4),
        createdAt: daysAgo(4),
        updatedAt: daysAgo(4),
        storageKey: null,
        deletedAt: null,
        pages: doc1Pages,
      },
      {
        id: doc2Id,
        workspaceId,
        uploadedById: member2Id,
        uploadedByName: 'Maya Chen',
        title: 'Jordan Patel — Senior Full-Stack Resume',
        originalFileName: 'jordan-patel-resume.txt',
        mimeType: 'text/plain',
        documentType: 'TXT',
        fileSizeBytes: Buffer.byteLength(doc2Text, 'utf-8'),
        sha256Checksum: hashToken(doc2Text),
        status: 'COMPLETED',
        processingProgress: 100,
        processingError: null,
        pageCount: 1,
        wordCount: resumePages[0].wordCount,
        chunkCount: doc2Chunks.length,
        ocrApplied: false,
        metadata: {
          pdfTitle: null,
          author: 'Jordan Patel',
          paginationSource: 'logical',
          needsOcr: false,
          warnings: [],
          headings: resumePages[0].headings,
          embeddingStatus: 'LEXICAL_FALLBACK',
        },
        processedAt: daysAgo(2),
        createdAt: daysAgo(2),
        updatedAt: daysAgo(2),
        storageKey: null,
        deletedAt: null,
        pages: resumePages,
      },
    ],
    documentChunks: [...doc1Chunks, ...doc2Chunks],
    knowledgeBases: [
      {
        id: kbId,
        workspaceId,
        name: 'Platform Security & Specs',
        description: 'Core architecture specifications and security policies indexed for team Q&A.',
        isShared: true,
        documentIds: [doc1Id],
        documentCount: 1,
        createdAt: daysAgo(3),
        updatedAt: daysAgo(3),
      },
    ],
    conversations: [
      {
        id: convId,
        workspaceId,
        userId,
        title: 'Tenant isolation & citation grounding',
        knowledgeBaseId: kbId,
        selectedDocumentIds: [doc1Id],
        messageCount: messages.length,
        createdAt: daysAgo(2),
        updatedAt: daysAgo(2),
        deletedAt: null,
      },
    ],
    messages,
    resumeAnalyses: [sampleAnalysis],
    notifications: [
      {
        id: randomUUID(),
        workspaceId,
        type: 'DOCUMENT_COMPLETED',
        title: 'Document indexed',
        message: '"CortexAI Architecture & Security Spec" (3 sections) is ready for RAG search.',
        resourceUrl: `/documents/${doc1Id}`,
        isRead: false,
        createdAt: daysAgo(4),
      },
      {
        id: randomUUID(),
        workspaceId,
        type: 'ANALYSIS_COMPLETED',
        title: 'Resume analysis completed',
        message: `Jordan Patel scored ${sampleAnalysis.overallScore.toFixed(1)}% for Senior Full-Stack AI Engineer.`,
        resourceUrl: `/resumes`,
        isRead: false,
        createdAt: daysAgo(1),
      },
    ],
    auditLogs: [
      {
        id: randomUUID(),
        workspaceId,
        actorName: 'Alex Rivera',
        action: 'WORKSPACE_CREATED',
        resourceType: 'workspace',
        resourceId: workspaceId,
        createdAt: daysAgo(14),
      },
      {
        id: randomUUID(),
        workspaceId,
        actorName: 'Alex Rivera',
        action: 'DOCUMENT_UPLOADED',
        resourceType: 'document',
        resourceId: doc1Id,
        createdAt: daysAgo(4),
      },
      {
        id: randomUUID(),
        workspaceId,
        actorName: 'Maya Chen',
        action: 'RESUME_ANALYZED',
        resourceType: 'resume_analysis',
        resourceId: sampleAnalysis.id,
        createdAt: daysAgo(1),
      },
    ],
  };
}

class StoreManager {
  public db: CortexDatabase;

  constructor() {
    fs.mkdirSync(UPLOADS_DIR, { recursive: true });
    if (fs.existsSync(STORE_PATH)) {
      try {
        const raw = fs.readFileSync(STORE_PATH, 'utf-8');
        this.db = JSON.parse(raw) as CortexDatabase;
      } catch {
        this.db = buildSeedDatabase();
        this.save();
      }
    } else {
      this.db = buildSeedDatabase();
      this.save();
    }
  }

  save(): void {
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = `${STORE_PATH}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.db, null, 2), 'utf-8');
    fs.renameSync(tmp, STORE_PATH);
  }

  addAuditLog(entry: {
    workspaceId?: string | null;
    actorName: string;
    action: string;
    resourceType: string;
    resourceId?: string | null;
  }): void {
    this.db.auditLogs.unshift({
      id: randomUUID(),
      workspaceId: entry.workspaceId ?? null,
      actorName: entry.actorName,
      action: entry.action,
      resourceType: entry.resourceType,
      resourceId: entry.resourceId ?? null,
      createdAt: new Date().toISOString(),
    });
    if (this.db.auditLogs.length > 250) {
      this.db.auditLogs = this.db.auditLogs.slice(0, 250);
    }
  }

  sanitizeUser(user: StoredUser) {
    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      platformRole: user.platformRole,
      isEmailVerified: user.isEmailVerified,
      themePreference: user.themePreference,
      createdAt: user.createdAt,
      lastLoginAt: user.lastLoginAt,
    };
  }

  getUserWorkspaces(userId: string) {
    return this.db.workspaceMembers
      .filter((m) => m.userId === userId && m.status === 'ACTIVE')
      .map((m) => {
        const ws = this.db.workspaces.find((w) => w.id === m.workspaceId && !w.deletedAt);
        if (!ws) return null;
        return {
          id: ws.id,
          name: ws.name,
          slug: ws.slug,
          description: ws.description,
          role: m.role as WorkspaceRole,
          plan: ws.plan,
          storageLimitBytes: ws.storageLimitBytes,
          memberCount: this.db.workspaceMembers.filter((mem) => mem.workspaceId === ws.id).length,
          documentCount: this.db.documents.filter((d) => d.workspaceId === ws.id && !d.deletedAt)
            .length,
          createdAt: ws.createdAt,
        };
      })
      .filter((item): item is NonNullable<typeof item> => item !== null);
  }

  serializeDocument(doc: StoredDocument): DocumentRecord {
    const { storageKey: _storageKey, deletedAt: _deletedAt, pages: _pages, ...publicDoc } = doc;
    return publicDoc;
  }
}

export const store = new StoreManager();
