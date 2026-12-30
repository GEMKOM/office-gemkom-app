import {
  Alert,
  Button,
  Checkbox,
  Group,
  NumberInput,
  SegmentedControl,
  Stack,
  Table,
  Text,
  TextInput,
  Textarea,
} from '@mantine/core';
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Fragment, useEffect, useState, type ReactNode } from 'react';
import { deliveryDifferenceKeys } from '@/api/procurement/deliveryDifferences';
import { purchaseOrderKeys } from '@/api/procurement/purchaseOrders';
import { stockKeys } from '@/api/procurement/stock';
import { countErrorMessage } from '@/api/warehouse/counts';
import {
  cancelGoodsReceipt,
  closeOrderLine,
  createGoodsReceipt,
  goodsReceiptQueryOptions,
  goodsReceiptsQueryOptions,
  orderLinesQueryOptions,
  pendingLinesQueryOptions,
  receiptKeys,
  reopenOrderLine,
  searchReceivableOrders,
  sheetsQuantity,
  type GoodsReceipt,
  type OrderLineState,
  type PendingLine,
  type ReceiptPiece,
  type ReceiptPieceInput,
} from '@/api/warehouse/goodsReceipts';
import { pieceKeys, sizeLabel } from '@/api/warehouse/pieces';
import { hasPerm, isAdmin } from '@/auth/authService';
import { formatDate, formatDateTime, formatNumber, formatQuantity } from '@/lib/format';
import {
  confirm,
  DataTable,
  DetailModal,
  FaIcon,
  FilterBar,
  FormModal,
  notify,
  PageHeader,
  SelectRemote,
  SizedQuantity,
  SizeNote,
  StatusBadge,
  useUrlFilters,
  type DataTableColumn,
  type FilterConfig,
} from '@/ui';
import {
  amountFromBars,
  arrivedRows,
  barsAmount,
  BarsAmount,
  barsNotEntered,
  isBlankPiece,
  pieceInput,
  ReceiptPiecesEditor,
  tooLongBar,
  tooManyBarsText,
  startPieces,
  type PieceDraft,
} from './ReceiptPiecesEditor';
import {
  differencePercent,
  differenceText,
  IrsaliyeAmount,
  IrsaliyeNote,
  needsConfirming,
} from './IrsaliyeAmount';
import { codedSheets, SheetCodesModal, type CodedSheet } from '../pieces/SheetCodes';

const PAGE_SIZE = 20;
const URL_DEFAULTS = {
  view: 'bekleyen',
  status: '',
  search: '',
  mk: '',
  page: '1',
  page_size: '20',
  // Bekleyen Siparişler
  supplier: '',
  psearch: '',
  overdue: '',
  since: '90',
  ppage: '1',
  ppage_size: '20',
  // 'true': the lines closed by hand ("Satırı kapat") instead of the open ones.
  closed: '',
};
type FilterKeys = 'search' | 'status';

const filterConfig: FilterConfig<FilterKeys>[] = [
  {
    type: 'text',
    key: 'search',
    label: 'Arama',
    placeholder: 'Fiş no, irsaliye, tedarikçi, sipariş no, ürün…',
  },
  {
    type: 'select',
    key: 'status',
    label: 'Durum',
    placeholder: 'Tümü',
    searchable: false,
    options: [
      { value: 'posted', label: 'İşlendi' },
      { value: 'cancelled', label: 'İptal Edildi' },
    ],
  },
];

/** Who may receive (the backend checks the same: access_warehouse, staff, superuser). */
function canReceive(): boolean {
  return isAdmin() || hasPerm('access_warehouse');
}

/** Satırı kapat / Geri Aç on Bekleyen Siparişler: the warehouse or procurement. */
function canCloseLines(): boolean {
  return canReceive() || hasPerm('access_procurement');
}

const columns: DataTableColumn<GoodsReceipt>[] = [
  {
    key: 'number',
    header: 'Fiş No',
    render: (row) => (
      <Text size="sm" fw={600} td={row.status === 'cancelled' ? 'line-through' : undefined}>
        {row.number}
      </Text>
    ),
  },
  {
    key: 'purchase_order',
    header: 'Sipariş',
    render: (row) => `#${row.purchase_order} · ${row.pr_number}`,
  },
  { key: 'supplier_name', header: 'Tedarikçi' },
  {
    key: 'irsaliye_no',
    header: 'İrsaliye',
    render: (row) =>
      row.irsaliye_no
        ? `${row.irsaliye_no}${row.irsaliye_date ? ` · ${formatDate(row.irsaliye_date)}` : ''}`
        : 'İrsaliyesiz',
  },
  { key: 'lines', header: 'Satır', align: 'right', render: (row) => row.lines.length },
  {
    key: 'status',
    header: 'Durum',
    render: (row) => (
      <StatusBadge color={row.status === 'posted' ? 'green' : 'grey'}>
        {row.status_label}
      </StatusBadge>
    ),
  },
  {
    key: 'created_at',
    header: 'Tarih',
    render: (row) => `${formatDateTime(row.created_at)} · ${row.created_by_name ?? ''}`,
  },
];

const today = () => new Date().toISOString().slice(0, 10);
const num = (value: string | number | null | undefined) => Number(value ?? 0) || 0;

