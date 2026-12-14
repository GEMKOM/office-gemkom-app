import {
  expect,
  FAKE,
  forwardedRoutes,
  migratedRoutes,
  MOCK_CUSTOMERS,
  mockBackend,
  pageUrl,
  paginated,
  readSession,
  seedSession,
  test,
} from './fixtures';
import { MERGED_REPORT_ROUTES } from '../src/routes/mergedReports';

// Smoke tests for the SPA: one origin, one session in localStorage, every
// route in src/routes/migrated-routes.json served by the React app.
// Contracts used here:
//   /sales/            hub, title "Satış Modülü", four cards (MenuCards)
//   /sales/customers/  title "Müşteri Yönetimi", table of code + name from
//                      GET /projects/customers/ (DRF page)

const SALES = '/sales/';
const CUSTOMERS = '/sales/customers/';

declare global {
  interface Window {
    __spaMarker?: string;
  }
}

async function expectCustomersTable(page: import('@playwright/test').Page) {
  const main = page.getByRole('main');
  await expect(main.getByRole('heading', { name: 'Müşteri Yönetimi' })).toBeVisible();
  for (const customer of MOCK_CUSTOMERS) {
    const row = main.getByRole('row').filter({ hasText: customer.code });
    await expect(row).toBeVisible();
    await expect(row).toContainText(customer.name);
  }
}

/** The page is the React SPA (no legacy navbar). */
async function expectSpa(page: import('@playwright/test').Page) {
  await expect(page.locator('#root')).toHaveCount(1);
  await expect(page.locator('#navbar-container')).toHaveCount(0);
}

test.describe('session guard', () => {
  test('signed out: a migrated page redirects to the React login page and remembers where it was', async ({
    page,
    consoleErrors,
  }) => {
    await mockBackend(page);
    await page.goto(CUSTOMERS);
    await expect(page).toHaveURL(/\/login\/$/);
    await expect(page.getByRole('heading', { name: 'Ofis Çalışanları' })).toBeVisible();
    await expectSpa(page);
    // Outside the signed-in shell: no rail.
    await expect(page.getByRole('navigation', { name: 'Ana menü' })).toHaveCount(0);
    const returnUrl = await page.evaluate(() => sessionStorage.getItem('postLoginReturnUrl'));
    expect(returnUrl).toBe(CUSTOMERS);
    consoleErrors.expectNone();
  });
});

test.describe('navigation', () => {
  test('admin: hub cards, then Müşteriler opens the customers page client-side', async ({
    page,
    consoleErrors,
  }) => {
    const session = await seedSession(page, { admin: true });
    const backend = await mockBackend(page, {}, { session });

    await page.goto(SALES);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Satış Modülü' })).toBeVisible();
    for (const title of ['Maliyet Tablosu', 'Müşteriler', 'Teklifler', 'Ürün Kataloğu']) {
      await expect(main.getByRole('heading', { name: title, exact: true })).toBeVisible();
    }
    await expectSpa(page);

    // A full page load would wipe this.
    await page.evaluate(() => {
      window.__spaMarker = 'still-here';
    });
    await main.getByRole('link', { name: 'Müşteriler', exact: true }).click();

    await expect(page).toHaveURL(/\/sales\/customers\/?$/);
    await expectCustomersTable(page);
    expect(await page.evaluate(() => window.__spaMarker)).toBe('still-here');
    expect(backend.callsTo('/projects/customers/', 'GET').length).toBeGreaterThan(0);
    consoleErrors.expectNone();
  });

  test('moving between SPA pages keeps the session', async ({ page }) => {
    const session = await seedSession(page, { admin: true });
    await mockBackend(page, {}, { session });

    await page.goto('/planning/');
    await expectSpa(page);

    // Every page is React now: a hub card is a client-side move, no reload.
    await page.evaluate(() => {
      window.__spaMarker = 'spa';
    });
    await page
      .getByRole('main')
      .getByRole('link', { name: /Proje Planlama/ })
      .first()
      .click();

    await expect(page).toHaveURL(/\/planning\/project-planning\/?$/);
    await expect(
      page.getByRole('main').getByRole('heading', { name: 'İmalat Planlama' }),
    ).toBeVisible();
    expect(await page.evaluate(() => window.__spaMarker)).toBe('spa');
    let stored = await readSession(page);
    expect(stored.refreshToken).toBe(session.refreshToken);
    expect(stored.accessToken).toBe(session.accessToken);

    // A full load of another page keeps it too.
    await page.goto('/it/');

    await expect(page).toHaveURL(/\/it\/$/);
    await expect(
      page.getByRole('main').getByRole('heading', { name: 'Bilgi İşlem Departmanı' }),
    ).toBeVisible();
    await expectSpa(page);
    stored = await readSession(page);
    expect(stored.refreshToken).toBe(session.refreshToken);
    expect(stored.accessToken).toBe(session.accessToken);
    expect(JSON.parse(stored.user ?? '{}').username).toBe(session.user.username);
  });
});

