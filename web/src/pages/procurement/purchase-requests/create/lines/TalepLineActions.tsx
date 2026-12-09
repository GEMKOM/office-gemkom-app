import { Button, Menu } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getPlanningItemsFiles } from '@/api/procurement/purchaseRequests';
import { assignTalepLines, procurementAssigneesQueryOptions, talepLineKeys } from '@/api/procurement/talepLines';
import { downloadFilesAsZip, notify, sanitizeZipSegment } from '@/ui';
import { toAttachment } from '../../shared/badges';
import { AttachToPrModal } from '../dialogs/PlanningLineDialogs';

// What can be done with the planning lines on the talep, besides buying
// them: give them to someone in procurement, put them on an existing
// purchase request, download their files.

function zipStamp(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}`;
}

/** The procurement team, or null when the user may not assign (403). */
export function useProcurementTeam() {
  const team = useQuery({ ...procurementAssigneesQueryOptions(), retry: false });
  return team.isSuccess && Array.isArray(team.data) ? team.data : null;
}

/** Assign lines and refresh the list; true when it went through. */
export function useAssignLines() {
  const queryClient = useQueryClient();
  return async (ids: readonly number[], assignee: number | null): Promise<boolean> => {
    if (!ids.length) return false;
    try {
      const result = await assignTalepLines(ids, assignee);
      notify.success(
        assignee === null
          ? `${ids.length} kalemin ataması kaldırıldı`
          : `${ids.length} kalem ${result.assignee_name ?? ''} kişisine atandı`,
      );
      await queryClient.invalidateQueries({ queryKey: talepLineKeys.all });
      return true;
    } catch (error) {
      notify.error(`Atama yapılamadı: ${(error as Error).message}`);
      return false;
    }
  };
}

export function TalepLineActions({
  lineIds,
  onAttached,
}: {
  /** Planning line ids on the talep. */
  lineIds: readonly number[];
  /** These lines went onto an existing purchase request. */
  onAttached: (ids: number[]) => void;
}) {
  const queryClient = useQueryClient();
  const team = useProcurementTeam();
  const assign = useAssignLines();
  const [attaching, setAttaching] = useState(false);
  const count = lineIds.length;

  const downloadFiles = async () => {
    try {
      const items = await getPlanningItemsFiles([...lineIds]);
      const done = new Set<string>();
      const files: { url: string; name: string }[] = [];
      for (const item of items) {
        for (const f of item.files ?? []) {
          const key = String(f.file_url || f.id);
          if (done.has(key)) continue;
          done.add(key);
          files.push({
            url: f.file_url,
            name: `${sanitizeZipSegment(item.planning_request_number || 'Unknown')}_${sanitizeZipSegment(item.item_name || 'Bilinmeyen Malzeme')}_${toAttachment(f).name}`,
          });
        }
      }
      if (!files.length) {
        notify.info('Seçilen malzemelerde dosya bulunmuyor');
        return;
      }
      const result = await downloadFilesAsZip(files, `planlama_talebi_dosyalari_${zipStamp()}`);
      if (result.status === 'done') notify.success(`${result.count} dosya zip dosyası olarak indirildi`);
      else notify.info('Seçilen malzemelerde dosya bulunmuyor');
    } catch (error) {
      notify.error(`Dosyalar indirilirken hata oluştu: ${(error as Error).message}`);
    }
  };

  return (
    <>
      <Menu position="bottom-end" withinPortal shadow="md">
        <Menu.Target>
          <Button size="compact-xs" variant="subtle" disabled={!count} rightSection={<i className="fas fa-caret-down" />}>
            İşlemler
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {team ? (
            <>
              <Menu.Label>{`${count} kalemi ata`}</Menu.Label>
              {team.map((user) => (
                <Menu.Item key={user.id} leftSection={<i className="fas fa-user" />} onClick={() => void assign(lineIds, user.id)}>
                  {user.full_name}
                </Menu.Item>
              ))}
              <Menu.Item color="red" leftSection={<i className="fas fa-user-slash" />} onClick={() => void assign(lineIds, null)}>
                Atamayı kaldır
              </Menu.Item>
              <Menu.Divider />
            </>
          ) : null}
          <Menu.Item leftSection={<i className="fas fa-link" />} onClick={() => setAttaching(true)}>
            Mevcut PR'ye Ekle
          </Menu.Item>
          <Menu.Item leftSection={<i className="fas fa-download" />} onClick={() => void downloadFiles()}>
            Dosyaları İndir
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {attaching ? (
        <AttachToPrModal
          itemIds={[...lineIds]}
          onClose={() => setAttaching(false)}
          onDone={() => {
            setAttaching(false);
            onAttached([...lineIds]);
            void queryClient.invalidateQueries({ queryKey: talepLineKeys.all });
          }}
        />
      ) : null}
    </>
  );
}