function OrderLinesTable({
  lines,
  quantities,
  onChange,
  pieces,
  onPiecesChange,
  detailed,
  onDetailed,
  irsaliye,
  onIrsaliye,
}: {
  lines: OrderLineState[];
  quantities: Record<number, string | number>;
  onChange: (poLine: number, value: string | number) => void;
  pieces: Record<number, PieceDraft[]>;
  onPiecesChange: (poLine: number, rows: PieceDraft[]) => void;
  /** Sheet-count plate lines switched to size + kg entry ("Farklı ölçü geldi"). */
  detailed: ReadonlySet<number>;
  onDetailed: (poLine: number) => void;
  /** The irsaliye's kg / metres per line; null when the material came without one. */
  irsaliye: Record<number, string | number> | null;
  onIrsaliye: (poLine: number, value: string | number) => void;
}) {
  const irsaliyeRow = (line: OrderLineState, booked: number) =>
    irsaliye && line.billed_unit && booked > 0 ? (
      <Table.Tr>
        <Table.Td colSpan={6}>
          <IrsaliyeAmount
            line={line}
            booked={booked}
            value={irsaliye[line.po_line] ?? ''}
            onChange={(value) => onIrsaliye(line.po_line, value)}
          />
        </Table.Td>
      </Table.Tr>
    ) : null;
  return (
    <Table withTableBorder verticalSpacing={4}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Ürün</Table.Th>
          <Table.Th>Gideceği Yer</Table.Th>
          <Table.Th ta="right">Sipariş</Table.Th>
          <Table.Th ta="right">Alınan</Table.Th>
          <Table.Th ta="right">Kalan</Table.Th>
          <Table.Th w={150}>Bu Teslimat</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {lines.map((line) => {
          const max = num(line.receivable);
          if (bySheets(line, detailed)) {
            const count = quantities[line.po_line] ?? line.receivable_sheets ?? 0;
            return (
              <Fragment key={line.po_line}>
                <SheetCountRow
                  line={line}
                  value={count}
                  onChange={(v) => onChange(line.po_line, v)}
                  onDetailed={() => onDetailed(line.po_line)}
                />
                {irsaliyeRow(line, max > 0 ? sheetsQuantity(line, num(count)) : 0)}
              </Fragment>
            );
          }
          const value = quantities[line.po_line] ?? line.receivable;
          // A bar line's amount is its bars: no second box to keep in step with them.
          const fromBars = amountFromBars(line);
          const takesPieces = !!line.piece_kind && max > 0 && (fromBars || num(value) > 0);
          const rows = pieces[line.po_line] ?? startPieces(line, fromBars ? max : num(value));
          const booked =
            max <= 0 ? 0 : fromBars ? barsAmount(line, arrivedRows(rows)).quantity : num(value);
          return (
            <Fragment key={line.po_line}>
              <Table.Tr>
                <Table.Td>
                  <Text size="sm" fw={500}>
                    {line.item_code}
                  </Text>
                  <Text size="xs" c="dimmed">
                    {line.item_name}
                  </Text>
                  <LineDescription text={line.item_description} />
                  {/* With size_parts the size shows pieces first under Sipariş instead. */}
                  {line.size_parts ? null : <SizeNote text={line.size_summary} />}
                </Table.Td>
                <Table.Td>
                  <Text size="sm">{line.destination || '-'}</Text>
                  {line.planning_item ? null : (
                    <Text size="xs" c="dimmed">
                      Planlama kalemi yok
                    </Text>
                  )}
                </Table.Td>
                <Table.Td ta="right">
                  <SizedQuantity sizeParts={line.size_parts} quantity={line.ordered} />
                </Table.Td>
                <Table.Td ta="right">{formatQuantity(line.received)}</Table.Td>
                <Table.Td ta="right">
                  {formatQuantity(line.outstanding)} {line.item_unit}
                </Table.Td>
                <Table.Td>
                  {max > 0 ? (
                    <>
                      {fromBars ? (
                        <BarsAmount line={line} rows={rows} />
                      ) : (
                        <NumberInput
                          size="xs"
                          min={0}
                          max={max}
                          decimalScale={3}
                          hideControls
                          aria-label={`Bu teslimat ${line.item_code}`}
                          error={num(value) > max ? `En fazla ${formatQuantity(max)}` : undefined}
                          value={value}
                          onChange={(v) => onChange(line.po_line, v)}
                        />
                      )}
                      {line.note ? (
                        <Text size="xs" c="orange.8" mt={2}>
                          {line.note}
                        </Text>
                      ) : null}
                    </>
                  ) : (
                    <Text size="xs" c={line.reason ? 'red.8' : 'dimmed'}>
                      {line.reason || 'Tamamı alındı'}
                    </Text>
                  )}
                </Table.Td>
              </Table.Tr>
              {takesPieces ? (
                <Table.Tr>
                  <Table.Td colSpan={6}>
                    <ReceiptPiecesEditor
                      line={line}
                      quantity={num(value)}
                      rows={rows}
                      onChange={(rows) => onPiecesChange(line.po_line, rows)}
                    />
                  </Table.Td>
                </Table.Tr>
              ) : null}
              {irsaliyeRow(line, booked)}
            </Fragment>
          );
        })}
      </Table.Tbody>
    </Table>
  );
}

/** A plate line ordered in whole sheets: received by sheet count only (the
 * ordered size and kg come from the planning line), unless switched to size + kg. */
const bySheets = (line: OrderLineState, detailed: ReadonlySet<number>) =>
  line.piece_kind === 'plate' &&
  line.sheet_quantity != null &&
  line.receivable_sheets != null &&
  !detailed.has(line.po_line);

