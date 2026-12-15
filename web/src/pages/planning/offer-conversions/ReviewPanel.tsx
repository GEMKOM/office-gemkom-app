import {
  Alert,
  Badge,
  Button,
  Center,
  Grid,
  Group,
  Loader,
  SegmentedControl,
  Stack,
  Switch,
  Text,
  Textarea,
} from '@mantine/core';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import {
  addReviewComment,
  approveReview,
  previewReview,
  reviewKeys,
  REVIEW_STATUS_COLORS,
  REVIEW_STATUS_LABELS,
  requestConversion,
  reviewQueryOptions,
  sendBack,
  setCommentResolved,
  undoConversion,
  useInvalidateReviews,
  type MergeChoice,
  type PlanJob,
  type ReviewComment,
  type ReviewDetail,
  type ReviewKalem,
} from '@/api/sales/conversionReviews';
import { formatDate, formatDateTime } from '@/lib/format';
import { confirm, FaIcon, FormModal, notify, Panel, StatusBadge, errorMessage } from '@/ui';
import css from './OfferConversions.module.css';

// Teklif Dönüşüm Onayı (2026-12-15). Planning checks the job tree an offer
// will produce: it may fold a parent kalem without a price into its only
// child, comment on a kalem, send the offer back to sales or approve it
// (approval creates the İş Emirleri). Sales sees the same panel on the offer
// and fixes what planning asked for. Nothing here shows a price.

export type ReviewMode = 'planning' | 'sales';

const fail = (error: unknown, fallback: string) => notify.error(errorMessage(error, fallback));

/** A short text prompt (send back, undo, ask again). */
function NoteDialog({
  title,
  icon,
  label,
  required,
  submitLabel,
  onSubmit,
  onClose,
}: {
  title: string;
  icon: string;
  label: string;
  required?: boolean;
  submitLabel: string;
  onSubmit: (text: string) => Promise<void>;
  onClose: () => void;
}) {
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  return (
    <FormModal
      opened
      onClose={onClose}
      title={title}
      icon={icon}
      submitLabel={submitLabel}
      submitting={busy}
      submitDisabled={required && !text.trim()}
      onSubmit={(e) => {
        e.preventDefault();
        setBusy(true);
        onSubmit(text)
          .then(onClose)
          .catch(() => undefined)
          .finally(() => setBusy(false));
      }}
    >
      <Textarea
        label={label}
        rows={3}
        value={text}
        onChange={(e) => setText(e.currentTarget.value)}
        data-autofocus
      />
    </FormModal>
  );
}

function CommentLine({
  comment,
  onResolve,
}: {
  comment: ReviewComment;
  onResolve?: (resolved: boolean) => void;
}) {
  return (
    <div className={css.comment} data-resolved={comment.resolved || undefined}>
      <Group gap={6} wrap="nowrap" align="flex-start">
        <FaIcon icon="fas fa-comment" className={css.commentIcon} />
        <div style={{ flex: 1, minWidth: 0 }}>
          <Text size="sm" className={css.commentText}>
            {comment.text}
          </Text>
          <Text size="xs" c="dimmed">
            {comment.author_name} · {formatDateTime(comment.created_at)}
            {comment.round > 1 ? ` · ${comment.round}. tur` : ''}
          </Text>
        </div>
        {onResolve ? (
          <Button
            size="compact-xs"
            variant={comment.resolved ? 'default' : 'light'}
            color={comment.resolved ? 'gray' : 'green'}
            onClick={() => onResolve(!comment.resolved)}
          >
            {comment.resolved ? 'Geri aç' : 'Düzeltildi'}
          </Button>
        ) : null}
      </Group>
    </div>
  );
}

