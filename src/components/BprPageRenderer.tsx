import React, { memo } from 'react';
import { BprPageType, BprProduct, RenderedBprPage, TocDocumentEntry } from '../types/bpr';
import { directionText } from '../utils/richText';
import { ControlledCopyInfo } from '../domain/issuance';
import { effectiveStepColumnWidths } from '../domain/stepColumns';
import { BatchReconciliationPage } from './bpr-pages/BatchReconciliationPage';
import { BomSheetPage } from './bpr-pages/BomSheetPage';
import { CoverPage } from './bpr-pages/CoverPage';
import { DeviationAttachmentPage } from './bpr-pages/DeviationAttachmentPage';
import { EfficiencyAndFinalStatusPage } from './bpr-pages/EfficiencyAndFinalStatusPage';
import { InProcessAnalysisPage } from './bpr-pages/InProcessAnalysisPage';
import { LabelVerificationPage } from './bpr-pages/LabelVerificationPage';
import { LineClearancePage } from './bpr-pages/LineClearancePage';
import { ManufacturingStepsPage } from './bpr-pages/ManufacturingStepsPage';
import { MixedLotsPage } from './bpr-pages/MixedLotsPage';
import { PackagingControlPage } from './bpr-pages/PackagingControlPage';
import { PrimaryWeighingPage } from './bpr-pages/PrimaryWeighingPage';
import { ExtraFormPage } from './bpr-pages/ExtraFormPage';
import { ProductReleasePage } from './bpr-pages/ProductReleasePage';
import { RequestAndTocPage } from './bpr-pages/RequestAndTocPage';
import { StageReconciliationPage } from './bpr-pages/StageReconciliationPage';
import { WeighingAndPackagingPage } from './bpr-pages/WeighingAndPackagingPage';
import type { PageKit } from './bpr-pages/pageKit';

interface BprPageRendererProps {
  product: BprProduct;
  page: RenderedBprPage;
  tocEntries: TocDocumentEntry[];
  digitalMode: boolean;
  onUpdateProduct: (updater: (prev: BprProduct) => BprProduct) => void;
  onJumpToPage?: (pageNumber: number) => void;
  /** Prefix for page element ids; the off-screen fit probe uses its own to avoid duplicates */
  domIdPrefix?: string;
  /** Set when printing an issued controlled copy: adds the copy marking to the trace line */
  controlledCopy?: ControlledCopyInfo;
}

/** The component that draws each kind of page (one per printed form) */
const PAGES: Record<BprPageType, React.FC<{ kit: PageKit }>> = {
  COVER: CoverPage,
  REQUEST_AND_TOC: RequestAndTocPage,
  BOM_SHEET: BomSheetPage,
  PRIMARY_WEIGHING: PrimaryWeighingPage,
  LINE_CLEARANCE_SECONDARY_WEIGHING: LineClearancePage,
  MANUFACTURING_STEPS: ManufacturingStepsPage,
  DEVIATION_ATTACHMENT: DeviationAttachmentPage,
  MIXED_LOTS: MixedLotsPage,
  STAGE_RECONCILIATION: StageReconciliationPage,
  PACKAGING_CONTROL: PackagingControlPage,
  IN_PROCESS_ANALYSIS: InProcessAnalysisPage,
  LABEL_VERIFICATION: LabelVerificationPage,
  EFFICIENCY_AND_FINAL_STATUS: EfficiencyAndFinalStatusPage,
  BATCH_RECONCILIATION: BatchReconciliationPage,
  WEIGHING_AND_PACKAGING: WeighingAndPackagingPage,
  PRODUCT_RELEASE: ProductReleasePage,
  EXTRA_FORM: ExtraFormPage,
};