function SheetCountRow({
  line,
  value,
  onChange,
  onDetailed,
}: {
  line: OrderLineState;
  value: string | number;
  onChange: (value: string | number) => void;
  onDetailed: () => void;
}) {
  const sheets = line.receivable_sheets ?? 0;
  const count = num(value);
  const size = line.outstanding_pieces;
  const sizeText = size
    ? `${size.width_mm ? `${formatNumber(Number(size.width_mm))}×` : ''}${formatNumber(Number(size.length_mm))} mm`
    : '';
  return (
    <Table.Tr>
      <Table.Td>
        <Text size="sm" fw={500}>
          {line.item_code}
        </Text>
        <Text size="xs" c="dimmed">
          {line.item_name}
        </Text>
        <LineDescription text={line.item_description} />
        {line.size_parts ? null : <SizeNote text={line.size_summary} />}
      </Table.Td>
      <Table.Td>
        <Text size="sm">{line.destination || '-'}</Text>
      </Table.Td>
      <Table.Td ta="right">
        <SizedQuantity sizeParts={line.size_parts} quantity={line.ordered} />
      </Table.Td>
      <Table.Td ta="right">{formatQuantity(line.received)}</Table.Td>
      <Table.Td ta="right">
        {formatQuantity(line.outstanding)} {line.item_unit}
      </Table.Td>
      <Table.Td>
        {sheets > 0 ? (
          <>
            <NumberInput
              size="xs"
              min={0}
              max={sheets}
              decimalScale={0}
              allowDecimal={false}
              hideControls
              rightSection={<Text size="xs">adet</Text>}
              aria-label={`Bu teslimat ${line.item_code} adet`}
              error={count > sheets ? `En fazla ${sheets} adet` : undefined}
              value={value}
              onChange={onChange}
            />
            <Text size="xs" c="dimmed" mt={2}>
              {count > 0 && count <= sheets
                ? `${sizeText} · ${formatQuantity(sheetsQuantity(line, count))} ${line.item_unit}`
                : sizeText}
            </Text>
          </>
        ) : num(line.receivable) > 0 ? (
          <Text size="xs" c="orange.8">
            Kalan {formatQuantity(line.receivable)} {line.item_unit} tam sac etmiyor; satırı
            Bekleyen Siparişler&apos;de kapatın.
          </Text>
        ) : (
          <Text size="xs" c={line.reason ? 'red.8' : 'dimmed'}>
            {line.reason || 'Tamamı alındı'}
          </Text>
        )}
        {num(line.receivable) > 0 ? (
          <Button variant="subtle" size="compact-xs" mt={2} onClick={onDetailed}>
            Farklı ölçü geldi
          </Button>
        ) : null}
      </Table.Td>
    </Table.Tr>
  );
}

/** The order "Kabul Et" opened the form for: all its lines, to receive at once. */
export interface ReceiveTarget {
  order: number;
  label: string;
}