test.describe('API session', () => {
  test('a 401 refreshes the token once and retries the request', async ({
    page,
    consoleErrors,
  }) => {
    const session = await seedSession(page, { admin: true });
    const backend = await mockBackend(
      page,
      {
        'GET /projects/customers/': ({ callIndex }) =>
          callIndex === 0
            ? {
                status: 401,
                json: {
                  detail: 'Given token not valid for any token type',
                  code: 'token_not_valid',
                },
              }
            : { json: paginated(MOCK_CUSTOMERS) },
        'POST /token/refresh/': {
          json: { access: FAKE.refreshedAccessToken, refresh: FAKE.refreshedRefreshToken },
        },
      },
      { session },
    );

    // Chrome logs every non-2xx response; this 401 is the one the test asks for.
    consoleErrors.allow(
      /status of 401 \(Unauthorized\) \(http:\/\/127\.0\.0\.1:8001\/projects\/customers\//,
    );

    await page.goto(CUSTOMERS);
    await expectCustomersTable(page);

    const refreshes = backend.callsTo('/token/refresh/', 'POST');
    expect(refreshes).toHaveLength(1);
    expect(refreshes[0]!.body).toEqual({ refresh: FAKE.refreshToken });

    const customerCalls = backend.callsTo('/projects/customers/', 'GET');
    expect(customerCalls[0]!.status).toBe(401);
    expect(customerCalls[0]!.authorization).toBe(`Bearer ${FAKE.accessToken}`);
    expect(customerCalls[1]!.status).toBe(200);
    expect(customerCalls[1]!.authorization).toBe(`Bearer ${FAKE.refreshedAccessToken}`);

    const stored = await readSession(page);
    expect(stored.accessToken).toBe(FAKE.refreshedAccessToken);
    expect(stored.refreshToken).toBe(FAKE.refreshedRefreshToken);
    consoleErrors.expectNone();
  });
});

test.describe('route permissions', () => {
  test('non-admin without a grant sees "Erişim yetkiniz yok"', async ({ page }) => {
    const session = await seedSession(page, { admin: false, grants: [] });
    const backend = await mockBackend(page, {}, { session });

    await page.goto(CUSTOMERS);
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { name: 'Erişim yetkiniz yok' })).toBeVisible();
    await expect(main.getByRole('heading', { name: 'Müşteri Yönetimi' })).toHaveCount(0);
    expect(backend.callsTo('/projects/customers/')).toHaveLength(0);
  });

  test('non-admin with the page grant sees the customers page', async ({ page, consoleErrors }) => {
    const session = await seedSession(page, { admin: false, grants: [CUSTOMERS] });
    expect(Object.values(session.permissions)).toContainEqual({
      granted: true,
      name: 'Page: /sales/customers/',
    });
    await mockBackend(page, {}, { session });

    await page.goto(CUSTOMERS);
    await expectCustomersTable(page);
    await expect(page.getByText('Erişim yetkiniz yok')).toHaveCount(0);
    consoleErrors.expectNone();
  });
});

// The signed-out pages have no shell: the login pages send a signed-in visitor
// on (e2e/login.spec.ts), and the plan sheet is a share link's page on its own
// (e2e/plan-sheet.spec.ts); so is the sales offer's plan for the customer.
const PUBLIC_ROUTES = new Set([
  '/login',
  '/login/reset-password',
  '/projects/plan-sheet',
  '/sales/offer-plan',
]);

