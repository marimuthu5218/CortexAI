import React from 'react';

interface MarkdownTextProps {
  content: string;
  onCitationClick?: (citationIndex: number) => void;
  activeCitationIndex?: number | null;
}

function renderInline(
  text: string,
  onCitationClick?: (citationIndex: number) => void,
  activeCitationIndex?: number | null
): React.ReactNode[] {
  // Split by inline code, bold, and citation markers like [1]
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\[\d+\])/g;
  const parts = text.split(tokenRe);
  return parts.map((part, idx) => {
    if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
      return (
        <code
          key={idx}
          className="rounded bg-cx-elevated px-1.5 py-0.5 font-mono text-[0.82em] text-cx-text"
        >
          {part.slice(1, -1)}
        </code>
      );
    }
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-cx-text">
          {part.slice(2, -2)}
        </strong>
      );
    }
    const citMatch = part.match(/^\[(\d+)\]$/);
    if (citMatch && onCitationClick) {
      const citNum = Number(citMatch[1]);
      const isActive = activeCitationIndex === citNum;
      return (
        <button
          key={idx}
          type="button"
          onClick={() => onCitationClick(citNum)}
          className={`mx-0.5 inline-flex h-[1.25rem] min-w-[1.25rem] items-center justify-center rounded px-1 align-baseline font-mono text-[11px] font-semibold tabular-nums transition-colors ${
            isActive
              ? 'bg-cx-primary text-cx-primary-contrast'
              : 'bg-cx-primary-soft text-cx-primary hover:bg-cx-primary hover:text-cx-primary-contrast'
          }`}
          title={`View source passage [${citNum}]`}
        >
          {citNum}
        </button>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}

export function MarkdownText({
  content,
  onCitationClick,
  activeCitationIndex,
}: MarkdownTextProps) {
  const blocks = content.split(/\n{2,}/).filter((b) => b.trim().length > 0);

  return (
    <div className="space-y-2.5 text-sm leading-relaxed text-cx-text">
      {blocks.map((block, bIdx) => {
        const lines = block.split('\n');
        const isBulletList = lines.every((l) => /^\s*[-*•]\s+/.test(l));
        if (isBulletList) {
          return (
            <ul key={bIdx} className="list-disc space-y-1 pl-5 text-cx-text-secondary">
              {lines.map((line, lIdx) => (
                <li key={lIdx}>
                  {renderInline(
                    line.replace(/^\s*[-*•]\s+/, ''),
                    onCitationClick,
                    activeCitationIndex
                  )}
                </li>
              ))}
            </ul>
          );
        }

        const headingMatch = block.trim().match(/^(#{1,3})\s+(.+)$/);
        if (headingMatch && lines.length === 1) {
          return (
            <h4 key={bIdx} className="text-sm font-semibold text-cx-text">
              {renderInline(headingMatch[2], onCitationClick, activeCitationIndex)}
            </h4>
          );
        }

        return (
          <p key={bIdx} className="whitespace-pre-wrap text-cx-text">
            {renderInline(block, onCitationClick, activeCitationIndex)}
          </p>
        );
      })}
    </div>
  );
}
