import {
  PaperBlock,
  PaperForm,
  PaperGrid,
  PaperNarrative,
  PaperSection,
  PaperSignature,
  PaperSignatures,
  PaperTable,
  PaperTextCell,
} from '@/ui';
import { formatRfqQuantity, rfqDate, rfqTermsList, type RfqDoc } from './rfq';
import classes from './Rfq.module.css';
import { RFQ_COMPANY, RFQ_TEXT } from './rfqTemplate';

// The Teklif İsteme Formu on paper: printed (or saved as PDF) from the RFQ
// dialog. Landscape, so the supplier's four columns fit beside the items.

export function RfqDocument({ doc }: { doc: RfqDoc }) {
  const t = RFQ_TEXT[doc.lang];
  const meta = [
    { label: t.number, value: doc.number, mono: true },
    { label: t.date, value: rfqDate(doc.date) },
    { label: t.responseDue, value: rfqDate(doc.responseDue) || '—' },
    { label: t.neededDate, value: rfqDate(doc.neededDate) || '—' },
    ...(doc.requestNumber
      ? [{ label: t.requestNumber, value: doc.requestNumber, mono: true }]
      : []),
    {
      label: t.buyer,
      value: (
        <>
          {doc.buyer.name || '—'}
          {doc.buyer.email || doc.buyer.phone ? (
            <div className={classes.buyerContact}>
              {[doc.buyer.email, doc.buyer.phone].filter(Boolean).join(' · ')}
            </div>
          ) : null}
        </>
      ),
    },
  ];
  const terms = rfqTermsList(doc.terms);
  return (
    <div className={classes.paperScale}>
      <PaperForm
        org={t.org}
        title={t.title}
        subtitle={RFQ_COMPANY.legalName}
        meta={meta}
        banner={t.intro}
        footer={
          <>
            <span>
              {RFQ_COMPANY.legalName} · {RFQ_COMPANY.addressLines.join(' ')}
            </span>
            <span>
              {RFQ_COMPANY.web} · {RFQ_COMPANY.email}
            </span>
          </>
        }
      >
        <PaperSection number={1} title={t.supplierSection}>
          <PaperGrid columns={4}>
            <PaperTextCell label={t.supplier} value={doc.supplier.name} />
            <PaperTextCell label={t.contact} value={doc.supplier.contact} />
            <PaperTextCell label={t.phone} value={doc.supplier.phone} />
            <PaperTextCell label={t.email} value={doc.supplier.email} />
          </PaperGrid>
        </PaperSection>

        <PaperSection number={2} title={t.itemsSection}>
          <PaperTable>
            <thead>
              <tr>
                <th colSpan={8} />
                <th colSpan={4} className={`${classes.supplierCol} ${classes.supplierHead}`}>
                  {t.supplierFills}
                </th>
              </tr>
              <tr>
                <th className={classes.num}>{t.no}</th>
                <th>{t.code}</th>
                <th className={classes.name}>{t.name}</th>
                <th>{t.specs}</th>
                <th className={classes.qty}>{t.quantity}</th>
                <th>{t.unit}</th>
                <th>{t.lineNeeded}</th>
                <th>{t.note}</th>
                <th className={classes.supplierCol}>{t.unitPrice}</th>
                <th className={classes.supplierCol}>{t.currency}</th>
                <th className={classes.supplierCol}>{t.deliveryDays}</th>
                <th className={classes.supplierCol}>{t.supplierNote}</th>
              </tr>
            </thead>
            <tbody>
              {doc.lines.map((line, i) => (
                <tr key={line.key} className={classes.row}>
                  <td className={classes.num}>{i + 1}</td>
                  <td className={classes.code}>{line.code}</td>
                  <td className={classes.name}>{line.name}</td>
                  <td className={classes.specs}>{line.specs}</td>
                  <td className={classes.qty}>{formatRfqQuantity(line.quantity, doc.lang)}</td>
                  <td>{line.unit}</td>
                  <td className={classes.date}>{rfqDate(line.neededDate)}</td>
                  <td className={classes.lineNote}>{line.note}</td>
                  <td className={classes.supplierCol} />
                  <td className={classes.supplierCol} />
                  <td className={classes.supplierCol} />
                  <td className={classes.supplierCol} />
                </tr>
              ))}
            </tbody>
          </PaperTable>
        </PaperSection>

        {doc.notes.trim() ? (
          <PaperSection number={3} title={t.notesSection}>
            <PaperNarrative value={doc.notes} emptyText="—" />
          </PaperSection>
        ) : null}

        {terms.length ? (
          <PaperSection number={doc.notes.trim() ? 4 : 3} title={t.termsSection}>
            <PaperBlock>
              <ol className={classes.terms}>
                {terms.map((term, i) => (
                  <li key={i}>{term}</li>
                ))}
              </ol>
            </PaperBlock>
          </PaperSection>
        ) : null}

        <PaperSignatures columns={2}>
          <PaperSignature role={t.buyer} name={doc.buyer.name} date={rfqDate(doc.date)} />
          <PaperSignature role={t.stamp} name={doc.supplier.name || null}>
            <div className={classes.stampSpace} />
          </PaperSignature>
        </PaperSignatures>
      </PaperForm>
    </div>
  );
}

/** Prints landscape while the RFQ is the print copy. */
export function RfqPrintPage() {
  return <style>{'@page { size: A4 landscape; margin: 10mm; }'}</style>;
}
