import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Download,
  Play,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { ConfirmDialog } from '../components/ConfirmDialog';
import { api } from '../lib/api';
import { formatRelativeTime } from '../lib/format';
import { DEFAULT_SCORING_WEIGHTS } from '../shared/resumeScorer';
import type { DocumentRecord, ResumeAnalysisRecord, ScoringWeights } from '../shared/types';

interface ResumeAnalyzerViewProps {
  workspaceId: string;
  onNotify: (tone: 'success' | 'error' | 'info', text: string) => void;
}

const WEIGHT_LABELS: Array<{ key: keyof ScoringWeights; label: string }> = [
  { key: 'technicalSkills', label: 'Technical skills' },
  { key: 'experience', label: 'Experience' },
  { key: 'projectRelevance', label: 'Project relevance' },
  { key: 'education', label: 'Education & certs' },
  { key: 'resumeQuality', label: 'Resume quality' },
];

function ScoreGauge({ score }: { score: number }) {
  const clamped = Math.max(0, Math.min(100, score));
  const r = 46;
  const circumference = 2 * Math.PI * r;
  const offset = circumference - (clamped / 100) * circumference;
  const stroke =
    clamped >= 75 ? 'var(--cx-accent)' : clamped >= 50 ? 'var(--cx-primary)' : 'var(--cx-warning)';

  return (
    <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
      <svg className="h-28 w-28 -rotate-90" viewBox="0 0 112 112" aria-hidden="true">
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke="var(--cx-elevated)"
          strokeWidth="9"
        />
        <circle
          cx="56"
          cy="56"
          r={r}
          fill="none"
          stroke={stroke}
          strokeWidth="9"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={offset}
          style={{ transition: 'stroke-dashoffset 500ms ease-out' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="font-mono text-2xl font-bold text-cx-text tabular-nums">
          {clamped.toFixed(0)}%
        </span>
        <span className="text-[10px] font-medium text-cx-muted uppercase">Match</span>
      </div>
    </div>
  );
}

export function ResumeAnalyzerView({ workspaceId, onNotify }: ResumeAnalyzerViewProps) {
  const [documents, setDocuments] = useState<DocumentRecord[]>([]);
  const [analyses, setAnalyses] = useState<ResumeAnalysisRecord[]>([]);
  const [selectedAnalysis, setSelectedAnalysis] = useState<ResumeAnalysisRecord | null>(null);
  const [loading, setLoading] = useState(true);

  const [sourceMode, setSourceMode] = useState<'document' | 'paste'>('document');
  const [resumeDocumentId, setResumeDocumentId] = useState<string>('');
  const [resumeTitle, setResumeTitle] = useState('');
  const [resumeText, setResumeText] = useState('');
  const [jobTitle, setJobTitle] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [jobDescription, setJobDescription] = useState('');
  const [enhanceWithAi, setEnhanceWithAi] = useState(false);

  const [showWeights, setShowWeights] = useState(false);
  const [weights, setWeights] = useState<ScoringWeights>({ ...DEFAULT_SCORING_WEIGHTS });
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [deleteTarget, setDeleteTarget] = useState<ResumeAnalysisRecord | null>(null);
  const [deleting, setDeleting] = useState(false);

  const loadData = useCallback(async () => {
    setLoading(true);
    try {
      const [dRes, aRes] = await Promise.all([api.listDocuments(), api.listAnalyses()]);
      setDocuments(dRes.documents);
      setAnalyses(aRes.analyses);
      if (aRes.analyses.length > 0) {
        setSelectedAnalysis((prev) =>
          prev && aRes.analyses.some((x) => x.id === prev.id) ? prev : aRes.analyses[0]
        );
      } else {
        setSelectedAnalysis(null);
      }
      if (dRes.documents.length > 0) {
        const resumeLike = dRes.documents.find((d) =>
          d.title.toLowerCase().includes('resume')
        );
        setResumeDocumentId((prev) => prev || resumeLike?.id || dRes.documents[0].id);
      }
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to load resume analyzer data.');
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    loadData();
  }, [workspaceId, loadData]);

  const weightSum = Math.round(
    (weights.technicalSkills +
      weights.experience +
      weights.projectRelevance +
      weights.education +
      weights.resumeQuality) *
      100
  );

  const handleAnalyze = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    if (showWeights && weightSum !== 100) {
      setFormError(`Scoring weights must total 100% (currently ${weightSum}%).`);
      return;
    }
    setSubmitting(true);
    try {
      const res = await api.analyzeResume({
        resumeDocumentId: sourceMode === 'document' ? resumeDocumentId || null : null,
        resumeText: sourceMode === 'paste' ? resumeText : undefined,
        resumeTitle: sourceMode === 'paste' ? resumeTitle.trim() || 'Pasted Resume' : undefined,
        jobTitle: jobTitle.trim(),
        companyName: companyName.trim() || undefined,
        targetRole: jobTitle.trim(),
        jobDescription: jobDescription.trim(),
        weights,
        enhanceWithAi,
      });
      setAnalyses((prev) => [res.analysis, ...prev]);
      setSelectedAnalysis(res.analysis);
      if (res.aiWarning) {
        onNotify('info', `Deterministic score saved. AI enhancement skipped: ${res.aiWarning}`);
      } else {
        onNotify('success', `Scored ${res.analysis.overallScore.toFixed(1)}% for ${res.analysis.jobTitle}.`);
      }
    } catch (err) {
      setFormError((err as Error).message || 'Analysis failed.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await api.deleteAnalysis(deleteTarget.id);
      const remaining = analyses.filter((a) => a.id !== deleteTarget.id);
      setAnalyses(remaining);
      if (selectedAnalysis?.id === deleteTarget.id) {
        setSelectedAnalysis(remaining[0] ?? null);
      }
      setDeleteTarget(null);
      onNotify('success', 'Resume analysis deleted.');
    } catch (err) {
      onNotify('error', (err as Error).message || 'Failed to delete analysis.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="mx-auto max-w-7xl space-y-6 p-4 lg:p-6">
      <div>
        <h2 className="text-xl font-bold tracking-tight text-cx-text">Explainable Resume Analyzer</h2>
        <p className="mt-1 text-sm text-cx-text-secondary">
          Compare a resume against any job description using deterministic, transparent 5-factor scoring with optional Gemini coaching.
        </p>
      </div>

      <div className="grid gap-6 lg:grid-cols-12">
        {/* Left: Input Form + History */}
        <div className="space-y-5 lg:col-span-5">
          <form
            onSubmit={handleAnalyze}
            className="space-y-4 rounded-xl border border-cx-border bg-cx-card p-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-cx-text">New analysis</h3>
              <div className="flex rounded-md border border-cx-border bg-cx-surface p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setSourceMode('document')}
                  className={`rounded px-2 py-1 font-medium ${
                    sourceMode === 'document' ? 'bg-cx-card text-cx-text' : 'text-cx-muted'
                  }`}
                >
                  Workspace doc
                </button>
                <button
                  type="button"
                  onClick={() => setSourceMode('paste')}
                  className={`rounded px-2 py-1 font-medium ${
                    sourceMode === 'paste' ? 'bg-cx-card text-cx-text' : 'text-cx-muted'
                  }`}
                >
                  Paste text
                </button>
              </div>
            </div>

            {sourceMode === 'document' ? (
              <div>
                <label htmlFor="ra-doc" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                  Select resume document
                </label>
                <select
                  id="ra-doc"
                  value={resumeDocumentId}
                  onChange={(e) => setResumeDocumentId(e.target.value)}
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                >
                  {documents.length === 0 ? (
                    <option value="">No documents uploaded yet</option>
                  ) : (
                    documents.map((doc) => (
                      <option key={doc.id} value={doc.id}>
                        {doc.title} ({doc.documentType})
                      </option>
                    ))
                  )}
                </select>
              </div>
            ) : (
              <div className="space-y-3">
                <input
                  type="text"
                  value={resumeTitle}
                  onChange={(e) => setResumeTitle(e.target.value)}
                  placeholder="Candidate / Resume label"
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                />
                <textarea
                  rows={5}
                  required
                  value={resumeText}
                  onChange={(e) => setResumeText(e.target.value)}
                  placeholder="Paste full resume text..."
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                />
              </div>
            )}

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="ra-job" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                  Job title
                </label>
                <input
                  id="ra-job"
                  type="text"
                  required
                  value={jobTitle}
                  onChange={(e) => setJobTitle(e.target.value)}
                  placeholder="Senior Backend Engineer"
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="ra-co" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                  Company (optional)
                </label>
                <input
                  id="ra-co"
                  type="text"
                  value={companyName}
                  onChange={(e) => setCompanyName(e.target.value)}
                  placeholder="Northstar Systems"
                  className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
                />
              </div>
            </div>

            <div>
              <label htmlFor="ra-jd" className="mb-1 block text-xs font-medium text-cx-text-secondary">
                Job description
              </label>
              <textarea
                id="ra-jd"
                rows={5}
                required
                minLength={20}
                value={jobDescription}
                onChange={(e) => setJobDescription(e.target.value)}
                placeholder="Paste required skills, responsibilities, and qualifications..."
                className="w-full rounded-lg border border-cx-border bg-cx-surface px-3 py-2 text-sm text-cx-text focus:border-cx-primary focus:outline-none"
              />
            </div>

            {/* Configurable Weights */}
            <div className="rounded-lg border border-cx-border bg-cx-surface px-3 py-2">
              <button
                type="button"
                onClick={() => setShowWeights((v) => !v)}
                className="flex w-full items-center justify-between text-xs font-medium text-cx-text-secondary hover:text-cx-text"
              >
                <span className="inline-flex items-center gap-1.5">
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Scoring weights ({weightSum}%)
                </span>
                {showWeights ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
              </button>
              {showWeights && (
                <div className="mt-3 space-y-2 border-t border-cx-border pt-3">
                  {WEIGHT_LABELS.map(({ key, label }) => {
                    const pct = Math.round(weights[key] * 100);
                    return (
                      <div key={key} className="flex items-center gap-3 text-xs">
                        <span className="w-32 shrink-0 text-cx-text-secondary">{label}</span>
                        <input
                          type="range"
                          min={0}
                          max={60}
                          step={5}
                          value={pct}
                          onChange={(e) =>
                            setWeights((prev) => ({
                              ...prev,
                              [key]: Number(e.target.value) / 100,
                            }))
                          }
                          className="flex-1 accent-cx-primary"
                        />
                        <span className="w-9 text-right font-mono text-cx-text tabular-nums">
                          {pct}%
                        </span>
                      </div>
                    );
                  })}
                  <div className={`text-right font-mono text-[11px] tabular-nums ${weightSum === 100 ? 'text-cx-accent' : 'text-cx-danger'}`}>
                    Total: {weightSum}%
                  </div>
                </div>
              )}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-xs text-cx-text-secondary">
              <input
                type="checkbox"
                checked={enhanceWithAi}
                onChange={(e) => setEnhanceWithAi(e.target.checked)}
                className="rounded border-cx-border accent-cx-primary"
              />
              Enhance recommendations & interview questions with Gemini
            </label>

            {formError && (
              <div className="rounded-lg border border-cx-danger/30 bg-cx-danger-soft px-3 py-2 text-xs text-cx-danger">
                {formError}
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || (sourceMode === 'document' && !resumeDocumentId)}
              className="flex w-full items-center justify-center gap-2 rounded-lg bg-cx-primary px-4 py-2.5 text-sm font-semibold text-cx-primary-contrast transition-colors hover:bg-cx-primary-hover disabled:opacity-50"
            >
              <Play className="h-4 w-4" />
              {submitting ? 'Calculating score...' : 'Run explainable analysis'}
            </button>
          </form>

          {/* Saved History */}
          <section className="rounded-xl border border-cx-border bg-cx-card">
            <div className="border-b border-cx-border px-4 py-3 text-xs font-semibold tracking-wider text-cx-muted uppercase">
              Saved reports ({analyses.length})
            </div>
            <div className="max-h-72 divide-y divide-cx-border overflow-y-auto">
              {loading ? (
                <div className="p-4">
                  <div className="cx-skeleton h-12 w-full" />
                </div>
              ) : analyses.length === 0 ? (
                <p className="px-4 py-6 text-center text-xs text-cx-muted">No saved analyses yet.</p>
              ) : (
                analyses.map((item) => {
                  const active = selectedAnalysis?.id === item.id;
                  return (
                    <div
                      key={item.id}
                      className={`flex items-center justify-between gap-2 px-4 py-3 transition-colors ${
                        active ? 'bg-cx-primary-soft/60' : 'hover:bg-cx-elevated/40'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => setSelectedAnalysis(item)}
                        className="min-w-0 flex-1 text-left"
                      >
                        <div className="truncate text-sm font-medium text-cx-text">
                          {item.jobTitle}
                        </div>
                        <div className="mt-0.5 truncate text-xs text-cx-muted">
                          {item.resumeTitle} · {formatRelativeTime(item.createdAt)}
                        </div>
                      </button>
                      <span className="shrink-0 font-mono text-xs font-semibold text-cx-primary tabular-nums">
                        {item.overallScore.toFixed(1)}%
                      </span>
                      <button
                        type="button"
                        onClick={() => setDeleteTarget(item)}
                        className="rounded p-1 text-cx-muted hover:bg-cx-danger-soft hover:text-cx-danger"
                        aria-label={`Delete analysis for ${item.jobTitle}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  );
                })
              )}
            </div>
          </section>
        </div>

        {/* Right: Detailed Explainable Report */}
        <div className="lg:col-span-7">
          {!selectedAnalysis ? (
            <div className="flex h-full min-h-[360px] flex-col items-center justify-center rounded-xl border border-cx-border bg-cx-card p-8 text-center">
              <p className="text-sm font-medium text-cx-text">No analysis selected</p>
              <p className="mt-1 text-xs text-cx-muted">
                Run a resume comparison on the left to inspect its weighted rubric, skill gaps, and PDF report.
              </p>
            </div>
          ) : (
            <div className="space-y-5 rounded-xl border border-cx-border bg-cx-card p-5 lg:p-6">
              {/* Summary Header */}
              <div className="flex flex-col gap-4 border-b border-cx-border pb-5 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex min-w-0 flex-1 items-center gap-4">
                  <ScoreGauge score={selectedAnalysis.overallScore} />
                  <div className="min-w-0 flex-1">
                    <h3 className="text-lg font-bold text-cx-text">{selectedAnalysis.jobTitle}</h3>
                    <p className="truncate text-sm text-cx-text-secondary">
                      {selectedAnalysis.resumeTitle}
                      {selectedAnalysis.companyName ? ` · ${selectedAnalysis.companyName}` : ''}
                    </p>
                    <p className="mt-1 font-mono text-[11px] text-cx-muted">
                      {selectedAnalysis.aiEnhanced ? 'Deterministic + Gemini guidance' : 'Deterministic rubric'} ·{' '}
                      {selectedAnalysis.extractedResumeData.wordCount} words
                      {selectedAnalysis.extractedResumeData.estimatedYearsExperience != null
                        ? ` · ~${selectedAnalysis.extractedResumeData.estimatedYearsExperience}y exp`
                        : ''}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    api
                      .downloadResumeReport(selectedAnalysis.id, selectedAnalysis.jobTitle)
                      .catch((e) => onNotify('error', (e as Error).message))
                  }
                  className="inline-flex shrink-0 items-center gap-2 rounded-lg border border-cx-border bg-cx-surface px-3.5 py-2 text-xs font-semibold text-cx-text transition-colors hover:bg-cx-elevated"
                >
                  <Download className="h-3.5 w-3.5 text-cx-primary" />
                  Export PDF
                </button>
              </div>

              {/* 5-Factor Breakdown */}
              <section>
                <h4 className="text-xs font-semibold tracking-wider text-cx-muted uppercase">
                  Weighted factor breakdown
                </h4>
                <div className="mt-3 space-y-3.5">
                  {selectedAnalysis.scoreExplanation.map((factor) => (
                    <div key={factor.key}>
                      <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                        <span className="font-semibold text-cx-text">
                          {factor.label}{' '}
                          <span className="font-mono font-normal text-cx-muted">
                            ({Math.round(factor.weight * 100)}%)
                          </span>
                        </span>
                        <span className="font-mono text-cx-text tabular-nums">
                          {factor.score.toFixed(1)}% · +{factor.weightedContribution.toFixed(1)} pts
                        </span>
                      </div>
                      <div className="mt-1.5 h-2 overflow-hidden rounded-full bg-cx-elevated">
                        <div
                          className="h-full rounded-full bg-cx-primary"
                          style={{ width: `${Math.min(100, Math.max(0, factor.score))}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] leading-relaxed text-cx-text-secondary">
                        {factor.rationale}
                      </p>
                      <p className="font-mono text-[10px] text-cx-muted">{factor.formula}</p>
                    </div>
                  ))}
                </div>
              </section>

              {/* Keywords */}
              <div className="grid gap-4 border-t border-cx-border pt-5 sm:grid-cols-2">
                <div>
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-cx-accent uppercase">
                    <CheckCircle2 className="h-3.5 w-3.5" />
                    Matched skills ({selectedAnalysis.keywordAnalysis.matchedKeywords.length})
                  </h4>
                  <p className="mt-2 text-sm leading-relaxed text-cx-text">
                    {selectedAnalysis.keywordAnalysis.matchedKeywords.join(' · ') || 'None detected'}
                  </p>
                </div>
                <div>
                  <h4 className="flex items-center gap-1.5 text-xs font-semibold text-cx-danger uppercase">
                    <AlertCircle className="h-3.5 w-3.5" />
                    Missing skills ({selectedAnalysis.keywordAnalysis.missingKeywords.length})
                  </h4>
                  <p className="mt-2 text-sm leading-relaxed text-cx-text">
                    {selectedAnalysis.keywordAnalysis.missingKeywords.join(' · ') || 'All required keywords matched'}
                  </p>
                </div>
              </div>

              {/* Recommendations & Interview Questions */}
              <div className="grid gap-5 border-t border-cx-border pt-5 md:grid-cols-2">
                <section>
                  <h4 className="text-xs font-semibold tracking-wider text-cx-muted uppercase">
                    ATS recommendations
                  </h4>
                  <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-cx-text-secondary">
                    {selectedAnalysis.recommendations.map((rec, i) => (
                      <li key={i}>{rec}</li>
                    ))}
                  </ul>
                </section>
                <section>
                  <h4 className="text-xs font-semibold tracking-wider text-cx-muted uppercase">
                    Interview questions
                  </h4>
                  <ul className="mt-2.5 list-disc space-y-1.5 pl-4 text-xs leading-relaxed text-cx-text-secondary">
                    {selectedAnalysis.interviewQuestions.map((q, i) => (
                      <li key={i}>{q}</li>
                    ))}
                  </ul>
                </section>
              </div>

              <p className="border-t border-cx-border pt-4 text-[11px] leading-relaxed text-cx-muted">
                {selectedAnalysis.disclaimer}
              </p>
            </div>
          )}
        </div>
      </div>

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete resume analysis?"
        description={`Remove the report for "${deleteTarget?.jobTitle}"? This cannot be undone.`}
        confirmLabel="Delete report"
        destructive
        loading={deleting}
        onConfirm={handleDelete}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  );
}
