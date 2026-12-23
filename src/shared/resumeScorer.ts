import type { FactorExplanation, ResumeSkillItem, ScoringWeights } from './types';

export const DEFAULT_SCORING_WEIGHTS: ScoringWeights = {
  technicalSkills: 0.4,
  experience: 0.25,
  projectRelevance: 0.15,
  education: 0.1,
  resumeQuality: 0.1,
};

export const RESUME_SCORING_DISCLAIMER =
  'This match score is computed deterministically from transparent weighted criteria (skill overlap, experience alignment, project relevance, education/certifications, and resume completeness). It does not represent a proprietary ATS vendor score, infer protected personal attributes, or predict hiring outcomes.';

const SKILL_ALIASES: Record<string, string[]> = {
  Python: ['python', 'py'],
  TypeScript: ['typescript', 'ts'],
  JavaScript: ['javascript', 'js', 'ecmascript'],
  Angular: ['angular', 'angularjs'],
  React: ['react', 'reactjs', 'react.js'],
  'Next.js': ['next.js', 'nextjs'],
  'Node.js': ['node.js', 'nodejs', 'node'],
  Express: ['express', 'express.js', 'expressjs'],
  FastAPI: ['fastapi'],
  Django: ['django'],
  Flask: ['flask'],
  PostgreSQL: ['postgresql', 'postgres', 'psql'],
  pgvector: ['pgvector'],
  MongoDB: ['mongodb', 'mongo'],
  Redis: ['redis'],
  MySQL: ['mysql'],
  SQL: ['sql'],
  Docker: ['docker', 'dockerfile'],
  Kubernetes: ['kubernetes', 'k8s'],
  AWS: ['aws', 'amazon web services'],
  GCP: ['gcp', 'google cloud'],
  Azure: ['azure'],
  Terraform: ['terraform'],
  'CI/CD': ['ci/cd', 'github actions', 'gitlab ci', 'jenkins'],
  Git: ['git', 'github', 'gitlab'],
  GraphQL: ['graphql'],
  'REST API': ['rest api', 'restful', 'rest apis'],
  Prisma: ['prisma'],
  BullMQ: ['bullmq'],
  'Socket.IO': ['socket.io', 'websockets', 'websocket'],
  'Tailwind CSS': ['tailwind', 'tailwindcss', 'tailwind css'],
  Java: ['java'],
  'Spring Boot': ['spring boot', 'springboot'],
  Go: ['golang'],
  'C#': ['c#', 'dotnet', '.net'],
  'Machine Learning': ['machine learning', 'ml'],
  'LLM / RAG': ['rag', 'retrieval-augmented generation', 'llm', 'langchain', 'gemini', 'openai'],
  PyTorch: ['pytorch'],
  TensorFlow: ['tensorflow'],
  'scikit-learn': ['scikit-learn', 'sklearn'],
  Pytest: ['pytest'],
  Playwright: ['playwright'],
  Linux: ['linux', 'ubuntu'],
  Nginx: ['nginx'],
};

const SECTION_PATTERNS: Record<string, RegExp> = {
  summary: /^(?:professional\s+summary|executive\s+summary|summary|profile|objective):?$/i,
  skills: /^(?:technical\s+skills|skills|technologies|core\s+competencies|tech\s+stack):?$/i,
  experience: /^(?:work\s+experience|professional\s+experience|experience|employment\s+history):?$/i,
  projects: /^(?:projects|key\s+projects|selected\s+projects|notable\s+projects):?$/i,
  education: /^(?:education|academic\s+background):?$/i,
  certifications: /^(?:certifications|certificates|licenses):?$/i,
};

const ACTION_VERBS = [
  'architected', 'built', 'designed', 'developed', 'implemented', 'improved',
  'launched', 'led', 'migrated', 'optimized', 'reduced', 'scaled', 'automated',
  'delivered', 'engineered', 'integrated', 'streamlined', 'deployed',
];

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function buildSkillRegex(alias: string): RegExp {
  const escaped = escapeRegex(alias);
  return new RegExp(`(?<![a-z0-9])${escaped}(?![a-z0-9])`, 'i');
}

