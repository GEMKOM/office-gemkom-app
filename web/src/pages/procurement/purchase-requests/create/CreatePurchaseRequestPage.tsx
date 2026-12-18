import { Alert, Button, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import {
  activePaymentTermsQueryOptions,
  availablePlanningItemsCountQueryOptions,
  createPurchaseRequest,
  currencyRatesQueryOptions,
  deletePurchaseRequestDraft,
  getProcurementPlanningItem,
  getPurchaseRequestDraft,
  invalidatePurchaseRequests,
  purchaseRequestKeys,
  savePurchaseRequestDraft,
  submitPurchaseRequest,
  updatePurchaseRequestDraft,
  type PurchaseRequestDraft,
} from '@/api/procurement/purchaseRequests';
import { talepLineKeys, type SupplierSuggestion, type TalepLine } from '@/api/procurement/talepLines';
import { confirm, FaIcon, notify, PageHeader, type CellEdit } from '@/ui';
import { truncate } from '../shared/columns';
import { rfqSourceFromTalep } from '../shared/rfq/rfq';
import { RfqDialog } from '../shared/rfq/RfqDialog';
import classes from './CreatePurchaseRequest.module.css';
import { DraftsModal, SaveDraftModal } from './dialogs/DraftDialogs';
import { MergeModal } from './dialogs/MergeModal';
import { OfferModal } from './dialogs/OfferModal';
import { QuoteImportModal, type QuoteImportApply } from './dialogs/QuoteImportModal';
import { SupplierModal } from './dialogs/SupplierModal';
import { startQty } from './lines/lineQuantities';
import { TalepLineActions } from './lines/TalepLineActions';
import { TalepLinesTable } from './lines/TalepLinesTable';
import {
  applyMerges,
  buildDraftPayload,
  buildSubmitPayload,
  clearItems,
  clearStorage,
  clearSuppliers,
  duplicateItemsMessage,
  editItem,
  emptyState,
  fromStorage,
  hasAutosaveContent,
  itemFromPlanning,
  mergeGroups,
  newSupplierId,
  planningIds,
  removeItems,
  removeSupplier,
  rowMarks,
  STORAGE_KEY,
  stateFromDraft,
  toStorage,
  unplannedItemsMessage,
  validateAll,
  validateHeader,
  withItems,
  type DraftPayload,
  type EditableField,
  type PrItem,
  type PrState,
  type PrSupplier,
  type RowMark,
} from './model';
import { notifyLines } from './notifyLines';
import panelClasses from './panel/TalepPanel.module.css';
import type { Touched } from './panel/TalepFields';
import { TalepFullView } from './panel/TalepFullView';
import { TalepDock, TalepPanel } from './panel/TalepPanel';
import { applyQuoteImport, planQuoteImport } from './quoteImport';
import { useAutosave } from './useAutosave';

// Satın Alma → Talep Oluştur: the planning lines waiting for procurement as
// the page's table; ticked lines go on the talep docked on the right, which
// opens at full width for offers and the comparison.

type Dialog =
  | { kind: 'merge' }
  | { kind: 'supplier'; editing: PrSupplier | null; pick?: number | null }
  | { kind: 'offer'; supplier: PrSupplier }
  | { kind: 'drafts' }
  | { kind: 'save-draft'; payload: DraftPayload }
  | { kind: 'rfq'; supplierKey: string | null }
  | { kind: 'quote-import'; supplierId: string | null };

/** docked: beside the table; min: a bar at the bottom right; full: the whole screen. */
type PanelMode = 'docked' | 'min' | 'full';
const MODE_KEY = 'purchaseRequestPanelMode';

function readStorage(): PrState | null {
  try {
    return fromStorage(localStorage.getItem(STORAGE_KEY));
  } catch {
    return null;
  }
}

function storeNow(state: PrState) {
  try {
    localStorage.setItem(STORAGE_KEY, toStorage(state));
  } catch {
    // Blocked storage: nothing to restore on reload.
  }
}

function wipeStorage() {
  try {
    clearStorage(localStorage);
  } catch {
    // Blocked storage.
  }
}

function readMode(): PanelMode {
  try {
    return localStorage.getItem(MODE_KEY) === 'min' ? 'min' : 'docked';
  } catch {
    return 'docked';
  }
}

function storeMode(mode: PanelMode) {
  try {
    if (mode !== 'full') localStorage.setItem(MODE_KEY, mode);
  } catch {
    // Blocked storage.
  }
}

const hasOffers = (state: PrState, itemIds: ReadonlySet<string>) =>
  Object.values(state.offers).some((byItem) => Object.keys(byItem ?? {}).some((id) => itemIds.has(id)));

/** The items carrying any of these planning lines (a merged row carries several). */
function itemsOfLines(items: readonly PrItem[], lineIds: ReadonlySet<number>): PrItem[] {
  return items.filter((i) => planningIds([i]).some((id) => lineIds.has(id)));
}

export function CreatePurchaseRequestPage() {
  const queryClient = useQueryClient();
  const rates = useQuery(currencyRatesQueryOptions()).data ?? null;
  const planningCount = useQuery(availablePlanningItemsCountQueryOptions());
  const [state, setState] = useState<PrState>(() => readStorage() ?? emptyState());
  const latest = useRef(state);
  useLayoutEffect(() => {
    latest.current = state;
  });
  const autosave = useAutosave(state, rates);
  const [dialog, setDialog] = useState<Dialog | null>(null);
  const [mode, setModeState] = useState<PanelMode>(readMode);
  const setMode = useCallback((next: PanelMode) => {
    setModeState(next);
    storeMode(next);
  }, []);
  /** The panel was opened with nothing on it yet (Taslaklar, a new talep). */
  const [openedEmpty, setOpenedEmpty] = useState(false);
  const [touched, setTouched] = useState<Touched>({});
  /** Submit-time row marks, valid until the next change (legacy renderAll cleared them). */
  const [marksFor, setMarksFor] = useState<{ state: PrState; marks: Record<string, RowMark> } | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** A request created whose submit failed: Gönder again only submits it (if nothing changed). */
  const created = useRef<{ id: number; snapshot: string } | null>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const comparisonRef = useRef<HTMLDivElement>(null);

  const update = useCallback((fn: (s: PrState) => PrState) => setState(fn), []);

  const headerErrors = validateHeader(state);
  const errors = {
    title: touched.title ? headerErrors.title : undefined,
    description: touched.description ? headerErrors.description : undefined,
    needed_date: touched.needed_date ? headerErrors.needed_date : undefined,
  };
  const touch = useCallback((key: keyof Touched) => setTouched((t) => (t[key] ? t : { ...t, [key]: true })), []);

  const clearPage = useCallback(() => {
    autosave.markExternal();
    wipeStorage();
    setState(emptyState());
    setTouched({});
    setMarksFor(null);
    setOpenedEmpty(false);
    setModeState((m) => (m === 'full' ? 'docked' : m));
  }, [autosave]);

  const refreshLines = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: talepLineKeys.all });
    void planningCount.refetch();
  }, [queryClient, planningCount]);

  // ---------------------------------------------------------------- lines ⇄ talep

  /** Files come with the line's detail (the list carries a count only). */
  const attachFiles = useCallback(
    async (lines: TalepLine[]) => {
      for (const line of lines) {
        try {
          const full = await getProcurementPlanningItem(line.id);
          const assets = (full.files ?? []).filter((f) => f.asset_id).map((f) => f.asset_id as number);
          if (!assets.length) continue;
          update((s) => ({
            ...s,
            items: s.items.map((i) =>
              i.source_planning_request_item_id === line.id ? { ...i, file_asset_ids: assets } : i,
            ),
          }));
        } catch {
          // The line goes without its files, as when the legacy fetch failed.
        }
      }
    },
    [update],
  );

  const onTalepChange = useCallback(
    async (ids: number[], rows: ReadonlyMap<number, TalepLine>) => {
      const current = latest.current;
      const onTalep = new Set(planningIds(current.items));
      const next = new Set(ids);
      const removed = new Set([...onTalep].filter((id) => !next.has(id)));
      const added = ids.filter((id) => !onTalep.has(id));

      if (removed.size) {
        const items = itemsOfLines(current.items, removed);
        const itemIds = new Set(items.map((i) => i.id));
        const merged = items.some((i) => planningIds([i]).length > 1);
        if (hasOffers(current, itemIds) || merged) {
          const ok = await confirm({
            title: 'Talepten çıkar',
            danger: true,
            message: merged
              ? 'Bu kalem birleştirilmiş bir satırda. Satırın tamamı ve teklifleri talepten çıkarılacak.'
              : `${items.length} malzeme ve girilmiş teklifleri talepten çıkarılacak.`,
            confirmLabel: 'Evet, Çıkar',
            cancelLabel: 'İptal',
          });
          if (!ok) return;
        }
        update((s) => removeItems(s, itemIds));
      }

      if (added.length) {
        const lines = added.map((id) => rows.get(id)).filter((r): r is TalepLine => !!r && startQty(r) > 0);
        if (!lines.length) return;
        update((s) => {
          const fresh = lines.filter((l) => !planningIds(s.items).includes(l.id));
          return withItems(s, [...s.items, ...fresh.map((l) => itemFromPlanning(l, startQty(l)))]);
        });
        if (mode !== 'full' && mode !== 'min') setMode('docked');
        void attachFiles(lines.filter((l) => (l.files_count ?? 0) > 0 && !l.files));
      }
    },
    [update, attachFiles, mode, setMode],
  );

  // ---------------------------------------------------------------- items

  const onCellEdit = useCallback(
    ({ row, columnKey, value }: CellEdit<PrItem>) => {
      update((s) => editItem(s, row.id, columnKey as EditableField, value));
      notify.success('Malzeme başarıyla güncellendi');
    },
    [update],
  );

  const removeItem = useCallback(
    async (item: PrItem) => {
      if (hasOffers(latest.current, new Set([item.id]))) {
        const ok = await confirm({
          title: 'Talepten çıkar',
          danger: true,
          message: 'Bu malzemeyi talepten çıkarmak istediğinizden emin misiniz?',
          details: (
            <Stack gap={2}>
              <Text size="sm"><strong>Kod:</strong> {item.code}</Text>
              <Text size="sm"><strong>Ad:</strong> {item.name}</Text>
              <Text size="sm"><strong>İş No:</strong> {item.job_no || '-'}</Text>
              {item.specs ? <Text size="sm"><strong>Özellikler:</strong> {truncate(item.specs, 100)}</Text> : null}
            </Stack>
          ),
          description: 'Bu malzeme için girilen tedarikçi teklifleri de silinecektir.',
          confirmLabel: 'Evet, Çıkar',
          cancelLabel: 'İptal',
        });
        if (!ok) return;
      }
      update((s) => removeItems(s, new Set([item.id])));
    },
    [update],
  );

  const clearAllItems = async () => {
    if (!state.items.length) return;
    const ok = await confirm({
      title: 'Tüm Malzemeleri Silme Onayı',
      danger: true,
      subtitle: 'Dikkat: Bu işlem geri alınamaz!',
      message: (
        <>
          <strong>{`${state.items.length} adet malzeme`}</strong> talepten çıkarılacak. Bu işlem:
          <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
            <li>Tüm malzemeleri talepten çıkaracak</li>
            <li>Tüm tedarikçi tekliflerini silecek</li>
            <li>Karşılaştırma tablosunu temizleyecek</li>
          </ul>
        </>
      ),
      confirmLabel: 'Evet, Tümünü Sil',
      cancelLabel: 'İptal',
    });
    if (!ok) return;
    update(clearItems);
    notify.success('Tüm malzemeler başarıyla silindi');
  };

  const clearTalep = async () => {
    if (!hasAutosaveContent(state)) {
      clearPage();
      return;
    }
    const ok = await confirm({
      title: 'Talebi Temizle',
      danger: true,
      message: 'Talepteki malzemeler, tedarikçiler ve teklifler temizlenecek. Kayıtlı taslaklar silinmez.',
      confirmLabel: 'Evet, Temizle',
      cancelLabel: 'İptal',
    });
    if (ok) clearPage();
  };

  const openMerge = () => {
    if (!state.items.length) return;
    if (mergeGroups(state.items).length === 0) {
      notify.info('Birleştirilecek aynı kodlu malzeme bulunamadı.');
      return;
    }
    setDialog({ kind: 'merge' });
  };

  // ---------------------------------------------------------------- suppliers

  const deleteSupplier = async (supplier: PrSupplier) => {
    const ok = await confirm({
      message: 'Bu tedarikçiyi silmek istediğinizden emin misiniz? Tüm teklif verileri de silinecektir.',
      danger: true,
    });
    if (ok) update((s) => removeSupplier(s, supplier.id));
  };

  const clearAllSuppliers = async () => {
    if (!state.suppliers.length) return;
    const ok = await confirm({
      message: 'Tüm tedarikçileri ve ilişkili teklif verilerini silmek istediğinizden emin misiniz? Bu işlem geri alınamaz.',
      danger: true,
    });
    if (ok) update(clearSuppliers);
  };

  /** A suggested supplier goes straight on the talep when its defaults are complete. */
  const addSuggested = async ({ supplier }: SupplierSuggestion) => {
    let terms: { id: number | string }[] = [];
    try {
      terms = await queryClient.fetchQuery(activePaymentTermsQueryOptions());
    } catch {
      // Without the terms the supplier form asks for them.
    }
    const term = supplier.default_payment_terms;
    if (term == null || !terms.some((t) => String(t.id) === String(term))) {
      setDialog({ kind: 'supplier', editing: null, pick: supplier.id });
      return;
    }
    const tax = Number(supplier.default_tax_rate);
    update((s) => ({
      ...s,
      suppliers: [
        ...s.suppliers,
        {
          id: newSupplierId(),
          name: supplier.name.trim(),
          contact_person: supplier.contact_person ?? '',
          phone: supplier.phone ?? '',
          email: supplier.email ?? '',
          default_currency: supplier.default_currency || 'TRY',
          default_payment_terms: String(term),
          default_tax_rate: Number.isFinite(tax) && supplier.default_tax_rate !== null ? tax : 20,
          status: supplier.status,
          rating_score: supplier.rating_score,
          rating_count: supplier.rating_count,
        },
      ],
    }));
    notify.success(`${supplier.name} talebe eklendi`);
  };

  // ---------------------------------------------------------------- drafts

  const persistDraft = async (payload: DraftPayload, title: string, overwriteId?: number): Promise<boolean> => {
    const body = { ...payload, title, data: { ...payload.data, title } };
    try {
      let saved: PurchaseRequestDraft;
      let message = 'Taslak başarıyla kaydedildi!';
      if (overwriteId) {
        try {
          saved = await updatePurchaseRequestDraft(overwriteId, body);
          message = 'Taslağın üzerine yazıldı!';
        } catch (error) {
          if ((error as { status?: number }).status !== 404) throw error;
          saved = await savePurchaseRequestDraft(body);
          message = 'Önceki taslak bulunamadı, yeni taslak olarak kaydedildi.';
        }
      } else {
        saved = await savePurchaseRequestDraft(body);
      }
      notify.success(message);
      // The "Oto" row now points at this named draft (data.source_draft).
      await autosave.flush({ ...state, title, savedDraft: { id: saved.id, title: saved.title } });
      void queryClient.invalidateQueries({ queryKey: purchaseRequestKeys.drafts });
      clearPage();
      return true;
    } catch (error) {
      notify.error(`Taslak kaydedilirken hata oluştu: ${(error as Error).message}`);
      return false;
    }
  };

  const saveDraft = async () => {
    const built = buildDraftPayload(state, rates, { strict: true });
    if ('error' in built) {
      notifyLines.error(built.error);
      return;
    }
    if (state.savedDraft?.id) {
      setDialog({ kind: 'save-draft', payload: built.payload });
      return;
    }
    await persistDraft(built.payload, built.payload.title);
  };

  const loadDraft = async (id: number, opts: { full?: boolean } = {}) => {
    setDialog(null);
    try {
      const draft = await getPurchaseRequestDraft(id);
      if (!draft) {
        notify.error('Taslak bulunamadı');
        return;
      }
      const next = stateFromDraft(draft);
      autosave.markExternal();
      wipeStorage();
      storeNow(next);
      setState(next);
      setTouched({});
      setMarksFor(null);
      if (opts.full) setMode('full');
      else if (mode === 'min') setMode('docked');
      notify.success('Taslak yüklendi');
    } catch (error) {
      notify.error(`Taslak yüklenirken hata oluştu: ${(error as Error).message}`);
    }
  };

  // ?draft=<id> (Revize Et opens its draft so): load it full page, once. The
  // page keeps its work in this browser's storage, so ask before replacing any.
  const [searchParams, setSearchParams] = useSearchParams();
  const draftParam = searchParams.get('draft');
  const openedDraftParam = useRef<string | null>(null);
  const loadDraftRef = useRef(loadDraft);
  useLayoutEffect(() => {
    loadDraftRef.current = loadDraft;
  });
  useEffect(() => {
    if (!draftParam || openedDraftParam.current === draftParam) return;
    openedDraftParam.current = draftParam;
    setSearchParams(
      (params) => {
        const next = new URLSearchParams(params);
        next.delete('draft');
        return next;
      },
      { replace: true },
    );
    const id = Number(draftParam);
    if (!Number.isInteger(id) || id <= 0) return;
    void (async () => {
      const current = latest.current;
      if (hasAutosaveContent(current)) {
        const ok = await confirm({
          title: 'Taslağı Aç',
          message: `Bu sayfada üzerinde çalışılan bir talep var${current.title ? ` ("${current.title}")` : ''}. Taslak onun yerine açılsın mı? Mevcut çalışmayı saklamak için Vazgeç'e basıp Taslak Kaydet'i kullanın; açılacak taslak Taslaklar'da bekler.`,
          confirmLabel: 'Taslağı Aç',
          cancelLabel: 'Vazgeç',
        });
        if (!ok) return;
      }
      await loadDraftRef.current(id, { full: true });
    })();
  }, [draftParam, setSearchParams]);

  const deleteDraft = async (id: number) => {
    const ok = await confirm({ message: 'Bu taslağı silmek istediğinizden emin misiniz?', danger: true });
    if (!ok) return;
    try {
      await deletePurchaseRequestDraft(id);
      notify.success('Taslak başarıyla silindi!');
      if (state.savedDraft?.id === id) update((s) => ({ ...s, savedDraft: null }));
      autosave.forgetSnapshot();
      void queryClient.invalidateQueries({ queryKey: purchaseRequestKeys.drafts });
    } catch (error) {
      notify.error(`Taslak silinirken hata oluştu: ${(error as Error).message}`);
    }
  };

  // ---------------------------------------------------------------- submit

  const submit = async () => {
    setSubmitting(true);
    try {
      const problems = validateAll(state);
      if (problems.length) {
        for (const message of problems) notify.error(message);
        setTouched({ title: true, description: true, needed_date: true });
        setMarksFor({ state, marks: rowMarks(state) });
        const headerWrong = Object.keys(validateHeader(state)).length > 0;
        // Offers and recommendations are set in the full view: open it there.
        if (!headerWrong && mode !== 'full') setMode('full');
        window.setTimeout(() => {
          (headerWrong ? titleRef.current : comparisonRef.current)?.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        }, 50);
        return;
      }
      const duplicate = duplicateItemsMessage(state.items);
      if (duplicate) {
        notifyLines.error(duplicate);
        return;
      }
      const unplanned = unplannedItemsMessage(state.items);
      if (unplanned) {
        notifyLines.error(unplanned);
        return;
      }
      const payload = buildSubmitPayload(state, rates);
      // What the user entered (the EUR total also moves when the rates arrive).
      const snapshot = JSON.stringify({ ...payload, total_amount_eur: null });
      let id: number;
      if (created.current && created.current.snapshot === snapshot) {
        id = created.current.id;
      } else {
        id = (await createPurchaseRequest(payload)).id;
        created.current = { id, snapshot };
      }
      await submitPurchaseRequest(id);
      created.current = null;
      notify.success('Talep başarıyla gönderildi!');
      void invalidatePurchaseRequests(queryClient);
      refreshLines();
      clearPage();
    } catch (error) {
      notify.error(`Talep gönderilirken hata oluştu: ${(error as Error).message}`);
    } finally {
      setSubmitting(false);
    }
  };

  // ---------------------------------------------------------------- render

  const marks = marksFor?.state === state ? marksFor.marks : undefined;
  const count = planningCount.data ?? 0;
  const showPanel = hasAutosaveContent(state) || openedEmpty;
  const talepIds = planningIds(state.items);
  const savedLabel = autosave.showIndicator ? ' · otomatik kaydedildi' : null;

  const panelProps = {
    state,
    update,
    errors,
    touch,
    titleRef,
    submitting,
    savedLabel,
    onSaveDraft: () => void saveDraft(),
    onShowDrafts: () => setDialog({ kind: 'drafts' }),
    onSubmit: () => void submit(),
    onRemoveItem: (item: PrItem) => void removeItem(item),
    onAddSupplier: () => setDialog({ kind: 'supplier', editing: null }),
    onOffer: (supplier: PrSupplier) => setDialog({ kind: 'offer', supplier }),
    onEditSupplier: (supplier: PrSupplier) => setDialog({ kind: 'supplier', editing: supplier }),
    onDeleteSupplier: (supplier: PrSupplier) => void deleteSupplier(supplier),
    onAddSuggested: (s: SupplierSuggestion) => void addSuggested(s),
    onRequestQuote: (supplier?: PrSupplier) => {
      if (!state.items.length) {
        notify.warning('Teklif istemek için önce talebe kalem ekleyin.');
        return;
      }
      setDialog({ kind: 'rfq', supplierKey: supplier?.id ?? null });
    },
    onImportQuote: (supplier?: PrSupplier) => {
      if (!state.items.length || !state.suppliers.length) {
        notify.warning('Teklif yüklemek için talepte kalem ve tedarikçi olmalı.');
        return;
      }
      setDialog({ kind: 'quote-import', supplierId: supplier?.id ?? null });
    },
  };

  // Teklif Yükle: the plan is made again on the latest talep, then applied.
  const importQuote = ({ rfq, supplierId, withQuote }: QuoteImportApply) => {
    const supplier = latest.current.suppliers.find((s) => s.id === supplierId);
    if (!supplier) return;
    const plan = planQuoteImport(rfq, latest.current, supplier);
    if (plan.blockers.length) {
      notify.error(plan.blockers.join(' '));
      return;
    }
    update((s) => applyQuoteImport(s, planQuoteImport(rfq, s, supplier), { withQuote, quote: rfq.quote }));
    notify.success(`${supplier.name}: ${plan.fillCount} kalemin teklifi aktarıldı.`);
  };

  // Lines that went onto an existing purchase request leave the talep.
  const onLinesAttached = (ids: number[]) => {
    const items = itemsOfLines(latest.current.items, new Set(ids));
    if (items.length) update((s) => removeItems(s, new Set(items.map((i) => i.id))));
    void planningCount.refetch();
  };
  // The İşlemler menu, in the docked panel and in the full view alike.
  const lineActions = (size: 'compact-xs' | 'xs') => (
    <TalepLineActions size={size} lineIds={talepIds} onAttached={onLinesAttached} />
  );

  return (
    <>
      <PageHeader
        title="Satın Alma Talebi Oluştur"
        subtitle="Planlama talebi kalemlerini seçin; seçtikleriniz sağdaki talebe eklenir"
        icon="file-invoice"
        backTo="/procurement/purchase-requests/"
        stats={[
          {
            id: 'talep-waiting-lines',
            label: 'Talep bekleyen kalem',
            value: planningCount.isPending ? '–' : count.toLocaleString('tr-TR'),
          },
        ]}
        actions={
          <>
            <Button variant="default" leftSection={<FaIcon icon="fas fa-layer-group" />} onClick={() => setDialog({ kind: 'drafts' })}>
              Taslakları Görüntüle
            </Button>
            {!showPanel ? (
              <Button
                leftSection={<FaIcon icon="fas fa-file-circle-plus" />}
                onClick={() => {
                  setOpenedEmpty(true);
                  setMode('docked');
                }}
              >
                Yeni Talep
              </Button>
            ) : null}
          </>
        }
      />
      {autosave.showIndicator && (!showPanel || mode === 'min') ? (
        <div className={classes.autosave} role="status">
          <Alert color="green" p="xs" withCloseButton={false}>
            Otomatik kaydedildi
          </Alert>
        </div>
      ) : null}

      <div className={panelClasses.layout}>
        <div className={panelClasses.main}>
          <TalepLinesTable talepIds={talepIds} onTalepChange={(ids, rows) => void onTalepChange(ids, rows)} />
        </div>
        {showPanel && mode === 'docked' ? (
          <TalepPanel
            {...panelProps}
            onQuantity={(item, quantity) => update((s) => editItem(s, item.id, 'quantity', quantity))}
            onExpand={() => setMode('full')}
            onMinimize={() => setMode('min')}
            onClear={() => void clearTalep()}
            lineActions={lineActions('compact-xs')}
          />
        ) : null}
      </div>
      {showPanel && mode === 'min' ? <TalepDock state={state} onOpen={() => setMode('docked')} /> : null}
      {showPanel && mode === 'full' ? (
        <TalepFullView
          {...panelProps}
          comparisonRef={comparisonRef}
          rates={rates}
          marks={marks}
          onCollapse={() => setMode('docked')}
          onCellEdit={onCellEdit}
          onMerge={openMerge}
          onClearItems={() => void clearAllItems()}
          onClearSuppliers={() => void clearAllSuppliers()}
          lineActions={lineActions('xs')}
        />
      ) : null}

      {dialog?.kind === 'merge' ? (
        <MergeModal
          items={state.items}
          onClose={() => setDialog(null)}
          onMerge={(merges, summary) => {
            update((s) => applyMerges(s, merges));
            setDialog(null);
            notifyLines.success(summary);
          }}
        />
      ) : null}
      {dialog?.kind === 'supplier' ? (
        <SupplierModal
          editing={dialog.editing}
          initialSupplierId={dialog.pick}
          onClose={() => setDialog(null)}
          onSave={(supplier) =>
            update((s) => ({
              ...s,
              suppliers: s.suppliers.some((x) => x.id === supplier.id)
                ? s.suppliers.map((x) => (x.id === supplier.id ? supplier : x))
                : [...s.suppliers, supplier],
            }))
          }
        />
      ) : null}
      {dialog?.kind === 'offer' ? (
        <OfferModal
          supplier={dialog.supplier}
          items={state.items}
          existing={state.offers[dialog.supplier.id]}
          onClose={() => setDialog(null)}
          onSave={(offers) => update((s) => ({ ...s, offers: { ...s.offers, [dialog.supplier.id]: offers } }))}
        />
      ) : null}
      {dialog?.kind === 'rfq' ? (
        <RfqDialog
          source={rfqSourceFromTalep(state)}
          initialSupplierKey={dialog.supplierKey}
          onClose={() => setDialog(null)}
        />
      ) : null}
      {dialog?.kind === 'quote-import' ? (
        <QuoteImportModal
          state={state}
          supplierId={dialog.supplierId}
          onClose={() => setDialog(null)}
          onApply={importQuote}
        />
      ) : null}
      {dialog?.kind === 'drafts' ? (
        <DraftsModal
          openDraftId={state.savedDraft?.id ?? null}
          onClose={() => setDialog(null)}
          onLoad={(id) => void loadDraft(id)}
          onDelete={(id) => void deleteDraft(id)}
        />
      ) : null}
      {dialog?.kind === 'save-draft' && state.savedDraft ? (
        <SaveDraftModal
          existing={state.savedDraft}
          initialName={dialog.payload.title}
          onClose={() => setDialog(null)}
          onSave={(saveMode, name) =>
            persistDraft(dialog.payload, name, saveMode === 'overwrite' ? state.savedDraft!.id : undefined)
          }
        />
      ) : null}
    </>
  );
}
