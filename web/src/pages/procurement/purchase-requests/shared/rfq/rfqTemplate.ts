// The one Teklif İsteme Formu (supplier RFQ) every buyer sends: company
// details, the wording in Turkish and English, and the standard terms. Change
// the template here and every export, PDF and Excel, follows.

export const RFQ_COMPANY = {
  legalName: 'GEMKOM Makina Sanayi ve Ticaret A.Ş.',
  addressLines: [
    'Dilovası Organize Sanayi Sitesi 3. Kısım',
    'Muallimköy Yolu No: 21 Gebze - 41400 KOCAELİ / TURKEY',
  ],
  web: 'www.gemkom.com.tr',
  email: 'info@gemkom.com.tr',
} as const;

export type RfqLang = 'tr' | 'en';

export interface RfqText {
  org: string;
  title: string;
  number: string;
  date: string;
  responseDue: string;
  neededDate: string;
  requestNumber: string;
  buyer: string;
  email: string;
  phone: string;
  supplierSection: string;
  supplier: string;
  contact: string;
  itemsSection: string;
  no: string;
  code: string;
  name: string;
  specs: string;
  quantity: string;
  unit: string;
  lineNeeded: string;
  note: string;
  unitPrice: string;
  currency: string;
  deliveryDays: string;
  supplierNote: string;
  /** Over the empty columns the supplier fills in. */
  supplierFills: string;
  notesSection: string;
  termsSection: string;
  stamp: string;
  intro: string;
  generated: string;
  /** Words only the Excel form uses. */
  excel: RfqExcelText;
}

export interface RfqExcelText {
  /** Over GEMKOM's columns of the item table. */
  requested: string;
  /** Over the calculated total. */
  calculated: string;
  total: string;
  /** How to fill the sheet in, one sentence each. */
  howTo: string[];
  quoteSection: string;
  quoteNumber: string;
  quoteValidUntil: string;
  paymentTerms: string;
  generalNote: string;
  priceError: string;
  currencyError: string;
  daysError: string;
  dateError: string;
  priceHint: string;
  currencyHint: string;
  daysHint: string;
}

