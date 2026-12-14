import { Grid, NativeSelect, Textarea, TextInput } from '@mantine/core';
import type { Ref } from 'react';
import { PRIORITY_OPTIONS, type PrState } from '../model';

export type Touched = Partial<Record<'title' | 'description' | 'needed_date', boolean>>;

/** Talep Başlığı, Öncelik, İhtiyaç Tarihi, Açıklama: stacked in the panel, a row in the full view. */
export function TalepFields({
  state,
  update,
  errors,
  touch,
  titleRef,
  compact = false,
}: {
  state: PrState;
  update: (fn: (s: PrState) => PrState) => void;
  errors: Partial<Record<keyof Touched, string | undefined>>;
  touch: (key: keyof Touched) => void;
  titleRef?: Ref<HTMLInputElement>;
  compact?: boolean;
}) {
  const span = compact ? 12 : { base: 12, md: 4 };
  const size = compact ? 'xs' : 'sm';
  return (
    <Grid gap={compact ? 8 : 'md'}>
      <Grid.Col span={span}>
        <TextInput
          ref={titleRef}
          size={size}
          label="Talep Başlığı"
          withAsterisk
          placeholder="Talep başlığını girin"
          value={state.title}
          error={errors.title}
          onChange={(e) => {
            const title = e.currentTarget.value;
            update((s) => ({ ...s, title }));
            touch('title');
          }}
          onBlur={() => touch('title')}
        />
      </Grid.Col>
      <Grid.Col span={compact ? 6 : span}>
        <NativeSelect
          size={size}
          label="Öncelik"
          data={PRIORITY_OPTIONS}
          value={state.priority}
          onChange={(e) => {
            const priority = e.currentTarget.value;
            update((s) => ({ ...s, priority }));
          }}
        />
      </Grid.Col>
      <Grid.Col span={compact ? 6 : span}>
        <TextInput
          size={size}
          type="date"
          label="İhtiyaç Tarihi"
          withAsterisk
          value={state.needed_date}
          error={errors.needed_date}
          onChange={(e) => {
            const needed_date = e.currentTarget.value;
            update((s) => ({ ...s, needed_date }));
            touch('needed_date');
          }}
        />
      </Grid.Col>
      <Grid.Col span={12}>
        <Textarea
          size={size}
          label="Talep Açıklaması"
          rows={compact ? 2 : 3}
          placeholder="Talep açıklamasını girin"
          value={state.description}
          error={errors.description}
          onChange={(e) => {
            const description = e.currentTarget.value;
            update((s) => ({ ...s, description }));
            touch('description');
          }}
        />
      </Grid.Col>
    </Grid>
  );
}
