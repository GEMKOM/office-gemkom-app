import { utils, write, type WorkSheet } from 'xlsx';
import { cellValue, countText, readCountFile, readCountSheet, Shown } from './countFile';

const HEAD = [
  'Ref',
  'İş no',
  'İş adı',
  'Tür',
  'Parça / resim no',
  'Özellik',
  'Teslim alınan (adet)',
  'SAYILAN (adet)',
  'YER',
  'NOT',
  'Fark',
];

const rowsOf = (sheet: string, cells: unknown[][]) => {
  const read = readCountSheet(sheet, cells);
  if (!read || 'problem' in read) throw new Error(`not read: ${JSON.stringify(read)}`);
  return read.rows;
};

describe('countText', () => {
  it('keeps numbers and reads Turkish decimals', () => {
    expect(countText(3)).toBe('3');
    expect(countText(2.5)).toBe('2.5');
    expect(countText('2,5')).toBe('2.5');
    expect(countText('1.234,5')).toBe('1234.5');
    expect(countText(' 12 ')).toBe('12');
  });

  it('leaves what could be read two ways as text the backend refuses, saying why', () => {
    expect(countText('1.234')).toBe('1.234 (bin mi ondalık mı?)');
    expect(countText('1,2,3')).toBe('1,2,3');
    expect(countText('3 adet')).toBe('3 adet');
    expect(countText('1 2')).toBe('1 2');
  });

  it('never reads a date, a percent or a formula as a count', () => {
    expect(countText(new Shown('02.05.2026', 'tarih'))).toBe('02.05.2026 (tarih)');
    expect(countText(new Shown('50%', 'yüzde'))).toBe('50% (yüzde)');
    expect(countText(new Shown('=K2*2', 'formül, değeri yok'))).toBe('=K2*2 (formül, değeri yok)');
  });
});

describe('cellValue', () => {
  const isDate = (format: string) => /[dmy]/.test(format) && !format.includes('%');

  it('passes plain numbers and text through', () => {
    expect(cellValue({ t: 'n', v: 3, z: 'General' }, isDate)).toBe(3);
    expect(cellValue({ t: 'n', v: 1234.5, z: '#,##0.00', w: '1,234.50' }, isDate)).toBe(1234.5);
    expect(cellValue({ t: 's', v: 'Raf 3' }, isDate)).toBe('Raf 3');
    expect(cellValue(undefined, isDate)).toBe('');
  });

  it('marks what Excel turned into something else', () => {
    // "2.5" typed in a Turkish Excel becomes 2 May; its serial number is not a count.
    expect(cellValue({ t: 'd', v: new Date(Date.UTC(2026, 4, 2)), z: 'd.mmm' }, isDate)).toEqual(
      new Shown('02.05.2026', 'tarih'),
    );
    expect(cellValue({ t: 'n', v: 46144, z: 'dd.mm.yyyy', w: '02.05.2026' }, isDate)).toEqual(
      new Shown('02.05.2026', 'tarih'),
    );
    expect(
      cellValue({ t: 'd', v: new Date(Date.UTC(1899, 11, 31, 3, 0)), z: 'h:mm' }, isDate),
    ).toEqual(new Shown('3:00', 'saat'));
    expect(cellValue({ t: 'n', v: 0.5, z: '0%', w: '50%' }, isDate)).toEqual(
      new Shown('50%', 'yüzde'),
    );
    expect(cellValue({ t: 'e', v: 42, w: '#N/A' }, isDate)).toEqual(new Shown('#N/A', 'hata'));
    expect(cellValue({ t: 'z', f: 'A4*2' }, isDate)).toEqual(
      new Shown('=A4*2', 'formül, değeri yok'),
    );
    expect(cellValue({ t: 'z' }, isDate)).toBe('');
  });
});

