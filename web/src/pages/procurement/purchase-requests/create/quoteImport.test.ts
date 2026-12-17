import type { ParsedRfq, RfqAnswer } from '../shared/rfq/rfqImport';
import { emptyState, type PrItem, type PrState, type PrSupplier } from './model';
import { applyQuoteImport, planQuoteImport, quoteSummary, supplierForRfq } from './quoteImport';

const item = (id: string, code: string, quantity = 10): PrItem => ({
  id,
  code,
  name: `Malzeme ${code}`,
  job_no: '',
  quantity,
  unit: 'adet',
  specs: '',
  specifications: '',
  item_description: '',
});

const supplier = (id: string, name: string, currency = 'TRY'): PrSupplier => ({
  id,
  name,
  contact_person: '',
  phone: '',
  email: '',
  default_currency: currency,
  default_payment_terms: '',
  default_tax_rate: 20,
});

const answer = (key: string, code: string, over: Partial<RfqAnswer> = {}): RfqAnswer => ({
  key,
  code,
  name: '',
  quantity: 10,
  unit: 'adet',
  unitPrice: null,
  priceText: '',
  currency: '',
  deliveryDays: null,
  daysText: '',
  note: '',
  ...over,
});

const rfq = (answers: RfqAnswer[], over: Partial<ParsedRfq> = {}): ParsedRfq => ({
  rfqNumber: 'TI-T7-261216',
  supplierKey: 's1',
  supplierName: 'Acme',
  lang: 'tr',
  answers,
  quote: { number: '', validUntil: '', paymentTerms: '', note: '' },
  ...over,
});

const ACME = supplier('s1', 'Acme');
const BETA = supplier('s2', 'Beta Metal', 'EUR');

function talep(over: Partial<PrState> = {}): PrState {
  return {
    ...emptyState(),
    items: [item('i1', 'A1'), item('i2', 'A2'), item('i3', 'A3'), item('i4', 'A4', 5)],
    suppliers: [ACME, BETA],
    ...over,
  };
}

describe('the supplier a filled form is for', () => {
  it('goes by the key the form carries, then by name', () => {
    expect(supplierForRfq(rfq([]), [ACME, BETA])).toBe(ACME);
    expect(
      supplierForRfq(rfq([], { supplierKey: 'gone', supplierName: ' beta metal ' }), [ACME, BETA]),
    ).toBe(BETA);
    expect(
      supplierForRfq(rfq([], { supplierKey: '', supplierName: 'Yeni Firma' }), [ACME, BETA]),
    ).toBeNull();
  });
});

describe('planning a Teklif Yükle', () => {
  it('sorts each line: to fill, over an offer, not quoted, unreadable, not in the talep', () => {
    const state = talep({
      offers: { s1: { i2: { unitPrice: 90, totalPrice: 900, deliveryDays: 7, notes: '' } } },
    });
    const plan = planQuoteImport(
      rfq([
        answer('i1', 'A1', { unitPrice: 100, currency: 'TRY', deliveryDays: 10 }),
        answer('i2', 'A2', { unitPrice: 95, deliveryDays: 5 }),
        answer('i3', 'A3'),
        answer('i5', 'B9', { unitPrice: 40 }),
        answer('i4', 'A4', { priceText: 'sorunuz', quantity: 5 }),
      ]),
      state,
      ACME,
    );
    expect(plan.lines.map((l) => [l.answer.key, l.status])).toEqual([
      ['i1', 'fill'],
      ['i2', 'overwrite'],
      ['i3', 'not-quoted'],
      ['i5', 'unknown'],
      ['i4', 'invalid'],
    ]);
    expect(plan.lines[1]!.existing?.unitPrice).toBe(90);
    expect(plan.fillCount).toBe(2);
    expect(plan.blockers).toEqual([]);
    expect(plan.currency).toBe('TRY');
    expect(plan.missing).toEqual([]);
    expect(plan.dropped).toEqual([]);
  });

  it('matches by code when the key is gone, flags changed quantities, missing lead times and new lines', () => {
    const plan = planQuoteImport(
      rfq([
        answer('old-id', 'A1', { unitPrice: 100, deliveryDays: 3 }),
        answer('i2', 'A2', { unitPrice: 50, quantity: 8 }),
      ]),
      talep(),
      ACME,
    );
    expect(plan.lines[0]).toMatchObject({ status: 'fill', byCode: true, missingDays: false });
    expect(plan.lines[0]!.item?.id).toBe('i1');
    expect(plan.lines[1]).toMatchObject({
      status: 'fill',
      quantityChanged: true,
      missingDays: true,
    });
    expect(plan.missing.map((i) => i.id)).toEqual(['i3', 'i4']);
  });

  it('does not guess by a code that names two lines', () => {
    const state = talep({ items: [item('i1', 'A1'), item('i2', 'A1')] });
    const plan = planQuoteImport(rfq([answer('x', 'A1', { unitPrice: 5 })]), state, ACME);
    expect(plan.lines[0]!.status).toBe('unknown');
    expect(plan.blockers).toEqual(['Dosyada fiyat girilmiş, talepte bulunan bir kalem yok.']);
  });

  it('takes one currency, refuses mixed or unknown ones, and falls back to the supplier’s', () => {
    const one = planQuoteImport(
      rfq([
        answer('i1', 'A1', { unitPrice: 1, currency: 'EUR' }),
        answer('i2', 'A2', { unitPrice: 2 }),
      ]),
      talep(),
      ACME,
    );
    expect(one).toMatchObject({ currency: 'EUR', currencies: ['EUR'], blockers: [] });

    const mixed = planQuoteImport(
      rfq([
        answer('i1', 'A1', { unitPrice: 1, currency: 'EUR' }),
        answer('i2', 'A2', { unitPrice: 2, currency: 'USD' }),
      ]),
      talep(),
      ACME,
    );
    expect(mixed.currency).toBeNull();
    expect(mixed.blockers[0]).toMatch(/farklı para birimlerinde \(EUR, USD\)/);

    const odd = planQuoteImport(
      rfq([answer('i1', 'A1', { unitPrice: 1, currency: 'CHF' })]),
      talep(),
      ACME,
    );
    expect(odd.blockers[0]).toMatch(/Tanınmayan para birimi: CHF/);

    const blank = planQuoteImport(rfq([answer('i1', 'A1', { unitPrice: 1 })]), talep(), BETA);
    expect(blank.currency).toBe('EUR');
  });
});