function NewReceiptModal({ onClose, target }: { onClose: () => void; target?: ReceiveTarget }) {
  const queryClient = useQueryClient();
  const [order, setOrder] = useState<string | null>(target ? String(target.order) : null);
  // Only what the user changed; untouched lines take everything receivable.
  const [quantities, setQuantities] = useState<Record<number, string | number>>({});
  // Plate / boy lines: the pieces that came, per PO line.
  const [pieces, setPieces] = useState<Record<number, PieceDraft[]>>({});
  // Sheet-count plate lines the warehouse switched to size + kg entry.
  const [detailed, setDetailed] = useState<ReadonlySet<number>>(new Set());
  // Sheets and bars: the kg / metres on the irsaliye, which the supplier bills.
  const [irsaliye, setIrsaliye] = useState<Record<number, string | number>>({});
  const [irsaliyeNo, setIrsaliyeNo] = useState('');
  const [irsaliyeDate, setIrsaliyeDate] = useState(today);
  // Material that came without an irsaliye (handed over, the irsaliye to
  // follow…): no number, and the note says why.
  const [noIrsaliye, setNoIrsaliye] = useState(false);
  const [note, setNote] = useState('');
  // The receipt's new plate sheets and their codes, shown once it is saved.
  const [coded, setCoded] = useState<{ number: string; sheets: CodedSheet[] } | null>(null);
  const orderId = order ? Number(order) : 0;
  const lines = useQuery({ ...orderLinesQueryOptions(orderId), enabled: orderId > 0 });
  const create = useMutation({
    mutationFn: createGoodsReceipt,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: receiptKeys.all });
      void queryClient.invalidateQueries({ queryKey: stockKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
      void queryClient.invalidateQueries({ queryKey: ['planningItems'] });
      void queryClient.invalidateQueries({ queryKey: pieceKeys.all });
      void queryClient.invalidateQueries({ queryKey: deliveryDifferenceKeys.all });
      void queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    },
  });

  const save = async () => {
    if (!orderId || !lines.data) {
      notify.warning('Sipariş seçin');
      return;
    }
    if (noIrsaliye) {
      if (!note.trim()) {
        notify.warning('İrsaliye neden yok? Nedenini nota yazın');
        return;
      }
    } else if (!irsaliyeNo.trim()) {
      notify.warning('İrsaliye numarasını girin (irsaliye yoksa "İrsaliye yok" işaretleyin)');
      return;
    }
    // Sheet-count plate lines: the count, and the ordered size; the kg follows.
    const sheetLines = lines.data.filter((l) => bySheets(l, detailed));
    const sheetCount = (l: OrderLineState) =>
      num(quantities[l.po_line] ?? l.receivable_sheets ?? 0);
    const tooMany = sheetLines.find((l) => sheetCount(l) > (l.receivable_sheets ?? 0));
    if (tooMany) {
      notify.warning(`${tooMany.item_code}: en fazla ${tooMany.receivable_sheets ?? 0} adet`);
      return;
    }
    // Bar lines: the bars say the amount. A half-filled row would drop the line unnoticed.
    const typedBars = (l: OrderLineState) => pieces[l.po_line] ?? startPieces(l, num(l.receivable));
    const barRows = (l: OrderLineState) => arrivedRows(typedBars(l));
    for (const l of lines.data.filter((x) => num(x.receivable) > 0 && amountFromBars(x))) {
      if (barsNotEntered(typedBars(l))) {
        notify.warning(`${l.item_code}: gelen boyları girin; gelmediyse adet 0 yazın`);
        return;
      }
      const rows = barRows(l);
      const tooLong = tooLongBar('boy', rows, l.item_name);
      if (tooLong) {
        notify.warning(`${l.item_code}: ${tooLong}`);
        return;
      }
      if (rows.some((row) => pieceInput('boy', row) === null)) {
        notify.warning(`${l.item_code}: her parça satırında boy ve adet girilmeli`);
        return;
      }
      const { came, tooMany } = barsAmount(l, rows);
      if (tooMany) {
        notify.warning(`${l.item_code}: ${tooManyBarsText(l, came)}`);
        return;
      }
    }
    const quantityOf = (l: OrderLineState) => {
      if (bySheets(l, detailed)) return sheetsQuantity(l, sheetCount(l));
      if (amountFromBars(l)) return barsAmount(l, barRows(l)).quantity;
      return num(quantities[l.po_line] ?? l.receivable);
    };
    const picked = lines.data
      .filter((l) => num(l.receivable) > 0)
      .map((l) => ({ line: l, qty: quantityOf(l) }))
      .filter((r) => r.qty > 0);
    if (picked.length === 0) {
      notify.warning('Teslim alınan en az bir satır girin');
      return;
    }
    const over = picked.find((r) => r.qty > num(r.line.receivable));
    if (over) {
      notify.warning(`${over.line.item_code}: en fazla ${formatQuantity(over.line.receivable)}`);
      return;
    }
    // Plate / boy lines need the pieces that came.
    const pieceRows: Record<number, ReceiptPieceInput[]> = {};
    for (const { line, qty } of picked) {
      if (bySheets(line, detailed)) {
        const size = line.outstanding_pieces;
        if (!size) continue;
        pieceRows[line.po_line] = [
          { width_mm: size.width_mm, length_mm: size.length_mm, quantity: sheetCount(line) },
        ];
        continue;
      }
      if (!line.piece_kind) continue;
      const kind = line.piece_kind;
      const typed = amountFromBars(line)
        ? barRows(line)
        : (pieces[line.po_line] ?? startPieces(line, qty)).filter((row) => !isBlankPiece(row));
      const rows = typed.map((row) => pieceInput(kind, row));
      if (rows.length === 0) {
        notify.warning(`${line.item_code}: gelen parçaları (ölçü ve adet) girin`);
        return;
      }
      const complete = rows.filter((row): row is ReceiptPieceInput => row !== null);
      if (complete.length !== rows.length) {
        const what = kind === 'plate' ? 'en, boy' : 'boy';
        notify.warning(`${line.item_code}: her parça satırında ${what} ve adet girilmeli`);
        return;
      }
      const tooLong = tooLongBar(kind, pieces[line.po_line] ?? [], line.item_name);
      if (tooLong) {
        notify.warning(`${line.item_code}: ${tooLong}`);
        return;
      }
      pieceRows[line.po_line] = complete;
    }
    // Sheets and bars: what the supplier bills. Far from the calculated amount it is
    // either a typing mistake or something procurement has to look at.
    const billed = noIrsaliye ? [] : picked.filter((r) => r.line.billed_unit);
    const irsaliyeOf = (l: OrderLineState) => num(irsaliye[l.po_line]);
    const missing = billed.find((r) => !(irsaliyeOf(r.line) > 0));
    if (missing) {
      const what = missing.line.billed_unit === 'metre' ? 'metreyi' : 'ağırlığı (kg)';
      notify.warning(`${missing.line.item_code}: irsaliyedeki ${what} girin`);
      return;
    }
    const large = billed.filter((r) => needsConfirming(r.qty, irsaliyeOf(r.line)));
    if (large.length) {
      const unit = (l: OrderLineState) => (l.billed_unit === 'metre' ? 'm' : 'kg');
      const ok = await confirm({
        title: 'İrsaliye Miktarı Farklı',
        icon: 'fas fa-scale-unbalanced',
        message: large
          .map(
            ({ line, qty }) =>
              `${line.item_code}: hesaplanan ${formatQuantity(qty)} ${unit(line)}, irsaliye ` +
              `${formatQuantity(irsaliyeOf(line))} ${unit(line)} ` +
              `(${differenceText(differencePercent(qty, irsaliyeOf(line)))})`,
          )
          .join(' · '),
        description: 'Doğruysa malzeme kabul edilir; faturalanacak miktarı satın alma onaylar.',
        confirmLabel: 'Evet, Doğru',
        cancelLabel: 'Düzelt',
      });
      if (!ok) return;
    }
    try {
      const receipt = await create.mutateAsync({
        purchase_order: orderId,
        irsaliye_no: noIrsaliye ? '' : irsaliyeNo.trim(),
        irsaliye_date: noIrsaliye ? null : irsaliyeDate || null,
        note: note.trim(),
        lines: picked.map((r) => ({
          po_line: r.line.po_line,
          quantity: String(r.qty),
          ...(pieceRows[r.line.po_line] ? { pieces: pieceRows[r.line.po_line] } : {}),
          ...(billed.includes(r) ? { irsaliye_quantity: String(irsaliyeOf(r.line)) } : {}),
        })),
      });
      notify.success(`${receipt.number} işlendi`);
      const sheets = receiptSheets(receipt);
      if (sheets.length) setCoded({ number: receipt.number, sheets });
      else onClose();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Mal kabul kaydedilemedi'));
    }
  };

  if (coded) {
    return (
      <SheetCodesModal
        opened
        onClose={onClose}
        title={`Mal Kabul ${coded.number}`}
        sheets={coded.sheets}
      />
    );
  }

  const receivable = (lines.data ?? []).filter((l) => num(l.receivable) > 0).length;
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Yeni Mal Kabul"
      icon="fas fa-truck-loading"
      size="90%"
      submitLabel="Kaydet ve İşle"
      submitting={create.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        void save();
      }}
    >
      <Stack gap="sm">
        <SelectRemote
          label="Sipariş"
          required
          placeholder="Sipariş no, tedarikçi, talep no veya ürün ile ara…"
          minSearchLength={2}
          queryKey={receiptKeys.orders}
          search={searchReceivableOrders}
          initialOptions={
            target ? [{ value: String(target.order), label: target.label }] : undefined
          }
          value={order}
          onChange={(value) => {
            setOrder(value);
            setQuantities({});
            setPieces({});
            setDetailed(new Set());
            setIrsaliye({});
          }}
        />
        <Group grow align="flex-start">
          <TextInput
            label="İrsaliye No"
            withAsterisk={!noIrsaliye}
            disabled={noIrsaliye}
            value={noIrsaliye ? '' : irsaliyeNo}
            onChange={(e) => setIrsaliyeNo(e.currentTarget.value)}
          />
          <TextInput
            label="İrsaliye Tarihi"
            type="date"
            disabled={noIrsaliye}
            value={noIrsaliye ? '' : irsaliyeDate}
            onChange={(e) => setIrsaliyeDate(e.currentTarget.value)}
          />
        </Group>
        <Checkbox
          label="İrsaliye yok"
          description="Malzeme irsaliyesiz geldiyse işaretleyin; nedenini nota yazın."
          checked={noIrsaliye}
          onChange={(e) => setNoIrsaliye(e.currentTarget.checked)}
        />
        {lines.data ? (
          <>
            {receivable === 0 ? (
              <Alert color="yellow" icon={<FaIcon icon="fas fa-info-circle" />}>
                Bu siparişte teslim alınacak satır kalmadı.
              </Alert>
            ) : null}
            <OrderLinesTable
              lines={lines.data}
              quantities={quantities}
              onChange={(poLine, value) => setQuantities((prev) => ({ ...prev, [poLine]: value }))}
              pieces={pieces}
              onPiecesChange={(poLine, rows) => setPieces((prev) => ({ ...prev, [poLine]: rows }))}
              detailed={detailed}
              irsaliye={noIrsaliye ? null : irsaliye}
              onIrsaliye={(poLine, value) => setIrsaliye((prev) => ({ ...prev, [poLine]: value }))}
              onDetailed={(poLine) => {
                setDetailed((prev) => new Set(prev).add(poLine));
                // The count typed so far was sheets; size + kg entry starts afresh.
                setQuantities((prev) => {
                  const next = { ...prev };
                  delete next[poLine];
                  return next;
                });
              }}
            />
          </>
        ) : orderId ? (
          <Text size="sm" c="dimmed">
            Sipariş satırları yükleniyor…
          </Text>
        ) : null}
        <Textarea
          label={noIrsaliye ? 'Not (irsaliye neden yok?)' : 'Not'}
          withAsterisk={noIrsaliye}
          placeholder={noIrsaliye ? 'Örn. elden teslim, irsaliye sonra gelecek' : undefined}
          value={note}
          onChange={(e) => setNote(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

function pieceText(p: {
  width_mm: string | null;
  length_mm: string;
  quantity: number;
  heat_number: string;
}) {
  const heat = p.heat_number ? ` (döküm ${p.heat_number})` : '';
  return `${sizeLabel(p)} × ${p.quantity}${heat}`;
}

/** A line's pieces: each size and heat no once, with its sheets' codes. */
export function receiptPiecesText(pieces: ReceiptPiece[]): string {
  const groups = new Map<string, { piece: ReceiptPiece; quantity: number; codes: string[] }>();
  for (const p of pieces) {
    const key = `${p.width_mm}|${p.length_mm}|${p.heat_number}`;
    const group = groups.get(key) ?? { piece: p, quantity: 0, codes: [] };
    group.quantity += p.quantity;
    if (p.code) group.codes.push(p.code);
    groups.set(key, group);
  }
  return [...groups.values()]
    .map(({ piece, quantity, codes }) => {
      const text = pieceText({ ...piece, quantity });
      return codes.length ? `${text}: ${codes.join(', ')}` : text;
    })
    .join(' · ');
}

/**
 * What the line is, in words: a general card (730.06.005 Fabrika Makine Bakım…) only
 * says what it is in the order's description, so it stands out under the card name.
 */
function LineDescription({ text }: { text?: string | null }) {
  if (!text) return null;
  return (
    <Text size="sm" fw={500} style={{ whiteSpace: 'normal' }} data-testid="line-description">
      {text}
    </Text>
  );
}

/** The plate sheets a saved receipt brought, with their codes. */
function receiptSheets(receipt: GoodsReceipt): CodedSheet[] {
  return (receipt.lines ?? []).flatMap((line) =>
    codedSheets(line.pieces ?? []).map((p) => ({
      code: p.code,
      item_code: line.item_code,
      item_name: line.item_name,
      width_mm: p.width_mm,
      length_mm: p.length_mm,
      heat_number: p.heat_number,
    })),
  );
}

function ReceiptDetail({ receipt, onClose }: { receipt: GoodsReceipt; onClose: () => void }) {
  const queryClient = useQueryClient();
  const cancel = useMutation({
    mutationFn: () => cancelGoodsReceipt(receipt.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: receiptKeys.all });
      void queryClient.invalidateQueries({ queryKey: stockKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['procurementItems'] });
      void queryClient.invalidateQueries({ queryKey: ['planningItems'] });
      void queryClient.invalidateQueries({ queryKey: deliveryDifferenceKeys.all });
      void queryClient.invalidateQueries({ queryKey: purchaseOrderKeys.all });
    },
  });
  const undo = async () => {
    const ok = await confirm({
      title: 'Mal Kabulü Geri Al',
      icon: 'fas fa-undo',
      message: `${receipt.number} iptal edilecek; teslimatlar ve stok hareketleri geri alınacak. Devam edilsin mi?`,
      confirmLabel: 'Evet, Geri Al',
      cancelLabel: 'Vazgeç',
      danger: true,
    });
    if (!ok) return;
    try {
      await cancel.mutateAsync();
      notify.success(`${receipt.number} geri alındı`);
      onClose();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Mal kabul geri alınamadı'));
    }
  };
  return (
    <DetailModal
      opened
      onClose={onClose}
      title={`Mal Kabul - ${receipt.number}`}
      icon="fas fa-truck-loading"
      size="lg"
      sections={[
        {
          title: 'Bilgiler',
          icon: 'fas fa-info-circle',
          content: (
            <Stack gap={4}>
              <Text size="sm">
                <strong>Sipariş:</strong> #{receipt.purchase_order} · {receipt.pr_number} ·{' '}
                {receipt.supplier_name}
              </Text>
              <Text size="sm">
                <strong>İrsaliye:</strong> {receipt.irsaliye_no || 'İrsaliyesiz'}
                {receipt.irsaliye_date ? ` · ${formatDate(receipt.irsaliye_date)}` : ''}
              </Text>
              <Text size="sm">
                <strong>Kaydeden:</strong> {receipt.created_by_name} ·{' '}
                {formatDateTime(receipt.created_at)}
              </Text>
              {receipt.cancelled_at ? (
                <Text size="sm" c="red.8">
                  İptal: {receipt.cancelled_by_name} · {formatDateTime(receipt.cancelled_at)}
                </Text>
              ) : null}
              {receipt.note ? <Text size="sm">{receipt.note}</Text> : null}
            </Stack>
          ),
        },
        {
          title: 'Satırlar',
          icon: 'fas fa-list',
          content: (
            <Table withTableBorder verticalSpacing={4}>
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Kod</Table.Th>
                  <Table.Th>Ürün</Table.Th>
                  <Table.Th>İş No</Table.Th>
                  <Table.Th ta="right">Miktar</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {receipt.lines.map((l) => (
                  <Fragment key={l.id}>
                    <Table.Tr>
                      <Table.Td>{l.item_code}</Table.Td>
                      <Table.Td>
                        {l.item_name}
                        <LineDescription text={l.item_description} />
                      </Table.Td>
                      <Table.Td>{l.job_no ?? '-'}</Table.Td>
                      <Table.Td ta="right">
                        {formatQuantity(l.quantity)} {l.item_unit}
                        <IrsaliyeNote line={l} />
                      </Table.Td>
                    </Table.Tr>
                    {l.pieces?.length ? (
                      <Table.Tr>
                        <Table.Td colSpan={4}>
                          <Text size="xs" c="dimmed" style={{ whiteSpace: 'normal' }}>
                            {'Parçalar: '}
                            {receiptPiecesText(l.pieces)}
                            {l.pieces_kg !== null
                              ? ` — ${formatNumber(l.pieces_kg, 2)} kg`
                              : ' — ağırlık yok'}
                          </Text>
                        </Table.Td>
                      </Table.Tr>
                    ) : null}
                  </Fragment>
                ))}
              </Table.Tbody>
            </Table>
          ),
        },
      ]}
      footerActions={
        receipt.status === 'posted' && canReceive() ? (
          <Button
            color="red"
            variant="light"
            leftSection={<FaIcon icon="fas fa-undo" />}
            loading={cancel.isPending}
            onClick={() => void undo()}
          >
            Geri Al
          </Button>
        ) : undefined
      }
    />
  );
}

