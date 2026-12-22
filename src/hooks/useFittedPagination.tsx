import React, { useEffect, useLayoutEffect, useMemo, useState } from 'react';
import { BprPageRenderer } from '../components/BprPageRenderer';
import type { ControlledCopyInfo } from '../domain/issuance';
import { BprPaginationResult, BprProduct } from '../types/bpr';
import {
  measurePageOverflow,
  OVERFLOW_TOLERANCE_PX,
  planFitAdjustment,
  preserveChunkLimits,
  rowsToFree,
  verifiedPrefixBefore,
} from '../utils/pageFit';
import { calculateBprPagination, ChunkLimits } from '../utils/pagination';

/** Safety cap; each iteration fits one page, so real documents converge far sooner. */
const MAX_FIT_ITERATIONS = 300;

/**
 * Manufacturing steps a page starts with before it is measured: more than any A4 page holds, so
 * every page is filled to the bottom and only what overflows moves on (the row-count estimate
 * alone left pages of short steps half empty)
 */
const STEP_ROWS_BEFORE_MEASURING = 60;

export type FitStatus =
  | { state: 'MEASURING' }
  | { state: 'FITTED' }
  | { state: 'UNFITTABLE'; pageNumbers: number[] };

export interface FitPaginationOptions {
  /** Renders the probe with the same controlled-copy marking as the printed pages */
  controlledCopy?: ControlledCopyInfo;
  /**
   * Delay before running off-screen page-fit re-measurement after an edit on the SAME document.
   * Defaults to 0 (immediate — used for PDF rendering and read-only views). Interactive editors
   * pass ~350 ms so typing updates text instantly without blocking on full re-pagination.
   */
  debounceMs?: number;
}

interface FitState {
  document: BprProduct;
  fontsVersion: number;
  /** Active chunk limits being measured in the off-screen probe */
  limits: ChunkLimits;
  /** Last converged chunk limits used for stable preview display during typing / measuring */
  settledLimits: ChunkLimits;
  /** Pages strictly before this 1-based page number already passed measurement in this pass */
  verifiedBefore: number;
  /** Snapshot of pages from the last FITTED pass so unaffected prefix pages can be skipped */
  settledPages: BprPaginationResult['pages'];
  iterations: number;
  status: FitStatus;
}

const noop = () => undefined;

function parseOptions(options?: ControlledCopyInfo | FitPaginationOptions): FitPaginationOptions {
  if (!options) return {};
  if ('serial' in options) return { controlledCopy: options };
  return options;
}

/**
 * Paginates a document by measuring the real rendered pages instead of trusting row-count
 * estimates. An off-screen probe renders unverified pages; any page whose content overflows its
 * A4 content box gets its overflowing tail pushed to the next page until nothing overflows.
 *
 * Performance architecture for large multi-page BPRs:
 * 1. During interactive editing (`debounceMs > 0`), edits to the same document immediately display
 *    using `settledLimits` (instant text feedback, zero blocking measurement per keystroke), and
 *    re-measurement runs automatically once typing pauses.
 * 2. Intermediate measuring iterations stay isolated inside the off-screen probe and are only
 *    promoted to the visible preview once converged, preventing 20+ full-document preview re-renders.
 * 3. `preserveChunkLimits` keeps unaffected prefix limits when editing later pages, and
 *    `verifiedBefore` skips re-rendering/re-measuring pages already verified earlier in the pass.
 *
 * The caller must render the returned `probe` element (it is invisible and never printed).
 */