/** The kalemler as sales built them, each with its comments. */
function KalemTree({
  kalemler,
  comments,
  canComment,
  onComment,
  onResolve,
}: {
  kalemler: ReviewKalem[];
  comments: ReviewComment[];
  canComment: boolean;
  onComment: (itemId: number, text: string) => Promise<void>;
  onResolve: (comment: ReviewComment, resolved: boolean) => void;
}) {
  const [open, setOpen] = useState<number | null>(null);
  const [text, setText] = useState('');
  const byItem = useMemo(() => {
    const map = new Map<number, ReviewComment[]>();
    for (const c of comments) {
      if (c.kind !== 'comment' || c.item_id === null) continue;
      map.set(c.item_id, [...(map.get(c.item_id) ?? []), c]);
    }
    return map;
  }, [comments]);

  const row = (k: ReviewKalem, level: number) => {
    const notes = byItem.get(k.id) ?? [];
    const openNotes = notes.filter((c) => !c.resolved).length;
    return (
      <div key={k.id}>
        <div
          className={css.treeRow}
          style={{ paddingLeft: 8 + level * 22 }}
          data-flagged={openNotes ? true : undefined}
        >
          <div className={css.treeMain}>
            <Text size="sm" fw={600} span>
              {k.title || '-'}
            </Text>{' '}
            <Text size="sm" c="dimmed" span>
              ×{k.quantity}
            </Text>
            <div className={css.treeMeta}>
              {k.catalog_title ? <span>Katalog: {k.catalog_title}</span> : <span>+ alt kalem</span>}
              {k.has_price ? (
                <Badge size="xs" variant="light" color="teal">
                  Fiyatlı
                </Badge>
              ) : null}
              {k.weight_kg ? <span>{k.weight_kg} kg</span> : null}
            </div>
          </div>
          {canComment ? (
            <Button
              size="compact-xs"
              variant="subtle"
              leftSection={<FaIcon icon="fas fa-comment-medical" />}
              onClick={() => {
                setOpen(open === k.id ? null : k.id);
                setText('');
              }}
            >
              Yorum
            </Button>
          ) : null}
        </div>
        {notes.length || open === k.id ? (
          <div className={css.treeNotes} style={{ marginLeft: 8 + level * 22 }}>
            {notes.map((c) => (
              <CommentLine key={c.id} comment={c} onResolve={(r) => onResolve(c, r)} />
            ))}
            {open === k.id ? (
              <Group gap="xs" align="flex-end" mt={4}>
                <Textarea
                  style={{ flex: 1 }}
                  rows={1}
                  placeholder="Bu kalem nasıl olmalı?"
                  aria-label={`${k.title} için yorum`}
                  value={text}
                  onChange={(e) => setText(e.currentTarget.value)}
                />
                <Button
                  size="xs"
                  disabled={!text.trim()}
                  onClick={() =>
                    void onComment(k.id, text)
                      .then(() => {
                        setOpen(null);
                        setText('');
                      })
                      .catch(() => undefined)
                  }
                >
                  Ekle
                </Button>
              </Group>
            ) : null}
          </div>
        ) : null}
        {k.children.map((c) => row(c, level + 1))}
      </div>
    );
  };

  return <div className={css.tree}>{kalemler.map((k) => row(k, 0))}</div>;
}

/** The job orders the conversion will create, with planning's merge switches. */
function JobTree({
  plan,
  merges,
  editable,
  onMerge,
  onUnmerge,
  onTitle,
}: {
  plan: PlanJob[];
  merges: MergeChoice[];
  editable: boolean;
  onMerge: (parentItemId: number) => void;
  onUnmerge: (parentItemIds: number[]) => void;
  onTitle: (parentItemId: number, title: string) => void;
}) {
  const titleOf = new Map(merges.map((m) => [m.parent, m.title]));

  const row = (job: PlanJob, level: number) => {
    const merged = job.merged_from.length > 0;
    const top = job.merged_from[0];
    const suggestion = job.merge?.allowed && !merged;
    return (
      <div key={`${job.job_no}-${job.item_id ?? 'w'}`}>
        <div
          className={css.treeRow}
          style={{ paddingLeft: 8 + level * 22 }}
          data-suggest={suggestion || undefined}
          data-merged={merged || undefined}
        >
          <div className={css.treeMain}>
            <Text size="sm" ff="monospace" span c="dimmed">
              {job.job_no}
            </Text>{' '}
            <Text size="sm" fw={600} span>
              {job.title}
            </Text>{' '}
            <Text size="sm" c="dimmed" span>
              ×{job.quantity}
            </Text>
            <div className={css.treeMeta}>
              {job.is_wrapper ? <span>Gruplama (teklif adı)</span> : null}
              {job.catalog_title ? <span>Katalog: {job.catalog_title}</span> : null}
              {job.has_price ? (
                <Badge size="xs" variant="light" color="teal">
                  Fiyatlı kaleme bağlı
                </Badge>
              ) : null}
              {merged ? (
                <span>
                  Birleştirildi:{' '}
                  {job.merged_from.map((m) => `${m.title} ×${m.quantity}`).join(' → ')}
                </span>
              ) : null}
            </div>
            {merged && editable && top ? (
              <Group gap="xs" mt={4}>
                <SegmentedControl
                  size="xs"
                  value={titleOf.get(top.item_id) ? 'parent' : 'child'}
                  onChange={(v) => onTitle(top.item_id, v === 'parent' ? top.title : '')}
                  data={[
                    { value: 'child', label: `Ad: ${job.item_title}` },
                    { value: 'parent', label: `Ad: ${top.title}` },
                  ]}
                />
                <Button
                  size="compact-xs"
                  variant="subtle"
                  color="gray"
                  onClick={() => onUnmerge(job.merged_from.map((m) => m.item_id))}
                >
                  Ayır
                </Button>
              </Group>
            ) : null}
            {job.merge && !job.merge.allowed && !job.is_wrapper && job.children.length === 1 ? (
              <Text size="xs" c="dimmed" mt={2}>
                <FaIcon icon="fas fa-info-circle" /> Birleştirilemez: {job.merge.reason}
              </Text>
            ) : null}
          </div>
          {suggestion ? (
            editable ? (
              <Switch
                size="xs"
                label="Alt kalemle tek iş emri"
                checked={false}
                onChange={() => onMerge(job.merge!.parent_item_id)}
              />
            ) : (
              <Badge size="sm" color="yellow" variant="light">
                Tek alt kalem
              </Badge>
            )
          ) : null}
        </div>
        {job.children.map((c) => row(c, level + 1))}
      </div>
    );
  };

  return <div className={css.tree}>{plan.map((j) => row(j, 0))}</div>;
}

