import type { PurchaseRequestDetail } from '@/api/procurement/purchaseRequests';
import { emptyState, type PrItem, type PrState } from '../../create/model';
import {
  rfqDate,
  rfqFileName,
  rfqLinesFromTalep,
  rfqNumber,
  rfqProblems,
  rfqSourceFromRequest,
  rfqSourceFromTalep,
  type RfqDoc,
  type RfqLine,
} from './rfq';
import { defaultRfqTerms } from './rfqTemplate';

const item = (over: Partial<PrItem>): PrItem => ({
  id: 'i1',
  code: 'A1',
  name: 'Flanş',
  job_no: '254-01',
  quantity: 4,
  unit: 'adet',
  specs: '',
  specifications: '',
  item_description: 'iç not',
  ...over,
});

const line = (over: Partial<RfqLine> = {}): RfqLine => ({
  key: 'l1',
  selected: true,
  code: 'A1',
  name: 'Flanş',
  specs: 'DN100 PN16',
  quantity: 4,
  unit: 'adet',
  neededDate: '2027-01-15',
  note: '',
  ...over,
});

const doc = (over: Partial<RfqDoc> = {}): RfqDoc => ({
  lang: 'tr',
  number: 'TI-PR-2026-0412-261210',
  date: '2026-12-10',
  responseDue: '2026-12-17',
  neededDate: '2027-01-15',
  requestNumber: 'PR-2026-0412',
  buyer: { name: 'Ayşe Yılmaz', email: 'ayse@example.test', phone: '0262 000 00 00' },
  supplier: { name: 'Acme', contact: 'Ali', phone: '1', email: 'acme@example.test' },
  notes: '',
  terms: defaultRfqTerms('tr'),
  lines: [line()],
  ...over,
});

describe('rfq lines', () => {
  it('a talep line carries size and specs, never the job number or internal description', () => {
    const [plain, sized] = rfqLinesFromTalep(
      [
        item({ specifications: 'DN100 PN16' }),
        item({
          id: 'i2',
          code: 'S1',
          name: 'Sac',
          quantity: 1413,
          unit: 'kg',
          size_text: '1500×6000 mm',
          piece_quantity: 706.5,
          specs: 'S235',
        }),
      ],
      '2027-01-15',
    );
    expect(plain).toEqual({
      key: 'i1',
      selected: true,
      code: 'A1',
      name: 'Flanş',
      specs: 'DN100 PN16',
      quantity: 4,
      unit: 'adet',
      neededDate: '2027-01-15',
      note: '',
    });
    expect(sized!.specs).toBe('1500×6000 mm × 2 adet · S235');
    expect(JSON.stringify([plain, sized])).not.toMatch(/254-01|iç not/);
  });

  it('a talep source lists its suppliers with the payment terms chosen there', () => {
    const state: PrState = {
      ...emptyState(),
      needed_date: '2027-01-15',
      items: [item({})],
      savedDraft: { id: 42 },
      suppliers: [
        {
          id: 's1',
          name: 'Acme',
          contact_person: 'Ali',
          phone: '1',
          email: 'a@x.test',
          default_currency: 'TRY',
          default_payment_terms: '3',
          default_tax_rate: 20,
        },
      ],
    };
    const source = rfqSourceFromTalep(state);
    expect(source.draftId).toBe(42);
    expect(source.neededDate).toBe('2027-01-15');
    expect(source.suppliers).toEqual([
      {
        key: 's1',
        name: 'Acme',
        contact: 'Ali',
        phone: '1',
        email: 'a@x.test',
        paymentTermsId: '3',
      },
    ]);
  });

  it('a created request reads quantities, sizes and each offering supplier once', () => {
    const request = {
      id: 7,
      request_number: 'PR-2026-0412',
      status: 'submitted',
      needed_date: '2027-01-15',
      request_items: [
        {
          id: 11,
          quantity: '12.5',
          item: { code: 'B1', name: 'Boru', unit: 'm' },
          specifications: 'Ø48',
          size_summary: '2 adet × 6 m',
          allocations: [{ job_no: '254-01' }],
        },
      ],
      offers: [
        { currency: 'TRY', supplier: { id: 3, name: 'Acme' }, item_offers: [] },
        { currency: 'EUR', supplier: { id: 3, name: 'Acme' }, item_offers: [] },
        { currency: 'EUR', supplier: { id: 4, name: 'Beta' }, item_offers: [] },
      ],
    } as unknown as PurchaseRequestDetail;
    const source = rfqSourceFromRequest(request);
    expect(source.requestNumber).toBe('PR-2026-0412');
    expect(source.lines[0]).toMatchObject({
      key: '11',
      code: 'B1',
      quantity: 12.5,
      unit: 'm',
      specs: '2 adet × 6 m · Ø48',
      neededDate: '2027-01-15',
    });
    expect(source.suppliers.map((s) => [s.key, s.supplierId])).toEqual([
      ['3', 3],
      ['4', 4],
    ]);
  });
});

describe('rfq number, dates and checks', () => {
  const now = new Date(2026, 11, 10, 9, 5);
  it('numbers from the request, else the draft, else the time', () => {
    expect(rfqNumber({ requestNumber: 'PR-2026-0412' }, now)).toBe('TI-PR-2026-0412-261210');
    expect(rfqNumber({ draftId: 42 }, now)).toBe('TI-T42-261210');
    expect(rfqNumber({}, now)).toBe('TI-261210-0905');
  });

  it('formats ISO dates the Turkish way', () => {
    expect(rfqDate('2026-12-17')).toBe('17.12.2026');
    expect(rfqDate('')).toBe('');
  });

  it('needs a selected line with a name and a quantity', () => {
    expect(rfqProblems([line({ selected: false })])).toEqual([
      'Teklif istenecek en az bir kalem seçin.',
    ]);
    expect(rfqProblems([line({ quantity: 0 }), line({ selected: false, quantity: 0 })])).toEqual([
      'A1: miktar sıfırdan büyük olmalı.',
    ]);
    expect(rfqProblems([line()])).toEqual([]);
  });

  it('names the file after the number and supplier, without path characters', () => {
    expect(
      rfqFileName(doc({ supplier: { name: 'A/B Ltd.', contact: '', phone: '', email: '' } })),
    ).toBe('TI-PR-2026-0412-261210 A-B Ltd.');
    expect(rfqFileName(doc({ supplier: { name: ' ', contact: '', phone: '', email: '' } }))).toBe(
      'TI-PR-2026-0412-261210',
    );
  });
});

describe('rfq terms', () => {
  it('names the payment terms when known, asks for them otherwise', () => {
    expect(defaultRfqTerms('tr', '60 gün vadeli')).toContain('Ödeme koşulu: 60 gün vadeli.');
    expect(defaultRfqTerms('tr')).toContain('Ödeme koşulunuzu teklifinizde belirtiniz.');
    expect(defaultRfqTerms('en', 'Net 60')).toContain('Payment terms: Net 60.');
    expect(defaultRfqTerms('en').split('\n')).toHaveLength(6);
  });
});
