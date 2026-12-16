import { Alert, Button, Group, Modal, Stack, Table, Text, TextInput } from '@mantine/core';
import { useRef, useState, type KeyboardEvent } from 'react';
import { formatNumber } from '@/lib/format';
import { ModalBody, ModalFooter, ModalHeader, modalClassNames, notify } from '@/ui';
import { CURRENCY_SYMBOLS, formatMoney } from '../../shared/comparison';
import {
  barPiece,
  buildOffer,
  piecePriceFromUnit,
  priceInput,
  unitPriceFromPiece,
  type BarPiece,
  type OfferRow,
  type PrItem,
  type PrOffer,
  type PrSupplier,
} from '../model';
import { notifyLines } from '../notifyLines';

// suppliersManager.showOfferModal / saveOffer ("Teklif Gir"). Arrow keys move
// between the price, delivery and note inputs like legacy.
//
// Bar rows (boy) are priced per metre, which is what is saved; a Boy Fiyatı column
// takes the supplier's per-boy price and converts it with the row's piece length.

type Col = 'unitPrice' | 'piecePrice' | 'deliveryDays' | 'notes';

const LABELS: Record<Col, string> = {
  unitPrice: 'Birim Fiyat',
  piecePrice: 'Boy Fiyatı',
  deliveryDays: 'Teslimat Süresi',
  notes: 'Notlar',
};

/** "metre" reads "m" after a price: "₺200,00/m". */
const perUnit = (unit: string) => (unit.trim().toLowerCase() === 'metre' ? 'm' : unit);

function initialRow(item: PrItem, offer: PrOffer | undefined): OfferRow {
  const bar = barPiece(item);
  const unitPrice = offer?.unitPrice ? String(offer.unitPrice) : '';
  return {
    unitPrice,
    deliveryDays: offer?.deliveryDays ? String(offer.deliveryDays) : '',
    notes: offer?.notes ?? '',
    ...(bar ? { piecePrice: offer?.unitPrice ? priceInput(piecePriceFromUnit(offer.unitPrice, bar.one)) : '' } : {}),
  };
}

/** "1 boy (6 m) = ₺1.200,00 → ₺200,00/m", plus the boy price the saved per-metre price makes when it was rounded. */
function PieceConversion({ bar, row, currency }: { bar: BarPiece; row: OfferRow; currency: string }) {
  const unitPrice = parseFloat(String(row.unitPrice)) || 0;
  if (unitPrice <= 0) return null;
  const typed = parseFloat(row.piecePrice ?? '') || 0;
  const effective = piecePriceFromUnit(unitPrice, bar.one);
  const piece = typed > 0 ? typed : effective;
  const rounded = typed > 0 && Math.abs(typed - effective) >= 0.005;
  return (
    <Stack gap={0} data-testid="piece-conversion">
      <Text size="xs" c="dimmed">
        {`1 boy (${bar.size}) = ${formatMoney(piece, currency)} → ${formatMoney(unitPrice, currency)}/${perUnit(bar.unit)}`}
      </Text>
      {rounded && (
        <Text size="xs" c="orange">
          {`Kuruşa yuvarlandı: boy ${formatMoney(effective, currency)}`}
        </Text>
      )}
    </Stack>
  );
}

