import { cutPartsText, cuttingPlanHref, planningRequestHref } from './cuttingPlans';

it('reads a plan line’s parts cleanly', () => {
  expect(cutPartsText('P1 1100.00mm ×10, P2 700.00mm ×4')).toBe('P1 1100 mm ×10 · P2 700 mm ×4');
  expect(cutPartsText('Dikme 1000mm ×2')).toBe('Dikme 1000 mm ×2');
  expect(cutPartsText('K 1250.5mm ×1')).toBe('K 1250,5 mm ×1');
  expect(cutPartsText('')).toBe('');
  expect(cutPartsText(null)).toBe('');
});

it('links a plan and its planning request', () => {
  expect(cuttingPlanHref('LC-0028')).toBe('/planning/linear-cutting/cuts/?session=LC-0028');
  expect(planningRequestHref('GR-2026-9320')).toBe(
    '/planning/department-requests?tab=planning&pr_request_number=GR-2026-9320&talep=GR-2026-9320',
  );
});