const EMPTY: GoodsReceipt[] = [];
const EMPTY_PENDING: PendingLine[] = [];

const SINCE_OPTIONS = [
  { value: '30', label: 'Son 30 gün' },
  { value: '90', label: 'Son 3 ay' },
  { value: '180', label: 'Son 6 ay' },
  { value: 'all', label: 'Tümü' },
];

/** YYYY-MM-DD of `days` ago, or undefined for "all". */
export function sinceDate(days: string, now = new Date()): string | undefined {
  const n = Number.parseInt(days, 10);
  if (!Number.isFinite(n)) return undefined;
  const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - n);
  const pad = (x: number) => String(x).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** Days a line is late (0 when not late). */
export function daysLate(expected: string | null, now = new Date()): number {
  if (!expected) return 0;
  const [y, m, d] = expected.split('-').map(Number);
  const due = new Date(y!, m! - 1, d!);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((today.getTime() - due.getTime()) / 86_400_000));
}

const qty = (value: string, unit: string) => `${formatQuantity(value)} ${unit}`;

const pendingColumns: DataTableColumn<PendingLine>[] = [
  {
    key: 'supplier_name',
    header: 'Tedarikçi',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={500}>
          {row.supplier_name}
        </Text>
        <Text size="xs" c="dimmed">
          Sipariş #{row.purchase_order} · {row.pr_number}
        </Text>
      </Stack>
    ),
  },
  {
    key: 'item_code',
    header: 'Malzeme',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm" fw={600}>
          {row.item_code}
        </Text>
        <Text size="xs" c="dimmed">
          {row.item_name}
        </Text>
        <LineDescription text={row.item_description} />
        {row.size_parts ? null : <SizeNote text={row.size_summary} />}
      </Stack>
    ),
  },
  {
    key: 'ordered',
    header: 'Sipariş / Gelen',
    align: 'right',
    render: (row) =>
      row.size_parts ? (
        // A plate / boy line: the pieces ordered first, then what has come so far.
        <Stack gap={0} align="flex-end">
          <SizedQuantity sizeParts={row.size_parts} />
          <Text size="xs" c="dimmed">
            gelen {qty(row.received, row.item_unit)}
          </Text>
        </Stack>
      ) : (
        `${qty(row.ordered, row.item_unit)} / ${formatQuantity(row.received)}`
      ),
  },
  {
    key: 'remaining',
    header: 'Kalan',
    align: 'right',
    render: (row) => (
      <Text size="sm" fw={600}>
        {qty(row.remaining, row.item_unit)}
      </Text>
    ),
  },
  {
    key: 'expected_date',
    header: 'Beklenen',
    render: (row) =>
      row.expected_date ? (
        <Stack gap={2}>
          <Text size="sm">{formatDate(row.expected_date)}</Text>
          {row.overdue ? (
            <StatusBadge color="red">{daysLate(row.expected_date)} gün gecikti</StatusBadge>
          ) : null}
        </Stack>
      ) : (
        <Text size="xs" c="dimmed">
          Teslim süresi yok
        </Text>
      ),
  },
  {
    key: 'job_no',
    header: 'İş / Yer',
    render: (row) => (
      <Stack gap={0}>
        <Text size="sm">{row.job_no || '-'}</Text>
        <Text size="xs" c="dimmed">
          {row.destination}
        </Text>
      </Stack>
    ),
  },
];

