import { ActionIcon, Button, Modal, SegmentedControl, Select, Tooltip } from '@mantine/core';
import { useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  customReportKeys,
  setReportShares,
  type ReportShare,
  type SavedReport,
} from '@/api/customReports';
import { useUsers, type UserOption } from '@/api/reference/users';
import { FaIcon, ModalBody, ModalFooter, ModalHeader, modalClassNames, notify } from '@/ui';
import classes from './MyReports.module.css';

type Role = ReportShare['role'];
interface Draft {
  user: number;
  name: string;
  username: string;
  role: Role;
}

const ROLE_DATA = [
  { value: 'viewer', label: 'Görüntüleyen' },
  { value: 'editor', label: 'Düzenleyen' },
];

function userName(u: UserOption): string {
  const full = (u.full_name || `${u.first_name ?? ''} ${u.last_name ?? ''}`).trim();
  return full || u.username;
}

function initials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  const letters = parts.length > 1 ? [parts[0]![0], parts.at(-1)![0]] : [name[0] ?? '?'];
  return letters.join('').toLocaleUpperCase('tr-TR');
}

/** Paylaş: the owner picks active users and gives each viewer or editor rights. */
export function ShareModal({ report, onClose }: { report: SavedReport; onClose: () => void }) {
  const queryClient = useQueryClient();
  // Active accounts only: the backend refuses others, the picker never shows them.
  const users = useUsers({ is_active: true });
  const [drafts, setDrafts] = useState<Draft[]>(() =>
    report.shares.map((s) => ({ user: s.user, name: s.name, username: s.username, role: s.role })),
  );
  const [picked, setPicked] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('viewer');
  const [saving, setSaving] = useState(false);

  const options = useMemo(() => {
    const taken = new Set([report.owner.id, ...drafts.map((d) => d.user)]);
    return (users.data ?? [])
      .filter((u) => u.is_active !== false && !taken.has(u.id))
      .map((u) => ({ value: String(u.id), label: userName(u), username: u.username }));
  }, [users.data, drafts, report.owner.id]);

  const add = () => {
    const option = options.find((o) => o.value === picked);
    if (!option) return;
    setDrafts((list) => [
      ...list,
      { user: Number(option.value), name: option.label, username: option.username, role },
    ]);
    setPicked(null);
  };

  const save = async () => {
    setSaving(true);
    try {
      const updated = await setReportShares(
        report.id,
        drafts.map((d) => ({ user: d.user, role: d.role })),
      );
      queryClient.setQueryData(customReportKeys.detail(report.id), updated);
      void queryClient.invalidateQueries({ queryKey: customReportKeys.lists() });
      notify.success(drafts.length ? 'Paylaşım güncellendi' : 'Rapor artık yalnızca sizde');
      onClose();
    } catch (error) {
      notify.error(error);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal opened onClose={onClose} size="lg" withCloseButton={false} classNames={modalClassNames}>
      <ModalHeader title="Raporu paylaş" subtitle={report.title} icon="fas fa-share-nodes" />
      <ModalBody>
        <div className={classes.shareAdd}>
          <Select
            className={classes.shareUser}
            placeholder={users.isPending ? 'Kullanıcılar yükleniyor…' : 'Kişi arayın'}
            data={options}
            value={picked}
            onChange={setPicked}
            searchable
            clearable
            nothingFoundMessage="Kullanıcı bulunamadı"
            aria-label="Paylaşılacak kişi"
            comboboxProps={{ withinPortal: true }}
          />
          <SegmentedControl
            size="sm"
            data={ROLE_DATA}
            value={role}
            onChange={(v) => setRole(v as Role)}
            aria-label="Yetki"
          />
          <Button leftSection={<FaIcon icon="fas fa-plus" />} disabled={!picked} onClick={add}>
            Ekle
          </Button>
        </div>
        <p className={classes.shareHint}>
          <FaIcon icon="fas fa-circle-info" /> Düzenleyenler raporun ayarlarını değiştirebilir,
          görüntüleyenler açıp Excel&apos;e alabilir. Veri herkese kendi yetkisiyle gösterilir:
          satış verisini göremeyen biri satış raporunu açsa da veriyi görmez.
        </p>

        {drafts.length ? (
          <ul className={classes.shareList}>
            {drafts.map((d) => (
              <li key={d.user} className={classes.shareRow}>
                <span className={classes.shareAvatar} aria-hidden>
                  {initials(d.name)}
                </span>
                <span className={classes.shareName}>
                  <strong>{d.name}</strong>
                  <span>{d.username}</span>
                </span>
                <SegmentedControl
                  size="xs"
                  data={ROLE_DATA}
                  value={d.role}
                  onChange={(v) =>
                    setDrafts((list) =>
                      list.map((x) => (x.user === d.user ? { ...x, role: v as Role } : x)),
                    )
                  }
                  aria-label={`${d.name} yetkisi`}
                />
                <Tooltip label="Paylaşımdan çıkar">
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label={`${d.name} paylaşımdan çıkar`}
                    onClick={() => setDrafts((list) => list.filter((x) => x.user !== d.user))}
                  >
                    <FaIcon icon="fas fa-xmark" />
                  </ActionIcon>
                </Tooltip>
              </li>
            ))}
          </ul>
        ) : (
          <div className={classes.shareEmpty}>
            <FaIcon icon="fas fa-lock" /> Bu rapor yalnızca sizde. Yukarıdan kişi ekleyin.
          </div>
        )}
      </ModalBody>
      <ModalFooter>
        <Button variant="default" onClick={onClose}>
          Vazgeç
        </Button>
        <Button leftSection={<FaIcon icon="fas fa-check" />} loading={saving} onClick={save}>
          Kaydet
        </Button>
      </ModalFooter>
    </Modal>
  );
}
