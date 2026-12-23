import PDFDocument from 'pdfkit';
import type { ResumeAnalysisRecord } from '../shared/types';

export function buildResumeReportPdf(analysis: ResumeAnalysisRecord): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const doc = new PDFDocument({ margin: 48, size: 'A4' });
    const chunks: Buffer[] = [];

    doc.on('data', (chunk: Buffer) => chunks.push(chunk));
    doc.on('end', () => resolve(Buffer.concat(chunks)));
    doc.on('error', reject);

    doc.fontSize(20).fillColor('#14171F').text('CortexAI Resume Analysis Report');
    doc.moveDown(0.25);
    doc
      .fontSize(10)
      .fillColor('#4E5665')
      .text(
        `Role: ${analysis.jobTitle}${analysis.companyName ? ` · ${analysis.companyName}` : ''}`
      );
    doc.text(`Resume: ${analysis.resumeTitle}`);
    doc.text(`Generated: ${new Date(analysis.createdAt).toUTCString()}`);
    doc.moveDown(1);

    doc.fontSize(30).fillColor('#5E4BE6').text(`${analysis.overallScore.toFixed(1)}%`);
    doc
      .fontSize(11)
      .fillColor('#14171F')
      .text(
        `Overall Explainable Match Score${analysis.aiEnhanced ? ' (with AI-enhanced guidance)' : ' (deterministic rules)'}`
      );
    doc.moveDown(1);

    doc.fontSize(13).fillColor('#14171F').text('Weighted Score Breakdown');
    doc.moveDown(0.35);
    for (const factor of analysis.scoreExplanation) {
      doc
        .fontSize(10)
        .fillColor('#14171F')
        .text(
          `${factor.label} (${Math.round(factor.weight * 100)}% weight): ${factor.score.toFixed(1)}%  [+${factor.weightedContribution.toFixed(2)} pts]`
        );
      doc.fontSize(8.5).fillColor('#697384').text(`   Formula: ${factor.formula}`);
      doc.fontSize(9).fillColor('#4E5665').text(`   ${factor.rationale}`);
      doc.moveDown(0.35);
    }

    doc.moveDown(0.6);
    doc.fontSize(13).fillColor('#14171F').text('Matched Keywords');
    doc
      .fontSize(10)
      .fillColor('#0C8A6C')
      .text(analysis.keywordAnalysis.matchedKeywords.join(', ') || 'None detected');
    doc.moveDown(0.5);

    doc.fontSize(13).fillColor('#14171F').text('Missing Keywords');
    doc
      .fontSize(10)
      .fillColor('#C0263B')
      .text(analysis.keywordAnalysis.missingKeywords.join(', ') || 'None missing');
    doc.moveDown(0.75);

    doc.fontSize(13).fillColor('#14171F').text('ATS Improvement Recommendations');
    doc.moveDown(0.25);
    for (const rec of analysis.recommendations) {
      doc.fontSize(9.5).fillColor('#14171F').text(`• ${rec}`);
      doc.moveDown(0.15);
    }

    doc.moveDown(0.6);
    doc.fontSize(13).fillColor('#14171F').text('Interview Preparation Questions');
    doc.moveDown(0.25);
    for (const q of analysis.interviewQuestions) {
      doc.fontSize(9.5).fillColor('#14171F').text(`• ${q}`);
      doc.moveDown(0.15);
    }

    doc.moveDown(1);
    doc.fontSize(8).fillColor('#697384').text(analysis.disclaimer);

    doc.end();
  });
}
