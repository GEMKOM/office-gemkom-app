import {
  Alert,
  Box,
  Button,
  Group,
  NumberInput,
  SegmentedControl,
  Table,
  Text,
} from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useState } from 'react';
import {
  planningRequestKeys,
  planningRequestQueryOptions,
  submitStockCheck,
  warehouseRequestsQueryOptions,
  type PlanningRequest,
  type PlanningRequestItem,
} from '@/api/planning/planningRequests';
import { lookupCardsByCode } from '@/api/procurement/items';
import {
  createPieces,
  pieceKeys,
  piecesQueryOptions,
  type MaterialPiece,
} from '@/api/warehouse/pieces';
import {
  BAR_METRES_INPUT,
  barMetres,
  barMetresProblem,
  formatDate,
  formatQuantity,
  metresToMm,
  quantityString,
} from '@/lib/format';
import { shareSizeParts } from '@/lib/sizeParts';
import { downloadItemsCsv } from '@/pages/planning/department-requests/exportCsv';
import {
  buildStockCheckSheet,
  exportStockCheckExcel,
  type StockCheckLine,
} from './exportStockCheck';
import { StockCheckReport } from './StockCheckReport';
import type { PlanRow } from '@/api/manufacturing/cuttingPlans';
import {
  CuttingPlansInStockCheck,
  useCuttingPlansInStockCheck,
} from '@/pages/warehouse/cutting-plans/CuttingPlansInStockCheck';
import {
  confirm,
  DataTable,
  DetailModal,
  FaIcon,
  FilterBar,
  FormModal,
  notify,
  PageHeader,
  PaperPrintCopy,
  SizedQuantity,
  StatusBadge,
  usePaperPrint,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';

const URL_DEFAULTS = { view: 'bekleyen', search: '', page: '1', page_size: '20', request: '' };
const PAGE_SIZE = 20;
const EMPTY: PlanningRequest[] = [];
const EMPTY_PLANS: PlanRow[] = [];

const PRIORITY: Record<string, { label: string; color: 'grey' | 'orange' | 'red' }> = {
  normal: { label: 'Normal', color: 'grey' },
  urgent: { label: 'Acil', color: 'orange' },
  critical: { label: 'Kritik', color: 'red' },
};

const num = (value: unknown) => {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
};

/** Plate / bar cards are stocked as pieces, not as a free balance. */
const isPieceLine = (item: PlanningRequestItem) =>
  item.item_material_class === 'plate' || item.item_material_class === 'boy';
/** Bars are given from stock by picking Hammadde lots; plates are not. */
const isBarLine = (item: PlanningRequestItem) => item.item_material_class === 'boy';

/** Bars picked per lot: piece id → count. */
type Picks = Record<number, number | string>;

const freeBars = (lot: MaterialPiece) => lot.available_quantity ?? lot.quantity;

/** What `count` bars of a lot come to in the card's unit (null: no kg/m on the card). */
function barsQuantity(lot: MaterialPiece, count: number, unit: string): number | null {
  const u = unit.toLowerCase();
  if (u === 'metre') return (num(lot.length_mm) * count) / 1000;
  if (u === 'adet') return count;
  return lot.unit_kg === null ? null : num(lot.unit_kg) * count;
}

const pickList = (picks: Picks | undefined) =>
  Object.entries(picks ?? {})
    .map(([piece, count]) => ({ piece: Number(piece), quantity: Math.trunc(num(count)) }))
    .filter((p) => p.quantity > 0);

const filters: FilterConfig<'search'>[] = [
  { type: 'text', key: 'search', label: 'Ara', placeholder: 'Talep no, başlık…', span: 3 },
];

const columns: DataTableColumn<PlanningRequest>[] = [
  {
    key: 'request_number',
    header: 'Talep',
    render: (row) => (
      <div>
        <Text size="sm" fw={600}>
          {row.request_number}
        </Text>
        <Text size="xs" c="dimmed">
          {row.title}
        </Text>
      </div>
    ),
  },
  {
    key: 'created_by',
    header: 'Talep Eden',
    render: (row) => row.created_by_full_name || row.created_by_username || '-',
  },
  {
    key: 'priority',
    header: 'Öncelik',
    render: (row) => {
      const p = PRIORITY[row.priority ?? 'normal'] ?? PRIORITY.normal!;
      return <StatusBadge color={p.color}>{p.label}</StatusBadge>;
    },
  },
  { key: 'needed_date', header: 'İhtiyaç', render: (row) => formatDate(row.needed_date) },
  { key: 'items', header: 'Kalem', render: (row) => row.items_count ?? row.items?.length ?? '-' },
  {
    key: 'status',
    header: 'Durum',
    render: (row) => (
      <StatusBadge color={row.status === 'pending_inventory' ? 'yellow' : 'green'}>
        {row.status === 'pending_inventory'
          ? 'Depo kontrolü bekliyor'
          : row.status_label || row.status}
      </StatusBadge>
    ),
  },
];

/**
 * Depo › Stok Kontrolü: planning requests sent for a warehouse stock check.
 * The warehouse enters, per line, how much it found in Hammadde; finishing the
 * check moves that stock to İş Emri on the line's job and sends the rest on to
 * purchasing (or closes the request when everything came from stock).
 */
export function StockCheckPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const view = values.view === 'tumu' ? 'tumu' : 'bekleyen';
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || PAGE_SIZE);
  const list = useQuery({
    ...warehouseRequestsQueryOptions({
      page,
      page_size: pageSize,
      ...(view === 'bekleyen' ? { status: 'pending_inventory' } : {}),
      ...(values.search ? { search: values.search } : {}),
    }),
    placeholderData: keepPreviousData,
  });
  const openId = Number.parseInt(values.request, 10);
  // Lineer Kesim plans waiting for the warehouse's stock check (Depo onayı on
  // Kesim Planı Çıkışı): shown here too, beside the requests, when there are any.
  const cuttingPlans = useCuttingPlansInStockCheck();
  const cuttingRows = cuttingPlans.data?.results ?? EMPTY_PLANS;

  return (
    <>
      <PageHeader
        title="Stok Kontrolü"
        subtitle="Planlamanın depo kontrolüne gönderdiği talepler: stokta olanı girin, kalanı satınalmaya gitsin"
        icon="clipboard-check"
        backTo="/warehouse"
      />
      {view === 'bekleyen' && cuttingRows.length > 0 ? (
        <Box mb="lg">
          <CuttingPlansInStockCheck
            link="warehouse"
            rows={cuttingRows}
            loading={cuttingPlans.isFetching}
            onRefresh={() => void cuttingPlans.refetch()}
          />
        </Box>
      ) : null}
      <DataTable
        columnsKey="stock-check"
        title="Depo Kontrolü"
        icon="fas fa-clipboard-check"
        toolbar={
          <SegmentedControl
            size="xs"
            value={view}
            onChange={(next) => apply({ view: next, page: '1' })}
            data={[
              { value: 'bekleyen', label: 'Bekleyen' },
              { value: 'tumu', label: 'Tümü' },
            ]}
          />
        }
        filters={
          <FilterBar
            inline
            filters={filters}
            values={{ search: values.search }}
            onApply={(next) => apply({ ...next, page: '1' })}
            onClear={() => apply({ search: '', page: '1' })}
          />
        }
        data={list.data?.results ?? EMPTY}
        columns={columns}
        getRowId={(row) => String(row.id)}
        loading={list.isFetching}
        onRowClick={(row) => apply({ request: String(row.id) })}
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ page: String(next) }),
          onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
        }}
        emptyMessage={view === 'bekleyen' ? 'Depo kontrolü bekleyen talep yok' : 'Talep yok'}
      />
      {Number.isFinite(openId) && openId > 0 ? (
        <StockCheckModal key={openId} requestId={openId} onClose={() => apply({ request: '' })} />
      ) : null}
    </>
  );
}

