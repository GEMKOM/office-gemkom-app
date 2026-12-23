import type { Statement } from '@/api/subcontracting/statements';
import { canDecideStatement } from './StatementDetailModal';

const statement = {
  approval_workflow: {
    current_stage_order: 2,
    stage_instances: [
      { order: 1, approver_user_ids: [3] },
      { order: 2, approver_user_ids: [7] },
    ],
  },
} as unknown as Statement;

it('the current stage approver or a superuser decides a statement', () => {
  expect(canDecideStatement(statement, { id: 7 })).toBe(true);
  expect(canDecideStatement(statement, { id: 1, is_superuser: true })).toBe(true);
  expect(canDecideStatement(statement, { id: 3 })).toBe(false);
  expect(canDecideStatement(statement, null)).toBe(false);
});
