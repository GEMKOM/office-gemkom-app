import { Button, Collapse, Group, Loader, Text, Tooltip, UnstyledButton } from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import {
  supplierSuggestionsQueryOptions,
  type SuggestionOffer,
  type SuggestionTier,
  type SupplierSuggestion,
} from '@/api/procurement/talepLines';
import { formatCurrency, formatDate } from '@/lib/format';
import { SupplierStatusBadge } from '@/pages/procurement/suppliers/list/supplierBadges';
import { FaIcon, StatusBadge, type StatusFamily } from '@/ui';
import classes from './TalepPanel.module.css';

// "Önerilen Tedarikçiler": suppliers that quoted the same or similar material
// on earlier purchase requests (backend procurement/supplier_suggestions.py).

const TIER_COLORS: Record<SuggestionTier, StatusFamily> = {
  code: 'green',
  similar: 'blue',
  family: 'grey',
};
const TIER_HELP: Record<SuggestionTier, string> = {
  code: 'Aynı malzeme koduna teklif vermiş',
  similar: 'Aynı aile ve ölçüdeki benzer kodlara teklif vermiş',
  family: 'Aynı malzeme ailesine teklif vermiş',
};
const STATUS_COLORS: Record<string, StatusFamily> = {
  approved: 'green',
  rejected: 'red',
  submitted: 'yellow',
};
const SHOWN = 5;

function price(offer: SuggestionOffer) {
  return formatCurrency(offer.unit_price, offer.currency || 'TRY');
}

function OfferLine({ offer, talepCode }: { offer: SuggestionOffer; talepCode?: string | null }) {
  return (
    <Text size="xs" c="dimmed" className={classes.offerLine}>
      <strong className={classes.price}>{price(offer)}</strong>
      {offer.date ? ` · ${formatDate(offer.date)}` : ''}
      {' · '}
      <StatusBadge color={STATUS_COLORS[offer.pr_status] ?? 'grey'}>{offer.pr_status_label}</StatusBadge>
      {offer.ordered ? ' · siparişe döndü' : offer.recommended ? ' · seçildi' : ''}
      {offer.item_code && offer.item_code !== talepCode ? (
        <span className={classes.offerCode} title={offer.item_name || undefined}>
          {offer.item_code}
        </span>
      ) : null}
    </Text>
  );
}

function SuggestionCard({
  suggestion,
  total,
  codeOf,
  added,
  onAdd,
}: {
  suggestion: SupplierSuggestion;
  total: number;
  codeOf: (itemId: number) => string | undefined;
  added: boolean;
  onAdd: () => void;
}) {
  const [open, setOpen] = useState(false);
  const { supplier, last } = suggestion;
  const blacklisted = supplier.status === 'blacklisted';
  const facts = [
    total > 1 ? `${suggestion.matched_items}/${total} malzeme` : null,
    `${suggestion.times_used} talep`,
    suggestion.times_recommended ? `${suggestion.times_recommended} kez seçildi` : null,
  ].filter(Boolean);
  return (
    <div className={classes.suggestion} data-testid="supplier-suggestion">
      <Group justify="space-between" wrap="nowrap" gap={6} align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Group gap={6} wrap="wrap">
            <Text size="sm" fw={600} className={classes.suggestionName}>
              {supplier.name}
            </Text>
            <Tooltip label={TIER_HELP[suggestion.tier]} withinPortal>
              <span>
                <StatusBadge color={TIER_COLORS[suggestion.tier]}>{suggestion.tier_label}</StatusBadge>
              </span>
            </Tooltip>
            {supplier.status && supplier.status !== 'approved' ? <SupplierStatusBadge status={supplier.status} /> : null}
          </Group>
          <Text size="xs" c="dimmed">
            {facts.join(' · ')}
          </Text>
        </div>
        <Tooltip label={blacklisted ? 'Kara listedeki tedarikçi eklenemez' : added ? 'Talepte' : 'Talebe ekle'} withinPortal>
          <Button
            size="compact-xs"
            style={{ flexShrink: 0 }}
            variant={added ? 'light' : 'outline'}
            disabled={added || blacklisted}
            leftSection={<FaIcon icon={added ? 'fas fa-check' : 'fas fa-plus'} />}
            onClick={onAdd}
            aria-label={`${supplier.name} ekle`}
          >
            {added ? 'Eklendi' : 'Ekle'}
          </Button>
        </Tooltip>
      </Group>
      <Group gap={4} wrap="nowrap" mt={2}>
        <Text size="xs" c="dimmed">
          Son:
        </Text>
        <OfferLine offer={last} talepCode={codeOf(suggestion.matches[0]?.item_id ?? -1)} />
      </Group>
      {suggestion.matches.length > 1 ? (
        <>
          <UnstyledButton className={classes.more} onClick={() => setOpen((o) => !o)}>
            <i className={`fas fa-chevron-${open ? 'up' : 'down'}`} /> Malzeme bazında son fiyatlar
          </UnstyledButton>
          <Collapse expanded={open}>
            {suggestion.matches.map((m) => (
              <div key={m.item_id} className={classes.matchRow}>
                <span className={classes.offerCode}>{codeOf(m.item_id) ?? m.item_code}</span>
                <OfferLine offer={m} talepCode={codeOf(m.item_id)} />
              </div>
            ))}
          </Collapse>
        </>
      ) : null}
    </div>
  );
}

