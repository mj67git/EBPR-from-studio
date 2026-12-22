import type { Permission, Role } from '../domain/permissions';

/** User as returned by the API (no credentials) */
export interface PublicUser {
  id: string;
  username: string;
  fullName: string;
  jobTitle: string;
  roles: Role[];
  isActive: boolean;
  mustChangePassword: boolean;
  lockedUntil: string | null;
  createdAt: string;
  /** When the account last signed in (the user list only); null when never */
  lastLoginIso?: string | null;
  /** What the signed-in user may do (their roles through the role matrix); sent for oneself only */
  permissions?: Permission[];
}

export interface AuditEntry {
  id: string;
  at: string;
  userId: string | null;
  username: string;
  fullName: string;
  action: string;
  entityType: string;
  entityId: string;
  reason: string | null;
  details: unknown;
  ip: string | null;
}

export interface SignatureInfo {
  id: string;
  fullName: string;
  meaning: string;
  signedAt: string;
  contentHash: string;
}

export interface BatchDocumentMeta {
  id: string;
  kind: string;
  fileName: string;
  contentType: string;
  sizeBytes: number;
  sha256: string;
  uploadedBy: string;
  uploadedAt: string;
}

export interface ReconciliationRecord {
  id: string;
  complete: boolean;
  totalPages: number;
  missingPages: number[];
  report: import('../domain/issuance').ReconciliationReport;
  note: string | null;
  documentId: string | null;
  performedBy: string;
  performedAt: string;
}

export interface IssuanceOverview {
  issuances: import('../domain/issuance').Issuance[];
  reconciliations: ReconciliationRecord[];
  documents: BatchDocumentMeta[];
}
