import React, { useLayoutEffect, useRef, useState } from 'react';

/**
 * The A4 pages of a preview shown smaller or larger. Scaled with a transform, not CSS `zoom`:
 * `zoom` lays the text out again at the scaled size, so lines can wrap differently and a page
 * that was fitted (and prints) at full size runs past its bottom at a small zoom. A transform
 * keeps the page exactly as measured and printed; the outer box takes the scaled height so the
 * scroll and the content below follow. Right-to-left: the pages scale towards the right edge.
 */
export function ScaledPages({
  zoom,
  className,
  onClick,
  hidden,
  children,
}: {
  zoom: number;
  /** Classes of the pages' box (`bpr-preview-zoom`, `import-editable`) */
  className: string;
  onClick?: React.MouseEventHandler<HTMLDivElement>;
  hidden?: boolean;
  children: React.ReactNode;
}) {
  const inner = useRef<HTMLDivElement>(null);
  const [height, setHeight] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = inner.current;
    if (!el) return;
    const measure = () => setHeight(el.offsetHeight);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return (
    <div className="bpr-preview-scale" style={height === null ? undefined : { height: height * zoom }} hidden={hidden}>
      <div
        ref={inner}
        className={className}
        style={zoom === 1 ? undefined : { width: `${100 / zoom}%`, transform: `scale(${zoom})`, transformOrigin: 'top right' }}
        onClick={onClick}
      >
        {children}
      </div>
    </div>
  );
}
