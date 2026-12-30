import { Button, Stack, Text } from '@mantine/core';
import {
  equipmentTypeLabel,
  type CalibrationState,
  type EquipmentItem,
} from '@/api/equipment/equipment';
import { formatDate } from '@/lib/format';
import { FaIcon, StatusBadge, type DataTableColumn, type StatusFamily } from '@/ui';
import uiClasses from '@/ui/ui.module.css';

const dash = (value: unknown) =>
  value === null || value === undefined || value === '' ? '-' : String(value);
const count = (value: unknown) => (value === null || value === undefined ? '-' : String(value));

export const CALIBRATION_LABELS: Record<CalibrationState, string> = {
  needed: 'Kalibrasyon gerekli',
  overdue: 'Tarihi geçti',
  soon: 'Yaklaşıyor',
  ok: 'Geçerli',
};
const CALIBRATION_COLORS: Record<CalibrationState, StatusFamily> = {
  needed: 'orange',
  overdue: 'red',
  soon: 'yellow',
  ok: 'green',
};
const calibrationState = (row: EquipmentItem): CalibrationState | null =>
  row.calibration_state && row.calibration_state in CALIBRATION_LABELS
    ? row.calibration_state
    : null;

/** "Kalibrasyon gerekli · sonraki 10.01.2027", for the Excel export. */
function calibrationText(row: EquipmentItem): string {
  const state = calibrationState(row);
  return [
    state ? CALIBRATION_LABELS[state] : '',
    row.calibration_due_on ? `sonraki ${formatDate(row.calibration_due_on)}` : '',
  ]
    .filter(Boolean)
    .join(' · ');
}

/**
 * The legacy table columns, all sortable on the server except Detay. Build
 * once per page (useMemo): Detay calls back into the page.
 */
export function equipmentColumns(
  onView: (item: EquipmentItem) => void,
): DataTableColumn<EquipmentItem>[] {
  return [
    { key: 'id', header: 'ID', sortable: true, width: 70, render: (row) => count(row.id) },
    {
      key: 'code',
      header: 'Kod',
      sortable: true,
      render: (row) => <span className={uiClasses.code}>{dash(row.code)}</span>,
    },
    {
      key: 'name',
      header: 'Ad',
      sortable: true,
      render: (row) => (
        <Stack gap={0}>
          <strong>{dash(row.name)}</strong>
          {row.description ? (
            <Text size="xs" c="dimmed">
              {row.description}
            </Text>
          ) : null}
        </Stack>
      ),
      exportValue: (row) => dash(row.name),
    },
    {
      key: 'asset_type',
      header: 'Tip',
      sortable: true,
      render: (row) => dash(equipmentTypeLabel(row.asset_type)),
    },
    { key: 'category', header: 'Kategori', sortable: true, render: (row) => dash(row.category) },
    { key: 'location', header: 'Lokasyon', sortable: true, render: (row) => dash(row.location) },
    {
      key: 'quantity',
      header: 'Adet',
      sortable: true,
      align: 'right',
      render: (row) => count(row.quantity),
    },
    {
      key: 'available_quantity',
      header: 'Uygun',
      sortable: true,
      align: 'right',
      render: (row) => count(row.available_quantity),
    },
    {
      key: 'checked_out_quantity',
      header: 'Zimmetli',
      sortable: true,
      align: 'right',
      render: (row) => count(row.checked_out_quantity),
    },
    { key: 'serial_no', header: 'Seri No', sortable: true, render: (row) => dash(row.serial_no) },
    {
      // Sorted by the next calibration date.
      key: 'calibration_due_on',
      header: 'Kalibrasyon',
      sortable: true,
      render: (row) => {
        const state = calibrationState(row);
        if (!state && !row.calibration_due_on) return '-';
        return (
          <Stack gap={2} align="flex-start">
            {state ? (
              <StatusBadge color={CALIBRATION_COLORS[state]}>
                {CALIBRATION_LABELS[state]}
              </StatusBadge>
            ) : null}
            {row.calibration_due_on ? (
              <Text size="xs">Sonraki {formatDate(row.calibration_due_on)}</Text>
            ) : null}
          </Stack>
        );
      },
      exportValue: (row) => calibrationText(row) || '-',
    },
    {
      key: 'is_active',
      header: 'Aktif',
      sortable: true,
      render: (row) =>
        row.is_active ? (
          <StatusBadge color="green">Aktif</StatusBadge>
        ) : (
          <StatusBadge color="grey">Pasif</StatusBadge>
        ),
      exportValue: (row) => (row.is_active ? 'Aktif' : 'Pasif'),
    },
    {
      key: 'detail',
      header: 'Detay',
      sortable: false,
      exportable: false,
      render: (row) => (
        <Button
          size="compact-xs"
          variant="light"
          leftSection={<FaIcon icon="fas fa-eye" />}
          onClick={(event) => {
            event.stopPropagation();
            onView(row);
          }}
        >
          Görüntüle
        </Button>
      ),
    },
  ];
}
