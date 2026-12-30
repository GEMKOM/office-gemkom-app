import { useQuery } from '@tanstack/react-query';
import { equipmentCountQueryOptions, stockCardCountQueryOptions } from '@/api/planning/hubs';
import { stockCountsQueryOptions } from '@/api/warehouse/counts';
import { hasRouteAccess } from '@/auth/accessControl';
import { BAR_STOCK_ROUTE, PLATE_STOCK_ROUTE } from '@/routes/movedRoutes';
import { MenuCards, visibleMenuCards, type MenuCard } from '@/ui';
import { countValue } from '../hubCount';

const HAMMADDE = '/warehouse/raw-materials';
const IS_EMRI = '/warehouse/job-stock';
const STOCK = '/warehouse/stock';
const EQUIPMENT = '/warehouse/equipment';
const MIKRO_COMPARISON = '/warehouse/mikro-comparison';
const RECEIPTS = '/warehouse/goods-receipts';
const PULLS = '/warehouse/pull-requests';
const SLIPS = '/warehouse/production-slips';
const TRANSFERS = '/warehouse/transfers';
const COUNTS = '/warehouse/counts';
const COUNT_APPROVALS = '/warehouse/count-approvals';
const WEIGHT_REDUCTION = '/warehouse/weight-reduction';
const FASON = '/warehouse/fason';
const ACCOUNTING_EXPORT = '/warehouse/accounting-export';

/**
 * Depo in the menu's four groups: Stoklar, Giriş / Çıkış, Sayım and Raporlar.
 * A card is a group and lists its pages; a user sees only the pages they can
 * open, and a group with none of them is left out.
 */
export function WarehouseHubPage() {
  const stockCards = useQuery({
    ...stockCardCountQueryOptions(),
    enabled: hasRouteAccess(STOCK),
  });
  const equipment = useQuery({
    ...equipmentCountQueryOptions(),
    enabled: hasRouteAccess(EQUIPMENT),
  });
  const drafts = useQuery({
    ...stockCountsQueryOptions({ status__in: 'draft,review', page_size: 1 }),
    enabled: hasRouteAccess(COUNTS),
  });

  const cards: MenuCard[] = [
    {
      title: 'Stoklar',
      description:
        'Hammadde: serbest stok. İş Emri: işlere ayrılmış stok, iş iş. İkisi arasında birkaç tıkla taşıma; sac ve boy parçaları, tüm stok kartları, ekipman.',
      icon: 'fas fa-boxes',
      iconColor: 'blue',
      stat: hasRouteAccess(STOCK)
        ? { value: countValue(stockCards), label: 'stok kartı' }
        : hasRouteAccess(EQUIPMENT)
          ? { value: countValue(equipment), label: 'aktif ekipman' }
          : undefined,
      features: [
        // Every card on one page; the four inventories are views of them.
        {
          label: 'Stok Kartları',
          icon: 'fas fa-boxes',
          link: STOCK,
          children: [
            { label: 'Hammadde', icon: 'fas fa-cubes', link: HAMMADDE },
            { label: 'İş Emri', icon: 'fas fa-clipboard-list', link: IS_EMRI },
            { label: 'Sac', icon: 'fas fa-layer-group', link: PLATE_STOCK_ROUTE },
            { label: 'Boy', icon: 'fas fa-ruler-horizontal', link: BAR_STOCK_ROUTE },
          ],
        },
        // Made-to-order parts kept per job: not a view of the stock cards, a row of its own.
        { label: 'İş Emri Parçaları', icon: 'fas fa-puzzle-piece', link: '/warehouse/job-parts' },
        // Finished goods in the yard, as loaded from the count list.
        { label: 'Mamul', icon: 'fas fa-dolly-flatbed', link: '/warehouse/finished-goods' },
        { label: 'Ekipman', icon: 'fas fa-toolbox', link: EQUIPMENT },
        { label: 'Konumlar', icon: 'fas fa-map-marker-alt', link: '/warehouse/locations' },
        { label: 'Makineler', icon: 'fas fa-cogs', link: '/warehouse/machines' },
        { label: 'Mikro Karşılaştırması', icon: 'fas fa-balance-scale', link: MIKRO_COMPARISON },
      ],
    },
    {
      title: 'Giriş / Çıkış',
      description:
        'Gelen malzemenin kabulü, imalata teslim ve iade, depolar ve işler arası aktarım.',
      icon: 'fas fa-exchange-alt',
      iconColor: 'teal',
      features: [
        { label: 'Stok Kontrolü', icon: 'fas fa-clipboard-check', link: '/warehouse/stock-check' },
        { label: 'Mal Kabul', icon: 'fas fa-truck-loading', link: RECEIPTS },
        { label: 'İmalata Çıkış Talepleri', icon: 'fas fa-dolly', link: PULLS },
        {
          label: 'Kesim Planı Çıkışı',
          icon: 'fas fa-ruler-horizontal',
          link: '/warehouse/cutting-plans',
        },
        { label: 'İmalattan İade', icon: 'fas fa-undo', link: SLIPS },
        { label: 'Fason Sevkiyatı', icon: 'fas fa-people-carry', link: FASON },
        { label: 'Depo Transferi', icon: 'fas fa-exchange-alt', link: TRANSFERS },
      ],
    },
    {
      title: 'Sayım',
      description:
        'Kartlar ve sac / boy lotları tek sayımda, kör sayılır; onaylanan farklar stoğa düzeltme olarak yansır.',
      icon: 'fas fa-clipboard-check',
      iconColor: 'primary',
      stat: hasRouteAccess(COUNTS)
        ? {
            value: drafts.isSuccess ? String(drafts.data.count) : undefined,
            label: 'açık sayım',
          }
        : undefined,
      features: [
        { label: 'Stok Sayımı', icon: 'fas fa-clipboard-check', link: COUNTS },
        { label: 'Sayım Onayları', icon: 'fas fa-user-check', link: COUNT_APPROVALS },
      ],
    },
    {
      title: 'Raporlar',
      description:
        'Biten CNC kesimleri: kullanılan sac, dönen fire saclar ve fire; hakediş ve boya düşüşleri. Mikro dosyaları.',
      icon: 'fas fa-chart-bar',
      iconColor: 'orange',
      features: [
        { label: 'Ağırlık Düşüşü', icon: 'fas fa-weight-hanging', link: WEIGHT_REDUCTION },
        { label: 'Hakediş ve Boya Düşüşleri', icon: 'fas fa-file-excel', link: ACCOUNTING_EXPORT },
      ],
    },
  ];

  return (
    <MenuCards
      title="Depo Modülü"
      subtitle="Stoklar, giriş ve çıkışlar, sayım ve raporlar"
      cards={visibleMenuCards(cards)}
    />
  );
}