export function ReviewPanel({ offerId, mode }: { offerId: number; mode: ReviewMode }) {
  const query = useQuery(reviewQueryOptions(offerId));
  const invalidate = useInvalidateReviews();
  const [merges, setMerges] = useState<MergeChoice[] | null>(null);
  const [dialog, setDialog] = useState<'send-back' | 'undo' | 'request' | null>(null);
  const [general, setGeneral] = useState('');
  const [busy, setBusy] = useState(false);

  const data = query.data;
  const saved = data?.merges;
  const current = merges ?? saved ?? [];

  // Unsaved merges: the server builds the tree they make.
  const previewQuery = useQuery({
    queryKey: [...reviewKeys.detail(offerId), 'preview', merges],
    queryFn: () => previewReview(offerId, merges ?? []),
    enabled: merges !== null,
    placeholderData: keepPreviousData,
  });
  const preview: ReviewDetail | null = merges !== null ? (previewQuery.data ?? null) : null;

  if (!data) {
    return query.isError ? (
      <Alert color="red">{errorMessage(query.error, 'Dönüşüm bilgisi yüklenemedi')}</Alert>
    ) : (
      <Center py="xl">
        <Loader />
      </Center>
    );
  }

  const view = preview ?? data;
  const review = data.review;
  const status = review?.status;
  const planning = mode === 'planning' && data.can_review;
  const pendingForPlanning = planning && status === 'pending';
  const converted = Boolean(data.offer.converted_job_order);

  const run = async (work: () => Promise<unknown>, done: string, failText: string) => {
    setBusy(true);
    try {
      await work();
      notify.success(done);
      setMerges(null);
      await invalidate();
    } catch (error) {
      fail(error, failText);
      throw error;
    } finally {
      setBusy(false);
    }
  };

  const editMerges = (next: MergeChoice[]) => setMerges(next);
  const onMerge = (parent: number) => editMerges([...current, { parent, title: '' }]);
  const onUnmerge = (ids: number[]) => editMerges(current.filter((m) => !ids.includes(m.parent)));
  const onTitle = (parent: number, title: string) =>
    editMerges(current.map((m) => (m.parent === parent ? { ...m, title } : m)));

  const approve = async () => {
    const ok = await confirm({
      title: 'İş emirlerini oluştur',
      message: `${data.offer.offer_no} onaylansın ve sağdaki iş emirleri oluşturulsun mu?`,
      confirmLabel: 'Onayla ve oluştur',
      icon: 'fas fa-check',
    });
    if (!ok) return;
    await run(
      () => approveReview(offerId, current),
      'İş emirleri oluşturuldu',
      'Onaylanamadı',
    ).catch(() => undefined);
  };

  const history = data.comments.filter((c) => c.kind !== 'comment' || c.item_id === null);
  const openKalemNotes = data.comments.filter(
    (c) => c.kind === 'comment' && c.item_id !== null && !c.resolved,
  ).length;

  return (
    <Stack gap="md">
      <Group justify="space-between" align="flex-start">
        <div>
          <Group gap="xs">
            {review ? (
              <StatusBadge color={REVIEW_STATUS_COLORS[review.status]}>
                {REVIEW_STATUS_LABELS[review.status]}
              </StatusBadge>
            ) : (
              <StatusBadge color="grey">Planlamaya gönderilmedi</StatusBadge>
            )}
            {review && review.round > 1 ? (
              <Text size="xs" c="dimmed">
                {review.round}. tur
              </Text>
            ) : null}
          </Group>
          <Text size="sm" c="dimmed" mt={4}>
            {data.offer.customer_name} · Termin{' '}
            {formatDate(data.offer.delivery_date_requested) || '-'}
            {review?.requested_by_name ? ` · İsteyen ${review.requested_by_name}` : ''}
            {review?.decided_by_name ? ` · Planlama ${review.decided_by_name}` : ''}
          </Text>
        </div>
        <Group gap="xs">
          {pendingForPlanning ? (
            <>
              <Button
                color="red"
                variant="light"
                leftSection={<FaIcon icon="fas fa-reply" />}
                disabled={busy}
                onClick={() => setDialog('send-back')}
              >
                Satışa Geri Gönder
              </Button>
              <Button
                color="green"
                leftSection={<FaIcon icon="fas fa-check" />}
                loading={busy}
                disabled={Boolean(
                  view.plan_error || view.merge_problems.length || data.conversion_blockers.length,
                )}
                onClick={() => void approve()}
              >
                Onayla, İş Emirlerini Oluştur
              </Button>
            </>
          ) : null}
          {planning && converted ? (
            <Button
              color="orange"
              variant="light"
              leftSection={<FaIcon icon="fas fa-undo" />}
              disabled={busy || data.undo_blockers.length > 0}
              title={data.undo_blockers.join(' ')}
              onClick={() => setDialog('undo')}
            >
              Dönüşümü Geri Al
            </Button>
          ) : null}
          {mode === 'sales' && data.can_request && status === 'changes_requested' && !converted ? (
            <Button
              leftSection={<FaIcon icon="fas fa-paper-plane" />}
              disabled={busy}
              onClick={() => setDialog('request')}
            >
              Planlamaya Tekrar Gönder
            </Button>
          ) : null}
        </Group>
      </Group>

      {mode === 'sales' && status === 'changes_requested' ? (
        <Alert color="red" variant="light" icon={<FaIcon icon="fas fa-exclamation-circle" />}>
          Planlama düzeltme istedi
          {openKalemNotes ? ` (${openKalemNotes} kalemde açık yorum)` : ''}. Kalemler sekmesinde
          düzeltip "Düzeltildi" ile işaretleyin, sonra planlamaya tekrar gönderin. Yalnızca ad ve
          yapı değişirse teklif onayı korunur.
        </Alert>
      ) : null}
      {pendingForPlanning && view.merge_suggestion_count > 0 ? (
        <Alert color="yellow" variant="light" icon={<FaIcon icon="fas fa-lightbulb" />}>
          {view.merge_suggestion_count} iş emri tek bir alt kalem taşıyor. Gerekmiyorsa "Alt kalemle
          tek iş emri" ile birleştirin; fiyat ve ağırlık alt kalemden gelir, teklif değişmez.
        </Alert>
      ) : null}
      {data.conversion_blockers.length && !converted ? (
        <Alert color="orange" variant="light">
          {data.conversion_blockers.join(' ')}
        </Alert>
      ) : null}
      {view.merge_problems.length ? (
        <Alert color="red" variant="light">
          {view.merge_problems.join(' ')}
        </Alert>
      ) : null}
      {merges !== null ? (
        <Alert color="blue" variant="light">
          Birleştirmeler onayla birlikte kaydedilir.
          <Button size="compact-xs" variant="subtle" ml="xs" onClick={() => setMerges(null)}>
            Değişiklikleri bırak
          </Button>
        </Alert>
      ) : null}

      <Grid gap="md">
        <Grid.Col span={{ base: 12, md: 6 }}>
          <Panel title="Satışın Kalemleri" icon="fas fa-list">
            <KalemTree
              kalemler={data.kalemler}
              comments={data.comments}
              canComment={planning || mode === 'sales'}
              onComment={(itemId, text) =>
                run(
                  () => addReviewComment(offerId, text, itemId),
                  'Yorum eklendi',
                  'Yorum eklenemedi',
                )
              }
              onResolve={(c, resolved) =>
                void run(
                  () => setCommentResolved(offerId, c.id, resolved),
                  resolved ? 'Düzeltildi olarak işaretlendi' : 'Yorum yeniden açıldı',
                  'Kaydedilemedi',
                ).catch(() => undefined)
              }
            />
          </Panel>
        </Grid.Col>
        <Grid.Col span={{ base: 12, md: 6 }}>
          {converted ? (
            <Panel title="Oluşturulan İş Emirleri" icon="fas fa-sitemap">
              <div className={css.tree}>
                {data.jobs.map((j) => (
                  <div
                    key={j.job_no}
                    className={css.treeRow}
                    style={{ paddingLeft: 8 + (j.job_no.split('-').length - 2) * 22 }}
                  >
                    <div className={css.treeMain}>
                      <a
                        href={`/projects/project-tracking/?job_no=${encodeURIComponent(j.job_no)}`}
                      >
                        {j.job_no}
                      </a>{' '}
                      <Text size="sm" fw={600} span>
                        {j.title}
                      </Text>{' '}
                      <Text size="sm" c="dimmed" span>
                        ×{j.quantity} · {j.status_display}
                      </Text>
                    </div>
                  </div>
                ))}
              </div>
              {planning && data.undo_blockers.length ? (
                <Text size="xs" c="dimmed" mt="xs">
                  Geri alınamaz: {data.undo_blockers.join(' ')}
                </Text>
              ) : null}
            </Panel>
          ) : (
            <Panel title="Oluşacak İş Emirleri" icon="fas fa-sitemap">
              {view.plan_error ? (
                <Alert color="red">{view.plan_error}</Alert>
              ) : (
                <JobTree
                  plan={view.plan}
                  merges={current}
                  editable={pendingForPlanning && !busy}
                  onMerge={onMerge}
                  onUnmerge={onUnmerge}
                  onTitle={onTitle}
                />
              )}
            </Panel>
          )}
        </Grid.Col>
      </Grid>

      <Panel title="Notlar ve Geçmiş" icon="fas fa-history">
        <Stack gap={6}>
          {history.length ? (
            history.map((c) => (
              <div key={c.id} className={css.historyRow}>
                <Text size="xs" c="dimmed">
                  {formatDateTime(c.created_at)} · {c.author_name}
                </Text>
                <Text size="sm">
                  <strong>{c.kind === 'comment' ? 'Not' : c.kind_display}</strong>
                  {c.text ? `: ${c.text}` : ''}
                </Text>
              </div>
            ))
          ) : (
            <Text size="sm" c="dimmed">
              Henüz not yok.
            </Text>
          )}
          {review && (planning || mode === 'sales') ? (
            <Group gap="xs" align="flex-end">
              <Textarea
                style={{ flex: 1 }}
                rows={1}
                placeholder="Teklifin geneli için not…"
                aria-label="Genel not"
                value={general}
                onChange={(e) => setGeneral(e.currentTarget.value)}
              />
              <Button
                size="xs"
                disabled={!general.trim() || busy}
                onClick={() =>
                  void run(
                    () => addReviewComment(offerId, general, null),
                    'Not eklendi',
                    'Not eklenemedi',
                  )
                    .then(() => setGeneral(''))
                    .catch(() => undefined)
                }
              >
                Ekle
              </Button>
            </Group>
          ) : null}
        </Stack>
      </Panel>

      {dialog === 'send-back' ? (
        <NoteDialog
          title="Satışa Geri Gönder"
          icon="fas fa-reply"
          label="Ne düzeltilmeli? (kalem yorumlarına ek)"
          required={!openKalemNotes}
          submitLabel="Geri Gönder"
          onClose={() => setDialog(null)}
          onSubmit={(note) =>
            run(() => sendBack(offerId, note, current), 'Satışa geri gönderildi', 'Gönderilemedi')
          }
        />
      ) : null}
      {dialog === 'undo' ? (
        <NoteDialog
          title="Dönüşümü Geri Al"
          icon="fas fa-undo"
          label="Neden? Taslak iş emirleri silinir, teklif yeniden planlama onayı bekler."
          submitLabel="Geri Al"
          onClose={() => setDialog(null)}
          onSubmit={(reason) =>
            run(() => undoConversion(offerId, reason), 'Dönüşüm geri alındı', 'Geri alınamadı')
          }
        />
      ) : null}
      {dialog === 'request' ? (
        <NoteDialog
          title="Planlamaya Tekrar Gönder"
          icon="fas fa-paper-plane"
          label="Planlamaya not (ne düzelttiniz?)"
          submitLabel="Gönder"
          onClose={() => setDialog(null)}
          onSubmit={(note) =>
            run(() => requestConversion(offerId, note), 'Planlamaya gönderildi', 'Gönderilemedi')
          }
        />
      ) : null}
    </Stack>
  );
}