describe('applying a Teklif Yükle', () => {
  it('writes the priced lines, keeps same-currency leftovers, and drops leftovers when the currency switches', () => {
    const state = talep({
      offers: {
        s1: {
          i3: { unitPrice: 30, totalPrice: 300, deliveryDays: 2, notes: 'eski' },
          i2: { unitPrice: 90, totalPrice: 900, deliveryDays: 7, notes: '' },
        },
        s2: { i1: { unitPrice: 7, totalPrice: 70, deliveryDays: 1, notes: '' } },
      },
      recommendations: { i3: 's1', i1: 's2' },
    });
    const parsed = rfq(
      [
        answer('i1', 'A1', { unitPrice: 12.5, currency: 'EUR', deliveryDays: 21, note: 'Stoktan' }),
        answer('i2', 'A2', { unitPrice: 9, currency: 'EUR' }),
        answer('i3', 'A3'),
      ],
      { quote: { number: 'Q-118', validUntil: '31.01.2027', paymentTerms: '60 gün', note: '' } },
    );
    const plan = planQuoteImport(parsed, state, ACME);
    expect(plan.dropped.map((d) => d.item.id)).toEqual(['i3']);
    expect(plan.dropped[0]!.existing.unitPrice).toBe(30);
    const next = applyQuoteImport(state, plan, {
      quote: parsed.quote,
    });
    expect(next.offers.s1).toEqual({
      i1: {
        unitPrice: 12.5,
        totalPrice: 125,
        deliveryDays: 21,
        notes: 'Stoktan — Teklif No: Q-118 · Geçerlilik: 31.01.2027 · Ödeme: 60 gün',
      },
      i2: {
        unitPrice: 9,
        totalPrice: 90,
        deliveryDays: 0,
        notes: 'Teklif No: Q-118 · Geçerlilik: 31.01.2027 · Ödeme: 60 gün',
      },
    });
    expect(next.offers.s1).not.toHaveProperty('i3');
    expect(next.recommendations.i3).toBeNull();
    expect(next.recommendations.i1).toBe('s2');
    expect(next.offers.s2).toBe(state.offers.s2);
    expect(next.suppliers.find((s) => s.id === 's1')!.default_currency).toBe('EUR');
    expect(next.suppliers.find((s) => s.id === 's2')).toBe(BETA);

    const sameCurrency = applyQuoteImport(
      state,
      planQuoteImport(
        rfq([
          answer('i1', 'A1', { unitPrice: 12.5, currency: 'TRY', deliveryDays: 21, note: 'Stoktan' }),
          answer('i2', 'A2', { unitPrice: 9, currency: 'TRY' }),
          answer('i3', 'A3'),
        ]),
        state,
        ACME,
      ),
    );
    expect(sameCurrency.offers.s1!.i3).toEqual({
      unitPrice: 30,
      totalPrice: 300,
      deliveryDays: 2,
      notes: 'eski',
    });
    expect(sameCurrency.recommendations.i3).toBe('s1');

    const plain = applyQuoteImport(state, planQuoteImport(parsed, state, ACME), {
      quote: parsed.quote,
      withQuote: false,
    });
    expect(plain.offers.s1!.i1!.notes).toBe('Stoktan');
  });

  it('changes nothing when the plan is blocked', () => {
    const state = talep();
    const plan = planQuoteImport(rfq([answer('zz', 'Z9', { unitPrice: 1 })]), state, ACME);
    expect(applyQuoteImport(state, plan)).toBe(state);
  });

  it('sums up the quotation details it found', () => {
    expect(
      quoteSummary({ number: 'Q-1', validUntil: '', paymentTerms: 'Peşin', note: 'Nakliye hariç' }),
    ).toBe('Teklif No: Q-1 · Ödeme: Peşin · Nakliye hariç');
    expect(quoteSummary({ number: '', validUntil: '', paymentTerms: '', note: '' })).toBe('');
  });
});
