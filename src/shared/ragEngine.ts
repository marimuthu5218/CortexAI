import type { ExtractedPage } from './types';

export interface ChunkPayload {
  chunkIndex: number;
  content: string;
  tokenCount: number;
  pageNumber: number;
  pageEnd: number;
  sectionHeading: string | null;
}

export interface SearchableChunk {
  chunkId: string;
  documentId: string;
  documentTitle: string;
  pageNumber: number;
  sectionHeading: string | null;
  content: string;
  embedding?: number[];
}

export interface RankedChunkResult extends SearchableChunk {
  index: number;
  similarityScore: number;
  retrievalMethod: 'vector' | 'hybrid' | 'lexical';
}

const SENTENCE_SPLIT_RE = /(?<=[.!?])\s+/;
const STOP_WORDS = new Set([
  'the', 'and', 'for', 'that', 'this', 'with', 'are', 'was', 'were', 'from',
  'have', 'has', 'had', 'not', 'but', 'what', 'which', 'who', 'when', 'where',
  'how', 'why', 'can', 'will', 'would', 'should', 'could', 'into', 'about',
  'your', 'our', 'their', 'they', 'them', 'then', 'than', 'also', 'does', 'did',
  'any', 'all', 'its', 'use', 'using', 'used',
]);

export function estimateTokens(text: string): number {
  const words = text.trim() ? text.trim().split(/\s+/).length : 0;
  return words > 0 ? Math.max(1, Math.round(words * 1.33)) : 0;
}

export function extractHeadingsFromText(text: string): string[] {
  const headingRe = /^(?:\d+(?:\.\d+)*\.?\s+)?[A-Z][A-Za-z0-9\s\-&/:,()]{2,80}$/;
  const headings: string[] = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/\s+/g, ' ').trim();
    if (!line || line.length > 82 || line.split(' ').length > 10) continue;
    if (line.endsWith('.') || line.endsWith(',')) continue;
    if (headingRe.test(line)) {
      headings.push(line);
      if (headings.length >= 16) break;
    }
  }
  return headings;
}

function splitLongSentence(sentence: string, maxTokens: number): string[] {
  const words = sentence.split(/\s+/);
  const maxWords = Math.max(1, Math.floor(maxTokens / 1.33));
  const parts: string[] = [];
  for (let i = 0; i < words.length; i += maxWords) {
    parts.push(words.slice(i, i + maxWords).join(' '));
  }
  return parts;
}

/**
 * Sentence-aware sliding chunker preserving page ranges and nearest heading metadata.
 */
export function chunkPages(
  pages: ExtractedPage[],
  chunkSizeTokens = 800,
  chunkOverlapTokens = 120
): ChunkPayload[] {
  if (chunkSizeTokens < 50) {
    throw new Error('chunkSizeTokens must be at least 50.');
  }
  if (chunkOverlapTokens < 0 || chunkOverlapTokens >= chunkSizeTokens) {
    throw new Error('chunkOverlapTokens must be non-negative and smaller than chunkSizeTokens.');
  }

  interface Segment {
    text: string;
    pageNumber: number;
    heading: string | null;
  }

  const segments: Segment[] = [];
  let currentHeading: string | null = null;

  for (const page of pages) {
    if (page.headings.length > 0) {
      currentHeading = page.headings[0];
    }
    const raw = page.text.trim();
    if (!raw) continue;

    const paragraphs = raw
      .split(/\n{2,}/)
      .map((p) => p.trim())
      .filter(Boolean);

    for (const para of paragraphs) {
      if (page.headings.includes(para)) {
        currentHeading = para;
      }
      const sentences = para.split(SENTENCE_SPLIT_RE);
      for (const sentence of sentences) {
        const s = sentence.replace(/\s+/g, ' ').trim();
        if (!s) continue;
        if (estimateTokens(s) > chunkSizeTokens) {
          for (const piece of splitLongSentence(s, chunkSizeTokens)) {
            segments.push({ text: piece, pageNumber: page.pageNumber, heading: currentHeading });
          }
        } else {
          segments.push({ text: s, pageNumber: page.pageNumber, heading: currentHeading });
        }
      }
    }
  }

  if (segments.length === 0) return [];

  const chunks: ChunkPayload[] = [];
  let buffer: Segment[] = [];
  let bufferTokens = 0;

  const flush = () => {
    if (buffer.length === 0) return;
    const content = buffer.map((seg) => seg.text).join(' ').trim();
    if (!content) return;
    chunks.push({
      chunkIndex: chunks.length,
      content,
      tokenCount: estimateTokens(content),
      pageNumber: buffer[0].pageNumber,
      pageEnd: buffer[buffer.length - 1].pageNumber,
      sectionHeading: buffer.find((seg) => seg.heading)?.heading ?? null,
    });
  };

  for (const seg of segments) {
    const segTokens = estimateTokens(seg.text);
    if (buffer.length > 0 && bufferTokens + segTokens > chunkSizeTokens) {
      flush();
      const overlap: Segment[] = [];
      let overlapTokens = 0;
      for (let i = buffer.length - 1; i >= 0; i -= 1) {
        const prev = buffer[i];
        const t = estimateTokens(prev.text);
        if (overlap.length > 0 && overlapTokens + t > chunkOverlapTokens) break;
        overlap.unshift(prev);
        overlapTokens += t;
      }
      buffer = overlap;
      bufferTokens = overlapTokens;
    }
    buffer.push(seg);
    bufferTokens += segTokens;
  }

  flush();
  return chunks;
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (!a.length || a.length !== b.length) return 0;
  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    const x = a[i];
    const y = b[i];
    dot += x * y;
    normA += x * x;
    normB += y * y;
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  if (denom === 0 || !Number.isFinite(denom)) return 0;
  return Math.max(-1, Math.min(1, dot / denom));
}

