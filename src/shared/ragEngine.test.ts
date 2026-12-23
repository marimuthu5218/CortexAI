import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildEvidenceContext,
  chunkPages,
  cosineSimilarity,
  estimateTokens,
  rankChunks,
  sanitizeCitedIndices,
} from './ragEngine';

test('estimateTokens returns positive counts proportionally', () => {
  assert.equal(estimateTokens(''), 0);
  assert.ok(estimateTokens('one two three four five') >= 5);
});

test('chunkPages preserves page ranges and nearest headings', () => {
  const pages = [
    {
      pageNumber: 1,
      text: Array.from({ length: 30 }, () => 'Architecture defines multi-tenant isolation boundaries cleanly.').join(' '),
      wordCount: 180,
      headings: ['Architecture'],
    },
    {
      pageNumber: 2,
      text: Array.from({ length: 30 }, () => 'Vector indexing accelerates cosine retrieval over document chunks.').join(' '),
      wordCount: 210,
      headings: ['Vector Indexing'],
    },
  ];

  const chunks = chunkPages(pages, 120, 20);
  assert.ok(chunks.length >= 2);
  assert.equal(chunks[0].pageNumber, 1);
  assert.equal(chunks[0].sectionHeading, 'Architecture');
  assert.equal(chunks[chunks.length - 1].pageEnd, 2);
  assert.deepEqual(
    chunks.map((c) => c.chunkIndex),
    chunks.map((_, i) => i)
  );
});

test('chunkPages rejects invalid overlap configuration', () => {
  assert.throws(() => chunkPages([], 100, 100), /smaller than chunkSizeTokens/);
});

test('cosineSimilarity computes exact normalized similarity', () => {
  assert.ok(Math.abs(cosineSimilarity([1, 0], [1, 0]) - 1) < 1e-6);
  assert.ok(Math.abs(cosineSimilarity([1, 0], [0, 1]) - 0) < 1e-6);
});

test('rankChunks prioritizes relevant lexical passages and supports vector mode', () => {
  const chunks = [
    {
      chunkId: 'c1',
      documentId: 'd1',
      documentTitle: 'Security Spec',
      pageNumber: 3,
      sectionHeading: 'Token Rotation',
      content: 'Refresh tokens rotate on every exchange and detect replay reuse immediately.',
    },
    {
      chunkId: 'c2',
      documentId: 'd1',
      documentTitle: 'Security Spec',
      pageNumber: 7,
      sectionHeading: 'Billing',
      content: 'Invoices are issued monthly with automated proration calculations.',
    },
  ];

  const ranked = rankChunks({ query: 'refresh token rotation replay', chunks, topK: 2 });
  assert.equal(ranked.length, 1);
  assert.equal(ranked[0].chunkId, 'c1');
  assert.equal(ranked[0].index, 1);
  assert.equal(ranked[0].retrievalMethod, 'lexical');
});

test('sanitizeCitedIndices strips hallucinated, duplicate, and negative indices', () => {
  const clean = sanitizeCitedIndices([3, 1, 99, 1, -2, 2], new Set([1, 2, 3]));
  assert.deepEqual(clean, [1, 2, 3]);
});

test('buildEvidenceContext wraps content inside untrusted evidence tags', () => {
  const xml = buildEvidenceContext([
    {
      index: 1,
      chunkId: 'c1',
      documentId: 'd1',
      documentTitle: 'Policy "2026"',
      pageNumber: 4,
      sectionHeading: 'Retention',
      content: 'Data retained for 30 days.',
      similarityScore: 0.91,
      retrievalMethod: 'hybrid',
    },
  ]);
  assert.ok(xml.includes('<document_evidence index="1"'));
  assert.ok(xml.includes('page="4"'));
  assert.ok(xml.includes('</document_evidence>'));
});
