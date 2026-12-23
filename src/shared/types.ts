export type PlatformRole = 'USER' | 'SUPER_ADMIN';
export type WorkspaceRole = 'OWNER' | 'ADMIN' | 'MEMBER' | 'VIEWER';
export type DocumentType = 'PDF' | 'DOCX' | 'TXT' | 'MD';
export type DocumentStatus =
  | 'QUEUED'
  | 'EXTRACTING'
  | 'CHUNKING'
  | 'EMBEDDING'
  | 'INDEXING'
  | 'COMPLETED'
  | 'FAILED';

export type SkillCategory = 'REQUIRED' | 'PREFERRED' | 'BONUS' | 'GENERAL';
export type SkillMatchStatus = 'MATCHED' | 'PARTIAL' | 'MISSING';

export type NotificationType =
  | 'DOCUMENT_COMPLETED'
  | 'DOCUMENT_FAILED'
  | 'ANALYSIS_COMPLETED'
  | 'ANALYSIS_FAILED'
  | 'WORKSPACE_INVITATION'
  | 'SYSTEM_ALERT';

export interface AuthUser {
  id: string;
  email: string;
  fullName: string;
  platformRole: PlatformRole;
  isEmailVerified: boolean;
  themePreference: 'dark' | 'light';
  createdAt: string;
  lastLoginAt?: string;
}

export interface WorkspaceSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  role: WorkspaceRole;
  plan: 'FREE' | 'PRO' | 'TEAM' | 'ENTERPRISE';
  storageLimitBytes: number;
  memberCount: number;
  documentCount: number;
  createdAt: string;
}

export interface WorkspaceMember {
  id: string;
  workspaceId: string;
  userId: string;
  email: string;
  fullName: string;
  role: WorkspaceRole;
  status: 'ACTIVE' | 'INVITED';
  joinedAt: string;
}

export interface WorkspaceMetrics {
  totalDocuments: number;
  processedDocuments: number;
  totalChunks: number;
  totalAnalyses: number;
  totalConversations: number;
  totalMessages: number;
  storageUsedBytes: number;
  storageLimitBytes: number;
  unreadNotifications: number;
  activitySeries: Array<{ label: string; documents: number; queries: number; analyses: number }>;
}

export interface ExtractedPage {
  pageNumber: number;
  text: string;
  wordCount: number;
  headings: string[];
}

export interface DocumentMetadata {
  pdfTitle: string | null;
  author: string | null;
  paginationSource: 'physical' | 'logical';
  needsOcr: boolean;
  warnings: string[];
  headings: string[];
  embeddingStatus: 'INDEXED' | 'LEXICAL_FALLBACK' | 'SKIPPED';
  embeddingModel?: string;
  embeddingDimensions?: number;
}

export interface DocumentRecord {
  id: string;
  workspaceId: string;
  uploadedById: string;
  uploadedByName: string;
  title: string;
  originalFileName: string;
  mimeType: string;
  documentType: DocumentType;
  fileSizeBytes: number;
  sha256Checksum: string;
  status: DocumentStatus;
  processingProgress: number;
  processingError: string | null;
  pageCount: number;
  wordCount: number;
  chunkCount: number;
  ocrApplied: boolean;
  metadata: DocumentMetadata;
  processedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DocumentChunkRecord {
  id: string;
  workspaceId: string;
  documentId: string;
  chunkIndex: number;
  content: string;
  tokenCount: number;
  pageNumber: number;
  pageEnd: number;
  sectionHeading: string | null;
  embedding?: number[];
  embeddingModel?: string;
}

export interface KnowledgeBaseRecord {
  id: string;
  workspaceId: string;
  name: string;
  description: string | null;
  isShared: boolean;
  documentIds: string[];
  documentCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface MessageCitation {
  id: string;
  citationIndex: number;
  documentId: string;
  documentTitle: string;
  chunkId: string;
  pageNumber: number;
  sectionHeading: string | null;
  excerpt: string;
  similarityScore: number;
  retrievalMethod: 'vector' | 'hybrid' | 'lexical';
}

export interface ChatMessage {
  id: string;
  conversationId: string;
  role: 'USER' | 'ASSISTANT' | 'SYSTEM';
  content: string;
  modelName: string | null;
  latencyMs: number | null;
  isGrounded: boolean | null;
  createdAt: string;
  citations: MessageCitation[];
}

export interface ConversationSummary {
  id: string;
  workspaceId: string;
  title: string;
  knowledgeBaseId: string | null;
  selectedDocumentIds: string[];
  messageCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface ScoringWeights {
  technicalSkills: number;
  experience: number;
  projectRelevance: number;
  education: number;
  resumeQuality: number;
}

export interface FactorExplanation {
  key: keyof ScoringWeights;
  label: string;
  score: number;
  weight: number;
  weightedContribution: number;
  formula: string;
  rationale: string;
}

export interface ResumeSkillItem {
  skillName: string;
  category: SkillCategory;
  status: SkillMatchStatus;
  evidence: string | null;
  weight: number;
}

export interface ResumeAnalysisRecord {
  id: string;
  workspaceId: string;
  userId: string;
  resumeDocumentId: string | null;
  resumeTitle: string;
  jobTitle: string;
  companyName: string | null;
  targetRole: string | null;
  experienceLevel: string | null;
  jobDescriptionText: string;
  overallScore: number;
  technicalSkillsScore: number;
  experienceScore: number;
  projectRelevanceScore: number;
  educationScore: number;
  resumeQualityScore: number;
  scoringWeights: ScoringWeights;
  scoreExplanation: FactorExplanation[];
  skills: ResumeSkillItem[];
  extractedResumeData: {
    contact: {
      email: string | null;
      phone: string | null;
      linkedin: string | null;
      github: string | null;
    };
    detectedSkills: string[];
    estimatedYearsExperience: number | null;
    sectionsFound: string[];
    wordCount: number;
  };
  keywordAnalysis: {
    requiredKeywords: string[];
    matchedKeywords: string[];
    missingKeywords: string[];
    additionalResumeSkills: string[];
  };
  recommendations: string[];
  interviewQuestions: string[];
  aiEnhanced: boolean;
  disclaimer: string;
  createdAt: string;
}

export interface NotificationItem {
  id: string;
  workspaceId: string | null;
  type: NotificationType;
  title: string;
  message: string;
  resourceUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export interface AuditLogItem {
  id: string;
  workspaceId: string | null;
  actorName: string;
  action: string;
  resourceType: string;
  resourceId: string | null;
  createdAt: string;
}

export interface SystemHealthSnapshot {
  status: 'healthy' | 'degraded';
  uptimeSeconds: number;
  timestamp: string;
  geminiConfigured: boolean;
  chatModel: string;
  embeddingModel: string;
  storageMode: string;
  totals: {
    users: number;
    workspaces: number;
    documents: number;
    chunks: number;
    analyses: number;
    conversations: number;
  };
}