/** Kapatılanlar: why, by whom and when a line was closed by hand. */
const closedColumn: DataTableColumn<PendingLine> = {
  key: 'close_reason',
  header: 'Kapatılma',
  render: (row) => (
    <Stack gap={0}>
      <Text size="sm">{row.close_reason || '-'}</Text>
      <Text size="xs" c="dimmed">
        {[row.closed_by, row.closed_at ? formatDateTime(row.closed_at) : null]
          .filter(Boolean)
          .join(' · ')}
      </Text>
    </Stack>
  ),
};
const closedColumns = [...pendingColumns.filter((c) => c.key !== 'expected_date'), closedColumn];

/**
 * Satırı kapat: an order line that came outside Mal Kabul (before it was used,
 * or booked on the planning line by hand) or will never come leaves the list.
 * Nothing is posted to stock; the reason is required.
 */
function CloseLineModal({ line, onClose }: { line: PendingLine; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const close = useMutation({
    mutationFn: () => closeOrderLine(line.po_line, reason.trim()),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: receiptKeys.all }),
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Satırı Kapat"
      icon="fas fa-ban"
      submitLabel="Satırı Kapat"
      submitting={close.isPending}
      onSubmit={(event) => {
        event.preventDefault();
        if (!reason.trim()) {
          notify.warning('Satırı neden kapattığınızı yazın');
          return;
        }
        close.mutate(undefined, {
          onSuccess: () => {
            notify.success(`${line.item_code} satırı kapatıldı`);
            onClose();
          },
          onError: (error) => notify.error(countErrorMessage(error, 'Satır kapatılamadı')),
        });
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          <strong>
            Sipariş #{line.purchase_order} · {line.supplier_name}
          </strong>
          <br />
          {line.item_code} · {line.item_name} · kalan {qty(line.remaining, line.item_unit)}
        </Text>
        <LineDescription text={line.item_description} />
        <Alert color="yellow" icon={<FaIcon icon="fas fa-info-circle" />}>
          Satır Bekleyen Siparişler&apos;den çıkar; stoğa bir şey işlenmez. Malzeme Mal Kabul
          dışında geldiyse (Mal Kabul kullanılmadan önce, ya da planlama kaleminde teslim edildi
          diye işaretlendiyse) veya hiç gelmeyecekse kapatın. Kapatılanlar&apos;dan geri açılabilir.
        </Alert>
        <Textarea
          label="Neden kapatılıyor?"
          withAsterisk
          minRows={2}
          placeholder="Örn. Mal Kabul öncesi teslim alındı, GS-9918 ile geldi"
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value)}
        />
      </Stack>
    </FormModal>
  );
}

