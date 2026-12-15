import { Button, Group, Menu, Modal, Select, Stack, Text } from '@mantine/core';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { getPlanningLinesAllFiles, type RequestFile } from '@/api/procurement/purchaseRequests';
import {
  assignTalepLines,
  procurementAssigneesQueryOptions,
  talepLineKeys,
  type ProcurementAssignee,
} from '@/api/procurement/talepLines';
import { downloadFilesAsZip, notify, sanitizeZipSegment } from '@/ui';
import { AskPlanningModal } from '../../../../shared/planning-questions/PlanningQuestions';
import { toAttachment } from '../../shared/badges';
import { AttachToPrModal } from '../dialogs/PlanningLineDialogs';

// What can be done with the planning lines on the talep, besides buying
// them: give them to someone in Satın Alma, put them on an existing
// purchase request, ask planning about them, download their files.

const UNASSIGN = 'none';

/** Pick who gets the lines; the same picker takes the assignment off. */
export function AssignLinesModal({
  count,
  team,
  onClose,
  onAssign,
}: {
  count: number;
  team: readonly ProcurementAssignee[];
  onClose: () => void;
  onAssign: (assignee: number | null) => Promise<boolean>;
}) {
  const [value, setValue] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const unassign = value === UNASSIGN;
  const save = async () => {
    if (value === null) return;
    setSaving(true);
    const ok = await onAssign(unassign ? null : Number(value));
    setSaving(false);
    if (ok) onClose();
  };
  return (
    <Modal opened onClose={onClose} title="Atama Yap" size="sm" centered>
      <Stack gap="sm">
        <Text size="sm" c="dimmed">{`${count} kalem seçili. Kime atansın?`}</Text>
        <Select
          label="Sorumlu"
          placeholder={team.length ? 'Satın Alma grubundan seçin' : 'Satın Alma grubunda kimse yok'}
          data={[
            ...team.map((u) => ({ value: String(u.id), label: u.full_name })),
            { value: UNASSIGN, label: 'Atamayı kaldır' },
          ]}
          value={value}
          onChange={setValue}
          searchable
          data-autofocus
          comboboxProps={{ withinPortal: true }}
        />
        <Group justify="flex-end" gap="xs">
          <Button variant="default" size="xs" onClick={onClose}>
            Vazgeç
          </Button>
          <Button size="xs" color={unassign ? 'red' : undefined} disabled={value === null} loading={saving} onClick={() => void save()}>
            {unassign ? 'Atamayı Kaldır' : 'Ata'}
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

function zipStamp(now = new Date()) {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}_${p(now.getHours())}-${p(now.getMinutes())}`;
}

/** Who lines can be given to (the Satın Alma group), or null when the user
 * may not assign (403). */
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
  size = 'compact-xs',
}: {
  /** Planning line ids on the talep. */
  lineIds: readonly number[];
  /** These lines left the talep: onto an existing purchase request, or asked to planning. */
  onAttached: (ids: number[]) => void;
  /** Button size: compact in the panel, regular in the full view. */
  size?: 'compact-xs' | 'xs';
}) {
  const queryClient = useQueryClient();
  const team = useProcurementTeam();
  const assign = useAssignLines();
  const [attaching, setAttaching] = useState(false);
  const [assigning, setAssigning] = useState(false);
  const [asking, setAsking] = useState(false);
  const count = lineIds.length;

  const downloadFiles = async () => {
    try {
      const { items, requests } = await getPlanningLinesAllFiles([...lineIds]);
      const done = new Set<string>();
      const files: { url: string; name: string }[] = [];
      const add = (f: RequestFile, name: string) => {
        const key = String(f.file_url || f.id);
        if (done.has(key)) return;
        done.add(key);
        files.push({ url: f.file_url, name });
      };
      // A line's own files first: a line file copied from its request keeps
      // the line's name.
      for (const item of items) {
        for (const f of item.files ?? []) {
          add(
            f,
            `${sanitizeZipSegment(item.planning_request_number || 'Unknown')}_${sanitizeZipSegment(item.item_name || 'Bilinmeyen Malzeme')}_${toAttachment(f).name}`,
          );
        }
      }
      // Then the files on the planning requests themselves.
      for (const req of requests) {
        for (const f of req.files ?? []) {
          add(f, `${sanitizeZipSegment(req.planning_request_number || 'Unknown')}_Talep_${toAttachment(f).name}`);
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
          <Button
            size={size}
            variant={size === 'xs' ? 'outline' : 'subtle'}
            disabled={!count}
            rightSection={<i className="fas fa-caret-down" />}
          >
            İşlemler
          </Button>
        </Menu.Target>
        <Menu.Dropdown>
          {team ? (
            <Menu.Item leftSection={<i className="fas fa-user-tag" />} onClick={() => setAssigning(true)}>
              Atama Yap
            </Menu.Item>
          ) : null}
          <Menu.Item leftSection={<i className="fas fa-link" />} onClick={() => setAttaching(true)}>
            Mevcut PR'ye Ekle
          </Menu.Item>
          <Menu.Item leftSection={<i className="fas fa-comments" />} onClick={() => setAsking(true)}>
            Planlamaya Sor
          </Menu.Item>
          <Menu.Item leftSection={<i className="fas fa-download" />} onClick={() => void downloadFiles()}>
            Dosyaları İndir
          </Menu.Item>
        </Menu.Dropdown>
      </Menu>
      {assigning && team ? (
        <AssignLinesModal
          count={count}
          team={team}
          onClose={() => setAssigning(false)}
          onAssign={(assignee) => assign(lineIds, assignee)}
        />
      ) : null}
      {asking ? (
        <AskPlanningModal lineIds={lineIds} onClose={() => setAsking(false)} onAsked={onAttached} />
      ) : null}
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