export function extractSkillsWithEvidence(text: string): Map<string, string> {
  const found = new Map<string, string>();
  for (const [canonical, aliases] of Object.entries(SKILL_ALIASES)) {
    for (const alias of aliases) {
      const match = buildSkillRegex(alias).exec(text);
      if (match && match.index !== undefined) {
        const start = Math.max(0, match.index - 28);
        const end = Math.min(text.length, match.index + match[0].length + 40);
        const snippet = text.slice(start, end).replace(/\s+/g, ' ').trim();
        found.set(canonical, snippet);
        break;
      }
    }
  }
  return found;
}

export function splitResumeSections(text: string): Record<string, string> {
  const sections: Record<string, string[]> = { general: [] };
  let current = 'general';

  for (const rawLine of text.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (trimmed.length > 0 && trimmed.length <= 45) {
      const matchedKey = Object.entries(SECTION_PATTERNS).find(([, pattern]) =>
        pattern.test(trimmed)
      )?.[0];
      if (matchedKey) {
        current = matchedKey;
        if (!sections[current]) sections[current] = [];
        continue;
      }
    }
    if (!sections[current]) sections[current] = [];
    sections[current].push(rawLine);
  }

  return Object.fromEntries(
    Object.entries(sections).map(([k, lines]) => [k, lines.join('\n').trim()])
  );
}

export function extractYearsExperience(text: string): number | null {
  const regex = /(\d{1,2})\+?\s*(?:years?|yrs?)\b/gi;
  let maxYears: number | null = null;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const val = Number.parseInt(match[1], 10);
    if (Number.isFinite(val) && val >= 0 && val <= 45) {
      maxYears = maxYears === null ? val : Math.max(maxYears, val);
    }
  }
  return maxYears;
}

export function extractContactSummary(text: string) {
  const email = /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/.exec(text)?.[0] ?? null;
  const phone = /(?:\+?\d[\d\s\-().]{8,18}\d)/.exec(text)?.[0]?.trim() ?? null;
  const linkedin = /(?:https?:\/\/)?(?:www\.)?linkedin\.com\/in\/[a-zA-Z0-9\-_]+/i.exec(text)?.[0] ?? null;
  const github = /(?:https?:\/\/)?(?:www\.)?github\.com\/[a-zA-Z0-9\-_]+/i.exec(text)?.[0] ?? null;
  return { email, phone, linkedin, github };
}

export interface DeterministicResumeResult {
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
  disclaimer: string;
}

export function normalizeWeights(weights?: Partial<ScoringWeights>): ScoringWeights {
  const w: ScoringWeights = {
    technicalSkills: weights?.technicalSkills ?? DEFAULT_SCORING_WEIGHTS.technicalSkills,
    experience: weights?.experience ?? DEFAULT_SCORING_WEIGHTS.experience,
    projectRelevance: weights?.projectRelevance ?? DEFAULT_SCORING_WEIGHTS.projectRelevance,
    education: weights?.education ?? DEFAULT_SCORING_WEIGHTS.education,
    resumeQuality: weights?.resumeQuality ?? DEFAULT_SCORING_WEIGHTS.resumeQuality,
  };
  const sum = w.technicalSkills + w.experience + w.projectRelevance + w.education + w.resumeQuality;
  if (Math.abs(sum - 1) > 0.015) {
    throw new Error(`Scoring weights must sum to 100% (got ${Math.round(sum * 100)}%).`);
  }
  return w;
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}

