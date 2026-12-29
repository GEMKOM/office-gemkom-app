import { utils, write } from 'xlsx';
import { countText, readCountFile, readCountSheet } from './countFile';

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

describe('countText', () => {
  it('keeps numbers and reads Turkish decimals', () => {
    expect(countText(3)).toBe('3');
    expect(countText(2.5)).toBe('2.5');
    expect(countText('2,5')).toBe('2.5');
    expect(countText('1.234,5')).toBe('1234.5');
    expect(countText(' 12 ')).toBe('12');
  });

  it('leaves what could be read two ways unreadable', () => {
    expect(countText('1.234')).toBe('1.234?');
    expect(countText('1,2,3')).toBe('1,2,3?');
    expect(countText('3 adet')).toBe('3 adet');
    expect(countText('1 2')).toBe('1 2');
  });
});

describe('readCountSheet', () => {
  it('sends every row with a Ref, counted or not, and keeps zero apart from empty', () => {
    const rows = readCountSheet('Sayım listesi', [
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
    const rows = readCountSheet('Sayım listesi', [
      HEAD,
      ['YENİ', '000-01'],
      ['YENİ', '000-01', '', 'Döküm', 'Gövde P9', '', '', 2, 'Saha'],
      ['', '', '', '', '', '', '', '', '', 'yalnız not'],
      [],
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ row: 3, ref: '', job_no: '000-01', description: 'Gövde P9' }),
      expect.objectContaining({ row: 4, ref: '', note: 'yalnız not' }),
    ]);
  });

  it('finds the headings a few rows down, whatever their case', () => {
    const rows = readCountSheet('Liste', [
      ['Sayım'],
      [],
      ['REF', 'İŞ NO', 'Sayılan'],
      [7, '000-02', '1,5'],
    ]);
    expect(rows).toEqual([
      expect.objectContaining({ row: 4, ref: '7', job_no: '000-02', counted: '1.5' }),
    ]);
  });

  it('is not a count list without its three headings, and never the legend sheet', () => {
    expect(
      readCountSheet('Özet', [
        ['Sayfa', 'Satır'],
        ['Sayım listesi', 12],
      ]),
    ).toBeNull();
    expect(
      readCountSheet('Açıklama', [HEAD, [12345, '000-00-00', '', '', 'P', '', 4, 3]]),
    ).toBeNull();
  });
});

describe('readCountFile', () => {
  const fileOf = (sheets: Record<string, unknown[][]>) => {
    const book = utils.book_new();
    for (const [name, cells] of Object.entries(sheets)) {
      utils.book_append_sheet(book, utils.aoa_to_sheet(cells), name);
    }
    return new File([write(book, { type: 'array', bookType: 'xlsx' })], 'sayim.xlsx');
  };

  it('reads every list of the file and leaves the legend out', async () => {
    const rows = await readCountFile(
      fileOf({
        Açıklama: [['Örnek'], HEAD, [12345, '000-00-00', '', '', 'P', '', 4, 3]],
        'Sayım listesi': [HEAD, [101, '000-01', '', 'Döküm', 'P1', '', 4, 3]],
        'Listede olmayan': [HEAD, ['YENİ'], ['YENİ', '000-03', '', '', 'P7', '', '', 1]],
      }),
    );
    expect(rows.map((row) => [row.sheet, row.row, row.ref])).toEqual([
      ['Sayım listesi', 2, '101'],
      ['Listede olmayan', 3, ''],
    ]);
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
    ).rejects.toThrow('Dosyada "Ref", "İş no" ve "SAYILAN" sütunları bulunamadı.');
    await expect(readCountFile(fileOf({ Liste: [HEAD, ['YENİ']] }))).rejects.toThrow(
      'Dosyada okunacak satır yok.',
    );
  });
});