test.describe('every migrated route loads as admin', () => {
  const routes = migratedRoutes().filter((route) => !PUBLIC_ROUTES.has(route));
  const FORWARDED = forwardedRoutes();
  test('migrated-routes.json is not empty', () => {
    expect(routes.length).toBeGreaterThan(0);
  });

  for (const route of routes) {
    test(`${route} renders without console errors`, async ({ page, consoleErrors }) => {
      const session = await seedSession(page, { admin: true });
      await mockBackend(page, {}, { session });

      await page.goto(pageUrl(route));
      // A merged report's old URL forwards to it with its view preset, and a
      // moved page's (or a one-card hub's) to its new URL.
      const merged = MERGED_REPORT_ROUTES[route];
      const moved = FORWARDED[route];
      const landing = merged
        ? `${pageUrl(merged.to)}?${new URLSearchParams(merged.preset).toString()}`
        : pageUrl(moved ?? route);
      await expect(page).toHaveURL(
        new RegExp(`${landing.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
      );
      await expectSpa(page);
      const main = page.getByRole('main');
      await expect(main).toBeVisible();
      await expect(main.getByRole('heading', { name: 'Sayfa bulunamadı' })).toHaveCount(0);
      await expect(main.getByRole('heading', { name: 'Erişim yetkiniz yok' })).toHaveCount(0);
      // Let the first queries settle so their errors (if any) are caught.
      await page.waitForLoadState('networkidle');
      await expect(page.locator('.mantine-Loader-root')).toHaveCount(0);
      consoleErrors.expectNone();
    });
  }
});

test.describe('rail', () => {
  test('sections open their hubs, collapsed or expanded, and the choice is remembered', async ({
    page,
    consoleErrors,
  }) => {
    const session = await seedSession(page, { admin: true });
    await mockBackend(page, {}, { session });
    await page.goto(CUSTOMERS);
    const nav = page.getByRole('navigation', { name: 'Ana menü' });

    // Collapsed: hovering a section shows its pages; clicking opens its hub.
    const sales = nav.getByRole('button', { name: 'Satış' });
    await sales.hover();
    await expect(page.getByRole('menuitem', { name: 'Müşteriler' })).toBeVisible();
    // Talepler (was Genel) holds the requests; personal pages live in the user menu.
    await nav.getByRole('button', { name: 'Talepler' }).hover();
    await expect(page.getByRole('menuitem', { name: 'Fason Talepleri' })).toBeVisible();
    // Departman / Vinç Talepleri open their lists; pending pages are Onaylar tabs,
    // the crane price list a button on its list.
    await expect(page.getByRole('menuitem', { name: 'Departman Talepleri' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Vinç Talepleri' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Bekleyen Talepler' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Fiyat Listesi' })).toHaveCount(0);
    // Günün Quizi is opened from the home page, not the rail.
    await expect(nav.getByRole('button', { name: 'Günün Quizi' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Makineler' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'Tartışmalarım' })).toHaveCount(0);
    await expect(page.getByRole('menuitem', { name: 'İzin Taleplerim' })).toHaveCount(0);
    await sales.click();
    await expect(page).toHaveURL(/\/sales\/?$/);
    await expect(sales).toHaveAttribute('aria-current', 'page');

    await nav.getByRole('button', { name: 'Menüyü Genişlet' }).click();
    await page.reload();
    await expect(nav.getByRole('button', { name: 'Menüyü Daralt' })).toBeVisible();
    // Expanded: the top level only, as rows that open the hubs.
    await expect(nav.getByRole('button', { name: 'Müşteriler' })).toHaveCount(0);
    await nav.getByRole('button', { name: /^E2E Admin/ }).click();
    await expect(page.getByRole('menuitem', { name: 'Tartışmalarım' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'İzin Taleplerim' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Mesai Taleplerim' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: 'Onaylar' })).toBeVisible();
    await page.keyboard.press('Escape');

    await nav.getByRole('button', { name: 'Menüyü Daralt' }).click();
    await expect(nav.getByRole('button', { name: 'Menüyü Genişlet' })).toBeVisible();
    consoleErrors.expectNone();
  });

  test('the bell groups by day, filters unread and marks notifications read', async ({
    page,
    consoleErrors,
  }) => {
    const session = await seedSession(page, { admin: true });
    const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
    let unread = 2;
    const backend = await mockBackend(
      page,
      {
        'GET /notifications/unread_count/': () => ({ json: { count: unread } }),
        'GET /notifications/': {
          json: paginated([
            { id: 71, title: 'Okunmuş bildirim', is_read: true, created_at: minutesAgo(3 * 24 * 60), link: null },
            {
              id: 72,
              title: 'Yeni bildirim',
              body: 'Onay bekliyor',
              category: 'sales',
              is_read: false,
              created_at: minutesAgo(1),
              link: null,
            },
            { id: 73, title: 'Diğer yeni bildirim', is_read: false, created_at: minutesAgo(5), link: null },
          ]),
        },
        'POST /notifications/72/mark_read/': () => {
          unread -= 1;
          return { json: {} };
        },
        'POST /notifications/73/mark_read/': () => {
          unread -= 1;
          return { json: {} };
        },
      },
      { session },
    );
    await page.goto(CUSTOMERS);
    const nav = page.getByRole('navigation', { name: 'Ana menü' });
    const bell = nav.getByRole('button', { name: 'Bildirimler, 2 okunmamış' });
    await bell.click();

    const panel = page.getByRole('dialog');
    const rows = panel.getByRole('listitem');
    // Today first (newest first), then earlier.
    await expect(rows).toHaveCount(3);
    await expect(panel.getByRole('heading')).toHaveText(['Bugün', 'Daha önce']);
    await expect(rows.nth(0)).toContainText('Yeni bildirim');
    await expect(rows.nth(1)).toContainText('Diğer yeni bildirim');
    await expect(rows.nth(2)).toContainText('Okunmuş bildirim');
    await expect(panel.getByRole('link', { name: 'Tümünü Gör' })).toHaveAttribute(
      'href',
      '/general/notifications',
    );

    await panel.getByRole('radiogroup').getByText('Okunmamış').click();
    await expect(rows).toHaveCount(2);
    await expect(panel.getByRole('heading')).toHaveText(['Bugün']);

    // Mark one read without opening it.
    await rows.nth(1).getByRole('button', { name: 'Okundu işaretle' }).click();
    await expect.poll(() => backend.callsTo('/notifications/73/mark_read/', 'POST').length).toBe(1);
    await expect(rows).toHaveCount(1);

    // Opening the other one marks it read as well.
    await rows.first().getByRole('button').first().click();
    await expect.poll(() => backend.callsTo('/notifications/72/mark_read/', 'POST').length).toBe(1);
    await expect(panel.getByRole('button', { name: 'Tümünü Okundu Yap' })).toBeHidden();
    await expect(panel.getByText('Okunmamış bildirim yok')).toBeVisible();

    // The rows that held focus are gone from the filtered list; the filter takes it back.
    await panel.getByRole('radiogroup').getByText('Tümü').click();
    await expect(rows).toHaveCount(3);

    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(nav.getByRole('button', { name: 'Bildirimler', exact: true })).toBeFocused();
    consoleErrors.expectNone();
  });

  test('the bell shows an empty state without notifications', async ({ page, consoleErrors }) => {
    const session = await seedSession(page, { admin: true });
    await mockBackend(page, { 'GET /notifications/': { json: paginated([]) } }, { session });
    await page.goto(CUSTOMERS);
    await page.getByRole('navigation', { name: 'Ana menü' }).getByRole('button', { name: 'Bildirimler', exact: true }).click();
    const panel = page.getByRole('dialog');
    await expect(panel.getByText('Henüz bildiriminiz yok')).toBeVisible();
    await expect(panel.getByRole('radio')).toHaveCount(0);
    await expect(panel.getByRole('link', { name: 'Tümünü Gör' })).toBeVisible();
    consoleErrors.expectNone();
  });

  test('PDKS: off the office network, check-in asks for a reason', async ({
    page,
    consoleErrors,
  }) => {
    // The browser logs the refused check-in as a failed resource load.
    consoleErrors.allow(/status of 403/);
    const session = await seedSession(page, { admin: true });
    let today: Record<string, unknown> = {};
    const backend = await mockBackend(
      page,
      {
        'GET /attendance/today/': () => ({ json: today }),
        'POST /attendance/check-in/': ({ body }) => {
          const reason = (body as { override_reason?: string } | undefined)?.override_reason;
          if (!reason) return { status: 403, json: { reason: 'not_on_office_network' } };
          today = { status: 'pending_override', status_display: 'İK onayı bekliyor' };
          return { status: 201, json: today };
        },
      },
      { session },
    );
    await page.goto(CUSTOMERS);
    const nav = page.getByRole('navigation', { name: 'Ana menü' });

    await nav.getByRole('button', { name: 'PDKS, Giriş yapılmadı' }).click();
    const panel = page.getByRole('dialog');
    await panel.getByRole('button', { name: 'Giriş Yap' }).click();
    await expect(panel.getByText('Ofis ağı dışındasınız', { exact: false })).toBeVisible();

    // A reason is required.
    await panel.getByRole('button', { name: 'Ofis Dışı Giriş Yap' }).click();
    await expect(panel.getByText('Açıklama girin')).toBeVisible();
    await panel.getByLabel('Açıklama').fill('Sahada montaj');
    await panel.getByRole('button', { name: 'Ofis Dışı Giriş Yap' }).click();

    await expect(panel.getByText('İK onayı bekliyor')).toBeVisible();
    const posts = backend.callsTo('/attendance/check-in/', 'POST');
    expect(posts.map((c) => c.body)).toEqual([{}, { override_reason: 'Sahada montaj' }]);
    await expect(nav.getByRole('button', { name: 'PDKS, Onay bekliyor' })).toBeVisible();
    consoleErrors.expectNone();
  });
});
