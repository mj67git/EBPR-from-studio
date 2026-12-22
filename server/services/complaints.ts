import {
  applyComplaintUpdate,
  Complaint,
  ComplaintFields,
  closeComplaint,
  formatComplaintNo,
  openStatusOf,
  sanitizeComplaintFields,
} from '../../src/domain/complaint';
import { diffDocuments } from '../../src/domain/diff';
import { isoDay } from '../../src/domain/reportSeries';
import { bypassesSegregation } from '../../src/domain/permissions';
import { getTodayJalaliParts } from '../../src/utils/shamsiDate';
import { Db, Queryable, withTransaction } from '../db/pool';
import { Actor, appendAudit } from '../repositories/audit';
import { getBatch } from '../repositories/catalog';
import { getComplaint, insertComplaint, nextComplaintSeq, updateComplaint } from '../repositories/complaints';
import { SignatureRequest, signedChange } from './signatures';

const newId = () => `cmp-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/** A batch chosen from the system gives the complaint its batch number and product */
async function withBatch(db: Queryable, fields: ComplaintFields): Promise<ComplaintFields> {
  if (!fields.batchId) return fields;
  const batch = await getBatch(db, fields.batchId);
  return { ...fields, batchNo: batch.batchNo, productName: `${batch.nameFa} (${batch.code})` };
}

export function createComplaintService(db: Db) {
  return {
    async register(actor: Actor, input: unknown): Promise<Complaint> {
      // Registered today: it cannot have been received later
      const fields = await withBatch(db, sanitizeComplaintFields(input, isoDay(new Date().toISOString()) ?? undefined));
      return withTransaction(db, async (tx) => {
        const shamsiYear = getTodayJalaliParts().jy;
        const seq = await nextComplaintSeq(tx, shamsiYear);
        const complaint: Complaint = {
          ...fields,
          id: newId(),
          complaintNo: formatComplaintNo(shamsiYear, seq),
          status: openStatusOf(fields),
          registeredBy: actor.fullName,
          ...(actor.userId ? { registeredByUserId: actor.userId } : {}),
          registeredAtIso: new Date().toISOString(),
        };
        const saved = await insertComplaint(tx, complaint, { shamsiYear, seq }, actor.userId);
        await appendAudit(tx, actor, {
          action: 'COMPLAINT_REGISTERED',
          entityType: 'COMPLAINT',
          entityId: saved.id,
          details: { complaintNo: saved.complaintNo, batchId: saved.batchId ?? null, batchNo: saved.batchNo, complaint: fields },
        });
        return saved;
      });
    },

    async update(actor: Actor, id: string, expectedRowVersion: number, input: unknown): Promise<Complaint> {
      return withTransaction(db, async (tx) => {
        const current = await getComplaint(tx, id, true);
        // Not received after the day it was registered
        const fields = await withBatch(tx, sanitizeComplaintFields(input, isoDay(current.registeredAtIso) ?? undefined));
        const next = applyComplaintUpdate(current, fields);
        const diff = diffDocuments(current, next).filter((c) => c.path !== 'rowVersion');
        if (diff.length === 0) return current;
        const saved = await updateComplaint(tx, next, expectedRowVersion);
        await appendAudit(tx, actor, {
          action: 'COMPLAINT_UPDATED',
          entityType: 'COMPLAINT',
          entityId: id,
          details: { complaintNo: current.complaintNo, changes: diff },
        });
        return saved;
      });
    },

    /** Closes an investigated complaint with the QA manager's or quality deputy's e-signature */
    async close(actor: Actor, id: string, input: { note: string; password: unknown }): Promise<Complaint> {
      const closer = { name: actor.fullName, userId: actor.userId ?? undefined };
      const allowSelf = bypassesSegregation(actor.roles);
      const current = await getComplaint(db, id);
      const request: SignatureRequest = {
        meaning: `بستن شکایت ${current.complaintNo}`,
        entityType: 'COMPLAINT',
        entityId: id,
      };
      return signedChange(db, actor, input.password, request, {
        // Checked before the password, so a refused close does not count as a failed signature
        precheck: () => closeComplaint(current, input.note, closer, new Date().toISOString(), allowSelf),
        change: async (tx, sign) => {
          const locked = await getComplaint(tx, id, true);
          const closed = closeComplaint(locked, input.note, closer, new Date().toISOString(), allowSelf);
          const saved = await updateComplaint(tx, closed);
          await appendAudit(tx, actor, {
            action: 'COMPLAINT_CLOSED',
            entityType: 'COMPLAINT',
            entityId: id,
            reason: closed.closeNote,
            details: {
              complaintNo: closed.complaintNo,
              batchNo: closed.batchNo,
              verdict: closed.meetingVerdict ?? 'PENDING',
            },
          });
          const { rowVersion: _ignored, ...signed } = saved;
          // Signed: the closed complaint as saved, without its row version
          await sign(signed);
          return saved;
        },
      });
    },
  };
}

export type ComplaintService = ReturnType<typeof createComplaintService>;
