import type { PurchaseRequestDetail } from '@/api/procurement/purchaseRequests';
import { userHasDecided, userHasDecidedCurrentStage } from './logic';

const stage = (order: number, is_complete: boolean, approvers: number[]) => ({
  order,
  name: `${order}. aşama`,
  required_approvals: 1,
  approved_count: approvers.length,
  is_complete,
  is_rejected: false,
  decisions: approvers.map((approver) => ({ approver, decision: 'approve' })),
});
const request = (...stages: ReturnType<typeof stage>[]) =>
  ({ approval: { stage_instances: stages } }) as unknown as PurchaseRequestDetail;

it('a superuser who approved an earlier stage may still decide the one it waits on', () => {
  const waitingOnSecond = request(stage(1, true, [5]), stage(2, false, []));
  expect(userHasDecided(waitingOnSecond, 5)).toBe(true);
  expect(userHasDecidedCurrentStage(waitingOnSecond, 5)).toBe(false);
});

it('but not the same stage twice', () => {
  expect(userHasDecidedCurrentStage(request(stage(1, false, [5])), 5)).toBe(true);
  expect(userHasDecidedCurrentStage(request(stage(1, false, [5])), 6)).toBe(false);
});