function sameArrayRefs<T>(a: readonly T[] | undefined, b: readonly T[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b || a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function sameTocEntries(a: readonly TocDocumentEntry[], b: readonly TocDocumentEntry[]): boolean {
  if (a === b) return true;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (
      a[i].code !== b[i].code ||
      a[i].startPage !== b[i].startPage ||
      a[i].endPage !== b[i].endPage ||
      a[i].titleFa !== b[i].titleFa ||
      a[i].formCode !== b[i].formCode
    ) {
      return false;
    }
  }
  return true;
}

function sameHeader(a: BprProduct, b: BprProduct): boolean {
  return (
    a.id === b.id &&
    a.code === b.code &&
    a.nameFa === b.nameFa &&
    a.nameEn === b.nameEn &&
    a.batchSize === b.batchSize &&
    a.batchNo === b.batchNo &&
    a.issueDateFa === b.issueDateFa &&
    a.issueDateEn === b.issueDateEn &&
    a.mbrVersion === b.mbrVersion &&
    a.isSpecimen === b.isSpecimen &&
    a.unitId === b.unitId &&
    a.sectionName === b.sectionName &&
    a.fixedPages?.header === b.fixedPages?.header
  );
}

/**
 * Custom memo comparator: editing one step on page 28 only re-renders page 28, leaving the other
 * 30+ A4 pages untouched. Always compares header fields + the specific data slice for `pageType`.
 */
function arePagePropsEqual(prev: BprPageRendererProps, next: BprPageRendererProps): boolean {
  if (prev.digitalMode || next.digitalMode) return false;
  if (
    prev.domIdPrefix !== next.domIdPrefix ||
    prev.controlledCopy !== next.controlledCopy ||
    prev.page.pageNumber !== next.page.pageNumber ||
    prev.page.totalPages !== next.page.totalPages ||
    prev.page.pageType !== next.page.pageType ||
    prev.page.formCode !== next.page.formCode ||
    prev.page.titleFa !== next.page.titleFa ||
    prev.page.titleEn !== next.page.titleEn ||
    prev.page.chunkIndex !== next.page.chunkIndex ||
    prev.page.totalChunks !== next.page.totalChunks
  ) {
    return false;
  }

  const a = prev.product;
  const b = next.product;
  if (a === b && prev.page === next.page && sameTocEntries(prev.tocEntries, next.tocEntries)) {
    return true;
  }
  if (!sameHeader(a, b)) return false;
  if (a.digitalData !== b.digitalData) return false;

  switch (next.page.pageType) {
    case 'MANUFACTURING_STEPS': {
      const pc = prev.page.stepsChunk;
      const nc = next.page.stepsChunk;
      if (
        pc?.sectionTitleFa !== nc?.sectionTitleFa ||
        pc?.sectionTitleEn !== nc?.sectionTitleEn ||
        pc?.includeTopSignOff !== nc?.includeTopSignOff ||
        !sameArrayRefs(pc?.steps, nc?.steps)
      ) {
        return false;
      }
      return (
        effectiveStepColumnWidths(a.stepColumnWidths, prev.page.chunkIndex) ===
        effectiveStepColumnWidths(b.stepColumnWidths, next.page.chunkIndex)
      );
    }
    case 'BOM_SHEET':
      return (
        prev.page.bomChunk?.startIndex === next.page.bomChunk?.startIndex &&
        sameArrayRefs(prev.page.bomChunk?.items, next.page.bomChunk?.items) &&
        a.fixedPages?.bomMeta === b.fixedPages?.bomMeta
      );
    case 'COVER':
      return a.fixedPages?.cover === b.fixedPages?.cover;
    case 'REQUEST_AND_TOC':
      return (
        sameTocEntries(prev.tocEntries, next.tocEntries) &&
        a.requesterName === b.requesterName &&
        a.requesterRole === b.requesterRole &&
        a.approverName === b.approverName &&
        a.approverRole === b.approverRole &&
        a.requestRemarks === b.requestRemarks &&
        a.previousProductNameAndBatch === b.previousProductNameAndBatch &&
        a.fixedPages?.requestAndToc === b.fixedPages?.requestAndToc
      );
    case 'PRIMARY_WEIGHING':
      return a.fixedPages?.primaryWeighing === b.fixedPages?.primaryWeighing;
    case 'LINE_CLEARANCE_SECONDARY_WEIGHING':
      return (
        a.previousProductNameAndBatch === b.previousProductNameAndBatch &&
        a.fixedPages?.lineClearance === b.fixedPages?.lineClearance
      );
    case 'DEVIATION_ATTACHMENT':
      return a.fixedPages?.deviation === b.fixedPages?.deviation;
    case 'PACKAGING_CONTROL':
      return (
        a.packagingMaterials === b.packagingMaterials &&
        a.fixedPages?.packagingControl === b.fixedPages?.packagingControl
      );
    case 'MIXED_LOTS':
      return (
        a.packagingMaterials === b.packagingMaterials &&
        a.mixedLots === b.mixedLots &&
        a.fixedPages?.mixedLotsMeta === b.fixedPages?.mixedLotsMeta
      );
    case 'IN_PROCESS_ANALYSIS':
      return (
        a.ipqcTests === b.ipqcTests &&
        a.fixedPages?.inProcessAnalysis === b.fixedPages?.inProcessAnalysis
      );
    case 'LABEL_VERIFICATION':
      return a.fixedPages?.labelVerification === b.fixedPages?.labelVerification;
    case 'EFFICIENCY_AND_FINAL_STATUS':
      return (
        a.yieldReference === b.yieldReference &&
        a.batchSizeNumeric === b.batchSizeNumeric &&
        a.batchSizeUnit === b.batchSizeUnit &&
        a.fixedPages?.efficiency === b.fixedPages?.efficiency
      );
    case 'STAGE_RECONCILIATION':
      return a.fixedPages?.stageReconciliation === b.fixedPages?.stageReconciliation;
    case 'BATCH_RECONCILIATION':
      return (
        prev.page.reconciliationChunk?.startIndex === next.page.reconciliationChunk?.startIndex &&
        sameArrayRefs(prev.page.reconciliationChunk?.rows, next.page.reconciliationChunk?.rows) &&
        a.fixedPages?.reconciliationMeta === b.fixedPages?.reconciliationMeta
      );
    case 'WEIGHING_AND_PACKAGING':
      return (
        prev.page.packagingChunk?.startIndex === next.page.packagingChunk?.startIndex &&
        sameArrayRefs(prev.page.packagingChunk?.rows, next.page.packagingChunk?.rows) &&
        a.fixedPages?.weighingPackagingMeta === b.fixedPages?.weighingPackagingMeta
      );
    case 'PRODUCT_RELEASE':
      return a.fixedPages?.productRelease === b.fixedPages?.productRelease;
    case 'EXTRA_FORM':
      return (
        prev.page.extraFormChunk?.form === next.page.extraFormChunk?.form &&
        prev.page.extraFormChunk?.startBlock === next.page.extraFormChunk?.startBlock &&
        sameArrayRefs(prev.page.extraFormChunk?.rowIndexes, next.page.extraFormChunk?.rowIndexes)
      );
    default:
      return a === b;
  }
}

export const BprPageRenderer: React.FC<BprPageRendererProps> = memo(function BprPageRenderer({
  product,
  page,
  tocEntries,
  digitalMode,
  onUpdateProduct,
  onJumpToPage,
  domIdPrefix = 'bpr-page-',
  controlledCopy,
}) {
  // The page QR code in the header is left out for now; the copy is marked in the trace line
  const copyLabel = controlledCopy?.kind === 'REPRINT' ? 'REPRINT' : 'CONTROLLED COPY';

  // Traceability line in the bottom margin and SPECIMEN watermark for unissued MBR previews.
  // Marked data-fit-ignore: they live in the margin / overlay and must not affect pagination.
  const pageOverlay = (
    <>
      {product.isSpecimen && (
        <div data-fit-ignore className="bpr-specimen-watermark" aria-hidden="true">
          <div className="bpr-specimen-watermark-inner">
            <span>SPECIMEN</span>
            <span>نمونه — غیرقابل استفاده در تولید</span>
          </div>
        </div>
      )}
      <div data-fit-ignore className="bpr-trace-line" dir="ltr">
        {product.code} · MBR v{product.mbrVersion} · {product.isSpecimen ? 'SPECIMEN' : product.batchNo}{' '}
        · Page {page.pageNumber}/{page.totalPages}
        {controlledCopy && (
          <>
            {' '}
            · {copyLabel} {controlledCopy.serial} · issued{' '}
            {new Date(controlledCopy.issuedAtIso).toLocaleString('en-GB', {
              timeZone: 'Asia/Tehran',
              dateStyle: 'short',
              timeStyle: 'short',
            })}{' '}
            · <span dir="rtl">{controlledCopy.issuedBy}</span>
          </>
        )}
      </div>
    </>
  );

  // Helper for interactive text input vs clean print cell
  const renderEditableText = (
    value: string | undefined,
    placeholder: string,
    onChange: (val: string) => void,
    className = ''
  ) => {
    if (!digitalMode) {
      return <span className={className}>{directionText(value || '')}</span>;
    }
    return (
      <input
        type="text"
        value={value || ''}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        className={`bg-blue-50/60 hover:bg-blue-50 focus:bg-white focus:ring-1 focus:ring-blue-600 rounded px-1 py-0.5 text-slate-900 print:bg-transparent print:p-0 outline-none transition-colors ${className}`}
      />
    );
  };

  // Helper for a checkbox of the form: a button in digital mode; on the printed form (the
  // preview and the paper) a plain box and label, so it is not a control that does nothing and
  // does not sit in the keyboard order. Same classes either way, so the page layout is unchanged.
  const renderCheckbox = (
    checked: boolean,
    label: string,
    onToggle: () => void,
    boxPosition: 'right' | 'left' = 'right'
  ) => {
    const body = (
      <>
        {boxPosition === 'right' && (
          <span className="inline-flex items-center justify-center w-3 h-3 border border-black text-[9px] leading-none font-bold">
            {checked ? '✓' : ''}
          </span>
        )}
        <span>{label}</span>
        {boxPosition === 'left' && (
          <span className="inline-flex items-center justify-center w-3 h-3 border border-black text-[9px] leading-none font-bold">
            {checked ? '✓' : ''}
          </span>
        )}
      </>
    );
    return digitalMode ? (
      <button type="button" onClick={onToggle} className="inline-flex items-center gap-1 text-[10px] cursor-pointer hover:text-blue-800">
        {body}
      </button>
    ) : (
      <span className="inline-flex items-center gap-1 text-[10px]">{body}</span>
    );
  };

  const kit: PageKit = {
    product,
    page,
    tocEntries,
    digitalMode,
    onUpdateProduct,
    onJumpToPage,
    domIdPrefix,
    pageOverlay,
    renderEditableText,
    renderCheckbox,
  };
  const Page = PAGES[page.pageType];
  return Page ? <Page kit={kit} /> : null;
}, arePagePropsEqual);
