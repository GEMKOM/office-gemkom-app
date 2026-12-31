import { utils, write, type WorkSheet } from 'xlsx';
import { readListFile, readListSheet } from './listFile';

const HEAD = [
  'Sıra',
  'Müşteri / başlık',
  'Ekipman / bölüm',
  'İş no',
  'Açıklama',
  'Paket',
  'Adet',
  'Birim kg',
  'Toplam kg',
  'İş uygulamada var mı',
  'Not',
  'Kaynak dosya',
  'Kaynak satırı',
];

const rowsOf = (cells: unknown[][]) => {
  const read = readListSheet(cells);
  if (!read || 'problem' in read) throw new Error(`not read: ${JSON.stringify(read)}`);
  return read.rows;
};

const fileOf = (sheets: Record<string, unknown[][] | WorkSheet>) => {
  const book = utils.book_new();
  for (const [name, content] of Object.entries(sheets)) {
    utils.book_append_sheet(
      book,
      Array.isArray(content) ? utils.aoa_to_sheet(content) : content,
      name,
    );
  }
  return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'liste.xlsx');
};

describe('readListSheet', () => {
  it('reads a row by its headings, whatever order the columns are in', () => {
    const rows = rowsOf([
      HEAD,
      [1, 'Deneme A.Ş.', 'Fırın', '000-01-02', 'Gövde', 2, 4, 1250.5, 5002, 'Var', 'saha', 'S', 8],
    ]);
    expect(rows).toEqual([
      {
        row: 2,
        source: 'S satır 8',
        customer: 'Deneme A.Ş.',
        section: 'Fırın',
        job_no: '000-01-02',
        description: 'Gövde',
        packages: '2',
        quantity: '4',
        unit_weight_kg: '1250.5',
        total_weight_kg: '5002',
        place: '',
        note: 'saha',
      },
    ]);
    const moved = rowsOf([
      ['Adet', 'YER', 'Açıklama', 'İş No'],
      [3, 'Saha 2', 'Kapak', '000-02'],
    ]);
    expect(moved[0]).toMatchObject({
      quantity: '3',
      place: 'Saha 2',
      description: 'Kapak',
      job_no: '000-02',
      customer: '',
      total_weight_kg: '',
    });
  });

  it('keeps an empty weight empty and never makes a zero of it', () => {
    const rows = rowsOf([HEAD, [1, '', '', '', 'Cıvata', '', 12, '', '']]);
    expect(rows[0]).toMatchObject({ packages: '', unit_weight_kg: '', total_weight_kg: '' });
    expect(rows[0]!.quantity).toBe('12');
  });

  it('sends two equal rows as two rows: they are two packages', () => {
    const line = [1, 'Deneme', '', '000-01', 'Kiriş', 1, 1, 500, 500];
    expect(rowsOf([HEAD, line, line]).map((row) => row.row)).toEqual([2, 3]);
  });

  it('passes over empty lines and keeps the row numbers of Excel', () => {
    const rows = rowsOf([
      ['Mamul listesi'],
      [],
      HEAD,
      [1, 'Deneme', '', '000-01', 'Kiriş', 1, 1],
      [],
      // Only a running number and a source: nothing is said about any goods.
      [3, '', '', '', '', '', '', '', '', '', '', 'S', 9],
      [4, '', '', '', 'Kapak', '', 2],
    ]);
    expect(rows.map((row) => [row.row, row.description])).toEqual([
      [4, 'Kiriş'],
      [7, 'Kapak'],
    ]);
  });

  it('sends an amount it cannot read as text the backend refuses', () => {
    const rows = rowsOf([
      HEAD,
      [1, '', '', '000-01', 'A', '', '2,5', '1.234', '3 ton'],
      [2, '', '', '000-01', 'B', '', '1.234,5'],
    ]);
    expect(rows[0]).toMatchObject({
      quantity: '2.5',
      unit_weight_kg: '1.234 (bin mi ondalık mı?)',
      total_weight_kg: '3 ton',
    });
    expect(rows[1]!.quantity).toBe('1234.5');
  });

  it('reads a sheet whose used range runs far below the list', () => {
    const cells: unknown[][] = [HEAD, [1, '', '', '', 'Kiriş', '', 1]];
    cells[200_000] = [''];
    expect(rowsOf(Array.from(cells, (line) => line ?? []))).toHaveLength(1);
  });

  it('says so when a heading is there twice', () => {
    expect(readListSheet([[...HEAD, 'Adet'], [1]])).toEqual({ problem: 'iki "Adet" sütunu var' });
  });

  it('does not take a summary or a page of questions for a list', () => {
    // A summary with Adet and Açıklama columns, and no İş no.
    expect(
      readListSheet([
        ['Özet'],
        ['Durum', 'Satır', 'Adet', 'kg', 'Açıklama'],
        ['Var', 5, 12, 300, 'açık işler'],
      ]),
    ).toBeNull();
    expect(
      readListSheet([
        ['Sıra', 'Soru', 'İş no', 'Açıklama'],
        [1, 'Sevk mi edildi?', '000-01', 'Gövde'],
      ]),
    ).toBeNull();
  });
});

