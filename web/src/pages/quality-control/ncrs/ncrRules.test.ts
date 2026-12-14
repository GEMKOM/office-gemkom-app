import type { AuthUser } from '@/auth/authService';
import type { Ncr } from '@/api/quality-control/ncrs';
import { canFillIn, canSubmit, isResponsible, nextAction } from './ncrRules';

const PURCHASING_NCR: Ncr = {
  id: 174,
  ncr_number: 'NCR-2026-0174',
  status: 'draft',
  assigned_team: 3,
  assigned_team_data: { id: 3, name: 'Satın Alma', slug: 'satn-alma' },
};

const responsible: AuthUser = {
  id: 148,
  username: 'gurol',
  user_groups: ['imalat'],
  user_group_ids: [4],
};
const outsider: AuthUser = {
  id: 200,
  username: 'baska',
  user_groups: ['imalat'],
  user_group_ids: [4],
};
const buyer: AuthUser = {
  id: 300,
  username: 'alim',
  user_groups: ['satn-alma'],
  user_group_ids: [3],
};

describe('responsible people (Sorumlu Kişiler)', () => {
  it('reads them from list rows (ids) and from the detail (members data)', () => {
    expect(isResponsible(responsible, { ...PURCHASING_NCR, assigned_members: [148] })).toBe(true);
    expect(
      isResponsible(responsible, {
        ...PURCHASING_NCR,
        assigned_members_data: [{ id: 148, name: 'Gürol Özden' }],
      }),
    ).toBe(true);
    expect(isResponsible(outsider, { ...PURCHASING_NCR, assigned_members: [148] })).toBe(false);
    expect(isResponsible(null, { ...PURCHASING_NCR, assigned_members: [148] })).toBe(false);
  });

  it('may fill in and submit an NCR of another group, like its members', () => {
    const ncr = { ...PURCHASING_NCR, assigned_members: [148] };
    expect(canFillIn(responsible, ncr)).toBe(true);
    expect(canSubmit(responsible, ncr)).toBe(true);
    expect(canSubmit(buyer, ncr)).toBe(true);
    expect(canSubmit(outsider, ncr)).toBe(false);
    expect(canSubmit(responsible, { ...ncr, status: 'rejected' })).toBe(true);
    expect(canSubmit(responsible, { ...ncr, status: 'submitted' })).toBe(false);
  });

  it('see the next step as theirs', () => {
    const ncr = { ...PURCHASING_NCR, assigned_members: [148] };
    expect(nextAction(ncr, responsible, []).isMine).toBe(true);
    expect(nextAction(ncr, outsider, []).isMine).toBe(false);
  });
});