describe('readCountSheet', () => {
  it('sends every row with a Ref, counted or not, and keeps zero apart from empty', () => {
    const rows = rowsOf('Sayım listesi', [
      HEAD,
      [101, '000-01', 'İş', 'Lazer kesim', 'P1', '', 4, 3, 'Kutu 7', '1 adet imalatta', 0],
      [102, '000-01', 'İş', 'Döküm', 'P2', '', 2, 0, '', '', 0],
      [103, '000-01', 'İş', 'Döküm', 'P3', '', 2, '', '', '', ''],
    ]);
    expect(rows).toEqual([
      {
        row: 2,
        sheet: 'Sayım listesi',
        ref: '101',
        job_no: '000-01',
        kind: 'Lazer kesim',
        description: 'P1',
        counted: '3',
        place: 'Kutu 7',
        note: '1 adet imalatta',
      },
      expect.objectContaining({ row: 3, ref: '102', counted: '0' }),
      expect.objectContaining({ row: 4, ref: '103', counted: '' }),
    ]);
  });

  it('takes a hand-written row only when something was written on it', () => {
    const rows = rowsOf('Sayım listesi', [
      HEAD,
      ['YENİ', '000-01'],
      ['YENİ', '000-01', '', 'Döküm', 'Gövde P9', '', '', 2, 'Saha'],
      ['', '', '', '', '', '', '', '', '', 'yalnız not'],
      ['YENİ', '000-01', '', 'Döküm'],
      [],
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ row: 3, ref: '', job_no: '000-01', description: 'Gövde P9' }),
      expect.objectContaining({ row: 4, ref: '', note: 'yalnız not' }),
      // Only the kind was written: sent, so the backend says what is missing.
      expect.objectContaining({ row: 5, ref: '', kind: 'Döküm', counted: '' }),
    ]);
  });

  it('sends a count Excel made a date of as text that cannot be a number, and shows a date-like place as shown', () => {
    const rows = rowsOf('Liste', [
      ['Ref', 'İş no', 'SAYILAN', 'YER'],
      [7, '000-02', new Shown('02.05.2026', 'tarih'), new Shown('01.02.2026', 'tarih')],
      [8, '000-02', new Shown('=C2*2', 'formül, değeri yok'), ''],
    ]);
    expect(rows.map((row) => [row.counted, row.place])).toEqual([
      ['02.05.2026 (tarih)', '01.02.2026'],
      ['=C2*2 (formül, değeri yok)', ''],
    ]);
  });

  it('marks a job no or a part no Excel made a date of, so it is never saved as shown', () => {
    const rows = rowsOf('Liste', [
      ['Ref', 'İş no', 'Parça / resim no', 'SAYILAN'],
      ['YENİ', new Shown('Oca.73', 'tarih'), 'Deneme P1', 2],
      ['YENİ', '000-02', new Shown('03.12.2026', 'tarih'), 1],
      ['YENİ', '000-02', 'Deneme P2', 1],
    ]);
    expect(rows.map((row) => [row.job_no, row.description])).toEqual([
      ['Oca.73 (tarih)', 'Deneme P1'],
      ['000-02', '03.12.2026 (tarih)'],
      ['000-02', 'Deneme P2'],
    ]);
  });

  it('finds the headings further down, whatever their case, marks and line breaks', () => {
    const title = Array.from({ length: 12 }, () => ['Sayım']);
    const rows = rowsOf('Liste', [
      ...title,
      ['REF', 'Is  No', 'Sayılan\n(adet)'],
      [7, '000-02', '1,5'],
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ row: 14, ref: '7', job_no: '000-02', counted: '1.5' }),
    ]);
  });

  it('says why a sheet cannot be read instead of passing it over', () => {
    expect(
      readCountSheet('Sayım listesi', [
        ['Ref', 'İş no', 'Sayım (adet)'],
        [1, '000-01', 3],
      ]),
    ).toEqual({
      problem: '"Ref", "İş no" ve "SAYILAN" başlıkları bulunamadı',
    });
    // A second "Sayılan" column: which one holds the count is not guessed.
    expect(
      readCountSheet('Sayım listesi', [
        ['Ref', 'İş no', 'Sayılan (eski)', 'SAYILAN (adet)'],
        [1, '000-01', '', 3],
      ]),
    ).toEqual({ problem: 'iki "SAYILAN" sütunu var' });
  });

  it('never reads the legend sheet, and an empty sheet is nothing', () => {
    expect(
      readCountSheet('Açıklama', [HEAD, [12345, '000-00-00', '', '', 'P', '', 4, 3]]),
    ).toBeNull();
    expect(readCountSheet('Sayfa3', [[], ['', '']])).toBeNull();
  });
});

