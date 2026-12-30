import { authedFetch } from '@/auth/authService';
import { getAllItems } from './items';

// Dışa Aktar reads the whole list page by page while people keep working in it.

vi.mock('@/auth/authService', () => ({ authedFetch: vi.fn() }));
vi.mock('@/lib/backend', () => ({ backendBase: 'https://api.test' }));

const fetchMock = vi.mocked(authedFetch);
const card = (id: number) => ({ id, code: `0900 ${id}`, name: `DENEME ${id}` });
const json = (body: unknown, status = 200) =>
  Promise.resolve(new Response(JSON.stringify(body), { status }));

function pages(byPage: Record<number, () => Promise<Response>>) {
  fetchMock.mockReset();
  fetchMock.mockImplementation((url) => {
    const page = Number(new URL(String(url)).searchParams.get('page'));
    return (byPage[page] ?? (() => json({ detail: 'Invalid page.' }, 404)))();
  });
}
const asked = () => fetchMock.mock.calls.map(([url]) => new URL(String(url)).searchParams);

it('reads 1000 a page with the filters until every card is in', async () => {
  pages({
    1: () => json({ count: 3, results: [card(1), card(2)] }),
    2: () => json({ count: 3, results: [card(3)] }),
  });
  const rows = await getAllItems({ in_stock: 'true', ordering: 'code' });
  expect(rows.map((row) => row.id)).toEqual([1, 2, 3]);
  expect(asked().map((q) => [q.get('page'), q.get('page_size'), q.get('in_stock')])).toEqual([
    ['1', '1000', 'true'],
    ['2', '1000', 'true'],
  ]);
});

it('writes a card once when the list shifts between two pages', async () => {
  pages({
    1: () => json({ count: 4, results: [card(1), card(2)] }),
    2: () => json({ count: 4, results: [card(2), card(3)] }),
  });
  expect((await getAllItems({})).map((row) => row.id)).toEqual([1, 2, 3]);
});

it('ends where a list that got shorter ends, instead of failing the export', async () => {
  // Page 1 said 3 cards; one left the filter before page 2 was asked for.
  pages({ 1: () => json({ count: 3, results: [card(1), card(2)] }) });
  expect((await getAllItems({})).map((row) => row.id)).toEqual([1, 2]);
});

it('still fails when the first page does', async () => {
  pages({ 1: () => json({ detail: 'yok' }, 404) });
  await expect(getAllItems({})).rejects.toBeTruthy();
});

it('stops at an empty page whatever the count says', async () => {
  pages({
    1: () => json({ count: 9, results: [card(1)] }),
    2: () => json({ count: 9, results: [] }),
  });
  expect((await getAllItems({})).map((row) => row.id)).toEqual([1]);
  expect(asked()).toHaveLength(2);
});
