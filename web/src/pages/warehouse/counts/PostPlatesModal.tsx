import { Alert, Checkbox, Loader, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  countErrorMessage,
  countKeys,
  platesPreviewQueryOptions,
  postCountPlates,
  useCountMutation,
  type StockCount,
  type UncountedPlateRow,
} from '@/api/warehouse/counts';
import { sizeLabel } from '@/api/warehouse/pieces';
import { formatDate } from '@/lib/format';
import { DataTable, FaIcon, FormModal, notify, type DataTableColumn } from '@/ui';
import { mono } from './countShared';

const ZEROED = "0'a çekilecek";
const KEPT = 'Ayrılmış, kalır';

/** What happens to a sheet nobody found: all of it goes to 0, or what a cut / talep holds stays. */
function outcome(row: UncountedPlateRow): string {
  if (!row.held) return ZEROED;
  // An old record of several sheets, only some of them held.
  const zeroed = row.system - row.held;
  return zeroed > 0 ? `${zeroed} adedi ${ZEROED}, ${row.held} adedi kalır` : KEPT;
}

const columns: DataTableColumn<UncountedPlateRow>[] = [
  {
    key: 'code',
    header: 'Kod',
    accessor: 'code',
    sortable: true,
    render: (row) => (
      <Text size="sm" fw={600} style={mono}>
        {row.code ?? '–'}
      </Text>
    ),
  },
  {
    key: 'item_code',
    header: 'Kart',
    accessor: 'item_code',
    sortable: true,
    render: (row) => <span style={mono}>{row.item_code}</span>,
  },
  { key: 'item_name', header: 'Malzeme', accessor: 'item_name', sortable: true },
  {
    key: 'size',
    header: 'Ölçü',
    accessor: (row) => sizeLabel(row),
    exportValue: (row) => sizeLabel(row),
  },
  {
    key: 'location_code',
    header: 'Konum',
    accessor: (row) => row.location_code ?? '',
    sortable: true,
    render: (row) => row.location_code ?? '–',
  },
  { key: 'system', header: 'Adet', accessor: 'system', sortable: true, align: 'right' },
  { key: 'origin_label', header: 'Giriş', accessor: 'origin_label', sortable: true },
  {
    key: 'created_at',
    header: 'Giriş Tarihi',
    accessor: 'created_at',
    sortable: true,
    render: (row) => formatDate(row.created_at),
    exportValue: (row) => formatDate(row.created_at),
  },
  {
    key: 'outcome',
    header: 'Sonuç',
    accessor: outcome,
    sortable: true,
    render: (row) => (
      <Text size="sm" c={row.held >= row.system ? 'blue' : 'red'} fw={600}>
        {outcome(row)}
      </Text>
    ),
  },
];

export interface PostPlatesModalProps {
  count: StockCount;
  onClose: () => void;
}

/**
 * Sacları İşle: the count's plates into Sac Stoğu now, the rest of the count
 * left open. Shows what it would do first (the sheets nobody found are listed),
 * because it is not undone.
 */
