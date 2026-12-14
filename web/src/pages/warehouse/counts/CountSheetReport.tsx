import { Fragment, type CSSProperties } from 'react';
import type { StockCount } from '@/api/warehouse/counts';
import { formatDate, formatDateTime } from '@/lib/format';
import { PaperForm, PaperGrid, PaperSection, PaperTable, PaperTextCell } from '@/ui';
import { scopeText } from './countShared';
import type { CountSheetRow } from './countSheet';

const box: CSSProperties = { width: 110, minWidth: 110 };
const group: CSSProperties = { fontWeight: 700, background: 'rgba(0, 0, 0, 0.04)' };
const blank = '______________________';

/**
 * İş Emri's Sayım Föyü: every line to count, with an empty box for the count.
 * Never the system quantity (the count is blind). (Hammadde prints its Sac /
 * Boy föyleri instead; İş Emri gets its own job föy later.)
 */
export function CountSheetReport({
  count,
  rows,
  printedAt,
}: {
  count: StockCount;
  rows: CountSheetRow[];
  printedAt?: Date;
}) {
  const perJob = count.warehouse_code === 'IS_EMRI';
  const columns = perJob ? 9 : 8;
  return (
    <PaperForm
      org="GEMKOM · Depo"
      title="Sayım Föyü"
      subtitle={count.note || undefined}
      meta={[
        { label: 'Sayım No', value: count.number, mono: true },
        { label: 'Depo', value: count.warehouse_name },
        { label: 'Tarih', value: formatDate(count.counted_on) },
      ]}
      banner={
        <span>
          Sayan: {blank} &nbsp;&nbsp; İmza: {blank}
        </span>
      }
      footer={
        <>
          <span>GEMKOM · Sayım Föyü {count.number}</span>
          {printedAt ? <span>Basım: {formatDateTime(printedAt)}</span> : null}
        </>
      }
    >
      <PaperSection number={1} title="Sayım">
        <PaperGrid>
          <PaperTextCell label="Depo" value={count.warehouse_name} />
          <PaperTextCell label="Kapsam" value={scopeText(count)} />
          <PaperTextCell label="Satır" value={rows.length} />
        </PaperGrid>
      </PaperSection>
      <PaperSection number={2} title={`Sayılacaklar (${rows.length})`}>
        <PaperTable>
          <thead>
            <tr>
              <th>#</th>
              <th>Konum</th>
              <th>Stok Kodu</th>
              <th>Malzeme</th>
              <th>Birim</th>
              {perJob ? <th>İş No</th> : null}
              <th>Ölçü</th>
              <th>Parça Kodu</th>
              <th style={box}>Sayılan</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, i) => {
              const heading = i === 0 || rows[i - 1]!.location !== row.location;
              return (
                <Fragment key={i}>
                  {heading ? (
                    <tr>
                      <td colSpan={columns} style={group}>
                        {row.location ? `Konum ${row.location}` : 'Konumu yok'}
                      </td>
                    </tr>
                  ) : null}
                  <tr>
                    <td>{i + 1}</td>
                    <td>{row.location || '—'}</td>
                    <td>
                      {row.code}
                      {row.recount ? ' (tekrar)' : ''}
                    </td>
                    <td>{row.name}</td>
                    <td>{row.unit}</td>
                    {perJob ? <td>{row.jobNo || '—'}</td> : null}
                    <td>{row.size || '—'}</td>
                    <td>{row.pieceCode || (row.kind === 'card' ? '—' : 'Yeni')}</td>
                    <td style={box} data-testid="count-box" />
                  </tr>
                </Fragment>
              );
            })}
          </tbody>
        </PaperTable>
      </PaperSection>
    </PaperForm>
  );
}