export const RFQ_TEXT: Record<RfqLang, RfqText> = {
  tr: {
    org: 'GEMKOM · Satın Alma',
    title: 'Teklif İsteme Formu',
    number: 'Teklif İsteme No',
    date: 'Tarih',
    responseDue: 'Son Teklif Tarihi',
    neededDate: 'İstenen Teslim',
    requestNumber: 'Talep No',
    buyer: 'Satın Almacı',
    email: 'E-posta',
    phone: 'Telefon',
    supplierSection: 'Firma',
    supplier: 'Firma',
    contact: 'İletişim Kişisi',
    itemsSection: 'Malzemeler',
    no: 'Sıra',
    code: 'Kod',
    name: 'Malzeme',
    specs: 'Teknik Özellik / Ölçü',
    quantity: 'Miktar',
    unit: 'Birim',
    lineNeeded: 'İstenen Teslim',
    note: 'Not',
    unitPrice: 'Birim Fiyat',
    currency: 'Para Birimi',
    deliveryDays: 'Teslim Süresi (gün)',
    supplierNote: 'Firma Notu',
    supplierFills: 'Firma tarafından doldurulacaktır',
    notesSection: 'Notlar',
    termsSection: 'Şartlar',
    stamp: 'Firma Kaşe / İmza',
    intro:
      'Aşağıdaki malzemeler için fiyat ve teslim süresi teklifinizi son teklif tarihine kadar iletmenizi rica ederiz.',
    generated: 'Bu form GEMKOM satın alma sisteminden oluşturulmuştur.',
    excel: {
      requested: 'GEMKOM tarafından istenen',
      calculated: 'Hesaplanır',
      total: 'Tutar',
      howTo: [
        'Yalnızca sarı hücreleri doldurunuz: birim fiyat (KDV hariç), para birimi, teslim süresi (gün) ve varsa notunuz.',
        'Teklif vermediğiniz kalemlerin fiyatını boş bırakınız.',
        'Lütfen satır veya sütun eklemeyip silmeyiniz; dosyayı bu haliyle geri gönderiniz.',
      ],
      quoteSection: 'Firma Teklif Bilgileri',
      quoteNumber: 'Teklif No',
      quoteValidUntil: 'Teklif Geçerlilik Tarihi',
      paymentTerms: 'Ödeme Koşulu',
      generalNote: 'Genel Not',
      priceError: 'Birim fiyat sıfır ya da pozitif bir sayı olmalıdır.',
      currencyError: 'Listeden bir para birimi seçiniz: TRY, USD, EUR, GBP.',
      daysError: 'Teslim süresini gün olarak, tam sayı giriniz.',
      dateError: 'Geçerli bir tarih giriniz (gg.aa.yyyy).',
      priceHint: 'KDV hariç birim fiyat',
      currencyHint: 'TRY, USD, EUR ya da GBP',
      daysHint: 'Sipariş tarihinden itibaren gün',
    },
  },
  en: {
    org: 'GEMKOM · Procurement',
    title: 'Request for Quotation',
    number: 'RFQ No',
    date: 'Date',
    responseDue: 'Quotation Due',
    neededDate: 'Required Delivery',
    requestNumber: 'Request No',
    buyer: 'Buyer',
    email: 'E-mail',
    phone: 'Phone',
    supplierSection: 'Supplier',
    supplier: 'Supplier',
    contact: 'Contact Person',
    itemsSection: 'Items',
    no: 'No',
    code: 'Code',
    name: 'Item',
    specs: 'Specifications / Size',
    quantity: 'Quantity',
    unit: 'Unit',
    lineNeeded: 'Required By',
    note: 'Note',
    unitPrice: 'Unit Price',
    currency: 'Currency',
    deliveryDays: 'Lead Time (days)',
    supplierNote: 'Supplier Note',
    supplierFills: 'To be filled in by the supplier',
    notesSection: 'Notes',
    termsSection: 'Terms',
    stamp: 'Supplier Stamp / Signature',
    intro:
      'Please send us your price and lead time quotation for the items below by the quotation due date.',
    generated: 'This form was generated by the GEMKOM procurement system.',
    excel: {
      requested: 'Requested by GEMKOM',
      calculated: 'Calculated',
      total: 'Amount',
      howTo: [
        'Please fill in the yellow cells only: unit price (excluding VAT), currency, lead time in days and any note.',
        'Leave the price empty for the items you do not quote.',
        'Please do not add or delete rows or columns; send the file back as it is.',
      ],
      quoteSection: 'Supplier Quotation',
      quoteNumber: 'Quotation No',
      quoteValidUntil: 'Valid Until',
      paymentTerms: 'Payment Terms',
      generalNote: 'General Note',
      priceError: 'The unit price must be zero or a positive number.',
      currencyError: 'Choose a currency from the list: TRY, USD, EUR, GBP.',
      daysError: 'Enter the lead time in whole days.',
      dateError: 'Enter a valid date.',
      priceHint: 'Unit price excluding VAT',
      currencyHint: 'TRY, USD, EUR or GBP',
      daysHint: 'Days from the order date',
    },
  },
};

/** The standard terms, one per line; the payment line names the supplier's terms when known. */
export function defaultRfqTerms(lang: RfqLang, paymentTerms?: string | null): string {
  const payment = paymentTerms?.trim();
  if (lang === 'en') {
    return [
      'Prices are to be quoted excluding VAT, with the currency stated for each line.',
      'The quotation should remain valid for at least 30 days.',
      'Delivery to the GEMKOM factory (Dilovası OSB, Gebze / Kocaeli); freight is included unless stated otherwise.',
      'Partial quotations are accepted; please mark the lines you do not quote.',
      'Certificates and test reports required by the specifications must accompany the quotation.',
      payment ? `Payment terms: ${payment}.` : 'Please state your payment terms in the quotation.',
    ].join('\n');
  }
  return [
    'Fiyatlar KDV hariç olarak, her kalem için para birimi belirtilerek verilmelidir.',
    'Teklif en az 30 gün geçerli olmalıdır.',
    'Teslim yeri GEMKOM fabrikasıdır (Dilovası OSB, Gebze / Kocaeli); aksi belirtilmedikçe nakliye fiyata dahildir.',
    'Kısmi teklif kabul edilir; teklif verilmeyen kalemleri belirtiniz.',
    'Teknik özelliklerde istenen sertifika ve test raporları teklifle birlikte gönderilmelidir.',
    payment ? `Ödeme koşulu: ${payment}.` : 'Ödeme koşulunuzu teklifinizde belirtiniz.',
  ].join('\n');
}
