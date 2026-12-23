import assert from 'node:assert/strict';
import test from 'node:test';
import {
  analyzeResumeDeterministic,
  extractSkillsWithEvidence,
  extractYearsExperience,
  normalizeWeights,
} from './resumeScorer';

test('extractSkillsWithEvidence avoids partial false-positive matches', () => {
  const skills = extractSkillsWithEvidence('Experienced in TypeScript, PostgreSQL, and Docker.');
  assert.ok(skills.has('TypeScript'));
  assert.ok(skills.has('PostgreSQL'));
  assert.ok(skills.has('Docker'));
  assert.ok(!skills.has('Java'));
  assert.ok(!skills.has('Go'));
});

test('extractYearsExperience picks highest valid mention', () => {
  assert.equal(extractYearsExperience('2 years internship and 6+ years building SaaS platforms'), 6);
  assert.equal(extractYearsExperience('Recent graduate seeking entry role'), null);
});

test('normalizeWeights rejects sums not equal to 100%', () => {
  assert.throws(
    () => normalizeWeights({ technicalSkills: 0.7, experience: 0.5 }),
    /sum to 100%/
  );
});

test('analyzeResumeDeterministic calculates transparent weighted overall score', () => {
  const resume = `
Summary
Senior software engineer with 5 years of experience architecting scalable cloud APIs.

Technical Skills
TypeScript, Node.js, PostgreSQL, Docker, Redis

Experience
Architected REST API services with Node.js and PostgreSQL, reducing p95 latency by 42% and serving 120k+ requests/day.

Projects
Built an analytics engine using TypeScript, Redis, and Docker with automated CI/CD.

Education
Bachelor of Science in Computer Science
Certifications
AWS Certified Solutions Architect
`;
  const jd =
    'Seeking a Senior Engineer with 5+ years experience in TypeScript, Node.js, PostgreSQL, Docker, Redis, and Kubernetes.';

  const result = analyzeResumeDeterministic({
    resumeText: resume,
    jobDescription: jd,
    targetRole: 'Senior Software Engineer',
  });

  assert.ok(result.overallScore > 75);
  assert.ok(result.overallScore <= 100);
  assert.ok(result.keywordAnalysis.matchedKeywords.includes('TypeScript'));
  assert.ok(result.keywordAnalysis.missingKeywords.includes('Kubernetes'));
  assert.equal(result.educationScore, 100);

  const summed = result.scoreExplanation.reduce((acc, f) => acc + f.weightedContribution, 0);
  assert.ok(Math.abs(summed - result.overallScore) < 0.25);
});
