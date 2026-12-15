import { MenuCards, type MenuCard } from '@/ui';
import { waitingBadge } from '../hubFigures';
import {
  useCranePendingCount,
  useDepartmentRequestPendingCount,
  useFasonRequestPendingCount,
} from './generalHubData';

/**
 * Talepler (was Genel, reorganised 2026-11-19): the requests that cross
 * departments, nothing else. Makineler moved to Depo, Mesailer to İnsan
 * Kaynakları and İSG to its own section; leave and overtime (balance,
 * requests, approvals) live in the user menu. /general stays always allowed;
 * each card shows only to users who can open it, and its pill counts what
 * waits on the user behind it and opens that Onaylar tab.
 */
export function GeneralHubPage() {
  const department = useDepartmentRequestPendingCount();
  const fason = useFasonRequestPendingCount();
  const crane = useCranePendingCount();

  const cards: MenuCard[] = [
    {
      title: 'Departman Talepleri',
      description: 'Departman taleplerinin oluşturulması, onay süreçleri ve takibi.',
      icon: 'fas fa-boxes',
      iconColor: 'info',
      link: '/general/department-requests',
      badge: waitingBadge(
        department.data,
        'onayınızı bekliyor',
        'yellow',
        '/approvals?queue=department',
      ),
    },
    {
      title: 'Vinç Talepleri',
      description: 'Vinç taleplerinin oluşturulması, onay süreçleri ve fiyat listesi.',
      icon: 'fas fa-truck-pickup',
      iconColor: 'secondary',
      link: '/general/crane-requests',
      badge: waitingBadge(crane.data, 'onayınızı bekliyor', 'yellow', '/approvals?queue=crane'),
    },
    {
      title: 'Bakım Talepleri',
      description: 'Makine ve ekipman arıza / bakım taleplerinin oluşturulması ve takibi.',
      icon: 'fas fa-wrench',
      iconColor: 'danger',
      link: '/general/maintenance-requests',
    },
    {
      title: 'Fason Talepleri',
      description:
        'Atölyenin fason talepleri (büküm, işleme, galvaniz…): satınalma ve malzeme yan yana; depodan tedarikçiye gidiş ve dönüş.',
      icon: 'fas fa-people-carry',
      iconColor: 'warning',
      link: '/general/fason',
      badge: waitingBadge(fason.data, 'onayınızı bekliyor', 'yellow', '/approvals?queue=fason'),
    },
  ];

  return (
    <MenuCards
      title="Talepler"
      subtitle="Departman, vinç ve bakım talepleri, atölyenin fason işleri"
      compact
      cards={cards}
    />
  );
}
