import type { CSSProperties, ReactNode } from 'react';
import type { CountSheet, StockCount } from '@/api/warehouse/counts';
import { locationLabel } from '@/api/warehouse/locations';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  PaperForm,
  PaperNarrative,
  PaperSection,
  PaperSignature,
  PaperSignatures,
  PaperTable,
} from '@/ui';

// The printed Sac / Boy föyü: filled in by hand on the floor, typed in by the
// office afterwards. Blind: nothing of the system stock is on it.

const code: CSSProperties = {
  fontFamily: 'var(--gk-font-mono)',
  fontWeight: 700,
  whiteSpace: 'nowrap',
};
const cell: CSSProperties = { height: 26 };

export const PLATE_SHEET_HELP =
  "Sacın üzerinde kod yoksa bu satırdaki kodu sacın üzerine yazın. Kodu varsa o kodu 'Mevcut kod' sütununa yazın (bu satırın kodu kullanılmaz).";

const BAR_SHEET_HELP =
  'Her satıra bir malzeme ve boy yazın: aynı malzemenin farklı boyları ya da farklı rafları ayrı satırdır. Boyu metre olarak yazın (ör. 6 ya da 2,5).';

const PLATE_COLUMNS = [
  'Mevcut kod (varsa)',
  'Malzeme / kalınlık',
  'En (mm)',
  'Boy (mm)',
  'Şekil',
  'Şarj no',
  'Konum',
  'Not',
];

const BAR_COLUMNS = [
  'Malzeme (stok kodu / tanım)',
  'Çap / ölçü',
  'Et kalınlığı',
  'Boy (m)',
  'Adet',
  'Konum',
  'Not',
];

/** A blank Boy föyü still prints this many rows when it was made with none. */
const MIN_BAR_ROWS = 10;

function SheetFrame({
  count,
  sheet,
  title,
  children,
  printedAt,
}: {
  count: StockCount;
  sheet: CountSheet;
  title: string;
  children: ReactNode;
  printedAt?: Date;
}) {
  return (
    <PaperForm
      org="GEMKOM · Depo · Sayım"
      title={title}
      subtitle={sheet.note || undefined}
      meta={[
        { label: 'Sayım No', value: count.number, mono: true },
        { label: 'Föy No', value: String(sheet.number), mono: true },
        { label: 'Konum', value: locationLabel(sheet) },
        { label: 'Tarih', value: formatDate(count.counted_on) },
      ]}
      footer={
        <>
          <span>
            GEMKOM · {title} {count.number} / {sheet.number}
          </span>
          {printedAt ? <span>Basım: {formatDateTime(printedAt)}</span> : null}
        </>
      }
    >
      {children}
      <PaperSignatures columns={2}>
        <PaperSignature role="Sayan (ad soyad, imza)" />
        <PaperSignature role="Sisteme giren (ad soyad, imza)" />
      </PaperSignatures>
    </PaperForm>
  );
}

/** Sac föyü: one row per reserved code, the code pre-printed. */
export function PlateSheetReport({
  count,
  sheet,
  printedAt,
}: {
  count: StockCount;
  sheet: CountSheet;
  printedAt?: Date;
}) {
  return (
    <SheetFrame count={count} sheet={sheet} title="Sac Sayım Föyü" printedAt={printedAt}>
      <PaperSection number={1} title="Nasıl doldurulur">
        <PaperNarrative value={PLATE_SHEET_HELP} emptyText="" />
      </PaperSection>
      <PaperSection number={2} title={`Saclar (${sheet.codes.length})`}>
        <PaperTable>
          <thead>
            <tr>
              <th>#</th>
              <th>Kod</th>
              {PLATE_COLUMNS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {sheet.codes.map((c, i) => (
              <tr key={c} data-testid="plate-sheet-row">
                <td>{i + 1}</td>
                <td style={code}>{c}</td>
                {PLATE_COLUMNS.map((col) => (
                  <td key={col} style={cell} />
                ))}
              </tr>
            ))}
          </tbody>
        </PaperTable>
      </PaperSection>
    </SheetFrame>
  );
}

/** Boy föyü: blank rows, one per card + length + rack found. */
export function BarSheetReport({
  count,
  sheet,
  printedAt,
}: {
  count: StockCount;
  sheet: CountSheet;
  printedAt?: Date;
}) {
  const rows = Math.max(sheet.rows, MIN_BAR_ROWS);
  return (
    <SheetFrame count={count} sheet={sheet} title="Boy Sayım Föyü" printedAt={printedAt}>
      <PaperSection number={1} title="Nasıl doldurulur">
        <PaperNarrative value={BAR_SHEET_HELP} emptyText="" />
      </PaperSection>
      <PaperSection number={2} title="Boylar">
        <PaperTable>
          <thead>
            <tr>
              <th>#</th>
              {BAR_COLUMNS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: rows }, (_, i) => (
              <tr key={i} data-testid="bar-sheet-row">
                <td>{i + 1}</td>
                {BAR_COLUMNS.map((col) => (
                  <td key={col} style={cell} />
                ))}
              </tr>
            ))}
          </tbody>
        </PaperTable>
      </PaperSection>
    </SheetFrame>
  );
}