export function tokenizeForSearch(text: string): string[] {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok.length >= 2 && !STOP_WORDS.has(tok));
}

export function lexicalSimilarityScore(queryTokens: string[], content: string): number {
  if (queryTokens.length === 0) return 0;
  const docTokens = tokenizeForSearch(content);
  if (docTokens.length === 0) return 0;

  const docFreq = new Map<string, number>();
  for (const t of docTokens) {
    docFreq.set(t, (docFreq.get(t) ?? 0) + 1);
  }

  const uniqueQuery = Array.from(new Set(queryTokens));
  let matched = 0;
  let tfWeight = 0;

  for (const q of uniqueQuery) {
    const count = docFreq.get(q) ?? 0;
    if (count > 0) {
      matched += 1;
      // Smooth TF saturation similar to BM25 term component.
      tfWeight += (count * 2.2) / (count + 1.2 * (0.25 + 0.75 * (docTokens.length / 220)));
    }
  }

  const coverage = matched / uniqueQuery.length;
  const normalizedTf = Math.min(1, tfWeight / Math.max(uniqueQuery.length * 1.4, 1));
  return Math.min(0.99, Number((0.55 * coverage + 0.45 * normalizedTf).toFixed(4)));
}

/**
 * Ranks chunks using vector cosine similarity when embeddings are present,
 * blended with lexical BM25-style scoring, or cleanly falling back to lexical retrieval.
 */
export function rankChunks(params: {
  query: string;
  queryEmbedding?: number[];
  chunks: SearchableChunk[];
  topK?: number;
  minSimilarity?: number;
}): RankedChunkResult[] {
  const { query, queryEmbedding, chunks, topK = 6, minSimilarity = 0.08 } = params;
  const queryTokens = tokenizeForSearch(query);

  const scored = chunks.map((chunk) => {
    const lex = lexicalSimilarityScore(queryTokens, `${chunk.sectionHeading ?? ''} ${chunk.content}`);
    const hasVectors =
      Array.isArray(queryEmbedding) &&
      queryEmbedding.length > 0 &&
      Array.isArray(chunk.embedding) &&
      chunk.embedding.length === queryEmbedding.length;

    if (hasVectors) {
      const vec = Math.max(0, cosineSimilarity(queryEmbedding, chunk.embedding!));
      const combined = Number((0.78 * vec + 0.22 * lex).toFixed(4));
      return {
        chunk,
        similarityScore: combined,
        retrievalMethod: 'hybrid' as const,
      };
    }

    return {
      chunk,
      similarityScore: lex,
      retrievalMethod: 'lexical' as const,
    };
  });

  const filtered = scored
    .filter((entry) => entry.similarityScore >= minSimilarity)
    .sort((a, b) => b.similarityScore - a.similarityScore)
    .slice(0, topK);

  return filtered.map((entry, idx) => ({
    ...entry.chunk,
    index: idx + 1,
    similarityScore: entry.similarityScore,
    retrievalMethod: entry.retrievalMethod,
  }));
}

/**
 * Strips any fabricated, duplicate, or out-of-range citation indices returned by an LLM.
 */
export function sanitizeCitedIndices(rawIndices: number[], validIndices: Set<number>): number[] {
  const seen = new Set<number>();
  const clean: number[] = [];
  for (const idx of rawIndices) {
    if (Number.isInteger(idx) && validIndices.has(idx) && !seen.has(idx)) {
      seen.add(idx);
      clean.push(idx);
    }
  }
  return clean.sort((a, b) => a - b);
}

/**
 * Wraps retrieved document passages in explicit untrusted-data XML delimiters
 * to harden RAG prompts against indirect prompt injection.
 */
export function buildEvidenceContext(chunks: RankedChunkResult[]): string {
  return chunks
    .map((chunk) => {
      const safeTitle = chunk.documentTitle.replace(/"/g, "'");
      const safeHeading = (chunk.sectionHeading ?? '').replace(/"/g, "'");
      return `<document_evidence index="${chunk.index}" document="${safeTitle}" page="${chunk.pageNumber}" section="${safeHeading}">\n${chunk.content}\n</document_evidence>`;
    })
    .join('\n\n');
}