describe('readCountFile', () => {
  const fileOf = (sheets: Record<string, unknown[][] | WorkSheet>) => {
    const book = utils.book_new();
    for (const [name, cells] of Object.entries(sheets)) {
      utils.book_append_sheet(book, Array.isArray(cells) ? utils.aoa_to_sheet(cells) : cells, name);
    }
    return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'sayim.xlsx');
  };

  it('reads every list of the file, leaves the legend out and reports each sheet', async () => {
    const { rows, sheets } = await readCountFile(
      fileOf({
        Açıklama: [['Örnek'], HEAD, [12345, '000-00-00', '', '', 'P', '', 4, 3]],
        'Sayım listesi': [HEAD, [101, '000-01', '', 'Döküm', 'P1', '', 4, 3], [102, '000-01']],
        'Listede olmayan': [HEAD, ['YENİ'], ['YENİ', '000-03', '', '', 'P7', '', '', 1]],
        Bozuk: [
          ['Ref', 'İş no', 'Sayım'],
          [5, '000-01', 2],
        ],
      }),
    );
    expect(rows.map((row) => [row.sheet, row.row, row.ref])).toEqual([
      ['Sayım listesi', 2, '101'],
      ['Sayım listesi', 3, '102'],
      ['Listede olmayan', 3, ''],
    ]);
    expect(sheets).toEqual([
      { name: 'Sayım listesi', rows: 2, counted: 1, problem: '' },
      { name: 'Listede olmayan', rows: 1, counted: 1, problem: '' },
      {
        name: 'Bozuk',
        rows: null,
        counted: 0,
        problem: '"Ref", "İş no" ve "SAYILAN" başlıkları bulunamadı',
      },
    ]);
  });

  it('reads a real date cell and a percent cell as what they show, never as a number', async () => {
    const sheet = utils.aoa_to_sheet([
      ['Ref', 'İş no', 'SAYILAN (adet)', 'YER'],
      [1, '000-01', 46144, 'Raf 1'],
      [2, '000-01', 0.5, 'Raf 2'],
      [3, '000-01', 4, 'Raf 3'],
    ]);
    sheet.C2!.z = 'dd.mm.yyyy';
    sheet.C3!.z = '0%';
    const { rows } = await readCountFile(fileOf({ Liste: sheet }));
    expect(rows.map((row) => row.counted)).toEqual(['02.05.2026 (tarih)', '50% (yüzde)', '4']);
  });

  it('keeps the row numbers of Excel when the sheet does not start at the first row', async () => {
    const sheet = utils.sheet_add_aoa(utils.aoa_to_sheet([]), [HEAD, [101, '000-01']], {
      origin: 'B4',
    });
    const { rows } = await readCountFile(fileOf({ Liste: sheet }));
    expect(rows.map((row) => [row.row, row.ref])).toEqual([[5, '101']]);
  });

  it('says so when the file is not a count list or has nothing on it', async () => {
    await expect(
      readCountFile(
        fileOf({
          Sayfa1: [
            ['a', 'b'],
            [1, 2],
          ],
        }),
      ),
    ).rejects.toThrow('Dosyada "Ref", "İş no" ve "SAYILAN" sütunları olan bir sayfa bulunamadı.');
    await expect(readCountFile(fileOf({ Liste: [HEAD, ['YENİ']] }))).rejects.toThrow(
      'Dosyada okunacak satır yok.',
    );
  });
});
