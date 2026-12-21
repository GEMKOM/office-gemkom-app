import {
  Group,
  Paper,
  Progress,
  ScrollArea,
  SegmentedControl,
  Stack,
  Text,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { useMemo, useState, type CSSProperties } from 'react';
import type { PieceCountLine } from '@/api/warehouse/counts';
import { sizeLabel } from '@/api/warehouse/pieces';
import { FaIcon } from '@/ui';
import { mono } from './countShared';

type Show = 'all' | 'unused' | 'used';

const grid: CSSProperties = {
  display: 'grid',
  gridTemplateColumns: 'repeat(auto-fill, minmax(118px, 1fr))',
  gap: 6,
};

const chip: CSSProperties = {
  display: 'flex',
  flexDirection: 'column',
  justifyContent: 'center',
  height: 44,
  padding: '2px 8px',
  borderRadius: 'var(--mantine-radius-sm)',
  border: '1px solid',
  textAlign: 'left',
  lineHeight: 1.25,
};

const unusedChip = (picked: boolean): CSSProperties => ({
  ...chip,
  borderColor: 'var(--mantine-primary-color-filled)',
  background: picked ? 'var(--mantine-primary-color-filled)' : 'var(--mantine-color-body)',
  color: picked ? 'var(--mantine-color-white)' : 'var(--mantine-primary-color-filled)',
});

const usedChip: CSSProperties = {
  ...chip,
  borderColor: 'var(--mantine-color-gray-3)',
  background: 'var(--mantine-color-gray-1)',
  color: 'var(--mantine-color-dimmed)',
};

/** What a used code's line says, for its tooltip. */
const lineText = (line: PieceCountLine) =>
  [
    `${line.item_code} — ${line.item_name}`,
    sizeLabel(line),
    line.heat_number ? `Şarj ${line.heat_number}` : '',
    line.location_code ? `Konum ${line.location_code}` : '',
  ]
    .filter(Boolean)
    .join(' · ');

/**
 * The Sac föyü's reserved codes at a glance: the ones still free stand out (a
 * click writes one into Kod), the ones already typed in are greyed with their
 * sheet's size (a click opens that line to correct it).
 */
export function SheetCodes({
  codes,
  lines,
  picked,
  onPick,
  onOpen,
}: {
  codes: string[];
  /** The föy's lines (a reserved code is used once it is on one). */
  lines: PieceCountLine[];
  /** The code now in the Kod field, marked on its chip. */
  picked?: string;
  /** Write a free code into Kod; absent = read only. */
  onPick?: (code: string) => void;
  /** Open a used code's line for correcting; absent = read only. */
  onOpen?: (line: PieceCountLine) => void;
}) {
  const [show, setShow] = useState<Show>('all');
  const byCode = useMemo(() => {
    const map = new Map<string, PieceCountLine>();
    for (const line of lines) if (line.code) map.set(line.code, line);
    return map;
  }, [lines]);
  const used = codes.filter((c) => byCode.has(c)).length;
  const free = codes.length - used;
  const shown = codes.filter((c) =>
    show === 'all' ? true : show === 'used' ? byCode.has(c) : !byCode.has(c),
  );

  return (
    <Paper withBorder p="sm">
      <Stack gap="xs">
        <Group justify="space-between" gap="sm" wrap="wrap">
          <Group gap="sm" wrap="nowrap">
            <Text size="sm" fw={600}>
              Föyün kodları
            </Text>
            <Progress
              value={codes.length ? (used / codes.length) * 100 : 0}
              w={120}
              size="sm"
              aria-hidden
            />
            <Text size="sm" c="dimmed" data-testid="sheet-codes-used">
              {used} / {codes.length} kod kullanıldı
            </Text>
          </Group>
          <SegmentedControl
            size="xs"
            value={show}
            onChange={(value) => setShow(value as Show)}
            aria-label="Gösterilen kodlar"
            data={[
              { value: 'all', label: `Hepsi (${codes.length})` },
              { value: 'unused', label: `Kullanılmayan (${free})` },
              { value: 'used', label: `Kullanılan (${used})` },
            ]}
          />
        </Group>
        {!free && codes.length ? (
          <Text size="sm" c="teal.8">
            Föyün bütün kodları girildi.
          </Text>
        ) : null}
        {shown.length ? (
          <ScrollArea.Autosize mah={240} type="auto">
            <div style={grid} role="list" aria-label="Föyün kodları">
              {shown.map((c) => {
                const line = byCode.get(c);
                if (line) {
                  const body = (
                    <>
                      <Text span size="sm" fw={600} style={mono}>
                        <FaIcon icon="fas fa-check" style={{ fontSize: 10, marginRight: 4 }} />
                        {c}
                      </Text>
                      <Text span size="xs" c="dimmed" truncate style={mono}>
                        {sizeLabel(line)}
                      </Text>
                    </>
                  );
                  return (
                    <Tooltip key={c} label={lineText(line)} withArrow openDelay={300}>
                      <div role="listitem">
                        {onOpen ? (
                          <UnstyledButton
                            style={{ ...usedChip, width: '100%' }}
                            aria-label={`${c} kullanıldı, satırı düzelt`}
                            onClick={() => onOpen(line)}
                          >
                            {body}
                          </UnstyledButton>
                        ) : (
                          <div style={usedChip} aria-label={`${c} kullanıldı`}>
                            {body}
                          </div>
                        )}
                      </div>
                    </Tooltip>
                  );
                }
                const isPicked = picked === c;
                const body = (
                  <>
                    <Text span size="sm" fw={700} style={mono}>
                      {c}
                    </Text>
                    <Text span size="xs" style={{ opacity: 0.8 }}>
                      {isPicked ? 'Kod alanında' : 'Boş'}
                    </Text>
                  </>
                );
                return (
                  <div role="listitem" key={c}>
                    {onPick ? (
                      <UnstyledButton
                        style={{ ...unusedChip(isPicked), width: '100%' }}
                        aria-label={`${c} boş, Kod alanına yaz`}
                        aria-pressed={isPicked}
                        onClick={() => onPick(c)}
                      >
                        {body}
                      </UnstyledButton>
                    ) : (
                      <div style={unusedChip(false)} aria-label={`${c} boş`}>
                        {body}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </ScrollArea.Autosize>
        ) : show === 'unused' && codes.length ? null : (
          <Text size="sm" c="dimmed">
            {show === 'used' ? 'Föyün kodlarından henüz satır girilmedi.' : 'Bu föyde kod yok.'}
          </Text>
        )}
        {onPick && free ? (
          <Text size="xs" c="dimmed">
            Boş koda tıklayınca Kod alanına yazılır; kullanılan koda tıklayınca o satır düzeltmeye
            açılır.
          </Text>
        ) : null}
      </Stack>
    </Paper>
  );
}