/** One request's stock check: what Hammadde holds per line, what was found. */
export function StockCheckModal({
  requestId,
  onClose,
}: {
  requestId: number;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const request = useQuery(planningRequestQueryOptions(requestId));
  const items = request.data?.items ?? [];
  const codes = items.map((i) => i.item_code ?? '').filter(Boolean);
  const cards = useQuery({
    queryKey: ['stock-check-cards', [...codes].sort().join(',')],
    queryFn: ({ signal }) => lookupCardsByCode(codes, signal),
    enabled: codes.length > 0,
  });
  const pending = request.data?.status === 'pending_inventory';
  // Only what the user typed; untouched lines start at what was found before (0).
  const [found, setFound] = useState<Record<number, number | string>>({});
  // Bar lines: the Hammadde lots picked per line.
  const [bars, setBars] = useState<Record<number, Picks>>({});
  const foundOf = (item: PlanningRequestItem) =>
    found[item.id!] ?? num(item.quantity_from_inventory);
  const hammadde = (item: PlanningRequestItem) =>
    num(cards.data?.get((item.item_code ?? '').trim())?.stock_quantity);

  const save = useMutation({
    mutationFn: () =>
      submitStockCheck(
        requestId,
        items.map((item) => {
          const pieces = isBarLine(item) ? pickList(bars[item.id!]) : [];
          return {
            planning_request_item_id: item.id!,
            quantity_found: quantityString(num(foundOf(item))),
            ...(pieces.length ? { pieces } : {}),
          };
        }),
      ),
    onSuccess: (result) => {
      const status = result.planning_request?.status;
      notify.success(
        status === 'completed'
          ? 'Stok kontrolü tamamlandı: talebin tamamı stoktan karşılandı'
          : 'Stok kontrolü tamamlandı: stokta olmayanlar satınalmaya gidiyor',
      );
      void queryClient.invalidateQueries({ queryKey: planningRequestKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
      onClose();
    },
    onError: (error) =>
      notify.error(error instanceof Error ? error.message : 'Stok kontrolü kaydedilemedi'),
  });

  const fillFromStock = () =>
    setFound(
      Object.fromEntries(
        items
          .filter((item) => !isPieceLine(item))
          .map((item) => [item.id!, Math.min(num(item.quantity), hammadde(item))]),
      ),
    );

  const finish = async () => {
    const over = items.find((item) => num(foundOf(item)) > num(item.quantity) + 1e-9);
    if (over) {
      notify.warning(`${over.item_code}: bulunan miktar talep edilenden fazla olamaz`);
      return;
    }
    const total =
      items.reduce((sum, item) => sum + num(foundOf(item)), 0) +
      items.reduce((sum, item) => sum + pickList(bars[item.id!]).length, 0);
    const ok = await confirm({
      title: 'Stok kontrolünü tamamla',
      message:
        total > 0
          ? 'Bulunan miktarlar Hammadde’den iş emri stoğuna aktarılacak; kalanı satınalmaya gidecek.'
          : 'Stokta bir şey bulunmadı: talebin tamamı satınalmaya gidecek.',
      confirmLabel: 'Tamamla',
    });
    if (ok) save.mutate();
  };

  const data = request.data;
  // Until Hammadde is known the export would print zeros for it.
  const cardsReady = codes.length === 0 || !cards.isPending;
  const priorityLabel = (PRIORITY[data?.priority ?? 'normal'] ?? PRIORITY.normal!).label;
  const exportLines = (): StockCheckLine[] =>
    items.map((item) => {
      const piece = isPieceLine(item);
      const picked = pickList(bars[item.id!]).reduce((sum, p) => sum + p.quantity, 0);
      let note = '';
      if (isBarLine(item)) {
        if (pending) note = picked > 0 ? `${picked} boy seçildi` : 'Boy seçilmedi';
      } else if (piece) note = 'Sac stoktan karşılanmaz';
      return {
        code: item.item_code || '',
        name: item.item_name || '',
        jobNo: item.job_no || '',
        requested: num(item.quantity),
        size: item.size_parts ?? null,
        unit: item.item_unit || '',
        hammadde: piece ? null : hammadde(item),
        found: piece ? num(item.quantity_from_inventory) : num(foundOf(item)),
        note,
      };
    });
  const sheet = data ? buildStockCheckSheet(data, exportLines(), priorityLabel) : null;
  const { printing, print } = usePaperPrint(
    sheet ? `Stok-Kontrolu-${sheet.number}` : 'Stok-Kontrolu',
  );
  const downloadExcel = async () => {
    if (!sheet) return;
    try {
      await exportStockCheckExcel(sheet);
    } catch (error) {
      console.error('Stock check export error:', error);
      notify.error('Excel dosyası oluşturulamadı');
    }
  };

  return (
    <>
      <DetailModal
        opened
        onClose={onClose}
        size="xl"
        icon="fas fa-clipboard-check"
        loading={request.isPending}
        title={data ? `Stok Kontrolü · ${data.request_number}` : 'Stok Kontrolü'}
        subtitle={data?.title ?? undefined}
        footerActions={
          data && (pending || items.length > 0) ? (
            <Group gap="xs">
              {/* The request's lines as the planning request window exports them. */}
              {items.length > 0 ? (
                <Button
                  size="xs"
                  color="green"
                  variant="light"
                  leftSection={<FaIcon icon="fas fa-file-csv" />}
                  onClick={() => downloadItemsCsv(items, data.needed_date)}
                >
                  CSV Dışa Aktar
                </Button>
              ) : null}
              {items.length > 0 ? (
                <>
                  <Button
                    size="xs"
                    color="green"
                    variant="light"
                    leftSection={<FaIcon icon="fas fa-file-excel" />}
                    disabled={!cardsReady}
                    onClick={() => void downloadExcel()}
                  >
                    Excel
                  </Button>
                  <Button
                    size="xs"
                    variant="default"
                    leftSection={<FaIcon icon="fas fa-file-pdf" />}
                    disabled={!cardsReady}
                    onClick={print}
                  >
                    Yazdır / PDF
                  </Button>
                </>
              ) : null}
              {pending ? (
                <>
                  <Button
                    size="xs"
                    variant="default"
                    leftSection={<FaIcon icon="fas fa-magic" />}
                    onClick={fillFromStock}
                    disabled={save.isPending}
                  >
                    Stokta Olanı Doldur
                  </Button>
                  <Button
                    size="xs"
                    leftSection={<FaIcon icon="fas fa-check" />}
                    loading={save.isPending}
                    onClick={() => void finish()}
                  >
                    Kontrolü Tamamla
                  </Button>
                </>
              ) : null}
            </Group>
          ) : undefined
        }
        sections={
          data
            ? [
                {
                  title: 'Talep',
                  icon: 'fas fa-info-circle',
                  fields: [
                    {
                      label: 'Talep Eden',
                      value: data.created_by_full_name || data.created_by_username,
                    },
                    { label: 'İhtiyaç Tarihi', value: data.needed_date, type: 'date' },
                    { label: 'Durum', value: data.status_label || data.status },
                  ],
                },
                {
                  title: 'Kalemler',
                  icon: 'fas fa-list',
                  content: (
                    <>
                      {!pending ? (
                        <Alert color="green" variant="light" mb="sm">
                          Bu talebin stok kontrolü yapılmış; bulunan miktarlar aşağıda.
                        </Alert>
                      ) : null}
                      <Table striped withTableBorder fz="sm">
                        <Table.Thead>
                          <Table.Tr>
                            <Table.Th>Kalem</Table.Th>
                            <Table.Th>İş No</Table.Th>
                            <Table.Th ta="right">Talep</Table.Th>
                            <Table.Th ta="right">Hammadde</Table.Th>
                            <Table.Th ta="right" w={150}>
                              Stoktan Bulunan
                            </Table.Th>
                          </Table.Tr>
                        </Table.Thead>
                        <Table.Tbody>
                          {items.map((item, index) => {
                            const unit = item.item_unit || '';
                            const piece = isPieceLine(item);
                            const bar = isBarLine(item) && pending;
                            return (
                              <Fragment key={item.id}>
                                <Table.Tr>
                                  <Table.Td>
                                    <Text size="sm" fw={600}>
                                      {item.item_code}
                                    </Text>
                                    <Text size="xs" c="dimmed">
                                      {item.item_name}
                                    </Text>
                                  </Table.Td>
                                  <Table.Td>{item.job_no || '-'}</Table.Td>
                                  <Table.Td ta="right" data-testid={`talep-${index + 1}`}>
                                    {/* A plate / boy line: "3 adet × 0,05 m" over its total. */}
                                    <SizedQuantity
                                      sizeParts={item.size_parts}
                                      quantity={num(item.quantity)}
                                      unit={unit}
                                    />
                                  </Table.Td>
                                  <Table.Td ta="right" data-testid={`hammadde-${index + 1}`}>
                                    {piece
                                      ? '—'
                                      : cards.isPending
                                        ? '…'
                                        : `${formatQuantity(hammadde(item))} ${unit}`}
                                  </Table.Td>
                                  <Table.Td ta="right">
                                    {bar ? (
                                      <Text size="xs" c="dimmed">
                                        {num(item.quantity_from_inventory) > 0
                                          ? `${formatQuantity(num(item.quantity_from_inventory))} ${unit} + `
                                          : ''}
                                        aşağıdan boy seçin
                                      </Text>
                                    ) : piece && pending ? (
                                      <Text size="xs" c="dimmed">
                                        Sac stoktan karşılanmaz
                                      </Text>
                                    ) : pending ? (
                                      <NumberInput
                                        size="xs"
                                        min={0}
                                        max={num(item.quantity)}
                                        decimalScale={3}
                                        decimalSeparator=","
                                        hideControls
                                        aria-label={`Bulunan ${index + 1}`}
                                        value={foundOf(item)}
                                        onChange={(value) =>
                                          setFound((prev) => ({ ...prev, [item.id!]: value }))
                                        }
                                      />
                                    ) : (
                                      <SizedQuantity
                                        sizeParts={shareSizeParts(
                                          item,
                                          item.quantity_from_inventory,
                                          {
                                            lineQuantity: item.quantity,
                                            unit,
                                          },
                                        )}
                                        quantity={num(item.quantity_from_inventory)}
                                        unit={unit}
                                      />
                                    )}
                                  </Table.Td>
                                </Table.Tr>
                                {bar ? (
                                  <Table.Tr>
                                    <Table.Td colSpan={5}>
                                      <BarPicker
                                        item={item}
                                        index={index}
                                        canAdd={pending}
                                        requestNumber={data.request_number ?? ''}
                                        picks={bars[item.id!] ?? {}}
                                        onChange={(picks) =>
                                          setBars((prev) => ({ ...prev, [item.id!]: picks }))
                                        }
                                      />
                                    </Table.Td>
                                  </Table.Tr>
                                ) : null}
                              </Fragment>
                            );
                          })}
                        </Table.Tbody>
                      </Table>
                    </>
                  ),
                },
              ]
            : []
        }
      />
      {printing && sheet ? (
        <PaperPrintCopy>
          <StockCheckReport sheet={sheet} printedAt={new Date()} />
        </PaperPrintCopy>
      ) : null}
    </>
  );
}

/**
 * A bar line's Hammadde lots: how many bars of each go to the line's job.
 * Whole bars move; what they come to counts as found (capped at the line).
 */
function BarPicker({
  item,
  index,
  canAdd,
  requestNumber,
  picks,
  onChange,
}: {
  item: PlanningRequestItem;
  index: number;
  /** The check is still open: bars found on the rack can be added. */
  canAdd: boolean;
  requestNumber: string;
  picks: Picks;
  onChange: (picks: Picks) => void;
}) {
  const [adding, setAdding] = useState(false);
  const unit = item.item_unit || '';
  // The API sends the card as `item`; `item_id` is only what a form sends.
  const cardId = item.item ?? item.item_id ?? null;
  const lots = useQuery({
    ...piecesQueryOptions({
      item: cardId ?? undefined,
      warehouse: 'HAMMADDE',
      page_size: 100,
    }),
    enabled: cardId !== null,
  });
  const free = (lots.data?.results ?? []).filter((lot) => freeBars(lot) > 0);
  if (cardId === null) {
    return (
      <Text size="xs" c="dimmed" data-testid={`bars-${index + 1}`}>
        Bu kalemin stok kartı yok: boy seçilemez.
      </Text>
    );
  }
  if (lots.isError) {
    return (
      <Text size="xs" c="red" data-testid={`bars-${index + 1}`}>
        Hammadde boyları yüklenemedi.
      </Text>
    );
  }
  if (lots.isPending) {
    return (
      <Text size="xs" c="dimmed">
        Hammadde boyları yükleniyor…
      </Text>
    );
  }
  const requested = num(item.quantity);
  const pickedQuantity = (current: Picks, among: MaterialPiece[]) =>
    among.reduce((sum, lot) => {
      const count = Math.trunc(num(current[lot.id]));
      return count < 1 ? sum : sum + (barsQuantity(lot, count, unit) ?? 0);
    }, 0);
  const foundButton = canAdd ? (
    <Button
      size="compact-xs"
      variant="light"
      leftSection={<FaIcon icon="fas fa-plus" />}
      onClick={() => setAdding(true)}
    >
      Depoda buldum
    </Button>
  ) : null;
  const foundModal = adding ? (
    <FoundBarsModal
      item={item}
      cardId={cardId}
      requestNumber={requestNumber}
      onClose={() => setAdding(false)}
      onAdded={(lot) => {
        // Pick what the line still needs from the new lot; the rest stays in Hammadde.
        const left = requested - pickedQuantity(picks, free);
        const each = barsQuantity(lot, 1, unit);
        const count = each && left > 0 ? Math.min(lot.quantity, Math.ceil(left / each - 1e-9)) : 0;
        if (count > 0) onChange({ ...picks, [lot.id]: count });
        setAdding(false);
      }}
    />
  ) : null;
  if (!free.length) {
    return (
      <Group gap="sm" data-testid={`bars-${index + 1}`}>
        <Text size="xs" c="dimmed">
          Hammadde’de bu karttan boy yok: satınalmaya gidecek.
        </Text>
        {foundButton}
        {foundModal}
      </Group>
    );
  }
  let total = 0;
  let unknown = false;
  for (const lot of free) {
    const count = Math.trunc(num(picks[lot.id]));
    if (count < 1) continue;
    const q = barsQuantity(lot, count, unit);
    if (q === null) unknown = true;
    else total += q;
  }
  return (
    <Group gap="md" align="center" data-testid={`bars-${index + 1}`}>
      <Text size="xs" c="dimmed">
        Hammadde boyları:
      </Text>
      {free.map((lot) => (
        <Group key={lot.id} gap={4} wrap="nowrap">
          <Text size="xs" fw={600}>
            {barMetres(lot.length_mm)}
          </Text>
          <Text size="xs" c="dimmed">
            ({freeBars(lot)} boy)
          </Text>
          <NumberInput
            size="xs"
            w={60}
            min={0}
            max={freeBars(lot)}
            allowDecimal={false}
            allowNegative={false}
            clampBehavior="strict"
            hideControls
            placeholder="0"
            aria-label={`Boy ${index + 1} ${barMetres(lot.length_mm)}`}
            value={picks[lot.id] ?? ''}
            onChange={(value) => onChange({ ...picks, [lot.id]: value })}
          />
        </Group>
      ))}
      {total > 0 || unknown ? (
        <Text size="xs" fw={600} data-testid={`bars-total-${index + 1}`}>
          {unknown
            ? 'Kartta kg/m yok: miktar hesaplanamaz'
            : `= ${formatQuantity(Math.min(total, requested))} ${unit}` +
              (total > requested ? ' (talebin tamamı)' : '')}
        </Text>
      ) : null}
      {foundButton}
      {foundModal}
    </Group>
  );
}

/**
 * "Depoda buldum": bars on the rack that Hammadde doesn't know of yet (its stock
 * is not counted). They are booked into Hammadde at once, flagged Kontrol so a
 * lead checks them; the line picks what it needs and the rest stays in stock.
 */
function FoundBarsModal({
  item,
  cardId,
  requestNumber,
  onClose,
  onAdded,
}: {
  item: PlanningRequestItem;
  cardId: number;
  requestNumber: string;
  onClose: () => void;
  onAdded: (lot: MaterialPiece) => void;
}) {
  const queryClient = useQueryClient();
  const [length, setLength] = useState<number | string>('');
  const [count, setCount] = useState<number | string>('');
  const save = useMutation({
    mutationFn: () =>
      createPieces({
        item: cardId,
        quantity: Math.trunc(num(count)),
        length_mm: String(metresToMm(length)),
        warehouse_code: 'HAMMADDE',
        needs_review: true,
        review_note: `Stok kontrolünde depoda bulundu (${requestNumber})`.slice(0, 255),
      }),
    onSuccess: async (made) => {
      const lot = Array.isArray(made) ? made[0] : made;
      await queryClient.invalidateQueries({ queryKey: pieceKeys.all });
      notify.success(`${item.item_code}: ${num(count)} boy Hammadde’ye eklendi (Kontrol)`);
      if (lot) onAdded(lot);
      else onClose();
    },
    onError: (error) => notify.error(error instanceof Error ? error.message : 'Boylar eklenemedi'),
  });
  const submit = () => {
    if (!(num(metresToMm(length)) > 0)) {
      notify.warning('Boyu metre olarak girin');
      return;
    }
    const tooLong = barMetresProblem(length, item.item_name ?? '');
    if (tooLong) {
      notify.warning(tooLong);
      return;
    }
    if (!(Math.trunc(num(count)) >= 1)) {
      notify.warning('Kaç boy bulunduğunu girin');
      return;
    }
    save.mutate();
  };
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Depoda buldum"
      subtitle={`${item.item_code ?? ''} · ${item.item_name ?? ''}`}
      icon="fas fa-ruler-horizontal"
      size="sm"
      submitLabel="Hammadde’ye ekle"
      submitting={save.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Text size="xs" c="dimmed" mb="sm">
        Rafta olup sistemde görünmeyen boyları girin. Hammadde’ye “Kontrol” işaretiyle eklenir; bu
        kaleme gereken kadarı seçilir, kalanı Hammadde’de kalır.
      </Text>
      <Group grow align="flex-start">
        <NumberInput
          label="Boy (m)"
          {...BAR_METRES_INPUT}
          error={barMetresProblem(length, item.item_name ?? '')}
          data-autofocus
          value={length}
          onChange={setLength}
        />
        <NumberInput
          label="Adet (boy)"
          min={1}
          allowDecimal={false}
          allowNegative={false}
          value={count}
          onChange={setCount}
        />
      </Group>
    </FormModal>
  );
}
