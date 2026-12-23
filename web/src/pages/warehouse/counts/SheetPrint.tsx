import type { CSSProperties, ReactNode } from 'react';
import type {
  CountSheet,
  PieceCountLine,
  StockCount,
  StockCountLine,
} from '@/api/warehouse/counts';
import { locationLabel } from '@/api/warehouse/locations';
import { sizeLabel } from '@/api/warehouse/pieces';
import { formatDate, formatDateTime } from '@/lib/format';
import {
  PaperForm,
  PaperNarrative,
  PaperSection,
  PaperSignature,
  PaperSignatures,
  PaperTable,
} from '@/ui';

// The printed Sac / Boy / iş emri föyü: filled in by hand on the floor, typed
// in by the office afterwards. Blind: nothing of the system stock is on it.

const code: CSSProperties = {
  fontFamily: 'var(--gk-font-mono)',
  fontWeight: 700,
  whiteSpace: 'nowrap',
};
const cell: CSSProperties = { height: 26 };

export const PLATE_SHEET_HELP =
  "Sacın üzerinde kod yoksa bu satırdaki kodu sacın üzerine yazın. Kodu varsa o kodu 'Mevcut kod' sütununa yazın (bu satırın kodu kullanılmaz).";

const TRIAL_PLATE_HELP =
  "Sacın üzerinde kod yoksa bu satıra yazın; satırdaki kodu sacın üzerine yazmayın. Kodu varsa o kodu 'Mevcut kod' sütununa yazın.";

const TRIAL_SHEET_TEXT =
  'DENEME SAYIMI: stok değişmez. Bu föydeki kodları sacların üzerine yazmayın.';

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

const JOB_SHEET_HELP =
  'Kutudaki her kalemi sayıp miktarını yazın; kutuda olmayanın miktarına 0 yazın. Listede olmayan bir malzeme bulursanız en alttaki boş satırlara yazın. Boy malzemede her boy ayrı satırdır; boyu metre olarak yazın (ör. 6 ya da 2,5).';

const EXTRA_COLUMNS = [
  'Malzeme (stok kodu / tanım)',
  'Boy (m, boy ise)',
  'Miktar / adet',
  'Birim',
  'Not',
];

/** A blank Boy föyü still prints this many rows when it was made with none. */
const MIN_BAR_ROWS = 10;
/** Blank rows at the foot of an iş emri föyü, for what is in the box but not listed. */
const MIN_EXTRA_ROWS = 6;

/** The box an iş emri föyü is for: the job, or the stock on no job. */
export function jobBoxLabel(jobNo: string, title?: string) {
  if (!jobNo) return 'Atanmamış';
  return title ? `${jobNo} · ${title}` : jobNo;
}

function SheetFrame({
  count,
  sheet,
  title,
  place,
  children,
  printedAt,
}: {
  count: StockCount;
  sheet: CountSheet;
  title: string;
  /** Where the föy is counted: the rack (default) or the job box. */
  place?: { label: string; value: string };
  children: ReactNode;
  printedAt?: Date;
}) {
  return (
    <PaperForm
      org="GEMKOM · Depo · Sayım"
      title={count.trial ? `DENEME · ${title}` : title}
      subtitle={sheet.note || undefined}
      banner={count.trial ? TRIAL_SHEET_TEXT : undefined}
      meta={[
        { label: 'Sayım No', value: count.number, mono: true },
        { label: 'Föy No', value: String(sheet.number), mono: true },
        place ?? { label: 'Konum', value: locationLabel(sheet) },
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
        <PaperNarrative value={count.trial ? TRIAL_PLATE_HELP : PLATE_SHEET_HELP} emptyText="" />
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

/**
 * İş emri föyü: what the job's box holds by the system (cards, then bar
 * lengths), a blank to write each count in, and blank rows for the rest.
 */
export function JobSheetReport({
  count,
  sheet,
  jobTitle,
  cards,
  bars,
  printedAt,
}: {
  count: StockCount;
  sheet: CountSheet;
  jobTitle?: string;
  cards: StockCountLine[];
  bars: PieceCountLine[];
  printedAt?: Date;
}) {
  const extra = Math.max(sheet.rows, MIN_EXTRA_ROWS);
  return (
    <SheetFrame
      count={count}
      sheet={sheet}
      title="İş Emri Sayım Föyü"
      place={{ label: 'İş No', value: jobBoxLabel(sheet.job_no, jobTitle) }}
      printedAt={printedAt}
    >
      <PaperSection number={1} title="Nasıl doldurulur">
        <PaperNarrative value={JOB_SHEET_HELP} emptyText="" />
      </PaperSection>
      <PaperSection number={2} title={`Stok kartları (${cards.length})`}>
        <PaperTable>
          <thead>
            <tr>
              <th>#</th>
              <th>Stok kodu</th>
              <th>Tanım</th>
              <th>Birim</th>
              <th>Sayılan</th>
              <th>Not</th>
            </tr>
          </thead>
          <tbody>
            {cards.map((line, i) => (
              <tr key={line.id} data-testid="job-sheet-card">
                <td>{i + 1}</td>
                <td style={code}>{line.item_code}</td>
                <td>{line.item_name}</td>
                <td>{line.item_unit}</td>
                <td style={cell} />
                <td style={cell} />
              </tr>
            ))}
          </tbody>
        </PaperTable>
      </PaperSection>
      <PaperSection number={3} title={`Boy malzeme (${bars.length})`}>
        <PaperTable>
          <thead>
            <tr>
              <th>#</th>
              <th>Stok kodu</th>
              <th>Tanım</th>
              <th>Boy</th>
              <th>Adet</th>
              <th>Not</th>
            </tr>
          </thead>
          <tbody>
            {bars.map((line, i) => (
              <tr key={line.id} data-testid="job-sheet-bar">
                <td>{cards.length + i + 1}</td>
                <td style={code}>{line.item_code}</td>
                <td>{line.item_name}</td>
                <td style={code}>{sizeLabel(line)}</td>
                <td style={cell} />
                <td style={cell} />
              </tr>
            ))}
          </tbody>
        </PaperTable>
      </PaperSection>
      <PaperSection number={4} title="Kutuda bulunan, listede olmayanlar">
        <PaperTable>
          <thead>
            <tr>
              <th>#</th>
              {EXTRA_COLUMNS.map((c) => (
                <th key={c}>{c}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {Array.from({ length: extra }, (_, i) => (
              <tr key={i} data-testid="job-sheet-extra">
                <td>{i + 1}</td>
                {EXTRA_COLUMNS.map((col) => (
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
