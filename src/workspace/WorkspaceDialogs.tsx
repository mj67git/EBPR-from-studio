import React from 'react';
import { Undo2, Trash2 } from 'lucide-react';
import { ChangePasswordScreen } from '../auth/LoginScreen';
import { BatchHeaderDialog } from '../components/BatchHeaderDialog';
import { ChangeRequestDialog } from '../components/ChangeRequestDialog';
import { ChangeRequestPicker } from '../components/ChangeRequestPicker';
import { ReprocessSetupDialog } from '../components/ReprocessSetupDialog';
import { MoveLineDialog } from '../components/MoveLineDialog';
import { RenameProductDialog } from '../components/RenameProductDialog';
import { ReprintRequestDialog } from '../components/IssuancePanel';
import { ReconciliationDialog } from '../components/ReconciliationDialog';
import { ReturnCheckDialog } from '../components/ReturnCheckDialog';
import { QaReviewDialog } from '../components/QaReviewDialog';
import { ArchiveDialog, DestructionDialog, ExpiryDialog } from '../components/RetentionDialogs';
import { referenceForBatch } from '../domain/yield';
import { ReasonDialog } from '../components/ui/Dialog';
import { IssueBatchDialog } from '../components/IssueBatchDialog';
import { SignatureDialog } from '../components/SignatureDialog';
import { PRODUCTION_UNITS } from '../data/mockProducts';
import { getProductVersions } from '../domain/mbr';
import { reprocessMethodsFor } from '../domain/reprocess';
import { needsReprocessIssue, QA_DECISION_FA } from '../domain/qaReview';
import { blendMethodsFor } from '../domain/blend';
import { toPersianDigits } from '../utils/pagination';
import type { Workspace } from './useWorkspace';

