import type { ApprovalScope } from '@/api/general/approvals';

/** Props of a pending page that is also an Onaylar tab (ApprovalsPage). */
export interface EmbeddableProps {
  /** Shown inside Onaylar: the page's own band (title, figures, back arrow) is left out. */
  embedded?: boolean;
  /** `all`: every waiting request, not only those waiting on the user (superusers). */
  scope?: ApprovalScope;
}
