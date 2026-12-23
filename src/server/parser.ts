import mammoth from 'mammoth';
import path from 'node:path';
import { extractText, getDocumentProxy } from 'unpdf';
import { extractHeadingsFromText } from '../shared/ragEngine';
import type { DocumentType, ExtractedPage } from '../shared/types';

export interface ParsedDocumentOutput {
  documentType: DocumentType;
  mimeType: string;
  title: string | null;
  author: string | null;
  paginationSource: 'physical' | 'logical';
  needsOcr: boolean;
  warnings: string[];
  pages: ExtractedPage[];
  pageCount: number;
  wordCount: number;
}

const MIME_BY_EXT: Record<string, { type: DocumentType; mime: string }> = {
  '.pdf': { type: 'PDF', mime: 'application/pdf' },
  '.docx': {
    type: 'DOCX',
    mime: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  },
  '.txt': { type: 'TXT', mime: 'text/plain' },
  '.md': { type: 'MD', mime: 'text/markdown' },
};

export function detectAndValidateFileType(
  buffer: Buffer,
  originalFileName: string
): { documentType: DocumentType; mimeType: string; extension: string } {
  const ext = path.extname(originalFileName).toLowerCase();
  const entry = MIME_BY_EXT[ext];
  if (!entry) {
    throw new Error('Unsupported file format. Upload PDF, DOCX, TXT, or MD files.');
  }

  if (buffer.length === 0) {
    throw new Error('Uploaded file is empty.');
  }

  if (entry.type === 'PDF') {
    const sig = buffer.subarray(0, 5).toString('ascii');
    if (sig !== '%PDF-') {
      throw new Error('File contents do not match a valid PDF signature.');
    }
  } else if (entry.type === 'DOCX') {
    const isZip =
      buffer.length >= 4 &&
      buffer[0] === 0x50 &&
      buffer[1] === 0x4b &&
      buffer[2] === 0x03 &&
      buffer[3] === 0x04;
    if (!isZip) {
      throw new Error('File contents do not match a valid DOCX signature.');
    }
  }

  return {
    documentType: entry.type,
    mimeType: entry.mime,
    extension: ext.slice(1),
  };
}

function countWords(text: string): number {
  const t = text.trim();
  return t ? t.split(/\s+/).length : 0;
}

export async function parseDocumentBuffer(
  buffer: Buffer,
  documentType: DocumentType,
  mimeType: string
): Promise<ParsedDocumentOutput> {
  if (documentType === 'PDF') {
    const uint8 = new Uint8Array(buffer);
    const pdf = await getDocumentProxy(uint8);
    const result = await extractText(pdf, { mergePages: false });
    const rawPages = Array.isArray(result.text) ? result.text : [String(result.text ?? '')];

    let totalChars = 0;
    let totalWords = 0;
    const pages: ExtractedPage[] = rawPages.map((raw, idx) => {
      const text = raw.replace(/\x00/g, '').trim();
      const words = countWords(text);
      totalChars += text.length;
      totalWords += words;
      return {
        pageNumber: idx + 1,
        text,
        wordCount: words,
        headings: extractHeadingsFromText(text),
      };
    });

    if (pages.length === 0) {
      throw new Error('PDF contains zero readable pages.');
    }

    const avgChars = totalChars / Math.max(pages.length, 1);
    const needsOcr = avgChars < 25;
    const warnings = needsOcr
      ? ['Low selectable text density detected. This PDF may be scanned and require OCR.']
      : [];

    return {
      documentType,
      mimeType,
      title: null,
      author: null,
      paginationSource: 'physical',
      needsOcr,
      warnings,
      pages,
      pageCount: pages.length,
      wordCount: totalWords,
    };
  }

  if (documentType === 'DOCX') {
    const extracted = await mammoth.extractRawText({ buffer });
    const cleaned = extracted.value.replace(/\x00/g, '').trim();
    if (!cleaned) {
      throw new Error('DOCX contains no extractable text.');
    }
    const words = countWords(cleaned);
    return {
      documentType,
      mimeType,
      title: null,
      author: null,
      paginationSource: 'logical',
      needsOcr: false,
      warnings: extracted.messages?.length
        ? extracted.messages.slice(0, 3).map((m) => m.message)
        : [],
      pages: [
        {
          pageNumber: 1,
          text: cleaned,
          wordCount: words,
          headings: extractHeadingsFromText(cleaned),
        },
      ],
      pageCount: 1,
      wordCount: words,
    };
  }

  // TXT / MD split logically on form-feeds or ~500-word sections for comfortable reading.
  const rawText = buffer.toString('utf-8').replace(/\x00/g, '').trim();
  if (!rawText) {
    throw new Error('Text file contains no readable content.');
  }

  const sections = rawText.includes('\f')
    ? rawText.split('\f').map((s) => s.trim()).filter(Boolean)
    : rawText.split(/\n(?=#\s|##\s)/).map((s) => s.trim()).filter(Boolean);

  const pages: ExtractedPage[] = (sections.length > 0 ? sections : [rawText]).map((sec, idx) => ({
    pageNumber: idx + 1,
    text: sec,
    wordCount: countWords(sec),
    headings: extractHeadingsFromText(sec.replace(/^#+\s*/gm, '')),
  }));

  const wordCount = pages.reduce((sum, p) => sum + p.wordCount, 0);

  return {
    documentType,
    mimeType,
    title: null,
    author: null,
    paginationSource: 'logical',
    needsOcr: false,
    warnings: [],
    pages,
    pageCount: pages.length,
    wordCount,
  };
}
