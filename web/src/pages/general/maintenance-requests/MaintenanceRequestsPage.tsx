import { FaultRequestsPage } from '@/pages/manufacturing/maintenance/fault-requests/FaultRequestsPage';

/**
 * Talepler › Bakım Talepleri: anyone opens a fault or maintenance request here
 * and follows it (their own by default, everyone's on the switch). The
 * maintenance team keeps its own list under İmalat › Bakım › Arıza Talepleri.
 */
export function MaintenanceRequestsPage() {
  return <FaultRequestsPage requests />;
}
