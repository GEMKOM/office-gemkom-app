import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import {
  consumableDestinationsQueryOptions,
  type ConsumableDestinations,
} from '@/api/warehouse/consumables';

export type Destination = { type: 'team' | 'subcontractor'; id: number };

/** "team:3" / "subcontractor:8": one picker (and one URL filter) for both kinds. */
export function parseDestination(value: string | null): Destination | null {
  const match = /^(team|subcontractor):(\d+)$/.exec(value ?? '');
  return match ? { type: match[1] as Destination['type'], id: Number(match[2]) } : null;
}

const options = (type: Destination['type'], rows: ConsumableDestinations['teams'] = []) =>
  rows.map((row) => ({ value: `${type}:${row.id}`, label: row.name }));

/**
 * Who can take sarf: the teams, then the subcontractors. `active` for a new
 * hand-out, `all` for the list's filter (old hand-outs of a closed team too).
 */
export function useDestinations() {
  const { data, isLoading, isError } = useQuery(consumableDestinationsQueryOptions());
  return useMemo(() => {
    const active = (rows: ConsumableDestinations['teams'] = []) => rows.filter((r) => r.is_active);
    return {
      active: [
        { group: 'Ekipler', items: options('team', active(data?.teams)) },
        { group: 'Taşeronlar', items: options('subcontractor', active(data?.subcontractors)) },
      ],
      all: [
        ...options('team', data?.teams),
        ...options('subcontractor', data?.subcontractors).map((o) => ({
          ...o,
          label: `${o.label} (taşeron)`,
        })),
      ],
      isLoading,
      isError,
    };
  }, [data, isLoading, isError]);
}
