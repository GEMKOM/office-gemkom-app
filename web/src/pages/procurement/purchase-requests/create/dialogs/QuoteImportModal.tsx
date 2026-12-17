import {
  Alert,
  Badge,
  Button,
  Checkbox,
  Group,
  List,
  Modal,
  Select,
  Stack,
  Table,
  Text,
} from '@mantine/core';
import { useState } from 'react';
import { formatNumber } from '@/lib/format';
import { FaIcon, FileDropInput, ModalBody, ModalFooter, ModalHeader, modalClassNames } from '@/ui';
import { formatMoney } from '../../shared/comparison';
import { parseRfqWorkbook, type ParsedRfq } from '../../shared/rfq/rfqImport';
import type { PrState } from '../model';
import {
  planQuoteImport,
  quoteSummary,
  supplierForRfq,
  type QuoteLinePlan,
  type QuoteLineStatus,
} from '../quoteImport';

// Teklif Yükle: the Teklif İsteme Formu a supplier filled in, read back into
// Teklif Gir. Nothing changes until the preview is accepted.

const STATUS: Record<QuoteLineStatus, { label: string; color: string }> = {
  fill: { label: 'Aktarılacak', color: 'green' },
  overwrite: { label: 'Üzerine yazılacak', color: 'orange' },
  'not-quoted': { label: 'Teklif yok', color: 'gray' },
  invalid: { label: 'Fiyat okunamadı', color: 'red' },
  unknown: { label: 'Talepte yok', color: 'red' },
};

export interface QuoteImportApply {
  rfq: ParsedRfq;
  supplierId: string;
  withQuote: boolean;
}

function LineFlags({ line, currency }: { line: QuoteLinePlan; currency: string }) {
  const flags: string[] = [];
  if (line.byCode) flags.push('Koda göre eşleşti');
  if (line.status === 'overwrite' && line.existing) {
    flags.push(`Önceki: ${formatMoney(line.existing.unitPrice, currency)}`);
  }
  if (line.quantityChanged && line.answer.quantity !== null && line.item) {
    flags.push(
      `Miktar değişmiş: formda ${formatNumber(line.answer.quantity)}, talepte ${formatNumber(line.item.quantity)}`,
    );
  }
  if (line.missingDays) flags.push('Teslim süresi yok');
  if (line.status === 'invalid' && line.answer.priceText) flags.push(`"${line.answer.priceText}"`);
  if (!flags.length) return null;
  return (
    <Text size="xs" c="dimmed">
      {flags.join(' · ')}
    </Text>
  );
}

