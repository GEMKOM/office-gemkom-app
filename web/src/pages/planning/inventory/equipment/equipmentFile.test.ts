import { utils, write, type WorkSheet } from 'xlsx';
import { Shown } from '@/pages/warehouse/job-parts/countFile';
import { listCell, readEquipmentFile, readEquipmentSheet, type ListCell } from './equipmentFile';

const HEAD = [
  'Kod',
  'Ad',
  'Tip',
  'Kategori',
  'Lokasyon',
  'Adet',
  'Açıklama',
  'Seri No',
  'Kalibrasyon Gerekli',
  'Son Kalibrasyon',
  'Sonraki Kalibrasyon',
];

const cells = (lines: unknown[][]): ListCell[][] =>
  lines.map((line) => line.map((value) => ({ value })));

const rowsOf = (sheet: string, lines: ListCell[][]) => {
  const read = readEquipmentSheet(sheet, lines);
  if (!read || 'problem' in read) throw new Error(`not read: ${JSON.stringify(read)}`);
  return read.rows;
};

describe('readEquipmentSheet', () => {
  it('reads the rows by their headings and sends every value as text', () => {
    const rows = rowsOf(
      'Liste',
      cells([
        HEAD,
        ['T-001', ' Ø10 MATKAP ', 'Kesici takım', 'Matkap', 'Atölye', 2, 'KUTUDA'],
        ['O-001', 'DİJİTAL KUMPAS', 'Ölçü aleti', 'Kumpas', 'Atölye', 1, '', 'A-12', true],
      ]),
    );
    expect(rows).toEqual([
      {
        row: 2,
        sheet: 'Liste',
        code: 'T-001',
        name: 'Ø10 MATKAP',
        asset_type: 'Kesici takım',
        category: 'Matkap',
        location: 'Atölye',
        quantity: '2',
        description: 'KUTUDA',
        serial_no: '',
        needs_calibration: '',
        calibrated_on: '',
        calibration_due_on: '',
      },
      expect.objectContaining({
        row: 3,
        code: 'O-001',
        quantity: '1',
        serial_no: 'A-12',
        needs_calibration: 'Evet',
      }),
    ]);
  });

  it('finds the headings below a title, in any order, whatever their case', () => {
    const rows = rowsOf(
      'Liste',
      cells([
        ['TAKIMHANE 2026'],
        [],
        ['ADET', 'TAKIM ADI', 'KOD', 'NOT'],
        [3, 'Ø6 RAYBA', 'T-1', 'RAFTA'],
      ]),
    );
    expect(rows).toEqual([
      expect.objectContaining({
        row: 4,
        code: 'T-1',
        name: 'Ø6 RAYBA',
        quantity: '3',
        description: 'RAFTA',
        asset_type: '',
      }),
    ]);
  });

  it('leaves out rows nobody wrote on and keeps a row with anything on it', () => {
    const rows = rowsOf(
      'Liste',
      cells([HEAD, [], ['', '', '', '', '', ''], ['', 'adı var kodu yok']]),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ row: 4, code: '', name: 'adı var kodu yok', quantity: '' });
  });

  it('never guesses an amount: what was typed is sent as typed', () => {
    const rows = rowsOf(
      'Liste',
      cells([HEAD, ['A', 'a', '', '', '', '2,5'], ['B', 'b', '', '', '', 2.5]]),
    );
    expect(rows.map((row) => row.quantity)).toEqual(['2,5', '2.5']);
  });

  it('marks a cell Excel turned into a date, so the backend refuses it', () => {
    const lines = cells([HEAD, ['x', 'ad', '', '', '', 1]]);
    lines[1]![0] = { value: new Shown('Oca.73', 'tarih'), day: '01.01.1973' };
    lines[1]![7] = { value: new Shown('50%', 'yüzde') };
    const [row] = rowsOf('Liste', lines);
    expect(row).toMatchObject({ code: 'Oca.73 (tarih)', serial_no: '50% (yüzde)' });
  });

  it('reads a date cell as its day in the two date columns only', () => {
    const lines = cells([HEAD, ['A', 'a', '', '', '', 1, '', '', '', '', '15.01.2027']]);
    lines[1]![9] = { value: new Shown('1/10/26', 'tarih'), day: '10.01.2026' };
    const [row] = rowsOf('Liste', lines);
    expect(row).toMatchObject({ calibrated_on: '10.01.2026', calibration_due_on: '15.01.2027' });
  });

  it('names what is wrong with a sheet it cannot read, and passes over an empty one', () => {
    expect(readEquipmentSheet('Boş', cells([[], ['']]))).toBeNull();
    expect(
      readEquipmentSheet(
        'Eski',
        cells([
          ['TAKIM ADI', 'ADET'],
          ['Ø6 RAYBA', 1],
        ]),
      ),
    ).toEqual({
      problem: '"Kod", "Ad" ve "Adet" başlıkları bulunamadı',
    });
    expect(
      readEquipmentSheet(
        'Çift',
        cells([
          ['Kod', 'Ad', 'Adet', 'Adet'],
          ['A', 'a', 1, 2],
        ]),
      ),
    ).toEqual({
      problem: 'iki "Adet" sütunu var',
    });
  });
});