export function analyzeResumeDeterministic(params: {
  resumeText: string;
  jobDescription: string;
  targetRole?: string;
  weights?: Partial<ScoringWeights>;
}): DeterministicResumeResult {
  const { resumeText, jobDescription, targetRole } = params;
  const w = normalizeWeights(params.weights);

  const sections = splitResumeSections(resumeText);
  const resumeSkillsMap = extractSkillsWithEvidence(resumeText);
  const jdSkillsMap = extractSkillsWithEvidence(jobDescription);
  const projectSkills = new Set(extractSkillsWithEvidence(sections.projects ?? '').keys());
  const expSkills = new Set(extractSkillsWithEvidence(sections.experience ?? '').keys());

  const jdKeys = Array.from(jdSkillsMap.keys()).sort();
  const resumeKeys = Array.from(resumeSkillsMap.keys()).sort();

  const matchedSkills: string[] = [];
  const missingSkills: string[] = [];
  const skillItems: ResumeSkillItem[] = [];

  for (const skill of jdKeys) {
    if (resumeSkillsMap.has(skill)) {
      matchedSkills.push(skill);
      skillItems.push({
        skillName: skill,
        category: 'REQUIRED',
        status: 'MATCHED',
        evidence: resumeSkillsMap.get(skill) ?? null,
        weight: 1,
      });
    } else {
      missingSkills.push(skill);
      skillItems.push({
        skillName: skill,
        category: 'REQUIRED',
        status: 'MISSING',
        evidence: null,
        weight: 1,
      });
    }
  }

  // 1. Technical skills score
  const totalJd = jdKeys.length;
  const technicalSkillsScore = totalJd > 0 ? round1((matchedSkills.length / totalJd) * 100) : 50;
  const skillsFormula =
    totalJd > 0
      ? `(${matchedSkills.length} matched / ${totalJd} required skills) × 100`
      : 'Baseline 50.0 (no canonical technical skills detected in job description)';

  // 2. Experience score
  const jdYears = extractYearsExperience(jobDescription);
  const resumeYears = extractYearsExperience(resumeText);
  const yearsRatio =
    jdYears && jdYears > 0 ? Math.min(100, ((resumeYears ?? 0) / jdYears) * 100) : 70;
  const expHits = jdKeys.filter((skill) => expSkills.has(skill)).length;
  const expOverlap = totalJd > 0 ? (expHits / totalJd) * 100 : 50;
  const experienceScore = round1(0.6 * yearsRatio + 0.4 * expOverlap);

  // 3. Project relevance score
  let projectRelevanceScore = 25;
  let projFormula = 'No dedicated Projects section detected (baseline 25)';
  if (totalJd > 0 && projectSkills.size > 0) {
    const projHits = jdKeys.filter((skill) => projectSkills.has(skill)).length;
    projectRelevanceScore = round1(Math.min(100, (projHits / totalJd) * 100));
    projFormula = `(${projHits} required skills evidenced in Projects / ${totalJd}) × 100`;
  } else if (sections.projects) {
    projectRelevanceScore = 50;
    projFormula = 'Projects section present; limited direct skill overlap (baseline 50)';
  }

  // 4. Education & certifications score
  const hasEducation =
    Boolean(sections.education) ||
    /\b(bachelor|master|b\.?sc|m\.?sc|b\.?tech|m\.?tech|ph\.?d|degree|university)\b/i.test(resumeText);
  const hasCert =
    Boolean(sections.certifications) ||
    /\b(certified|certification|aws certified|ckad|cka|pmp|azure solutions)\b/i.test(resumeText);
  const educationScore = round1(Math.min(100, (hasEducation ? 65 : 25) + (hasCert ? 35 : 0)));

  // 5. Resume quality score
  const wordCount = resumeText.trim() ? resumeText.trim().split(/\s+/).length : 0;
  const coreSections = ['summary', 'skills', 'experience', 'education'];
  const presentCore = coreSections.filter((k) => Boolean(sections[k])).length;
  const metricMatches = resumeText.match(/\b\d+(?:\.\d+)?(?:%|\+|x)\b|\$\d[\d,.]*/gi) ?? [];
  const actionHits = ACTION_VERBS.filter((verb) =>
    new RegExp(`\\b${verb}\\b`, 'i').test(resumeText)
  ).length;

  const lengthPts = wordCount >= 200 && wordCount <= 1300 ? 25 : 12;
  const sectionPts = (presentCore / 4) * 30;
  const metricPts = Math.min(25, metricMatches.length * 5);
  const verbPts = Math.min(20, actionHits * 4);
  const resumeQualityScore = round1(lengthPts + sectionPts + metricPts + verbPts);

  const scoreExplanation: FactorExplanation[] = [
    {
      key: 'technicalSkills',
      label: 'Technical Skills',
      score: technicalSkillsScore,
      weight: w.technicalSkills,
      weightedContribution: round2(technicalSkillsScore * w.technicalSkills),
      formula: skillsFormula,
      rationale: `Matched ${matchedSkills.length} of ${totalJd} canonical skills requested by the job description.`,
    },
    {
      key: 'experience',
      label: 'Relevant Experience',
      score: experienceScore,
      weight: w.experience,
      weightedContribution: round2(experienceScore * w.experience),
      formula: '0.6 × years_ratio + 0.4 × experience_skill_overlap',
      rationale: `Detected ${resumeYears !== null ? `${resumeYears} yr(s)` : 'unspecified years'} on resume vs. ${jdYears !== null ? `${jdYears} yr(s)` : 'unspecified years'} in job description; ${expHits} JD skills cited in Experience.`,
    },
    {
      key: 'projectRelevance',
      label: 'Project Relevance',
      score: projectRelevanceScore,
      weight: w.projectRelevance,
      weightedContribution: round2(projectRelevanceScore * w.projectRelevance),
      formula: projFormula,
      rationale: `${projectSkills.size} canonical technical skill(s) detected inside the Projects section.`,
    },
    {
      key: 'education',
      label: 'Education & Certifications',
      score: educationScore,
      weight: w.education,
      weightedContribution: round2(educationScore * w.education),
      formula: '65 (education present) + 35 (certifications present), max 100',
      rationale: `Education detected: ${hasEducation ? 'Yes' : 'No'}; Certifications detected: ${hasCert ? 'Yes' : 'No'}.`,
    },
    {
      key: 'resumeQuality',
      label: 'Resume Quality',
      score: resumeQualityScore,
      weight: w.resumeQuality,
      weightedContribution: round2(resumeQualityScore * w.resumeQuality),
      formula: `length(${lengthPts}) + sections(${round1(sectionPts)}) + metrics(${metricPts}) + verbs(${verbPts})`,
      rationale: `${wordCount} words, ${presentCore}/4 standard sections, ${metricMatches.length} quantified outcomes, ${actionHits} strong action verbs.`,
    },
  ];

  const overallScore = round1(
    scoreExplanation.reduce((acc, item) => acc + item.weightedContribution, 0)
  );

  const recommendations: string[] = [];
  if (missingSkills.length > 0) {
    recommendations.push(
      `Highlight hands-on exposure or relevant coursework for missing job keywords truthfully: ${missingSkills.slice(0, 6).join(', ')}.`
    );
  }
  if (metricMatches.length < 3) {
    recommendations.push(
      'Add quantified achievements (e.g., latency reduction %, throughput gain, cost saved, or team scope) to recent experience bullets.'
    );
  }
  if (presentCore < 4) {
    const missingSec = coreSections.filter((s) => !sections[s]).join(', ');
    recommendations.push(`Include clearly labeled standard sections: ${missingSec}.`);
  }
  if (!sections.projects) {
    recommendations.push(
      'Add a concise Projects section linking specific architecture choices to the skills required by this role.'
    );
  }
  recommendations.push(
    'Mirror exact technical terminology from the job description in context inside experience bullets rather than keyword lists alone.'
  );

  const interviewQuestions: string[] = [
    ...matchedSkills
      .slice(0, 3)
      .map(
        (skill) =>
          `Walk through a production system where you applied ${skill}. What trade-offs or failure modes did you handle?`
      ),
    ...missingSkills
      .slice(0, 2)
      .map(
        (skill) =>
          `This ${targetRole || 'role'} touches ${skill}. How would you ramp up and validate decisions in your first 30 days?`
      ),
  ];
  if (interviewQuestions.length < 3) {
    interviewQuestions.push(
      'Describe the most complex architectural migration you delivered and how you measured success.'
    );
  }

  return {
    overallScore,
    technicalSkillsScore,
    experienceScore,
    projectRelevanceScore,
    educationScore,
    resumeQualityScore,
    scoringWeights: w,
    scoreExplanation,
    skills: skillItems,
    extractedResumeData: {
      contact: extractContactSummary(resumeText),
      detectedSkills: resumeKeys,
      estimatedYearsExperience: resumeYears,
      sectionsFound: Object.keys(sections).filter((k) => Boolean(sections[k])),
      wordCount,
    },
    keywordAnalysis: {
      requiredKeywords: jdKeys,
      matchedKeywords: matchedSkills,
      missingKeywords: missingSkills,
      additionalResumeSkills: resumeKeys.filter((skill) => !jdSkillsMap.has(skill)),
    },
    recommendations,
    interviewQuestions,
    disclaimer: RESUME_SCORING_DISCLAIMER,
  };
}
