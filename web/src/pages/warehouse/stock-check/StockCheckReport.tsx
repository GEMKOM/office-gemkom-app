import type { CSSProperties } from 'react';
import { formatDate, formatDateTime, formatQuantity } from '@/lib/format';
import { PaperForm, PaperGrid, PaperSection, PaperTable, PaperTextCell } from '@/ui';
import { STOCK_CHECK_COLUMNS, type StockCheckSheet } from './exportStockCheck';

const right: CSSProperties = { textAlign: 'right', whiteSpace: 'nowrap' };
// Talep, Hammadde and Stoktan Bulunan are figures.
const NUMERIC = new Set<string>(['Talep', 'Hammadde', 'Stoktan Bulunan']);
// Unit is printed next to each figure, not in a column of its own; a plate / bar
// line's pieces are printed in its Talep cell, above the total.
const PRINT_COLUMNS = STOCK_CHECK_COLUMNS.filter((c) => c !== 'Birim' && c !== 'Adet × Ölçü');

const withUnit = (value: number, unit: string) => `${formatQuantity(value)} ${unit}`.trim();

/** The stock check as a printed GEMKOM form; Yazdır / PDF prints only this. */
export function StockCheckReport({
  sheet,
  printedAt,
}: {
  sheet: StockCheckSheet;
  printedAt?: Date;
}) {
  return (
    <PaperForm
      org="GEMKOM · Depo"
      title="Stok Kontrolü"
      subtitle={sheet.title || undefined}
      meta={[
        { label: 'Talep No', value: sheet.number, mono: true },
        { label: 'İhtiyaç', value: sheet.neededDate ? formatDate(sheet.neededDate) : '—' },
        { label: 'Öncelik', value: sheet.priority || '—' },
        { label: 'Durum', value: sheet.status || '—' },
      ]}
      footer={
        <>
          <span>GEMKOM · Stok Kontrolü {sheet.number}</span>
          {printedAt ? <span>Rapor tarihi: {formatDateTime(printedAt)}</span> : null}
        </>
      }
    >
      <PaperSection number={1} title="Talep Bilgileri">
        <PaperGrid>
          <PaperTextCell label="Başlık" value={sheet.title} span={2} />
          <PaperTextCell label="İş No" value={sheet.jobNos.join(', ')} />
          <PaperTextCell label="Talep Eden" value={sheet.requestedBy} />
          {sheet.description ? (
            <PaperTextCell label="Açıklama" value={sheet.description} span={4} />
          ) : null}
        </PaperGrid>
      </PaperSection>
      <PaperSection number={2} title={`Kalemler (${sheet.lines.length})`}>
        <PaperTable>
          <thead>
            <tr>
              {PRINT_COLUMNS.map((column) => (
                <th key={column} style={NUMERIC.has(column) ? right : undefined}>
                  {column}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.lines.map((line, i) => (
              <tr key={i}>
                <td>{i + 1}</td>
                <td>{line.code}</td>
                <td>{line.name}</td>
                <td>{line.jobNo || '—'}</td>
                <td style={right}>
                  {line.size?.pieces ? (
                    <>
                      <strong>{line.size.pieces}</strong>
                      {line.size.total ? (
                        <div style={{ fontSize: '0.85em', opacity: 0.75 }}>{line.size.total}</div>
                      ) : null}
                    </>
                  ) : (
                    withUnit(line.requested, line.unit)
                  )}
                </td>
                <td style={right}>
                  {line.hammadde === null ? '—' : withUnit(line.hammadde, line.unit)}
                </td>
                <td style={right}>{withUnit(line.found, line.unit)}</td>
                <td>{line.note}</td>
              </tr>
            ))}
          </tbody>
        </PaperTable>
      </PaperSection>
    </PaperForm>
  );
}