describe('readListFile', () => {
  it('reads the list sheet and names the sheets it left out', async () => {
    const { rows, sheets } = await readListFile(
      fileOf({
        Özet: [
          ['Durum', 'Satır', 'Adet', 'kg', 'Açıklama'],
          ['Var', 1, 4, 100, ''],
        ],
        '1 Mamul listesi': [HEAD, [1, 'Deneme', '', '000-01', 'Kiriş', 1, 4, 25, 100]],
        '2 Açık soru': [['Sıra', 'Soru', 'İş no', 'Açıklama']],
      }),
    );
    expect(rows.map((row) => [row.row, row.description, row.quantity])).toEqual([
      [2, 'Kiriş', '4'],
    ]);
    expect(sheets).toEqual([
      { name: 'Özet', rows: null, unread: [] },
      { name: '1 Mamul listesi', rows: 1, unread: [] },
      { name: '2 Açık soru', rows: null, unread: [] },
    ]);
  });

  it('never reads a date or a percent cell as an amount, or a date as a job no', async () => {
    const sheet = utils.aoa_to_sheet([
      ['İş no', 'Açıklama', 'Adet', 'Toplam kg'],
      [26665, 'A', 46144, 0.5],
      ['000-01', 'B', 4, 80],
    ]);
    sheet.A2!.z = 'mmm.yy';
    sheet.C2!.z = 'dd.mm.yyyy';
    sheet.D2!.z = '0%';
    const { rows } = await readListFile(fileOf({ Liste: sheet }));
    expect(rows[0]!.job_no).toMatch(/\(tarih\)$/);
    expect(rows[0]!.quantity).toBe('02.05.2026 (tarih)');
    expect(rows[0]!.total_weight_kg).toBe('50% (yüzde)');
    expect(rows[1]).toMatchObject({ job_no: '000-01', quantity: '4', total_weight_kg: '80' });
  });

  it('refuses a file with two lists instead of adding them together', async () => {
    const list = [HEAD, [1, 'Deneme', '', '000-01', 'Kiriş', 1, 4]];
    await expect(readListFile(fileOf({ Liste: list, 'Liste (2)': list }))).rejects.toThrow(
      'Dosyada birden çok liste sayfası var (Liste, Liste (2)). Tek bir liste sayfası bırakıp yeniden seçin.',
    );
  });

  it('refuses the file when a second list on it cannot be read, instead of saving half of it', async () => {
    await expect(
      readListFile(
        fileOf({
          L1: [HEAD, [1, 'Deneme', '', '000-01', 'Kiriş', 1, 4]],
          L2: [
            [...HEAD, 'Not'],
            [1, 'Deneme', '', '000-02', 'Kapak', 1, 2],
          ],
        }),
      ),
    ).rejects.toThrow('"L2" sayfası okunamadı: iki "Not" sütunu var.');
  });

  it('names the columns it does not read, but not the empty ones or the ones made for the reader', async () => {
    const { rows, sheets } = await readListFile(
      fileOf({
        Liste: [
          ['Sıra', 'İş no', 'Açıklama', 'Adet', 'Toplam ağırlık (kg)', 'Konum', 'Boş', ''],
          [1, '000-01', 'Kiriş', 1, 500, 'Saha 1', '', 'x'],
        ],
      }),
    );
    expect(rows[0]).toMatchObject({ total_weight_kg: '', place: '' });
    expect(sheets[0]!.unread).toEqual(['Toplam ağırlık (kg)', 'Konum', 'başlıksız 8. sütun']);
  });

  it('marks a place Excel turned into a date, so the backend refuses it', async () => {
    const sheet = utils.aoa_to_sheet([
      ['İş no', 'Açıklama', 'Adet', 'Yer'],
      ['000-01', 'Kiriş', 1, 46023],
    ]);
    sheet.D2!.z = 'd-mmm';
    const { rows } = await readListFile(fileOf({ Liste: sheet }));
    expect(rows[0]!.place).toMatch(/\(tarih\)$/);
  });

  it('says that a list sheet is hidden', async () => {
    const list = utils.aoa_to_sheet([HEAD, [1, 'Deneme', '', '000-01', 'Kiriş', 1, 4]]);
    const book = utils.book_new();
    utils.book_append_sheet(book, list, 'Liste');
    utils.book_append_sheet(book, list, 'Eski');
    book.Workbook = { Sheets: [{ Hidden: 0 }, { Hidden: 1 }] };
    const file = new File([write(book, { type: 'array', bookType: 'xlsx' })], 'liste.xlsx');
    await expect(readListFile(file)).rejects.toThrow('(Liste, Eski (gizli))');
  });

  it('says so when the file is not a list or has nothing on it', async () => {
    await expect(
      readListFile(
        fileOf({
          Sayfa1: [
            ['a', 'b'],
            [1, 2],
          ],
        }),
      ),
    ).rejects.toThrow('Dosyada "İş no", "Açıklama" ve "Adet" sütunları olan bir sayfa bulunamadı.');
    await expect(readListFile(fileOf({ Liste: [HEAD] }))).rejects.toThrow(
      'Dosyada okunacak satır yok.',
    );
    await expect(
      readListFile(
        fileOf({
          Liste: [
            [...HEAD, 'Adet'],
            [1, '', '', '', 'A', '', 1],
          ],
        }),
      ),
    ).rejects.toThrow('"Liste" sayfası okunamadı: iki "Adet" sütunu var.');
  });
});
