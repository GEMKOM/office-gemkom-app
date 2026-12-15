import {
  ActionIcon,
  Button,
  MultiSelect,
  NumberInput,
  SegmentedControl,
  Select,
  TagsInput,
  Textarea,
  TextInput,
  Tooltip,
  UnstyledButton,
} from '@mantine/core';
import { DateInput } from '@mantine/dates';
import { useDebouncedValue } from '@mantine/hooks';
import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';
import { ApiError } from '@/api/client';
import { useUsers, type UserOption } from '@/api/reference/users';
import {
  catalogQueryOptions,
  createReport,
  customReportKeys,
  previewReport,
  reportQueryOptions,
  updateReport,
  type Bucket,
  type DatasetField,
  type DatasetInfo,
  type FilterOp,
  type MeasureFn,
  type ReportFilter,
  type VisualType,
} from '@/api/customReports';
import { FaIcon, PageHeader, Panel, notify } from '@/ui';
import {
  currencyProblem,
  draftProblem,
  emptyDraft,
  eurMeasures,
  fromReport,
  isDate,
  MAX_COLUMNS,
  MAX_FILTERS,
  MAX_MEASURES,
  maxGroups,
  modeFor,
  nextMeasure,
  seedFor,
  toDefinition,
  type Draft,
} from './builder';
import { DATE_OP_LABEL, FN_LABEL, measureKey, OP_LABEL, VISUAL_META } from './format';
import classes from './MyReports.module.css';
import { ReportChart } from './ReportChart';
import { ReportTable } from './ReportTable';

const VISUAL_ORDER: VisualType[] = ['table', 'bar', 'hbar', 'line', 'pie', 'kpi', 'gantt'];
const PREVIEW_DEBOUNCE_MS = 800;

function Section({
  step,
  title,
  hint,
  children,
}: {
  step: number;
  title: string;
  hint?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={classes.section}>
      <header className={classes.sectionHead}>
        <span className={classes.step}>{step}</span>
        <span className={classes.sectionTitle}>{title}</span>
      </header>
      {hint ? <p className={classes.sectionHint}>{hint}</p> : null}
      <div className={classes.sectionBody}>{children}</div>
    </section>
  );
}

const fieldOptions = (fields: DatasetField[]) =>
  fields.map((f) => ({ value: f.key, label: f.label }));

const GROUP_LABELS = ['Grupla', 'İkinci gruplama', 'Üçüncü gruplama'];

/** Exactly what the server compares against: the username, or first + ' ' + last. */
function userValue(u: UserOption, kind: 'username' | 'name'): string {
  return kind === 'name' ? `${u.first_name ?? ''} ${u.last_name ?? ''}` : u.username;
}

/** A person column: pick from the user list instead of typing a name. */
function UserValue({
  kind,
  filter,
  onChange,
}: {
  kind: 'username' | 'name';
  filter: ReportFilter;
  onChange: (value: ReportFilter['value']) => void;
}) {
  // Everyone, departed staff too: old records still carry their names.
  const users = useUsers({ is_active: 'all' });
  const data: { value: string; label: string }[] = [];
  const seen = new Set<string>();
  for (const u of users.data ?? []) {
    const value = userValue(u, kind);
    if (!value.trim() || seen.has(value)) continue;
    seen.add(value);
    const name = `${u.first_name ?? ''} ${u.last_name ?? ''}`.trim() || u.username;
    const label = kind === 'name' ? name : `${name} (${u.username})`;
    data.push({ value, label: u.is_active === false ? `${label} · ayrıldı` : label });
  }
  const current = Array.isArray(filter.value) ? filter.value.map(String) : [];
  // A stored value no longer in the list still shows.
  for (const v of filter.op === 'in'
    ? current
    : typeof filter.value === 'string'
      ? [filter.value]
      : [])
    if (v && !seen.has(v)) data.push({ value: v, label: v });
  const placeholder = users.isPending ? 'Yükleniyor…' : 'Kişi seçin';
  return filter.op === 'in' ? (
    <MultiSelect
      size="xs"
      data={data}
      value={current}
      onChange={onChange}
      searchable
      placeholder={placeholder}
      aria-label="Kişiler"
    />
  ) : (
    <Select
      size="xs"
      data={data}
      value={typeof filter.value === 'string' && filter.value ? filter.value : null}
      onChange={(v) => onChange(v ?? '')}
      searchable
      placeholder={placeholder}
      aria-label="Kişi"
    />
  );
}

