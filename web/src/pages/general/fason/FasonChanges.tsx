import { List, Stack, Text } from '@mantine/core';
import type { FasonChange } from '@/api/fason/jobs';
import { formatDateTime } from '@/lib/format';

/**
 * What changed on a fason request, newest first: each save (files added or
 * removed, details and lines edited, a status) as its notice listed it.
 * Procurement, planning, the requester and (once the material is there) the
 * warehouse were told of each.
 */
export function FasonChanges({ changes }: { changes: FasonChange[] }) {
  return (
    <Stack gap="sm">
      {changes.map((change) => (
        <div key={change.id}>
          <Text size="xs" c="dimmed">
            {change.at ? formatDateTime(change.at) : '-'}
            {change.by ? ` · ${change.by}` : ''}
          </Text>
          <List size="sm" spacing={2}>
            {(Array.isArray(change.entries) ? change.entries : []).map((entry, i) => (
              <List.Item key={i}>{entry}</List.Item>
            ))}
          </List>
        </div>
      ))}
    </Stack>
  );
}