describe('listCell', () => {
  const isDate = (format: string) => /[dmy]/.test(format) && !format.includes('%');

  it('keeps the day of a date cell beside what the cell shows', () => {
    const cell = listCell({ t: 'd', v: new Date(Date.UTC(2027, 0, 5)), w: '1/5/27' }, isDate);
    expect(cell.day).toBe('05.01.2027');
    expect(cell.value).toBeInstanceOf(Shown);
  });

  it('has no day for text, a number or a time', () => {
    expect(listCell({ t: 's', v: '05.01.2027' }, isDate)).toEqual({ value: '05.01.2027' });
    expect(listCell({ t: 'n', v: 3 }, isDate)).toEqual({ value: 3 });
    expect(
      listCell({ t: 'd', v: new Date(Date.UTC(1899, 11, 30, 8)) }, isDate).day,
    ).toBeUndefined();
    expect(listCell(undefined, isDate)).toEqual({ value: '' });
  });
});

describe('readEquipmentFile', () => {
  const file = (sheets: Record<string, WorkSheet>) => {
    const book = utils.book_new();
    for (const [name, sheet] of Object.entries(sheets)) utils.book_append_sheet(book, sheet, name);
    return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'liste.xlsx');
  };

  it('reads a real workbook: dates as days, every sheet accounted for', async () => {
    const list = utils.aoa_to_sheet(
      [
        HEAD,
        [
          'O-001',
          '0-25 MİKROMETRE',
          'Ölçü aleti',
          'Mikrometre',
          'Atölye',
          1,
          '',
          '',
          'Evet',
          new Date(Date.UTC(2026, 0, 10)),
          '10.01.2027',
        ],
      ],
      { cellDates: true },
    );
    const read = await readEquipmentFile(
      file({ Liste: list, Notlar: utils.aoa_to_sheet([['bu sayfa liste değil']]) }),
    );
    expect(read.rows).toEqual([
      expect.objectContaining({
        row: 2,
        sheet: 'Liste',
        code: 'O-001',
        quantity: '1',
        needs_calibration: 'Evet',
        calibrated_on: '10.01.2026',
        calibration_due_on: '10.01.2027',
      }),
    ]);
    expect(read.sheets).toEqual([
      { name: 'Liste', rows: 1, problem: '' },
      { name: 'Notlar', rows: null, problem: '"Kod", "Ad" ve "Adet" başlıkları bulunamadı' },
    ]);
  });

  it('says so when no sheet is a tool list, or the list is empty', async () => {
    await expect(
      readEquipmentFile(file({ Notlar: utils.aoa_to_sheet([['bir şey']]) })),
    ).rejects.toThrow('"Kod", "Ad" ve "Adet" sütunları olan bir sayfa bulunamadı');
    await expect(readEquipmentFile(file({ Liste: utils.aoa_to_sheet([HEAD]) }))).rejects.toThrow(
      'Dosyada okunacak satır yok.',
    );
  });
});
