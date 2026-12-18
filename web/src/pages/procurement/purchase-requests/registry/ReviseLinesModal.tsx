import { Alert, Badge, Button, Checkbox, Modal, Table, Text } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { getReviseOptions, type ReviseOptionLine } from '@/api/procurement/purchaseRequests';
import { formatQuantity } from '@/lib/format';
import { FaIcon, ModalBody, ModalFooter, ModalHeader, modalClassNames } from '@/ui';

/**
 * Revize Et on an approved request: pick the lines that go back to a draft.
 * Lines whose order is paid or received cannot (shown greyed, with the reason);
 * everything else stays on the request and its orders as it is.
 */
export function ReviseLinesModal({
  requestId,
  requestNumber,
  onClose,
  onRevise,
}: {
  requestId: number;
  requestNumber: string;
  onClose: () => void;
  /** Runs the revise; the modal stays open (busy) until it settles. */
  onRevise: (itemIds: number[]) => Promise<void>;
}) {
  const options = useQuery({
    queryKey: ['purchaseRequests', 'reviseOptions', requestId],
    queryFn: ({ signal }) => getReviseOptions(requestId, signal),
    gcTime: 0,
    staleTime: 0,
    retry: false,
  });
  const lines = options.data?.lines ?? [];
  const free = lines.filter((l) => l.revisable);
  // Default: every line that can go back. null = not touched yet.
  const [picked, setPicked] = useState<ReadonlySet<number> | null>(null);
  const selected = picked ?? new Set(free.map((l) => l.id));
  const [busy, setBusy] = useState(false);

  const toggle = (id: number, on: boolean) => {
    const next = new Set(selected);
    if (on) next.add(id);
    else next.delete(id);
    setPicked(next);
  };
  const allFree = free.length > 0 && free.every((l) => selected.has(l.id));
  const wholeRequest = lines.length > 0 && selected.size === lines.length;

  const submit = async () => {
    setBusy(true);
    try {
      await onRevise(lines.filter((l) => selected.has(l.id)).map((l) => l.id));
    } finally {
      setBusy(false);
    }
  };

  let body;
  if (options.isPending) {
    body = (
      <Text ta="center" py="md">
        <i className="fas fa-spinner fa-spin" /> Yükleniyor...
      </Text>
    );
  } else if (options.isError) {
    body = <Alert color="red">{(options.error as Error).message}</Alert>;
  } else {
    body = (
      <>
        {free.length === 0 ? (
          <Alert color="orange" mb="sm" icon={<FaIcon icon="fas fa-exclamation-triangle" />}>
            Revize edilecek kalem yok: bu talebin siparişleri ödenmiş ya da teslim alınmış.
          </Alert>
        ) : (
          <Alert color="blue" mb="sm" p="xs">
            Seçilen kalemler siparişleriyle birlikte iptal edilip taslak olarak yeni sekmede açılır. Seçilmeyen kalemler
            ve siparişleri talepte olduğu gibi kalır.
            {wholeRequest ? ' Tüm kalemler seçili: talep bütünüyle iptal edilip taslağa kopyalanır.' : ''}
          </Alert>
        )}
        <Table striped withTableBorder>
          <Table.Thead>
            <Table.Tr>
              <Table.Th w={36}>
                <Checkbox
                  aria-label="Tümünü seç"
                  checked={allFree}
                  indeterminate={!allFree && selected.size > 0}
                  disabled={free.length === 0}
                  onChange={(e) => setPicked(new Set(e.currentTarget.checked ? free.map((l) => l.id) : []))}
                />
              </Table.Th>
              <Table.Th>Kod</Table.Th>
              <Table.Th>Malzeme</Table.Th>
              <Table.Th ta="right">Miktar</Table.Th>
              <Table.Th>Tedarikçi</Table.Th>
              <Table.Th>Durum</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {lines.map((l) => (
              <LineRow key={l.id} line={l} checked={selected.has(l.id)} onToggle={toggle} />
            ))}
          </Table.Tbody>
        </Table>
      </>
    );
  }

  return (
    <Modal opened onClose={onClose} size="xl" withCloseButton={false} classNames={modalClassNames} padding={0}>
      <ModalHeader
        title="Revize Et"
        subtitle={`${requestNumber} · revize edilecek kalemleri seçin`}
        icon="fas fa-edit"
      />
      <ModalBody>{body}</ModalBody>
      <ModalFooter>
        <Button variant="default" onClick={onClose} disabled={busy}>
          Vazgeç
        </Button>
        <Button
          leftSection={<FaIcon icon="fas fa-edit" />}
          disabled={selected.size === 0 || !options.isSuccess}
          loading={busy}
          onClick={() => void submit()}
        >
          {`Seçilenleri Revize Et (${selected.size})`}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

function LineRow({
  line,
  checked,
  onToggle,
}: {
  line: ReviseOptionLine;
  checked: boolean;
  onToggle: (id: number, on: boolean) => void;
}) {
  return (
    <Table.Tr style={line.revisable ? undefined : { opacity: 0.6 }}>
      <Table.Td>
        <Checkbox
          aria-label={`${line.code} revize et`}
          checked={line.revisable && checked}
          disabled={!line.revisable}
          onChange={(e) => onToggle(line.id, e.currentTarget.checked)}
        />
      </Table.Td>
      <Table.Td>{line.code}</Table.Td>
      <Table.Td>
        {line.name}
        {line.item_description && line.item_description !== line.name ? (
          <Text size="xs" c="dimmed">
            {line.item_description}
          </Text>
        ) : null}
      </Table.Td>
      <Table.Td ta="right">{`${formatQuantity(Number(line.quantity))} ${line.unit}`}</Table.Td>
      <Table.Td>{line.suppliers.join(', ') || '-'}</Table.Td>
      <Table.Td>
        {line.revisable ? (
          <Badge color="green" variant="light" tt="none">
            Revize edilebilir
          </Badge>
        ) : (
          <Text size="sm" c="dimmed">
            {line.reason}
          </Text>
        )}
      </Table.Td>
    </Table.Tr>
  );
}
