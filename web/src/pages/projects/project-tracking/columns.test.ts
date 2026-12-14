import { TITLE_MAX_CHARS, trimTitle } from './columns';

it('cuts a long Başlık to the character limit, ending in "…"', () => {
  const long = 'WALL INJECT W/CARB LANCE ASSEMBLY 14739109 WITH COPPER BLOCKS AND HOSES';
  const cut = trimTitle(long);
  expect(cut.length).toBe(TITLE_MAX_CHARS);
  expect(cut.endsWith('…')).toBe(true);
  expect(long.startsWith(cut.slice(0, -1))).toBe(true);
});

it('leaves a short title as it is and tidies its spaces', () => {
  expect(trimTitle('PANEL 18 EBT')).toBe('PANEL 18 EBT');
  expect(trimTitle('  PANEL   18\n EBT ')).toBe('PANEL 18 EBT');
  expect(trimTitle('x'.repeat(TITLE_MAX_CHARS))).toBe('x'.repeat(TITLE_MAX_CHARS));
});