/** Bekleyen Siparişler: PO lines still to arrive, across orders. */
function PendingOrders({
  values,
  apply,
  toolbar,
  onReceive,
}: {
  values: typeof URL_DEFAULTS;
  apply: (next: Partial<typeof URL_DEFAULTS>) => void;
  toolbar: ReactNode;
  onReceive: (target: ReceiveTarget) => void;
}) {
  const page = Math.max(1, Number.parseInt(values.ppage, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.ppage_size, 10) || PAGE_SIZE);
  const since = sinceDate(values.since);
  const closedView = values.closed === 'true';
  const queryClient = useQueryClient();
  const [closing, setClosing] = useState<PendingLine | null>(null);
  const reopen = useMutation({
    mutationFn: (line: PendingLine) => reopenOrderLine(line.po_line),
    onSuccess: (_data, line) => {
      notify.success(`${line.item_code} satırı yeniden açıldı`);
      void queryClient.invalidateQueries({ queryKey: receiptKeys.all });
    },
    onError: (error) => notify.error(countErrorMessage(error, 'Satır açılamadı')),
  });
  const list = useQuery({
    ...pendingLinesQueryOptions({
      page,
      page_size: pageSize,
      ...(values.supplier ? { supplier: Number(values.supplier) } : {}),
      ...(values.psearch ? { search: values.psearch } : {}),
      ...(values.overdue === 'true' || values.overdue === 'false'
        ? { overdue: values.overdue }
        : {}),
      ...(since ? { ordered_since: since } : {}),
      ...(closedView ? { closed: 'true' as const } : {}),
    }),
    placeholderData: keepPreviousData,
  });
  useEffect(() => {
    if (list.isError)
      notify.error(countErrorMessage(list.error, 'Bekleyen siparişler yüklenemedi'));
  }, [list.isError, list.error]);
  const suppliers = list.data?.suppliers ?? [];
  const filters: FilterConfig<'psearch' | 'supplier' | 'overdue' | 'since' | 'closed'>[] = [
    {
      type: 'text',
      key: 'psearch',
      label: 'Arama',
      placeholder: 'Sipariş no, talep no, malzeme, iş no…',
    },
    {
      type: 'select',
      key: 'supplier',
      label: 'Tedarikçi',
      placeholder: 'Tümü',
      options: suppliers.map((s) => ({ value: String(s.id), label: `${s.name} (${s.lines})` })),
    },
    {
      type: 'select',
      key: 'overdue',
      label: 'Gecikme',
      placeholder: 'Tümü',
      searchable: false,
      options: [
        { value: 'true', label: 'Gecikenler' },
        { value: 'false', label: 'Gecikmeyenler' },
      ],
    },
    {
      type: 'select',
      key: 'since',
      label: 'Sipariş tarihi',
      placeholder: 'Tümü',
      searchable: false,
      options: SINCE_OPTIONS,
    },
    {
      type: 'select',
      key: 'closed',
      label: 'Satırlar',
      placeholder: 'Bekleyenler',
      searchable: false,
      options: [{ value: 'true', label: 'Kapatılanlar' }],
    },
  ];
  const label = (row: PendingLine) =>
    `#${row.purchase_order} · ${row.supplier_name} · ${row.pr_number}`;
  return (
    <>
      <DataTable
        columnsKey={closedView ? 'goods-receipts-closed-lines' : 'goods-receipts-pending-orders'}
        title="Bekleyen Siparişler"
        icon="fas fa-hourglass-half"
        toolbar={
          <Group gap="xs">
            {list.data ? (
              <Text size="xs" c="dimmed">
                {closedView
                  ? `${list.data.count} kapatılmış satır`
                  : `${list.data.count} satır · ${list.data.overdue_count} geciken`}
              </Text>
            ) : null}
            {toolbar}
          </Group>
        }
        filters={
          <FilterBar
            inline
            filters={filters}
            values={{
              psearch: values.psearch,
              supplier: values.supplier,
              overdue: values.overdue,
              since: values.since,
              closed: values.closed,
            }}
            onApply={(next) => apply({ ...next, ppage: '1' })}
            onClear={() =>
              apply({ psearch: '', supplier: '', overdue: '', since: '90', closed: '', ppage: '1' })
            }
          />
        }
        data={list.data?.results ?? EMPTY_PENDING}
        columns={closedView ? closedColumns : pendingColumns}
        getRowId={(row) => String(row.po_line)}
        loading={list.isFetching}
        rowActions={
          closedView
            ? canCloseLines()
              ? () => [
                  {
                    key: 'reopen',
                    label: 'Geri Aç',
                    icon: 'fas fa-undo',
                    onClick: (row: PendingLine) => {
                      void confirm({
                        title: 'Satırı Geri Aç',
                        message: `${row.item_code} satırı yeniden Bekleyen Siparişler'e alınsın mı?`,
                        confirmLabel: 'Evet, Geri Aç',
                      }).then((ok) => {
                        if (ok) reopen.mutate(row);
                      });
                    },
                  },
                ]
              : undefined
            : canCloseLines()
              ? () => [
                  ...(canReceive()
                    ? [
                        {
                          key: 'order',
                          label: 'Kabul Et',
                          icon: 'fas fa-check',
                          color: 'success' as const,
                          onClick: (row: PendingLine) =>
                            onReceive({ order: row.purchase_order, label: label(row) }),
                        },
                      ]
                    : []),
                  {
                    key: 'close',
                    label: 'Satırı Kapat',
                    icon: 'fas fa-ban',
                    onClick: (row: PendingLine) => setClosing(row),
                  },
                ]
              : undefined
        }
        pagination={{
          page,
          pageSize,
          total: list.data?.count ?? 0,
          onPageChange: (next) => apply({ ppage: String(next) }),
          onPageSizeChange: (size) => apply({ ppage_size: String(size), ppage: '1' }),
        }}
        emptyMessage={
          closedView
            ? 'Bu filtrelerle kapatılmış satır yok'
            : 'Bu filtrelerle bekleyen sipariş satırı yok'
        }
      />
      {closing ? <CloseLineModal line={closing} onClose={() => setClosing(null)} /> : null}
    </>
  );
}