export function PostPlatesModal({ count, onClose }: PostPlatesModalProps) {
  const preview = useQuery(platesPreviewQueryOptions(count.id));
  const queryClient = useQueryClient();
  const post = useCountMutation((token: string) => postCountPlates(count.id, token), {
    movesStock: true,
  });
  // Which list was ticked as looked at: another list is to be looked at again.
  const [checkedToken, setCheckedToken] = useState<string | null>(null);

  const p = preview.data;
  const uncounted = p?.uncounted ?? [];
  // Sheets that go to 0 must have been looked at; nothing to look at, nothing to tick.
  const needsCheck = Boolean(p && p.to_zero > 0);
  const checked = Boolean(p) && checkedToken === p?.token;
  const canPost =
    Boolean(p?.ready) && !preview.isFetching && !preview.isError && (!needsCheck || checked);

  const doPost = async () => {
    if (!p) return;
    try {
      await post.mutateAsync(p.token);
      notify.success(
        `${count.number} sacları işlendi: ${p.new} sac stoğa girdi, ${p.to_zero} sac 0'a çekildi`,
      );
      onClose();
    } catch (error) {
      notify.error(countErrorMessage(error, 'Saclar işlenemedi'));
      // What stopped it may have changed the list too; and an answer that never came
      // may have been a yes, so the count is read again as well (with the list).
      void queryClient.invalidateQueries({ queryKey: countKeys.all });
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      size="xl"
      title="Sacları İşle"
      subtitle={`${count.number} · ${count.warehouse_name}`}
      icon="fas fa-layer-group"
      submitLabel="Sacları İşle"
      submitIcon="fas fa-check-double"
      cancelLabel="Vazgeç"
      submitting={post.isPending}
      submitDisabled={!canPost}
      onSubmit={() => void doPost()}
    >
      <Stack gap="md">
        <Text size="sm">
          Bu sayımın yalnız sacları stoğa işlenir; böylece sayılan saclar kesim için seçilebilir.
          Raflar, boylar ve sayımın geri kalanı açık kalır.
        </Text>
        {preview.isPending ? (
          <Stack align="center" gap="xs" py="lg">
            <Loader size="sm" />
            <Text size="sm" c="dimmed">
              Saclar sistemle karşılaştırılıyor…
            </Text>
          </Stack>
        ) : preview.isError || !p ? (
          <Alert color="red" icon={<FaIcon icon="fas fa-exclamation-circle" />}>
            {countErrorMessage(preview.error, 'Sac listesi yüklenemedi')}. Liste görülmeden saclar
            işlenmez; pencereyi kapatıp tekrar deneyin.
          </Alert>
        ) : !p.ready ? (
          <Alert
            color="orange"
            title="Saclar henüz işlenemez"
            icon={<FaIcon icon="fas fa-hand-paper" />}
          >
            {p.reason}
          </Alert>
        ) : (
          <>
            <Stack gap={4} data-testid="plates-preview-summary">
              <Text size="sm">
                Föylerde sayılan sac: <b>{p.counted}</b> ({p.new} tanesi sisteme yeni girecek,
                föydeki koduyla).
              </Text>
              {p.zero_uncounted ? (
                <Text size="sm">
                  Sistemde olup kimsenin saymadığı sac: <b>{p.to_zero + p.kept}</b>. Bunların{' '}
                  <b>{p.to_zero}</b> tanesi 0&apos;a çekilecek
                  {p.kept ? (
                    <>
                      , <b>{p.kept}</b> tanesi kesime / talebe ayrıldığı için olduğu gibi kalacak
                    </>
                  ) : null}
                  .
                </Text>
              ) : (
                <Text size="sm">Kısmi sayım: sayılmayan saclara dokunulmaz.</Text>
              )}
            </Stack>
            <Alert color="red" icon={<FaIcon icon="fas fa-exclamation-triangle" />}>
              Bu işlem geri alınamaz. İşlendikten sonra bu sayıma sac satırı eklenemez ve sac
              föyleri geri gönderilemez; sonradan bulunan sac Sac Stoğu&apos;ndan yeni kodla
              eklenir. Sayım işlenirken saclar bir daha işlenmez.
            </Alert>
            {p.empty_sheets.length ? (
              <Alert color="orange" icon={<FaIcon icon="fas fa-file-alt" />}>
                Hiç satır girilmemiş Sac föyü: <b>{p.empty_sheets.join(', ')}</b>. Üzerinde yazılmış
                sac varsa önce föyü girip onaylatın; saclar işlendikten sonra bu föy girilemez ve
                kodları kullanılamaz.
              </Alert>
            ) : null}
            {uncounted.length ? (
              <DataTable<UncountedPlateRow>
                columnsKey="stock-count-plates-preview"
                title={`Kimsenin saymadığı saclar (${p.to_zero + p.kept})`}
                icon="fas fa-search-minus"
                columns={columns}
                data={uncounted}
                getRowId={(row) => row.key}
                defaultSort={{ sortBy: 'created_at', sortDir: 'desc' }}
                pagination={{ pageSize: 10, pageSizeOptions: [10, 25, 50, 100] }}
                exportable={{ fileName: `${count.number}-sayilmayan-saclar` }}
              />
            ) : null}
            {needsCheck ? (
              <Checkbox
                checked={checked}
                onChange={(event) => setCheckedToken(event.currentTarget.checked ? p.token : null)}
                label={`Listeyi kontrol ettim: 0'a çekilecek ${p.to_zero} sac depoda yok.`}
              />
            ) : null}
          </>
        )}
      </Stack>
    </FormModal>
  );
}
