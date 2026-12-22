import type React from 'react';
import type { BprProduct, RenderedBprPage, TocDocumentEntry } from '../../types/bpr';

/** What every page component of BprPageRenderer gets: the record, the page, and the shared cells */
export interface PageKit {
  product: BprProduct;
  page: RenderedBprPage;
  tocEntries: TocDocumentEntry[];
  digitalMode: boolean;
  onUpdateProduct: (updater: (prev: BprProduct) => BprProduct) => void;
  onJumpToPage?: (pageNumber: number) => void;
  domIdPrefix: string;
  /** SPECIMEN watermark and the trace line in the bottom margin */
  pageOverlay: React.ReactNode;
  /** An input in digital mode, plain text on the printed form */
  renderEditableText: (value: string | undefined, placeholder: string, onChange: (val: string) => void, className?: string) => React.ReactNode;
  /** A button in digital mode, a plain box and label on the printed form */
  renderCheckbox: (checked: boolean, label: string, onToggle: () => void, boxPosition?: 'right' | 'left') => React.ReactNode;
}