/**
 * Mal kabul: Bekleyen Siparişler (PO lines still to arrive; "Kabul Et" opens
 * the receive form for that order) and Mal Kabuller (posted receipts).
 */
export function GoodsReceiptsPage() {
  const { values, apply } = useUrlFilters(URL_DEFAULTS);
  const page = Math.max(1, Number.parseInt(values.page, 10) || 1);
  const pageSize = Math.max(1, Number.parseInt(values.page_size, 10) || PAGE_SIZE);
  const [creating, setCreating] = useState<ReceiveTarget | 'new' | null>(null);
  const view = values.view === 'kabuller' ? 'kabuller' : 'bekleyen';
  const viewSwitch = (
    <SegmentedControl
      size="xs"
      value={view}
      onChange={(next) => apply({ view: next })}
      data={[
        { value: 'bekleyen', label: 'Bekleyen Siparişler' },
        { value: 'kabuller', label: 'Mal Kabuller' },
      ]}
    />
  );
  const list = useQuery({
    ...goodsReceiptsQueryOptions({
      page,
      page_size: pageSize,
      ...(values.status ? { status: values.status } : {}),
      ...(values.search ? { search: values.search } : {}),
    }),
    placeholderData: keepPreviousData,
    // A receipt link (?mk=) finds its receipt in the list, whichever tab is shown.
    enabled: view === 'kabuller' || Boolean(values.mk),
  });
  useEffect(() => {
    if (list.isError) notify.error(countErrorMessage(list.error, 'Mal kabuller yüklenemedi'));
  }, [list.isError, list.error]);

  const rows = list.data?.results ?? EMPTY;
  const openId = Number.parseInt(values.mk, 10);
  const inList = rows.find((r) => r.id === openId);
  // A link to a receipt that is not on this page of the list.
  const single = useQuery({
    ...goodsReceiptQueryOptions(openId),
    enabled: Number.isFinite(openId) && list.isSuccess && !inList,
  });
  const open = inList ?? (single.data?.id === openId ? single.data : null);

  return (
    <>
      <PageHeader
        title="Mal Kabul"
        subtitle="Siparişe karşı gelen malzeme, irsaliyesiyle; stoğa ve planlama kalemlerine işlenir"
        icon="truck-loading"
        backTo="/warehouse"
        actions={
          canReceive() ? (
            <Button leftSection={<FaIcon icon="fas fa-plus" />} onClick={() => setCreating('new')}>
              Yeni Mal Kabul
            </Button>
          ) : undefined
        }
      />
      {view === 'bekleyen' ? (
        <PendingOrders values={values} apply={apply} toolbar={viewSwitch} onReceive={setCreating} />
      ) : null}
      {view === 'kabuller' ? (
        <DataTable
          columnsKey="goods-receipts"
          title="Mal Kabuller"
          icon="fas fa-truck-loading"
          toolbar={viewSwitch}
          filters={
            <FilterBar
              inline
              filters={filterConfig}
              values={{ search: values.search, status: values.status }}
              onApply={(next) => apply({ ...next, page: '1' })}
              onClear={() => apply({ search: '', status: '', page: '1' })}
            />
          }
          data={rows}
          columns={columns}
          getRowId={(row) => String(row.id)}
          loading={list.isFetching}
          onRowClick={(row) => apply({ mk: String(row.id) })}
          pagination={{
            page,
            pageSize,
            total: list.data?.count ?? 0,
            onPageChange: (next) => apply({ page: String(next) }),
            onPageSizeChange: (size) => apply({ page_size: String(size), page: '1' }),
          }}
          emptyMessage="Henüz mal kabul yok"
        />
      ) : null}
      {creating ? (
        <NewReceiptModal
          target={creating === 'new' ? undefined : creating}
          onClose={() => setCreating(null)}
        />
      ) : null}
      {open ? (
        <ReceiptDetail key={open.id} receipt={open} onClose={() => apply({ mk: '' })} />
      ) : null}
    </>
  );
}
