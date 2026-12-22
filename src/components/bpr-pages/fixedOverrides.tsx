import React from 'react';
import type { SignatureBoxConfig } from '../../types/bpr';

interface CustomSignaturesGridProps {
  signatures: SignatureBoxConfig[];
  wrapperClassName?: string;
  cellClassName?: string;
  boldLabel?: boolean;
}

/**
 * Renders an overridden list of signature boxes cleanly on A4.
 * Only used when a page has explicit `fixedPages.<page>.signatures` overrides;
 * standard pages keep their exact original markup.
 */
export function CustomSignaturesGrid({
  signatures,
  wrapperClassName = 'border-t border-black text-[10px]',
  cellClassName = 'p-2 h-16 flex flex-col justify-between',
  boldLabel = false,
}: CustomSignaturesGridProps) {
  if (signatures.length === 0) return null;

  // Group into rows of at most 3 (or 2 when 4 boxes) so boxes never get cramped on A4
  const colsPerRow = signatures.length === 4 ? 2 : Math.min(3, signatures.length);
  const rows: SignatureBoxConfig[][] = [];
  for (let i = 0; i < signatures.length; i += colsPerRow) {
    rows.push(signatures.slice(i, i + colsPerRow));
  }

  const gridClass = (count: number) =>
    count === 1 ? 'grid grid-cols-1' : count === 2 ? 'grid grid-cols-2' : 'grid grid-cols-3';

  return (
    <div className={wrapperClassName}>
      {rows.map((row, rIdx) => (
        <div
          key={rIdx}
          className={`${gridClass(row.length)} ${rIdx < rows.length - 1 ? 'border-b border-black' : ''}`}
        >
          {row.map((sig, cIdx) => (
            <div
              key={cIdx}
              className={`${cIdx < row.length - 1 ? 'border-l border-black' : ''} ${cellClassName}`}
            >
              <div>
                <div className={boldLabel ? 'font-semibold' : undefined}>
                  {sig.label}
                  {sig.labelEn && !boldLabel && (
                    <>
                      {' '}
                      <span dir="ltr">{sig.labelEn}</span>
                    </>
                  )}
                </div>
                {sig.labelEn && boldLabel && (
                  <div dir="ltr" className="text-right text-[9.5px]">
                    {sig.labelEn}
                  </div>
                )}
              </div>
              {sig.subLabel && <div>{sig.subLabel}</div>}
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}

/**
 * Renders a customized paragraph template containing `{nameFa}`, `{batchNo}`, `[ناقص]`, or `[کامل]`
 * tokens as structured React nodes.
 */
export function renderTemplateText(
  template: string,
  values: { nameFa?: string; batchNo?: string }
): React.ReactNode {
  const parts = template.split(/(\{nameFa\}|\{batchNo\}|\[ناقص\]|\[کامل\])/g);
  return parts.map((part, idx) => {
    if (part === '{nameFa}') {
      return (
        <span key={idx} className="font-bold">
          {values.nameFa || '..............................'}
        </span>
      );
    }
    if (part === '{batchNo}') {
      return (
        <span key={idx} className="font-mono-num font-bold">
          {values.batchNo || '..............................'}
        </span>
      );
    }
    if (part === '[ناقص]' || part === '[کامل]') {
      const label = part.slice(1, -1);
      return (
        <span key={idx} className="inline-flex items-center gap-1">
          <span className="inline-block w-3 h-3 border border-black" />
          {label}
        </span>
      );
    }
    return <React.Fragment key={idx}>{part}</React.Fragment>;
  });
}
