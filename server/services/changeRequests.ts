import {
  applyChangeRequestUpdate,
  assertUsableForDraft,
  ChangeRequest,
  closeChangeRequest,
  formatRequestNo,
  sanitizeChangeRequestFields,
  statusForDecision,
  versionReasonOf,
} from '../../src/domain/changeRequest';
import { diffDocuments } from '../../src/domain/diff';
import { MasterBatchRecord } from '../../src/types/bpr';
import { getTodayJalaliParts } from '../../src/utils/shamsiDate';
import { Db, Queryable, withTransaction } from '../db/pool';
import { Actor, appendAudit } from '../repositories/audit';
import { listMbrs, NotFoundError } from '../repositories/catalog';
import {
  findChangeRequestByMbr,
  getChangeRequest,
  insertChangeRequest,
  nextChangeRequestSeq,
  updateChangeRequest,
} from '../repositories/changeRequests';

const newId = () => `cr-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

// --- Links with MBR versions (called inside the catalog service's transactions) ------------

/** Locks and checks the request a new product or version is opened on */
export async function requestForDraft(
  tx: Queryable,
  requestId: string,
  target: { kind: 'NEW' } | { kind: 'VERSION'; productId: string }
): Promise<ChangeRequest> {
  const request = await getChangeRequest(tx, requestId, true);
  assertUsableForDraft(request, target);
  return request;
}

/** Fields a version opened on a request carries */
export const draftFieldsFor = (request: ChangeRequest) => ({
  changeRequestId: request.id,
  changeRequestNo: request.requestNo,
  changeReason: versionReasonOf(request),
});

export async function linkDraft(tx: Queryable, actor: Actor, request: ChangeRequest, mbr: MasterBatchRecord): Promise<ChangeRequest> {
  const saved = await updateChangeRequest(tx, {
    ...request,
    status: 'IN_PROGRESS',
    mbrId: mbr.id,
    mbrVersion: mbr.version,
    ...(request.requestType === 'CREATE' ? { createdProductId: mbr.productId } : {}),
  });
  await appendAudit(tx, actor, {
    action: 'CHANGE_REQUEST_VERSION_OPENED',
    entityType: 'CHANGE_REQUEST',
    entityId: request.id,
    details: { requestNo: request.requestNo, mbrId: mbr.id, productId: mbr.productId, version: mbr.version, code: mbr.code },
  });
  return saved;
}

/** A discarded draft frees its request, which can then open a new draft */
export async function unlinkDiscardedDraft(tx: Queryable, actor: Actor, mbrId: string): Promise<ChangeRequest | null> {
  const request = await findChangeRequestByMbr(tx, mbrId);
  if (!request || request.status !== 'IN_PROGRESS') return null;
  const saved = await updateChangeRequest(tx, {
    ...request,
    status: 'OPEN',
    mbrId: undefined,
    mbrVersion: undefined,
    createdProductId: undefined,
  });
  await appendAudit(tx, actor, {
    action: 'CHANGE_REQUEST_VERSION_DISCARDED',
    entityType: 'CHANGE_REQUEST',
    entityId: request.id,
    details: { requestNo: request.requestNo, mbrId },
  });
  return saved;
}

/** Approving the version opened on a request completes the request */
export async function completeOnApproval(tx: Queryable, actor: Actor, mbr: MasterBatchRecord): Promise<ChangeRequest | null> {
  const request = await findChangeRequestByMbr(tx, mbr.id);
  if (!request || request.status !== 'IN_PROGRESS') return null;
  const saved = await updateChangeRequest(tx, {
    ...request,
    status: 'COMPLETED',
    closedAtIso: new Date().toISOString(),
    closeNote: `نسخه ${mbr.version} بچ‌رکورد ${mbr.code} تأیید و لازم‌الاجرا شد.`,
  });
  await appendAudit(tx, actor, {
    action: 'CHANGE_REQUEST_COMPLETED',
    entityType: 'CHANGE_REQUEST',
    entityId: request.id,
    details: { requestNo: request.requestNo, mbrId: mbr.id, version: mbr.version },
  });
  return saved;
}

// --- Register --------------------------------------------------------------------------------

export function createChangeRequestService(db: Db) {
  return {
    async register(actor: Actor, input: unknown): Promise<ChangeRequest> {
      const fields = sanitizeChangeRequestFields(input);
      return withTransaction(db, async (tx) => {
        if (fields.productId && !(await listMbrs(tx)).some((m) => m.productId === fields.productId)) {
          throw new NotFoundError('محصول انتخاب‌شده پیدا نشد.');
        }
        const shamsiYear = getTodayJalaliParts().jy;
        const seq = await nextChangeRequestSeq(tx, shamsiYear);
        const request: ChangeRequest = {
          ...fields,
          id: newId(),
          requestNo: formatRequestNo(shamsiYear, seq),
          status: statusForDecision('OPEN', fields.qaDecision),
          registeredBy: actor.fullName,
          registeredAtIso: new Date().toISOString(),
        };
        const saved = await insertChangeRequest(tx, request, { shamsiYear, seq }, actor.userId);
        await appendAudit(tx, actor, {
          action: 'CHANGE_REQUEST_REGISTERED',
          entityType: 'CHANGE_REQUEST',
          entityId: saved.id,
          details: { requestNo: saved.requestNo, requestType: saved.requestType, productId: saved.productId ?? null, request: fields },
        });
        return saved;
      });
    },

    async update(actor: Actor, id: string, expectedRowVersion: number, input: unknown): Promise<ChangeRequest> {
      const fields = sanitizeChangeRequestFields(input);
      return withTransaction(db, async (tx) => {
        const current = await getChangeRequest(tx, id, true);
        const next = applyChangeRequestUpdate(current, fields);
        const diff = diffDocuments(current, next).filter((c) => c.path !== 'rowVersion');
        if (diff.length === 0) return current;
        const saved = await updateChangeRequest(tx, next, expectedRowVersion);
        await appendAudit(tx, actor, {
          action: 'CHANGE_REQUEST_UPDATED',
          entityType: 'CHANGE_REQUEST',
          entityId: id,
          details: { requestNo: current.requestNo, changes: diff },
        });
        return saved;
      });
    },

    async close(actor: Actor, id: string, outcome: 'COMPLETED' | 'CANCELLED', note: string): Promise<ChangeRequest> {
      return withTransaction(db, async (tx) => {
        const current = await getChangeRequest(tx, id, true);
        const next = closeChangeRequest(current, outcome, note, new Date().toISOString());
        const saved = await updateChangeRequest(tx, next);
        await appendAudit(tx, actor, {
          action: outcome === 'COMPLETED' ? 'CHANGE_REQUEST_COMPLETED' : 'CHANGE_REQUEST_CANCELLED',
          entityType: 'CHANGE_REQUEST',
          entityId: id,
          reason: note.trim(),
          details: { requestNo: current.requestNo },
        });
        return saved;
      });
    },
  };
}

export type ChangeRequestService = ReturnType<typeof createChangeRequestService>;