function FilterValue({
  field,
  filter,
  relative,
  onChange,
}: {
  field: DatasetField;
  filter: ReportFilter;
  relative: { value: string; label: string }[];
  onChange: (value: ReportFilter['value']) => void;
}) {
  if (filter.op === 'empty' || filter.op === 'not_empty') return null;
  if (field.user && filter.op !== 'contains')
    return <UserValue kind={field.user} filter={filter} onChange={onChange} />;
  const value = filter.value;
  if (field.type === 'choice' && field.options) {
    return filter.op === 'in' ? (
      <MultiSelect
        size="xs"
        data={field.options}
        value={Array.isArray(value) ? value.map(String) : []}
        onChange={onChange}
        placeholder="Seçin"
        aria-label="Değerler"
      />
    ) : (
      <Select
        size="xs"
        data={field.options}
        value={typeof value === 'string' ? value : null}
        onChange={(v) => onChange(v ?? '')}
        placeholder="Seçin"
        aria-label="Değer"
      />
    );
  }
  if (isDate(field)) {
    const text = typeof value === 'string' ? value : '';
    const isIso = /^\d{4}-\d{2}-\d{2}$/.test(text);
    const mode = isIso ? 'custom' : text;
    return (
      <div className={classes.dateValue}>
        <Select
          size="xs"
          data={[...relative, { value: 'custom', label: 'Tarih seç…' }]}
          value={mode || null}
          onChange={(v) =>
            onChange(v === 'custom' ? new Date().toISOString().slice(0, 10) : (v ?? ''))
          }
          placeholder="Gün"
          aria-label="Tarih"
        />
        {mode === 'custom' ? (
          <DateInput
            size="xs"
            value={text}
            onChange={(v) => onChange(v ?? '')}
            valueFormat="DD.MM.YYYY"
            aria-label="Tarih seç"
          />
        ) : null}
      </div>
    );
  }
  if (field.type === 'number' || field.type === 'ref') {
    return (
      <NumberInput
        size="xs"
        value={typeof value === 'number' ? value : ''}
        onChange={(v) => onChange(typeof v === 'number' ? v : '')}
        thousandSeparator="."
        decimalSeparator=","
        aria-label="Değer"
      />
    );
  }
  if (field.type === 'bool') {
    return (
      <SegmentedControl
        size="xs"
        data={[
          { value: 'true', label: 'Evet' },
          { value: 'false', label: 'Hayır' },
        ]}
        value={value === false ? 'false' : 'true'}
        onChange={(v) => onChange(v === 'true')}
      />
    );
  }
  return filter.op === 'in' ? (
    <TagsInput
      size="xs"
      value={Array.isArray(value) ? value.map(String) : []}
      onChange={onChange}
      placeholder="Yazıp Enter"
      aria-label="Değerler"
    />
  ) : (
    <TextInput
      size="xs"
      value={typeof value === 'string' ? value : ''}
      onChange={(e) => onChange(e.currentTarget.value)}
      aria-label="Değer"
    />
  );
}