export function QuoteImportModal({
  state,
  supplierId: initialSupplierId,
  onClose,
  onApply,
}: {
  state: Pick<PrState, 'items' | 'offers' | 'suppliers'>;
  /** Opened from a supplier: the file is for this one. */
  supplierId?: string | null;
  onClose: () => void;
  onApply: (apply: QuoteImportApply) => void;
}) {
  const [file, setFile] = useState<File | null>(null);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [rfq, setRfq] = useState<ParsedRfq | null>(null);
  const [supplierId, setSupplierId] = useState<string | null>(initialSupplierId ?? null);
  const [withQuote, setWithQuote] = useState(true);

  const pick = async (next: File | null) => {
    setFile(next);
    setRfq(null);
    setError(null);
    if (!next) return;
    setReading(true);
    try {
      const result = await parseRfqWorkbook(await next.arrayBuffer());
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setRfq(result.rfq);
      if (!initialSupplierId)
        setSupplierId(supplierForRfq(result.rfq, state.suppliers)?.id ?? null);
    } catch (e) {
      setError(`Dosya okunamadı: ${(e as Error).message}`);
    } finally {
      setReading(false);
    }
  };

  const supplier = state.suppliers.find((s) => s.id === supplierId) ?? null;
  const plan = rfq && supplier ? planQuoteImport(rfq, state, supplier) : null;
  const madeFor = rfq ? supplierForRfq(rfq, state.suppliers) : null;
  const summary = rfq ? quoteSummary(rfq.quote) : '';
  const currency = plan?.currency ?? supplier?.default_currency ?? 'TRY';
  const blankCurrency =
    plan?.lines.some(
      (l) => (l.status === 'fill' || l.status === 'overwrite') && !l.answer.currency,
    ) ?? false;
  const canApply = !!plan && !plan.blockers.length && plan.fillCount > 0;

  return (
    <Modal
      opened
      onClose={onClose}
      size="90%"
      withCloseButton={false}
      classNames={modalClassNames}
      padding={0}
    >
      <ModalHeader
        title="Teklif Yükle (Excel)"
        subtitle="Firmanın doldurduğu Teklif İsteme Formu'nu yükleyin; fiyatlar Teklif Gir'e aktarılır."
        icon="fas fa-file-import"
      />
      <ModalBody>
        <Stack gap="sm">
          <FileDropInput
            label="Doldurulmuş Teklif İsteme Formu"
            description="Teklif İste ekranından indirilen Excel (.xlsx), firmanın doldurduğu haliyle."
            placeholder="Excel dosyasını sürükleyin ya da seçin..."
            accept=".xlsx"
            clearable
            value={file}
            onChange={(f) => void pick(f)}
            disabled={reading}
          />
          {error ? (
            <Alert color="red" p="xs" icon={<FaIcon icon="fas fa-triangle-exclamation" />}>
              {error}
            </Alert>
          ) : null}

          {rfq ? (
            <>
              <Group gap="lg" align="flex-end" wrap="wrap">
                <Select
                  label="Tedarikçi"
                  placeholder="Teklifin girileceği tedarikçi"
                  data={state.suppliers.map((s) => ({ value: s.id, label: s.name }))}
                  value={supplierId}
                  onChange={setSupplierId}
                  allowDeselect={false}
                  w={320}
                  required
                />
                <Text size="sm" c="dimmed">
                  {`Form: ${rfq.rfqNumber || '—'}`}
                  {rfq.supplierName ? ` · ${rfq.supplierName} için hazırlanmış` : ''}
                </Text>
              </Group>

              {!supplier ? (
                <Alert color="yellow" p="xs">
                  Formdaki firma bu talebin tedarikçileri arasında bulunamadı. Teklifin girileceği
                  tedarikçiyi seçin (gerekirse önce Tedarikçi Ekle ile ekleyin).
                </Alert>
              ) : null}
              {supplier && madeFor && madeFor.id !== supplier.id ? (
                <Alert color="yellow" p="xs">
                  {`Bu form ${madeFor.name} için hazırlanmış; teklif ${supplier.name} tedarikçisine girilecek.`}
                </Alert>
              ) : null}

              {plan?.blockers.length ? (
                <Alert color="red" p="xs" icon={<FaIcon icon="fas fa-ban" />}>
                  <List size="sm">
                    {plan.blockers.map((b) => (
                      <List.Item key={b}>{b}</List.Item>
                    ))}
                  </List>
                </Alert>
              ) : null}
              {plan && supplier && plan.currency && plan.currency !== supplier.default_currency ? (
                <Alert color="blue" p="xs">
                  {`Teklif ${plan.currency} cinsinden; ${supplier.name} tedarikçisinin para birimi ${supplier.default_currency || '—'} → ${plan.currency} olarak değiştirilecek.`}
                </Alert>
              ) : null}
              {plan?.dropped.length ? (
                <Alert color="orange" p="xs" icon={<FaIcon icon="fas fa-triangle-exclamation" />}>
                  {`Para birimi değişeceği için dosyada fiyatı olmayan eski teklifler silinecek (aynı tutar yeni para biriminde kalırdı): ${plan.dropped
                    .map(
                      (d) =>
                        `${d.item.code || d.item.name} (${formatMoney(d.existing.unitPrice, supplier?.default_currency || 'TRY')})`,
                    )
                    .join(', ')}.`}
                </Alert>
              ) : null}
              {plan && blankCurrency && !plan.blockers.length ? (
                <Text size="xs" c="dimmed">
                  {`Para birimi boş bırakılan kalemler ${currency} kabul edildi.`}
                </Text>
              ) : null}

              {plan ? (
                <Table fz="sm" verticalSpacing={4} striped data-testid="quote-import-table">
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th>Kod</Table.Th>
                      <Table.Th>Malzeme</Table.Th>
                      <Table.Th ta="right">Miktar</Table.Th>
                      <Table.Th ta="right">Birim Fiyat</Table.Th>
                      <Table.Th ta="right">Toplam</Table.Th>
                      <Table.Th ta="right">Teslim (gün)</Table.Th>
                      <Table.Th>Firma Notu</Table.Th>
                      <Table.Th>Durum</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {plan.lines.map((line) => {
                      const a = line.answer;
                      const qty = line.item?.quantity ?? a.quantity ?? 0;
                      const priced = line.status === 'fill' || line.status === 'overwrite';
                      return (
                        <Table.Tr key={a.key} data-status={line.status}>
                          <Table.Td ff="monospace" fz="xs">
                            {a.code}
                          </Table.Td>
                          <Table.Td>
                            {line.item?.name ?? a.name}
                            <LineFlags line={line} currency={currency} />
                          </Table.Td>
                          <Table.Td ta="right">{`${formatNumber(qty)} ${line.item?.unit ?? a.unit}`}</Table.Td>
                          <Table.Td ta="right">
                            {a.unitPrice !== null && a.unitPrice > 0
                              ? formatMoney(a.unitPrice, currency)
                              : '—'}
                          </Table.Td>
                          <Table.Td ta="right">
                            {priced ? formatMoney(a.unitPrice! * qty, currency) : '—'}
                          </Table.Td>
                          <Table.Td ta="right">{a.deliveryDays ?? '—'}</Table.Td>
                          <Table.Td>{a.note}</Table.Td>
                          <Table.Td>
                            <Badge size="sm" variant="light" color={STATUS[line.status].color}>
                              {STATUS[line.status].label}
                            </Badge>
                          </Table.Td>
                        </Table.Tr>
                      );
                    })}
                  </Table.Tbody>
                </Table>
              ) : null}

              {plan?.missing.length ? (
                <Text size="xs" c="dimmed">
                  {`Formda olmayan talep kalemleri (değişmez): ${plan.missing.map((i) => i.code || i.name).join(', ')}`}
                </Text>
              ) : null}
              {summary ? (
                <Checkbox
                  label={`Teklif bilgilerini kalem notlarına ekle: ${summary}`}
                  checked={withQuote}
                  onChange={(e) => setWithQuote(e.currentTarget.checked)}
                />
              ) : null}
            </>
          ) : null}
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Button variant="default" leftSection={<FaIcon icon="fas fa-times" />} onClick={onClose}>
          Kapat
        </Button>
        <Button
          leftSection={<FaIcon icon="fas fa-check" />}
          disabled={!canApply}
          onClick={() => {
            if (!rfq || !supplier) return;
            onApply({ rfq, supplierId: supplier.id, withQuote: withQuote && !!summary });
            onClose();
          }}
        >
          {plan?.fillCount ? `${plan.fillCount} kalemi Teklif Gir'e aktar` : 'Aktar'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