export function SupplierSuggestions({
  codes,
  addedNames,
  onAdd,
}: {
  /** Stock codes on the talep, in order. */
  codes: readonly string[];
  /** Suppliers already on the talep (by name, lower case). */
  addedNames: ReadonlySet<string>;
  onAdd: (suggestion: SupplierSuggestion) => void;
}) {
  const [all, setAll] = useState(false);
  const query = useQuery(supplierSuggestionsQueryOptions(codes));
  if (!codes.length) return null;
  const data = query.data;
  const items = data?.items ?? [];
  const codeOf = (id: number) => items.find((i) => i.id === id)?.code;
  const suppliers = data?.suppliers ?? [];
  const shown = all ? suppliers : suppliers.slice(0, SHOWN);
  return (
    <section className={classes.section} aria-label="Önerilen Tedarikçiler">
      <Group justify="space-between" mb={6}>
        <Text className={classes.sectionTitle}>
          <FaIcon icon="fas fa-lightbulb" /> Önerilen Tedarikçiler
          {query.isFetching ? <Loader size={12} ml={6} /> : null}
        </Text>
        <Tooltip
          multiline
          w={260}
          withinPortal
          label="Onaya gönderilmiş geçmiş taleplerdeki teklifler: önce aynı malzeme kodu, sonra aynı aile ve ölçüdeki benzer kodlar, sonra aynı aile. İptal edilen talepler sayılmaz."
        >
          <span className={classes.help}>
            <i className="fas fa-circle-info" />
          </span>
        </Tooltip>
      </Group>
      {query.isError ? (
        <Text size="xs" c="red">
          Öneriler yüklenemedi.
        </Text>
      ) : data && !suppliers.length ? (
        <Text size="xs" c="dimmed">
          Bu malzemeler için geçmiş teklif bulunamadı.
        </Text>
      ) : (
        shown.map((s) => (
          <SuggestionCard
            key={s.supplier.id}
            suggestion={s}
            total={items.length}
            codeOf={codeOf}
            added={addedNames.has(s.supplier.name.trim().toLocaleLowerCase('tr'))}
            onAdd={() => onAdd(s)}
          />
        ))
      )}
      {suppliers.length > SHOWN ? (
        <UnstyledButton className={classes.more} onClick={() => setAll((a) => !a)}>
          {all ? 'Daha az göster' : `Tümünü göster (${suppliers.length})`}
        </UnstyledButton>
      ) : null}
    </section>
  );
}