export function ReportBuilder({
  editId,
  onDone,
  onCancel,
}: {
  editId: number | null;
  onDone: (id: number) => void;
  onCancel: () => void;
}) {
  const queryClient = useQueryClient();
  const catalog = useQuery(catalogQueryOptions());
  const existing = useQuery({ ...reportQueryOptions(editId ?? 0), enabled: editId !== null });
  // null until the user changes something: until then the draft is the stored
  // report, or a seeded one on the first dataset (derived, not copied by an effect).
  const [edited, setEdited] = useState<Draft | null>(null);
  const [saving, setSaving] = useState(false);

  const datasets = catalog.data?.datasets ?? [];
  const initial: Draft =
    editId !== null
      ? existing.data
        ? fromReport(existing.data)
        : emptyDraft()
      : datasets[0]
        ? seedFor({ ...emptyDraft(), dataset: datasets[0].name }, datasets[0])
        : emptyDraft();
  const draft = edited ?? initial;
  const ds: DatasetInfo | undefined = datasets.find((d) => d.name === draft.dataset);

  const update = (patch: Partial<Draft>, reseed = false) =>
    setEdited((current) => {
      const next = { ...(current ?? initial), ...patch };
      return reseed
        ? seedFor(
            next,
            datasets.find((x) => x.name === next.dataset),
          )
        : next;
    });

  const problem = draftProblem(draft, ds);
  const built = toDefinition(draft);
  const previewKey = problem ? '' : JSON.stringify(built);
  // Debounced, and identical drafts reuse the cached answer: typing does not
  // turn into a query per keystroke.
  const [debouncedKey] = useDebouncedValue(previewKey, PREVIEW_DEBOUNCE_MS);
  const preview = useQuery({
    queryKey: ['custom-reports', 'preview', debouncedKey],
    queryFn: ({ signal }) => {
      const parsed = JSON.parse(debouncedKey) as typeof built;
      return previewReport(parsed.definition, parsed.visual, signal);
    },
    enabled: Boolean(debouncedKey),
    staleTime: 5 * 60_000,
    gcTime: 5 * 60_000,
    retry: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  });

  const fields = ds?.fields ?? [];
  const outputs = fields.filter((f) => f.output);
  const groupable = fields.filter((f) => f.groupable);
  const dateFields = fields.filter((f) => isDate(f) && f.output);
  const numeric = fields.filter((f) => f.type === 'number');
  const fieldByKey = (key: string) => fields.find((f) => f.key === key);
  const money = currencyProblem(draft, ds);
  const relative = catalog.data?.relative_dates ?? [];
  const buckets = catalog.data?.buckets ?? [];

  // One option per distinct measure: Select refuses duplicate values.
  const measureKeys = draft.measures
    .map((m) => ({
      value: measureKey(m.fn, m.field),
      label: `${FN_LABEL[m.fn]}${m.field ? ` · ${fieldByKey(m.field)?.label ?? m.field}` : ''}`,
    }))
    .filter((o, i, all) => all.findIndex((x) => x.value === o.value) === i);
  const extraMeasure = nextMeasure(draft.measures, numeric);
  const groupSlots = maxGroups(draft.visual);
  const sortOptions =
    draft.mode === 'list'
      ? fieldOptions(outputs)
      : [
          ...measureKeys,
          ...draft.groupBy
            .filter((g) => g.field)
            .map((g) => ({
              value: g.bucket ? `${g.field}__${g.bucket}` : g.field,
              label: fieldByKey(g.field)?.label ?? g.field,
            })),
        ];

  const save = async () => {
    if (!draft.title.trim()) {
      notify.warning('Rapora bir ad verin.');
      return;
    }
    setSaving(true);
    try {
      const input = { title: draft.title.trim(), description: draft.description.trim(), ...built };
      const saved = editId !== null ? await updateReport(editId, input) : await createReport(input);
      queryClient.setQueryData(customReportKeys.detail(saved.id), saved);
      void queryClient.invalidateQueries({ queryKey: customReportKeys.lists() });
      void queryClient.invalidateQueries({ queryKey: customReportKeys.runs(saved.id) });
      notify.success(editId !== null ? 'Rapor güncellendi' : 'Rapor oluşturuldu');
      onDone(saved.id);
    } catch (error) {
      notify.error(error);
    } finally {
      setSaving(false);
    }
  };

  const previewError =
    preview.error instanceof ApiError
      ? preview.error.message
      : preview.isError
        ? 'Önizleme alınamadı.'
        : null;
  const title = draft.title.trim() || 'Yeni rapor';
  const chart = preview.data
    ? ReportChart({ result: preview.data, visual: built.visual, title })
    : null;

  if (editId !== null && existing.isError) {
    return (
      <>
        <PageHeader
          title="Raporu düzenle"
          icon="fas fa-pen"
          backTo="/general/my-reports"
          backLabel="Raporlarım"
        />
        <Panel>
          <div className={classes.state}>
            <FaIcon icon="fas fa-circle-exclamation" />
            <p>Rapor açılamadı ya da düzenleme yetkiniz yok.</p>
          </div>
        </Panel>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={editId !== null ? 'Raporu düzenle' : 'Yeni rapor'}
        subtitle="Veriyi, görünümü ve filtreleri seçin; sağda canlı önizleme. Kaydettiğiniz rapor her açılışta güncel veriyi okur."
        icon="fas fa-wand-magic-sparkles"
        backTo="/general/my-reports"
        backLabel="Raporlarım"
        actions={
          <>
            <Button variant="default" onClick={onCancel}>
              Vazgeç
            </Button>
            <Button
              leftSection={<FaIcon icon="fas fa-check" />}
              loading={saving}
              disabled={Boolean(problem)}
              onClick={save}
            >
              Kaydet
            </Button>
          </>
        }
      />

      <div className={classes.builder}>
        <div className={classes.config}>
          <Section step={1} title="Veri">
            <Select
              data={datasets.map((d) => ({ value: d.name, label: d.label }))}
              value={draft.dataset || null}
              onChange={(v) =>
                v &&
                update(
                  {
                    dataset: v,
                    columns: [],
                    filters: [],
                    groupBy: [],
                    measures: [{ fn: 'count' }],
                    sortBy: '',
                    gantt: { start: '', end: '', label: '' },
                  },
                  true,
                )
              }
              placeholder={catalog.isPending ? 'Yükleniyor…' : 'Veri kümesi seçin'}
              aria-label="Veri kümesi"
              allowDeselect={false}
              searchable
            />
          </Section>

          <Section step={2} title="Görünüm">
            <div className={classes.visualGrid} role="radiogroup" aria-label="Görünüm">
              {VISUAL_ORDER.map((type) => {
                const meta = VISUAL_META[type];
                const active = draft.visual === type;
                return (
                  <Tooltip key={type} label={meta.hint} openDelay={400}>
                    <UnstyledButton
                      role="radio"
                      aria-checked={active}
                      className={classes.visualTile}
                      data-active={active || undefined}
                      onClick={() =>
                        update({ visual: type, mode: modeFor(type, draft.mode) }, true)
                      }
                    >
                      <FaIcon icon={meta.icon} />
                      <span>{meta.label}</span>
                    </UnstyledButton>
                  </Tooltip>
                );
              })}
            </div>
            {draft.visual === 'table' ? (
              <SegmentedControl
                fullWidth
                size="xs"
                mt={10}
                data={[
                  { value: 'list', label: 'Kayıt listesi' },
                  { value: 'summary', label: 'Özet (gruplu)' },
                ]}
                value={draft.mode}
                onChange={(v) => update({ mode: v as Draft['mode'] }, true)}
              />
            ) : null}
          </Section>

          {draft.mode === 'list' && draft.visual === 'gantt' ? (
            <Section
              step={3}
              title="Gantt"
              hint="Her kayıt bir çubuk: başlangıçtan bitişe. İki tarihi de dolu olanlar çizilir."
            >
              <div className={classes.pair}>
                <Select
                  size="xs"
                  label="Başlangıç"
                  data={fieldOptions(dateFields)}
                  value={draft.gantt.start || null}
                  onChange={(v) => update({ gantt: { ...draft.gantt, start: v ?? '' } })}
                />
                <Select
                  size="xs"
                  label="Bitiş"
                  data={fieldOptions(dateFields)}
                  value={draft.gantt.end || null}
                  onChange={(v) => update({ gantt: { ...draft.gantt, end: v ?? '' } })}
                />
              </div>
              <div className={classes.pair}>
                <Select
                  size="xs"
                  label="Satır adı"
                  data={fieldOptions(outputs)}
                  value={draft.gantt.label || null}
                  onChange={(v) => update({ gantt: { ...draft.gantt, label: v ?? '' } })}
                />
                <Select
                  size="xs"
                  label="Alt satır"
                  clearable
                  data={fieldOptions(outputs)}
                  value={draft.gantt.sublabel || null}
                  onChange={(v) => update({ gantt: { ...draft.gantt, sublabel: v ?? undefined } })}
                />
              </div>
              <Select
                size="xs"
                label="Renk"
                clearable
                placeholder="Tek renk"
                data={fieldOptions(
                  fields.filter((f) => f.output && (f.type === 'choice' || f.type === 'text')),
                )}
                value={draft.gantt.color_by || null}
                onChange={(v) => update({ gantt: { ...draft.gantt, color_by: v ?? undefined } })}
              />
            </Section>
          ) : null}

          {draft.mode === 'list' ? (
            <Section
              step={draft.visual === 'gantt' ? 4 : 3}
              title={draft.visual === 'gantt' ? 'Tabloda da görünsün' : 'Sütunlar'}
              hint={`Seçtiğiniz sırayla gösterilir; en çok ${MAX_COLUMNS}.`}
            >
              <MultiSelect
                data={fieldOptions(outputs)}
                value={draft.columns}
                onChange={(v) => update({ columns: v.slice(0, MAX_COLUMNS) })}
                searchable
                placeholder="Sütun ekleyin"
                aria-label="Sütunlar"
                maxValues={MAX_COLUMNS}
              />
            </Section>
          ) : (
            <Section
              step={3}
              title={draft.visual === 'kpi' ? 'Göstergeler' : 'Gruplama ve ölçüler'}
            >
              {Array.from({ length: groupSlots }, (_, i) => i).map((i) => {
                const group = draft.groupBy[i];
                const field = group ? fieldByKey(group.field) : undefined;
                if (i > draft.groupBy.length) return null;
                const label =
                  i === 0 && draft.visual === 'line'
                    ? 'Zaman ekseni'
                    : i === 1 && draft.visual !== 'table'
                      ? 'Renklere ayır'
                      : GROUP_LABELS[i]!;
                if (!group) {
                  if (i === 0) return null;
                  return (
                    <Button
                      key={i}
                      size="xs"
                      variant="subtle"
                      leftSection={<FaIcon icon="fas fa-plus" />}
                      onClick={() => update({ groupBy: [...draft.groupBy, { field: '' }] })}
                    >
                      {i === 1 && draft.visual !== 'table'
                        ? 'Renklere ayır (ikinci gruplama)'
                        : label}
                    </Button>
                  );
                }
                // A field already grouped elsewhere (dates may repeat with another period).
                const taken = new Set(draft.groupBy.filter((_, j) => j !== i).map((g) => g.field));
                const options = (i === 0 && draft.visual === 'line' ? dateFields : groupable).map(
                  (f) => ({
                    value: f.key,
                    label: f.label,
                    disabled: taken.has(f.key) && !isDate(f),
                  }),
                );
                return (
                  <div key={i} className={classes.row}>
                    <Select
                      size="xs"
                      label={label}
                      data={options}
                      value={group?.field || null}
                      searchable
                      onChange={(v) => {
                        const f = fieldByKey(v ?? '');
                        const next = [...draft.groupBy];
                        next[i] = {
                          field: v ?? '',
                          ...(isDate(f) ? { bucket: (group?.bucket ?? 'month') as Bucket } : {}),
                        };
                        update({ groupBy: next });
                      }}
                    />
                    {isDate(field) ? (
                      <Select
                        size="xs"
                        label="Dönem"
                        w={110}
                        data={buckets}
                        value={group?.bucket ?? 'month'}
                        allowDeselect={false}
                        onChange={(v) => {
                          const next = [...draft.groupBy];
                          next[i] = { field: group!.field, bucket: (v ?? 'month') as Bucket };
                          update({ groupBy: next });
                        }}
                      />
                    ) : null}
                    {i > 0 ? (
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        className={classes.rowRemove}
                        aria-label="Gruplamayı kaldır"
                        onClick={() => update({ groupBy: draft.groupBy.filter((_, j) => j !== i) })}
                      >
                        <FaIcon icon="fas fa-xmark" />
                      </ActionIcon>
                    ) : null}
                  </div>
                );
              })}

              <div className={classes.subhead}>Ölçüler</div>
              {draft.measures.map((m, i) => {
                const choicesFor = (fn: MeasureFn) =>
                  fn === 'sum' || fn === 'avg' ? numeric : [...numeric, ...dateFields];
                const choices = choicesFor(m.fn);
                // The other measures: picking one of theirs again would duplicate it.
                const others = new Set(
                  draft.measures.filter((_, j) => j !== i).map((x) => measureKey(x.fn, x.field)),
                );
                return (
                  <div key={i} className={classes.row}>
                    <Select
                      size="xs"
                      w={120}
                      data={Object.entries(FN_LABEL).map(([value, label]) => ({
                        value,
                        label,
                        disabled: value === 'count' && others.has('count'),
                      }))}
                      value={m.fn}
                      allowDeselect={false}
                      aria-label="Ölçü"
                      onChange={(v) => {
                        const next = [...draft.measures];
                        const fn = (v ?? 'count') as MeasureFn;
                        const free = choicesFor(fn).filter(
                          (c) => !others.has(measureKey(fn, c.key)),
                        );
                        next[i] =
                          fn === 'count'
                            ? { fn }
                            : {
                                fn,
                                field: free.some((c) => c.key === m.field)
                                  ? m.field
                                  : (free[0]?.key ?? ''),
                              };
                        update({ measures: next }, true);
                      }}
                    />
                    {m.fn !== 'count' ? (
                      <Select
                        size="xs"
                        searchable
                        data={choices.map((f) => ({
                          value: f.key,
                          label: f.label,
                          disabled: others.has(measureKey(m.fn, f.key)),
                        }))}
                        value={m.field || null}
                        placeholder="Alan"
                        aria-label="Ölçü alanı"
                        onChange={(v) => {
                          const next = [...draft.measures];
                          next[i] = { fn: m.fn, field: v ?? '' };
                          update({ measures: next }, true);
                        }}
                      />
                    ) : (
                      <span className={classes.countText}>Kayıt sayısı</span>
                    )}
                    {draft.measures.length > 1 ? (
                      <ActionIcon
                        variant="subtle"
                        color="gray"
                        className={classes.rowRemove}
                        aria-label="Ölçüyü kaldır"
                        onClick={() =>
                          update({ measures: draft.measures.filter((_, j) => j !== i) }, true)
                        }
                      >
                        <FaIcon icon="fas fa-xmark" />
                      </ActionIcon>
                    ) : null}
                  </div>
                );
              })}
              {draft.measures.length < MAX_MEASURES && extraMeasure ? (
                <Button
                  size="xs"
                  variant="subtle"
                  leftSection={<FaIcon icon="fas fa-plus" />}
                  onClick={() => update({ measures: [...draft.measures, extraMeasure] }, true)}
                >
                  Ölçü ekle
                </Button>
              ) : null}
              {money ? (
                <div className={classes.warn}>
                  <FaIcon icon="fas fa-coins" />
                  <span>
                    <strong>{money.label}</strong> farklı para birimlerinde olabilir; birlikte
                    toplanamaz.
                    {money.eur ? ' Güncel kurla EUR karşılığını toplayabilirsiniz.' : null}
                  </span>
                  {money.eur ? (
                    <Button
                      size="compact-xs"
                      onClick={() => update({ measures: eurMeasures(draft.measures, money) }, true)}
                    >
                      EUR karşılığını kullan
                    </Button>
                  ) : null}
                  {draft.groupBy.length < groupSlots ? (
                    <Button
                      size="compact-xs"
                      variant="white"
                      onClick={() =>
                        update({ groupBy: [...draft.groupBy, { field: money.currency! }] })
                      }
                    >
                      Para birimine ayır
                    </Button>
                  ) : null}
                </div>
              ) : null}
              {draft.visual !== 'table' && draft.visual !== 'kpi' && measureKeys.length > 1 ? (
                <Select
                  size="xs"
                  label="Grafikte gösterilen"
                  data={measureKeys}
                  value={draft.chartMeasure}
                  allowDeselect={false}
                  onChange={(v) => update({ chartMeasure: v ?? 'count' })}
                />
              ) : null}
            </Section>
          )}

          <Section
            step={draft.visual === 'gantt' ? 5 : 4}
            title="Filtreler"
            hint="Tarihlerde “Bu ayın başı” gibi göreli günler seçerseniz rapor her açılışta güncel kalır."
          >
            {draft.filters.map((filter, i) => {
              const field = fieldByKey(filter.field);
              const ops = field?.operators ?? [];
              const opLabels = isDate(field) ? DATE_OP_LABEL : OP_LABEL;
              const set = (patch: Partial<ReportFilter>) => {
                const next = [...draft.filters];
                next[i] = { ...filter, ...patch };
                update({ filters: next });
              };
              return (
                <div key={i} className={classes.filterRow}>
                  <Select
                    size="xs"
                    data={fieldOptions(fields)}
                    value={filter.field || null}
                    searchable
                    placeholder="Alan"
                    aria-label="Filtre alanı"
                    onChange={(v) => {
                      const f = fieldByKey(v ?? '');
                      set({
                        field: v ?? '',
                        op: (f?.operators[0] ?? 'eq') as FilterOp,
                        value: undefined,
                      });
                    }}
                  />
                  <Select
                    size="xs"
                    data={ops.map((op) => ({ value: op, label: opLabels[op] ?? op }))}
                    value={filter.op}
                    allowDeselect={false}
                    aria-label="Koşul"
                    disabled={!field}
                    onChange={(v) =>
                      set({ op: (v ?? 'eq') as FilterOp, value: v === 'in' ? [] : undefined })
                    }
                  />
                  {field ? (
                    <FilterValue
                      field={field}
                      filter={filter}
                      relative={relative}
                      onChange={(value) => set({ value })}
                    />
                  ) : (
                    <span />
                  )}
                  <ActionIcon
                    variant="subtle"
                    color="gray"
                    aria-label="Filtreyi kaldır"
                    onClick={() => update({ filters: draft.filters.filter((_, j) => j !== i) })}
                  >
                    <FaIcon icon="fas fa-xmark" />
                  </ActionIcon>
                </div>
              );
            })}
            {draft.filters.length < MAX_FILTERS ? (
              <Button
                size="xs"
                variant="subtle"
                leftSection={<FaIcon icon="fas fa-filter" />}
                onClick={() => update({ filters: [...draft.filters, { field: '', op: 'eq' }] })}
              >
                Filtre ekle
              </Button>
            ) : null}
          </Section>

          <Section step={draft.visual === 'gantt' ? 6 : 5} title="Sıralama ve sınır">
            <div className={classes.pair}>
              <Select
                size="xs"
                label="Sırala"
                clearable
                placeholder="Varsayılan"
                data={sortOptions}
                value={draft.sortBy || null}
                onChange={(v) => update({ sortBy: v ?? '' })}
              />
              <SegmentedControl
                size="xs"
                mt={22}
                data={[
                  { value: 'desc', label: 'Azalan' },
                  { value: 'asc', label: 'Artan' },
                ]}
                value={draft.sortDir}
                onChange={(v) => update({ sortDir: v as 'asc' | 'desc' })}
              />
            </div>
            <NumberInput
              size="xs"
              label={draft.mode === 'list' ? 'Sayfa başına satır' : 'Gösterilecek grup'}
              placeholder="50"
              min={1}
              max={draft.mode === 'list' ? 100 : 200}
              clampBehavior="strict"
              value={draft.limit}
              onChange={(v) => update({ limit: typeof v === 'number' ? v : '' })}
              description={
                draft.mode === 'list'
                  ? 'En çok 100; kalanı sayfalarda.'
                  : 'En çok 200; en büyükler gösterilir.'
              }
            />
          </Section>

          <Section step={draft.visual === 'gantt' ? 7 : 6} title="Ad">
            <TextInput
              label="Rapor adı"
              required
              value={draft.title}
              maxLength={200}
              placeholder="Örn. Aylık kazanılan teklifler"
              onChange={(e) => update({ title: e.currentTarget.value })}
            />
            <Textarea
              label="Açıklama"
              autosize
              minRows={2}
              maxRows={5}
              value={draft.description}
              maxLength={2000}
              onChange={(e) => update({ description: e.currentTarget.value })}
            />
          </Section>
        </div>

        <div className={classes.previewCol}>
          <Panel
            title="Önizleme"
            icon="fas fa-eye"
            actions={
              preview.data ? (
                <span className={classes.age}>
                  {preview.data.total_matches.toLocaleString('tr-TR')} kayıt
                </span>
              ) : null
            }
          >
            {problem ? (
              <div className={classes.state} data-tone="muted">
                <FaIcon icon="fas fa-hand-pointer" />
                <p>{problem}</p>
              </div>
            ) : previewError ? (
              <div className={classes.state} data-tone="warn">
                <FaIcon icon="fas fa-triangle-exclamation" />
                <p>{previewError}</p>
              </div>
            ) : !preview.data ? (
              <div className={classes.loading}>Önizleme hazırlanıyor…</div>
            ) : (
              <div
                className={classes.previewBody}
                data-stale={preview.isFetching || previewKey !== debouncedKey || undefined}
              >
                {chart ? <div className={classes.chartBody}>{chart}</div> : null}
                {built.visual.type !== 'kpi' ? (
                  <div className={classes.previewTable}>
                    <ReportTable result={preview.data} page={1} />
                  </div>
                ) : null}
              </div>
            )}
          </Panel>
        </div>
      </div>
    </>
  );
}