export function OfferModal({
  supplier,
  items,
  existing,
  onClose,
  onSave,
}: {
  supplier: PrSupplier;
  items: readonly PrItem[];
  existing: Record<string, PrOffer> | undefined;
  onClose: () => void;
  onSave: (offers: Record<string, PrOffer>) => void;
}) {
  const [rows, setRows] = useState<Record<string, OfferRow>>(() =>
    Object.fromEntries(items.map((i) => [i.id, initialRow(i, existing?.[i.id])])),
  );
  const bars = Object.fromEntries(items.map((i) => [i.id, barPiece(i)]));
  const cols: Col[] = items.some((i) => bars[i.id])
    ? ['unitPrice', 'piecePrice', 'deliveryDays', 'notes']
    : ['unitPrice', 'deliveryDays', 'notes'];
  const refs = useRef<Record<string, HTMLInputElement | null>>({});

  const set = (item: PrItem, key: Col, value: string) =>
    setRows((prev) => {
      const row = { ...prev[item.id]!, [key]: value };
      const bar = bars[item.id];
      if (bar && key === 'unitPrice') {
        row.piecePrice = priceInput(piecePriceFromUnit(parseFloat(value) || 0, bar.one));
      } else if (bar && key === 'piecePrice') {
        row.unitPrice = priceInput(unitPriceFromPiece(parseFloat(value) || 0, bar.one));
      }
      return { ...prev, [item.id]: row };
    });

  const onKey = (row: number, col: number) => (e: KeyboardEvent<HTMLInputElement>) => {
    const step =
      e.key === 'ArrowUp' ? [-1, 0] : e.key === 'ArrowDown' ? [1, 0] : e.key === 'ArrowLeft' ? [0, -1] : e.key === 'ArrowRight' ? [0, 1] : null;
    if (!step) return;
    e.preventDefault();
    // Rows without a Boy Fiyatı input are skipped over.
    for (let r = row + step[0]!, c = col + step[1]!; r >= 0 && r < items.length && c >= 0 && c < cols.length; r += step[0]!, c += step[1]!) {
      const target = refs.current[`${r}-${c}`];
      if (target) {
        target.focus();
        target.select();
        return;
      }
    }
  };

  const save = () => {
    const result = buildOffer(items, rows);
    if (!result.ok) {
      notify.error(result.error);
      return;
    }
    if (result.warnings.length) notifyLines.warning(`Bazı satırlarda eksik bilgi var:\n${result.warnings.join('\n')}`);
    onSave(result.offers);
    onClose();
  };

  const validity = (value: string, positive: boolean) =>
    value === '' ? undefined : positive ? undefined : true;

  const currency = supplier.default_currency;
  const symbol = CURRENCY_SYMBOLS[currency] ?? '';
  return (
    <Modal
      opened
      onClose={onClose}
      size="95%"
      withCloseButton={false}
      closeOnClickOutside={false}
      closeOnEscape={false}
      classNames={modalClassNames}
      padding={0}
    >
      <ModalHeader title="Teklif Girişi" icon="fas fa-dollar-sign" />
      <ModalBody>
        <Group gap="xl" mb="sm">
          <Text size="sm">
            <strong>Tedarikçi:</strong> {supplier.name}
          </Text>
          <Text size="sm">
            <strong>Para Birimi:</strong> {`${symbol} ${currency}`}
          </Text>
        </Group>
        <Alert color="blue" p="xs" mb="sm">
          <strong>Bilgi:</strong> En az bir malzeme için hem birim fiyat hem de teslimat süresi girilmelidir. * işaretli
          alanlar zorunludur.
          {cols.includes('piecePrice') &&
            ' Boy malzemelerde fiyat metre başına kaydedilir; tedarikçi boy başına fiyat verdiyse Boy Fiyatı alanına yazın, metre fiyatı hesaplanır.'}
        </Alert>
        <Table fz="sm" verticalSpacing={4} data-testid="offer-table">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Malzeme</Table.Th>
              <Table.Th>İş No</Table.Th>
              <Table.Th>Miktar</Table.Th>
              <Table.Th>Birim</Table.Th>
              <Table.Th>Birim Fiyat *</Table.Th>
              {cols.includes('piecePrice') && <Table.Th>Boy Fiyatı</Table.Th>}
              <Table.Th>Teslimat Süresi *</Table.Th>
              <Table.Th>Notlar</Table.Th>
              <Table.Th>Toplam Fiyat</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {items.map((item, r) => {
              const row = rows[item.id]!;
              const bar = bars[item.id];
              const price = parseFloat(row.unitPrice as string) || 0;
              const days = Number.parseInt(row.deliveryDays as string, 10) || 0;
              return (
                <Table.Tr key={item.id}>
                  <Table.Td>{item.name}</Table.Td>
                  <Table.Td>{item.job_no || '-'}</Table.Td>
                  <Table.Td>{item.quantity}</Table.Td>
                  <Table.Td>{item.unit}</Table.Td>
                  {cols.map((key, c) => {
                    if (key === 'piecePrice' && !bar) {
                      return (
                        <Table.Td key={key}>
                          <Text size="xs" c="dimmed">
                            —
                          </Text>
                        </Table.Td>
                      );
                    }
                    const value = String(row[key] ?? '');
                    const isPrice = key === 'unitPrice' || key === 'piecePrice';
                    return (
                      <Table.Td key={key} style={key === 'piecePrice' ? { minWidth: 200 } : undefined}>
                        <TextInput
                          size="xs"
                          ref={(el) => {
                            refs.current[`${r}-${c}`] = el;
                          }}
                          aria-label={`${item.name} ${LABELS[key]}`}
                          type={key === 'notes' ? 'text' : 'number'}
                          min={key === 'deliveryDays' ? 1 : 0}
                          step={isPrice ? 0.01 : undefined}
                          placeholder={
                            key === 'deliveryDays'
                              ? 'Gün'
                              : key === 'notes'
                                ? 'Notlar...'
                                : key === 'piecePrice' && bar
                                  ? `1 boy (${bar.size})`
                                  : key === 'unitPrice' && bar
                                    ? `/${perUnit(bar.unit)}`
                                    : undefined
                          }
                          value={value}
                          error={
                            key === 'unitPrice'
                              ? validity(value, price > 0)
                              : key === 'piecePrice'
                                ? validity(value, (parseFloat(value) || 0) > 0)
                                : key === 'deliveryDays'
                                  ? validity(value, days > 0)
                                  : undefined
                          }
                          onChange={(e) => set(item, key, e.currentTarget.value)}
                          onKeyDown={onKey(r, c)}
                        />
                        {key === 'piecePrice' && bar && <PieceConversion bar={bar} row={row} currency={currency} />}
                      </Table.Td>
                    );
                  })}
                  <Table.Td>{formatNumber(price * item.quantity, 2)}</Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </ModalBody>
      <ModalFooter>
        <Button variant="default" onClick={onClose}>
          İptal
        </Button>
        <Button onClick={save}>Teklifi Kaydet</Button>
      </ModalFooter>
    </Modal>
  );
}