/** The dialogs opened from the workspace and the document's actions */
export function WorkspaceDialogs({ ws }: { ws: Workspace }) {
  const {
    catalog,
    can,
    mbrs,
    batches,
    setIssueDialogMbrId,
    signatureRequest,
    setSignatureRequest,
    isHeaderDialogOpen,
    setIsHeaderDialogOpen,
    isChangingPassword,
    setIsChangingPassword,
    selection,
    setCurrentView,
    setSelection,
    setIsEditorOpen,
    reasonDialog,
    setReasonDialog,
    isReprintDialogOpen,
    setIsReprintDialogOpen,
    isReconciling,
    setIsReconciling,
    isReturnCheckOpen,
    setIsReturnCheckOpen,
    isQaReviewOpen,
    setIsQaReviewOpen,
    retentionDialog,
    setRetentionDialog,
    setDiscardMbrId,
    newProductUnitId,
    setNewProductUnitId,
    newProductRequestId,
    newProductDerivedOf,
    setNewProductDerivedOf,
    setReprocessParentId,
    rejectReprocessId,
    setRejectReprocessId,
    moveLineMbrId,
    setMoveLineMbrId,
    renameMbrId,
    setRenameMbrId,
    setDerivedIssueMbrId,
    setBlendParentId,
    setImportPreset,
    derivedRequestFor,
    setDerivedRequestFor,
    activeBatch,
    activeMbr,
    productFamilies,
    packagingByProduct,
    handleCreateNewProductInLine,
    createProductOnRequest,
    openVersionOnRequest,
    reprocessParent,
    blendParent,
    derivedIssueMbr,
    derivedMethods,
    handleIssueBatch,
    openIssuedBatch,
    issueDialogMbr,
    reprocessMethods,
    derivedIssueMethods,
    loaded,
    discardTarget,
    issuance,
  } = ws;
  return (
    <>
      {moveLineMbrId && (() => {
        const product = mbrs.find((m) => m.id === moveLineMbrId);
        if (!product) return null;
        const baseOf = product.reprocessOfProductId ?? product.blendOfProductId;
        const methodIds = new Set(
          baseOf ? [] : mbrs.filter((m) => m.reprocessOfProductId === product.productId || m.blendOfProductId === product.productId).map((m) => m.productId)
        );
        const moved = new Set([product.productId, ...methodIds]);
        return (
          <MoveLineDialog
            product={productFamilies.find((f) => f.productId === product.productId)?.latest ?? product}
            baseLineId={baseOf ? productFamilies.find((f) => f.productId === baseOf)?.latest.unitId : undefined}
            versionCount={mbrs.filter((m) => m.productId === product.productId).length}
            batchCount={batches.filter((b) => moved.has(b.productId)).length}
            methodCount={methodIds.size}
            onNext={(unitId, reason) => {
              const to = PRODUCTION_UNITS.find((u) => u.id === unitId)?.nameFa ?? unitId;
              const from = PRODUCTION_UNITS.find((u) => u.id === product.unitId)?.nameFa ?? product.unitId;
              setMoveLineMbrId(null);
              setSignatureRequest({
                meaning: `انتقال بچ‌رکورد ${product.code} از ${from} به ${to}`,
                sign: (password) => catalog.moveProductToLine(product.productId, { unitId, reason, password }),
              });
            }}
            onClose={() => setMoveLineMbrId(null)}
          />
        );
      })()}

      {renameMbrId && (() => {
        const product = mbrs.find((m) => m.id === renameMbrId);
        if (!product) return null;
        const latest = productFamilies.find((f) => f.productId === product.productId)?.latest ?? product;
        const packaging = packagingByProduct.get(product.productId)?.latest;
        return (
          <RenameProductDialog
            product={latest}
            packaging={packaging}
            versionCount={mbrs.filter((m) => m.productId === product.productId).length}
            batchCount={batches.filter((b) => b.productId === product.productId).length}
            onNext={(nameFa, reason) => {
              setRenameMbrId(null);
              setSignatureRequest({
                meaning: `اصلاح نام بچ‌رکورد ${latest.code}: «${latest.nameFa}» به «${nameFa}»`,
                sign: (password) => catalog.renameProduct(product.productId, { nameFa, reason, password }),
              });
            }}
            onClose={() => setRenameMbrId(null)}
          />
        );
      })()}

      {signatureRequest && (
        <SignatureDialog
          meaning={signatureRequest.meaning}
          onSign={signatureRequest.sign}
          onClose={() => setSignatureRequest(null)}
        />
      )}

      {reasonDialog === 'NEW_VERSION' && activeMbr && (
        <ChangeRequestPicker
          title={`نسخه جدید MBR ${activeMbr.code}`}
          target={{ kind: 'VERSION', productId: activeMbr.productId }}
          requests={catalog.store?.changeRequests ?? []}
          products={productFamilies.map((f) => f.latest)}
          confirmLabel="ایجاد نسخه جدید MBR"
          canRegister={can('changeRequest.manage')}
          onRegister={catalog.registerChangeRequest}
          onConfirm={(request) => openVersionOnRequest(activeMbr.productId, request)}
          onClose={() => setReasonDialog(null)}
        />
      )}

      {newProductUnitId && (
        <ChangeRequestPicker
          title={`تعریف محصول جدید در ${PRODUCTION_UNITS.find((u) => u.id === newProductUnitId)?.nameFa ?? ''}`}
          target={{ kind: 'NEW' }}
          requests={catalog.store?.changeRequests ?? []}
          products={productFamilies.map((f) => f.latest)}
          confirmLabel="تعریف محصول جدید"
          canRegister={can('changeRequest.manage')}
          onRegister={catalog.registerChangeRequest}
          onConfirm={(request) => createProductOnRequest(request, newProductUnitId, newProductDerivedOf)}
          onClose={() => setNewProductUnitId(null)}
          initialRequestId={newProductRequestId}
        >
          <label className="block space-y-1.5">
            <span className="font-semibold text-slate-700">نوع بچ‌رکورد</span>
            <select value={newProductDerivedOf} onChange={(e) => setNewProductDerivedOf(e.target.value)} className="field">
              <option value="">محصول جدید (روش ساخت اصلی)</option>
              {productFamilies
                .filter((f) => !f.latest.reprocessOfProductId && !f.latest.blendOfProductId)
                .flatMap((f) => [
                  <option key={`R:${f.productId}`} value={`R:${f.productId}`}>
                    روش ری‌پروسس برای {f.latest.code} — {f.latest.nameFa}
                  </option>,
                  <option key={`B:${f.productId}`} value={`B:${f.productId}`}>
                    روش مخلوطی برای {f.latest.code} — {f.latest.nameFa}
                  </option>,
                ])}
            </select>
            {newProductDerivedOf && (
              <span className="block text-slate-600 leading-5">
                روش {newProductDerivedOf.startsWith('B:') ? 'مخلوطی' : 'ری‌پروسس'} کد جداگانه می‌گیرد، از روی روش ساخت فعلی
                محصول شروع می‌شود و پس از ویرایش و تأیید QA قابل استفاده است.
                {newProductDerivedOf.startsWith('B:') && ' برگه بچ شیت آن را خالی بگذارید (در چاپ ردیف‌های خالی دارد).'}
              </span>
            )}
          </label>
        </ChangeRequestPicker>
      )}

      {reasonDialog === 'RETURN_TO_DRAFT' && activeMbr && (
        <ReasonDialog
          title={`برگشت MBR ${activeMbr.code} نسخه ${toPersianDigits(activeMbr.version)} به پیش‌نویس`}
          icon={Undo2}
          label="دلیل برگشت"
          confirmLabel="برگشت به پیش‌نویس"
          onConfirm={(note) => catalog.returnMbrToDraft(activeMbr.id, note)}
          onClose={() => setReasonDialog(null)}
        />
      )}

      {discardTarget && (
        <ReasonDialog
          title={`حذف پیش‌نویس ${discardTarget.code} نسخه ${toPersianDigits(discardTarget.version)}`}
          icon={Trash2}
          description={`پیش‌نویس «${discardTarget.nameFa}» و همه تغییرات ذخیره‌نشده آن حذف می‌شود و قابل بازگشت نیست. ${
            discardTarget.version === 1
              ? 'این محصول نسخه دیگری ندارد، پس خود محصول هم از فهرست حذف می‌شود. '
              : 'نسخه‌های قبلی این محصول تغییری نمی‌کنند. '
          }دلیل حذف و یک نسخه از پیش‌نویس در سابقه ممیزی ثبت می‌شود.`}
          label="دلیل حذف"
          placeholder="مثلاً نسخه آزمایشی / به اشتباه ایجاد شده"
          confirmLabel="حذف پیش‌نویس"
          danger
          onConfirm={async (reason) => {
            await catalog.discardDraft(discardTarget.id, reason);
            setIsEditorOpen(false);
            // Show what remains of the product: its newest other version, if any
            const remaining = getProductVersions(
              mbrs.filter((m) => m.id !== discardTarget.id),
              discardTarget.productId
            )[0];
            if (selection?.kind === 'MBR' && selection.id === discardTarget.id) {
              setSelection(remaining ? { kind: 'MBR', id: remaining.id } : null);
            }
          }}
          onClose={() => setDiscardMbrId(null)}
        />
      )}

      {isReprintDialogOpen && activeBatch && (
        <ReprintRequestDialog issuance={issuance} onClose={() => setIsReprintDialogOpen(false)} />
      )}

      {isReturnCheckOpen && activeBatch && (
        <ReturnCheckDialog
          batch={activeBatch}
          reference={referenceForBatch(activeBatch, activeMbr)}
          onNext={(input) => {
            setIsReturnCheckOpen(false);
            setSignatureRequest({
              meaning: `تحویل و تطبیق چشمی بچ‌رکورد ${activeBatch.batchNo}`,
              sign: async (password) => {
                await catalog.recordReturn(activeBatch.id, { ...input, password });
                void issuance.load();
              },
            });
          }}
          onClose={() => setIsReturnCheckOpen(false)}
        />
      )}

      {retentionDialog === 'ARCHIVE' && activeBatch && (
        <ArchiveDialog
          batch={activeBatch}
          onSave={(input) => catalog.updateBatchTracking(activeBatch.id, input)}
          onClose={() => setRetentionDialog(null)}
        />
      )}

      {retentionDialog === 'EXPIRY' && activeBatch && (
        <ExpiryDialog
          batch={activeBatch}
          onSave={(expiryDateFa) => catalog.updateBatchTracking(activeBatch.id, { expiryDateFa })}
          onClose={() => setRetentionDialog(null)}
        />
      )}

      {retentionDialog === 'DESTRUCTION' && activeBatch && (
        <DestructionDialog
          batch={activeBatch}
          onNext={(input) => {
            setRetentionDialog(null);
            setSignatureRequest({
              meaning: `امحای بچ‌رکورد ${activeBatch.batchNo} طبق TEM-QA-SOP-001 (صورتجلسه ${input.reference})`,
              sign: (password) => catalog.recordDestruction(activeBatch.id, { ...input, password }),
            });
          }}
          onClose={() => setRetentionDialog(null)}
        />
      )}

      {isQaReviewOpen && activeBatch && (
        <QaReviewDialog
          batch={activeBatch}
          reference={referenceForBatch(activeBatch, activeMbr)}
          onNext={(input) => {
            setIsQaReviewOpen(false);
            setSignatureRequest({
              meaning: `تصمیم QA درباره انحراف/راندمان بچ ${activeBatch.batchNo}: ${QA_DECISION_FA[input.decision]}`,
              sign: (password) => catalog.reviewDeviation(activeBatch.id, { ...input, password }),
            });
          }}
          onClose={() => setIsQaReviewOpen(false)}
        />
      )}

      {isReconciling && activeBatch && (
        <ReconciliationDialog
          batch={activeBatch}
          openCopies={issuance.copies.filter((c) => c.status === 'ISSUED' || c.status === 'PRINTING')}
          onDone={() => {
            void issuance.load();
            void catalog.reload();
          }}
          onClose={() => setIsReconciling(false)}
        />
      )}

      {isHeaderDialogOpen && activeBatch && (
        <BatchHeaderDialog
          batch={activeBatch}
          onSave={(patch, reason) => catalog.updateBatchHeader(activeBatch, patch, reason)}
          onClose={() => setIsHeaderDialogOpen(false)}
        />
      )}

      {isChangingPassword && (
        <ChangePasswordScreen asDialog onDone={() => setIsChangingPassword(false)} />
      )}

      {issueDialogMbr && !issueDialogMbr.summary && (
        <IssueBatchDialog
          mbr={issueDialogMbr}
          existingBatches={batches}
          onIssue={handleIssueBatch}
          onIssueRange={(header, range) => catalog.issueBatchRange(issueDialogMbr.id, header, range)}
          onOpenIssuedBatch={openIssuedBatch}
          onClose={() => setIssueDialogMbrId(null)}
        />
      )}

      {reprocessParent && reprocessMethods.length > 0 && loaded(reprocessMethods) && (
        <IssueBatchDialog
          mbr={reprocessMethodsFor(mbrs, reprocessParent.productId)[0]}
          existingBatches={batches}
          reprocess={{
            parent: reprocessParent,
            methods: reprocessMethodsFor(mbrs, reprocessParent.productId),
            ...(needsReprocessIssue(reprocessParent) ? { initialReason: `تصمیم QA: ${reprocessParent.qaReview?.note ?? ''}` } : {}),
          }}
          onIssue={async ({ batchNo: _number, ...header }, choice) => {
            const batch = await catalog.requestReprocess(reprocessParent.id, { methodMbrId: choice!.methodMbrId, reason: choice!.reason, header });
            setSelection({ kind: 'BATCH', id: batch.id });
            setReprocessParentId(null);
            setCurrentView('LINE_WORKSPACE');
          }}
          onClose={() => setReprocessParentId(null)}
        />
      )}

      {reprocessParent && reprocessMethodsFor(mbrs, reprocessParent.productId).length === 0 && (
        <ReprocessSetupDialog
          parent={reprocessParent}
          productName={productFamilies.find((f) => f.productId === reprocessParent.productId)?.latest.nameFa ?? reprocessParent.nameFa}
          pendingMethods={mbrs.filter(
            (m) => m.reprocessOfProductId === reprocessParent.productId && (m.status === 'DRAFT' || m.status === 'IN_REVIEW')
          )}
          canImport={can('mbr.import')}
          canRequest={can('changeRequest.manage')}
          onImport={() => {
            setImportPreset({ reprocessOfProductId: reprocessParent.productId });
            setReprocessParentId(null);
            setCurrentView('IMPORT');
          }}
          onRequest={() => {
            setDerivedRequestFor({ productId: reprocessParent.productId, kind: 'REPROCESS' });
            setReprocessParentId(null);
          }}
          onOpenMethod={(mbrId) => {
            setSelection({ kind: 'MBR', id: mbrId });
            setReprocessParentId(null);
            setCurrentView('LINE_WORKSPACE');
          }}
          onClose={() => setReprocessParentId(null)}
        />
      )}

      {derivedIssueMbr && loaded(derivedIssueMethods) && (
        <IssueBatchDialog
          mbr={derivedIssueMbr}
          existingBatches={batches}
          {...(derivedIssueMbr.blendOfProductId
            ? { blend: { methods: derivedMethods(derivedIssueMbr) } }
            : {
                reprocess: {
                  methods: derivedMethods(derivedIssueMbr),
                  candidates: batches.filter((b) => b.productId === derivedIssueMbr.reprocessOfProductId && !b.isBlendBatch),
                  productCode: productFamilies.find((f) => f.productId === derivedIssueMbr.reprocessOfProductId)?.latest.code,
                },
              })}
          onIssue={async ({ batchNo, ...rest }, choice) => {
            const batch = derivedIssueMbr.blendOfProductId
              ? await catalog.createBlendFromMethod(choice!.methodMbrId, { header: { batchNo, ...rest }, sourceBatchNos: choice!.sourceBatchNos })
              : await catalog.requestReprocessByNo({
                  methodMbrId: choice!.methodMbrId,
                  parentBatchNo: choice!.parentBatchNo,
                  reason: choice!.reason,
                  header: rest,
                });
            setSelection({ kind: 'BATCH', id: batch.id });
            setDerivedIssueMbrId(null);
            setCurrentView('LINE_WORKSPACE');
          }}
          onClose={() => setDerivedIssueMbrId(null)}
        />
      )}

      {blendParent && blendMethodsFor(mbrs, blendParent.productId).length > 0 && (
        <IssueBatchDialog
          mbr={blendMethodsFor(mbrs, blendParent.productId)[0]}
          existingBatches={batches}
          blend={{ parent: blendParent, methods: blendMethodsFor(mbrs, blendParent.productId) }}
          onIssue={async (header, choice) => {
            const batch = await catalog.createBlend(blendParent.id, {
              methodMbrId: choice!.methodMbrId,
              header,
              sourceBatchNos: choice!.sourceBatchNos,
            });
            setSelection({ kind: 'BATCH', id: batch.id });
            setBlendParentId(null);
            setCurrentView('LINE_WORKSPACE');
          }}
          onClose={() => setBlendParentId(null)}
        />
      )}

      {blendParent && blendMethodsFor(mbrs, blendParent.productId).length === 0 && (
        <ReprocessSetupDialog
          kind="BLEND"
          parent={blendParent}
          productName={productFamilies.find((f) => f.productId === blendParent.productId)?.latest.nameFa ?? blendParent.nameFa}
          pendingMethods={mbrs.filter(
            (m) => m.blendOfProductId === blendParent.productId && (m.status === 'DRAFT' || m.status === 'IN_REVIEW')
          )}
          canImport={can('mbr.import')}
          canRequest={can('changeRequest.manage')}
          onImport={() => {
            setImportPreset({ blendOfProductId: blendParent.productId });
            setBlendParentId(null);
            setCurrentView('IMPORT');
          }}
          onRequest={() => {
            setDerivedRequestFor({ productId: blendParent.productId, kind: 'BLEND' });
            setBlendParentId(null);
          }}
          onOpenMethod={(mbrId) => {
            setSelection({ kind: 'MBR', id: mbrId });
            setBlendParentId(null);
            setCurrentView('LINE_WORKSPACE');
          }}
          onClose={() => setBlendParentId(null)}
        />
      )}

      {derivedRequestFor && (() => {
        const product = productFamilies.find((f) => f.productId === derivedRequestFor.productId)?.latest;
        const label = derivedRequestFor.kind === 'BLEND' ? 'مخلوطی' : 'ری‌پروسس';
        return (
          <ChangeRequestDialog
            products={productFamilies.map((f) => f.latest)}
            initial={{
              requestType: 'CREATE',
              documentName: (derivedRequestFor.kind === 'BLEND'
                ? `بچ رکورد ${product?.nameFa ?? ''} مخلوطی`
                : `بچ رکورد ری‌پروسس ${product?.nameFa ?? ''}`
              ).trim(),
              requestingUnit: PRODUCTION_UNITS.find((u) => u.id === product?.unitId)?.nameFa ?? '',
              reason: `تعریف روش ${label}`,
            }}
            onSave={async (fields) => {
              const saved = await catalog.registerChangeRequest(fields);
              // Approved on the form: define the method right away, as a reprocess / blending method of the product
              if (saved.qaDecision === 'APPROVED' && can('mbr.edit') && product) {
                handleCreateNewProductInLine(product.unitId, saved.id);
                setNewProductDerivedOf(`${derivedRequestFor.kind === 'BLEND' ? 'B' : 'R'}:${product.productId}`);
              }
              return saved;
            }}
            onClose={() => setDerivedRequestFor(null)}
          />
        );
      })()}

      {rejectReprocessId && (
        <ReasonDialog
          title="رد درخواست ری‌پروسس"
          icon={Trash2}
          description="بچ ری‌پروسس چاپ نشده است و با رد درخواست حذف می‌شود؛ درخواست و دلیل رد در سابقه ممیزی می‌ماند."
          label="دلیل رد"
          confirmLabel="رد درخواست"
          danger
          onConfirm={async (reason) => {
            const parent = await catalog.rejectReprocess(rejectReprocessId, reason);
            if (parent) setSelection({ kind: 'BATCH', id: parent.id });
          }}
          onClose={() => setRejectReprocessId(null)}
        />
      )}
    </>
  );
}