export function useFittedPagination(
  document: BprProduct,
  options?: ControlledCopyInfo | FitPaginationOptions
): {
  pagination: BprPaginationResult;
  fitStatus: FitStatus;
  probe: React.ReactNode;
} {
  const { controlledCopy, debounceMs = 0 } = parseOptions(options);
  const [fontsVersion, setFontsVersion] = useState(0);
  // Callback-ref state so mounting `{probe}` later (e.g. navigating from Dashboard to LineWorkspace
  // or selecting a product after `!selection`) always triggers measurement immediately.
  const [probeEl, setProbeEl] = useState<HTMLDivElement | null>(null);

  // Debounce re-measurement ONLY for subsequent edits to the same loaded document when debounceMs > 0.
  // Switching to a different document (different `id`) or loading full content over an empty summary
  // measures immediately.
  const [measureDoc, setMeasureDoc] = useState<BprProduct>(document);
  useEffect(() => {
    if (document === measureDoc) return;
    const wasEmptySummary =
      measureDoc.manufacturingSteps.length === 0 && measureDoc.bomItems.length === 0;
    if (debounceMs <= 0 || document.id !== measureDoc.id || wasEmptySummary) {
      setMeasureDoc(document);
      return;
    }
    const timer = window.setTimeout(() => setMeasureDoc(document), debounceMs);
    return () => window.clearTimeout(timer);
  }, [document, measureDoc, debounceMs]);

  const [fit, setFit] = useState<FitState>(() => ({
    document: measureDoc,
    fontsVersion,
    limits: {},
    settledLimits: {},
    verifiedBefore: 1,
    settledPages: [],
    iterations: 0,
    status: { state: 'MEASURING' },
  }));

  // Any target document change (or late font load) starts a measurement pass.
  // When editing the same document, preserve unaffected prefix limits and skip re-measuring verified prefix pages.
  let current = fit;
  if (fit.document !== measureDoc || fit.fontsVersion !== fontsVersion) {
    const sameDocId = fit.document.id === measureDoc.id;
    const sameDocAndFonts = sameDocId && fit.fontsVersion === fontsVersion;
    const warmLimits = sameDocAndFonts
      ? preserveChunkLimits(fit.document, measureDoc, fit.settledLimits)
      : {};
    const verifiedBefore =
      sameDocAndFonts && fit.status.state === 'FITTED' && fit.settledPages.length > 0
        ? verifiedPrefixBefore(fit.document, measureDoc, fit.settledPages)
        : 1;
    current = {
      document: measureDoc,
      fontsVersion,
      limits: warmLimits,
      settledLimits: sameDocId ? fit.settledLimits : {},
      verifiedBefore,
      settledPages: sameDocAndFonts ? fit.settledPages : [],
      iterations: 0,
      status: { state: 'MEASURING' },
    };
    setFit(current);
  }

  const waitingDebounce = document !== measureDoc;
  const effectiveStatus: FitStatus = waitingDebounce ? { state: 'MEASURING' } : current.status;

  // Probe pagination (used solely inside the off-screen probe while measuring)
  const probePagination = useMemo(
    () =>
      calculateBprPagination(current.document, {
        chunkLimits: current.limits,
        maxStepRowsPerPage: STEP_ROWS_BEFORE_MEASURING,
      }),
    [current.document, current.limits]
  );

  const probePagesToMeasure = useMemo(
    () => probePagination.pages.filter((page) => page.pageNumber >= current.verifiedBefore),
    [probePagination.pages, current.verifiedBefore]
  );

  // Visible preview pagination: uses the latest live `document` (so typed text appears immediately!)
  // combined with `settledLimits` (stable page breaks while typing or while probe converges).
  // While still measuring with no settled step limits yet, fall back to the default step capacity
  // (12) instead of 60 so pages never collapse into a single clipped sheet before measurement lands.
  const displayLimits =
    effectiveStatus.state === 'MEASURING' ? current.settledLimits : current.limits;
  const displayHasStepLimits = useMemo(
    () => Object.keys(displayLimits).some((k) => k.startsWith('STEPS@')),
    [displayLimits]
  );
  const pagination = useMemo(() => {
    if (
      effectiveStatus.state !== 'MEASURING' &&
      document === current.document &&
      displayLimits === current.limits
    ) {
      return probePagination;
    }
    return calculateBprPagination(document, {
      chunkLimits: displayLimits,
      maxStepRowsPerPage:
        effectiveStatus.state === 'MEASURING' && !displayHasStepLimits
          ? undefined
          : STEP_ROWS_BEFORE_MEASURING,
    });
  }, [
    effectiveStatus.state,
    document,
    current.document,
    displayLimits,
    current.limits,
    displayHasStepLimits,
    probePagination,
  ]);

  // Measuring with fallback fonts would give wrong heights: wait until web fonts are loaded
  useEffect(() => {
    let cancelled = false;
    const bump = () => {
      if (!cancelled) setFontsVersion((v) => v + 1);
    };
    const fonts = window.document.fonts;
    (fonts?.ready ?? Promise.resolve()).then(bump);
    // Fonts first used later (lazy unicode-range subsets) trigger a re-measure too
    fonts?.addEventListener('loadingdone', bump);
    return () => {
      cancelled = true;
      fonts?.removeEventListener('loadingdone', bump);
    };
  }, []);

  useLayoutEffect(() => {
    if (
      waitingDebounce ||
      current.status.state !== 'MEASURING' ||
      current.fontsVersion === 0 ||
      !probeEl
    ) {
      return;
    }

    // If every page was already verified strictly unchanged, finish immediately without mounting the probe
    if (probePagesToMeasure.length === 0) {
      setFit((prev) =>
        prev.document === current.document && prev.fontsVersion === current.fontsVersion
          ? { ...prev, settledLimits: prev.limits, settledPages: probePagination.pages, status: { state: 'FITTED' } }
          : prev
      );
      return;
    }

    const pageEls = Array.from(probeEl.querySelectorAll<HTMLElement>('.a4-page'));
    // Guard against an empty or partially mounted probe (never falsely mark FITTED when nothing was measured)
    if (pageEls.length === 0 || pageEls.length < probePagesToMeasure.length) {
      return;
    }

    const overflow = new Map<number, { el: HTMLElement; px: number }>();
    for (const el of pageEls) {
      const px = measurePageOverflow(el);
      if (px > OVERFLOW_TOLERANCE_PX) overflow.set(Number(el.dataset.pageNumber), { el, px });
    }
    const overflowing = [...overflow.keys()];

    // An overflowing page gives up as many rows as its overflow takes, measured, in one step
    const plan = planFitAdjustment(probePagination.pages, overflowing, current.limits, (n) => {
      const page = overflow.get(n);
      return page ? rowsToFree(page.el, page.px) : 1;
    });

    const firstOverflowPage = overflowing.length > 0 ? Math.min(...overflowing) : 1;

    setFit((prev) => {
      if (prev.document !== current.document || prev.fontsVersion !== current.fontsVersion) {
        return prev;
      }
      if (plan.kind === 'FITTED') {
        return {
          ...prev,
          settledLimits: prev.limits,
          settledPages: probePagination.pages,
          status: { state: 'FITTED' },
        };
      }
      if (plan.kind === 'UNFITTABLE' || prev.iterations >= MAX_FIT_ITERATIONS) {
        return {
          ...prev,
          settledLimits: prev.limits,
          settledPages: probePagination.pages,
          status: {
            state: 'UNFITTABLE',
            pageNumbers: plan.kind === 'UNFITTABLE' ? plan.pageNumbers : overflowing,
          },
        };
      }
      return {
        ...prev,
        limits: plan.limits,
        // Pages strictly before the first overflowing page already passed and will not change
        verifiedBefore: Math.max(prev.verifiedBefore, firstOverflowPage),
        iterations: prev.iterations + 1,
      };
    });
  }, [waitingDebounce, probeEl, probePagination, probePagesToMeasure.length, current]);

  const probe = (
    <div
      ref={setProbeEl}
      className="no-print bpr-fit-probe"
      aria-hidden="true"
      // inert keeps the hidden copies out of focus order and the accessibility tree
      inert
    >
      {current.status.state === 'MEASURING' &&
        !waitingDebounce &&
        probePagesToMeasure.map((page) => (
          <BprPageRenderer
            key={page.pageNumber}
            product={current.document}
            page={page}
            tocEntries={probePagination.tocEntries}
            digitalMode={false}
            onUpdateProduct={noop}
            domIdPrefix="bpr-fit-probe-page-"
            controlledCopy={controlledCopy}
          />
        ))}
    </div>
  );

  return { pagination, fitStatus: effectiveStatus, probe };
}
