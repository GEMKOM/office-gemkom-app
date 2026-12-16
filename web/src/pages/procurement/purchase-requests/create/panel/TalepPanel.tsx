import { ActionIcon, Badge, Button, Group, Menu, NumberInput, Text, Tooltip } from '@mantine/core';
import { useState, type ReactNode, type Ref } from 'react';
import type { SupplierSuggestion } from '@/api/procurement/talepLines';
import { formatQuantity } from '@/lib/format';
import { FaIcon } from '@/ui';
import { isValidFieldValue, pieceShareText, type PrItem, type PrState, type PrSupplier } from '../model';
import { SupplierSuggestions } from './SupplierSuggestions';
import { TalepFields, type Touched } from './TalepFields';
import classes from './TalepPanel.module.css';

// The talep being prepared, docked on the right of Talep Oluştur: the
// request fields, its lines, its suppliers and supplier suggestions. Offers
// and the comparison open in the full view (Genişlet).

export interface TalepPanelProps {
  state: PrState;
  update: (fn: (s: PrState) => PrState) => void;
  errors: Partial<Record<keyof Touched, string | undefined>>;
  touch: (key: keyof Touched) => void;
  titleRef?: Ref<HTMLInputElement>;
  submitting: boolean;
  savedLabel?: ReactNode;
  onExpand: () => void;
  onMinimize: () => void;
  onSaveDraft: () => void;
  onShowDrafts: () => void;
  onSubmit: () => void;
  onClear: () => void;
  onQuantity: (item: PrItem, quantity: number) => void;
  onRemoveItem: (item: PrItem) => void;
  onAddSupplier: () => void;
  onOffer: (supplier: PrSupplier) => void;
  onEditSupplier: (supplier: PrSupplier) => void;
  onDeleteSupplier: (supplier: PrSupplier) => void;
  onAddSuggested: (suggestion: SupplierSuggestion) => void;
  /** Teklif İste: the RFQ form, addressed to a supplier when one is given. */
  onRequestQuote?: (supplier?: PrSupplier) => void;
  /** Teklif Yükle: read a supplier's filled RFQ Excel into Teklif Gir. */
  onImportQuote?: (supplier?: PrSupplier) => void;
  /** Actions on the talep's planning lines (assign, attach to a PR, files). */
  lineActions?: ReactNode;
}

function ItemRow({
  item,
  onQuantity,
  onRemove,
}: {
  item: PrItem;
  onQuantity: (item: PrItem, quantity: number) => void;
  onRemove: (item: PrItem) => void;
}) {
  const [draft, setDraft] = useState<string | number>(item.quantity);
  const [shown, setShown] = useState(item.quantity);
  if (shown !== item.quantity) {
    setShown(item.quantity);
    setDraft(item.quantity);
  }
  const sized = pieceShareText(item);
  const merged = (item.allocations?.length ?? 0) > 0;
  const commit = () => {
    const n = typeof draft === 'number' ? draft : parseFloat(String(draft).replace(',', '.'));
    if (n === item.quantity) return;
    if (isValidFieldValue(item, 'quantity', n)) onQuantity(item, n);
    else setDraft(item.quantity);
  };
  return (
    <div className={classes.itemRow} data-testid="talep-item">
      <div className={classes.itemMain}>
        <Text size="xs" className={classes.itemCode}>
          {item.code}
        </Text>
        <Text size="sm" lineClamp={1} title={item.name}>
          {item.name}
        </Text>
        <Text size="xs" c="dimmed">
          {merged ? `${item.allocations!.length} iş no` : item.job_no || '-'}
        </Text>
      </div>
      <div className={classes.itemQty}>
        {sized || merged ? (
          <Text size="xs" ta="right" title={sized ? 'Tam parça alınır' : 'Birleştirilmiş satır: miktarı geniş görünümde düzenleyin'}>
            {sized ?? `${formatQuantity(item.quantity)} ${item.unit}`}
          </Text>
        ) : (
          <NumberInput
            size="xs"
            w={104}
            min={0}
            decimalScale={3}
            decimalSeparator=","
            hideControls
            aria-label={`${item.code} miktar`}
            value={draft}
            onChange={setDraft}
            onBlur={commit}
            onKeyDown={(e) => {
              if (e.key === 'Enter') commit();
            }}
            rightSection={
              <Text size="xs" c="dimmed" truncate>
                {item.unit}
              </Text>
            }
            rightSectionWidth={44}
          />
        )}
      </div>
      <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`${item.code} talepten çıkar`} onClick={() => onRemove(item)}>
        <i className="fas fa-xmark" />
      </ActionIcon>
    </div>
  );
}

export function TalepPanel(props: TalepPanelProps) {
  const { state } = props;
  const offered = (s: PrSupplier) => Object.keys(state.offers[s.id] ?? {}).length > 0;
  const addedNames = new Set(state.suppliers.map((s) => s.name.trim().toLocaleLowerCase('tr')));
  return (
    <aside className={classes.panel} aria-label="Talep Oluştur">
      <header className={classes.head}>
        <div>
          <Text className={classes.headTitle}>
            <FaIcon icon="fas fa-file-invoice" /> Talep Oluştur
          </Text>
          <Text size="xs" c="dimmed">
            {state.savedDraft?.title ? `Taslak: ${state.savedDraft.title}` : 'Seçtiğiniz kalemler buraya eklenir'}
            {props.savedLabel}
          </Text>
        </div>
        <Group gap={2} wrap="nowrap">
          <Tooltip label="Teklifler ve karşılaştırma için genişlet" withinPortal>
            <ActionIcon variant="subtle" color="gray" aria-label="Talebi genişlet" onClick={props.onExpand}>
              <i className="fas fa-up-right-and-down-left-from-center" />
            </ActionIcon>
          </Tooltip>
          <Tooltip label="Küçült" withinPortal>
            <ActionIcon variant="subtle" color="gray" aria-label="Talebi küçült" onClick={props.onMinimize}>
              <i className="fas fa-window-minimize" />
            </ActionIcon>
          </Tooltip>
          <Menu position="bottom-end" withinPortal shadow="md">
            <Menu.Target>
              <ActionIcon variant="subtle" color="gray" aria-label="Talep menüsü">
                <i className="fas fa-ellipsis-vertical" />
              </ActionIcon>
            </Menu.Target>
            <Menu.Dropdown>
              <Menu.Item leftSection={<i className="fas fa-layer-group" />} onClick={props.onShowDrafts}>
                Taslakları Görüntüle
              </Menu.Item>
              <Menu.Divider />
              <Menu.Item color="red" leftSection={<i className="fas fa-trash" />} onClick={props.onClear}>
                Talebi Temizle
              </Menu.Item>
            </Menu.Dropdown>
          </Menu>
        </Group>
      </header>

      <div className={classes.body} data-testid="talep-panel-body">
        <section className={classes.section}>
          <TalepFields
            compact
            state={state}
            update={props.update}
            errors={props.errors}
            touch={props.touch}
            titleRef={props.titleRef}
          />
        </section>

        <section className={classes.section} aria-label="Talepteki malzemeler">
          <Group justify="space-between" mb={6}>
            <Text className={classes.sectionTitle}>
              <FaIcon icon="fas fa-boxes" /> Malzemeler <Badge size="sm" variant="light">{state.items.length}</Badge>
            </Text>
            {props.lineActions}
          </Group>
          {state.items.length ? (
            state.items.map((item) => (
              <ItemRow key={item.id} item={item} onQuantity={props.onQuantity} onRemove={props.onRemoveItem} />
            ))
          ) : (
            <Text size="xs" c="dimmed">
              Soldaki listeden kalem seçin.
            </Text>
          )}
        </section>

        <section className={classes.section} aria-label="Tedarikçiler">
          <Group justify="space-between" mb={6}>
            <Text className={classes.sectionTitle}>
              <FaIcon icon="fas fa-handshake" /> Tedarikçiler <Badge size="sm" variant="light">{state.suppliers.length}</Badge>
            </Text>
            <Group gap={2} wrap="nowrap">
              {props.onRequestQuote ? (
                <Button
                  size="compact-xs"
                  variant="subtle"
                  leftSection={<FaIcon icon="fas fa-envelope-open-text" />}
                  onClick={() => props.onRequestQuote?.()}
                >
                  Teklif İste
                </Button>
              ) : null}
              <Button size="compact-xs" variant="subtle" leftSection={<FaIcon icon="fas fa-plus" />} onClick={props.onAddSupplier}>
                Tedarikçi Ekle
              </Button>
            </Group>
          </Group>
          {state.suppliers.map((s) => (
            <div key={s.id} className={classes.supplierRow} data-offer={offered(s) || undefined}>
              <i className={offered(s) ? 'fas fa-circle-check' : 'far fa-clock'} aria-hidden />
              <Text size="sm" lineClamp={1} style={{ flex: 1 }} title={s.name}>
                {s.name}
              </Text>
              <Button size="compact-xs" variant={offered(s) ? 'light' : 'outline'} onClick={() => props.onOffer(s)}>
                {offered(s) ? 'Teklif' : 'Teklif Gir'}
              </Button>
              <Menu position="bottom-end" withinPortal>
                <Menu.Target>
                  <ActionIcon variant="subtle" color="gray" size="sm" aria-label={`${s.name} menüsü`}>
                    <i className="fas fa-ellipsis-vertical" />
                  </ActionIcon>
                </Menu.Target>
                <Menu.Dropdown>
                  {props.onRequestQuote ? (
                    <Menu.Item leftSection={<i className="fas fa-envelope-open-text" />} onClick={() => props.onRequestQuote?.(s)}>
                      Teklif İste
                    </Menu.Item>
                  ) : null}
                  {props.onImportQuote ? (
                    <Menu.Item leftSection={<i className="fas fa-file-import" />} onClick={() => props.onImportQuote?.(s)}>
                      Teklif Yükle (Excel)
                    </Menu.Item>
                  ) : null}
                  <Menu.Item leftSection={<i className="fas fa-edit" />} onClick={() => props.onEditSupplier(s)}>
                    Düzenle
                  </Menu.Item>
                  <Menu.Item color="red" leftSection={<i className="fas fa-trash" />} onClick={() => props.onDeleteSupplier(s)}>
                    Sil
                  </Menu.Item>
                </Menu.Dropdown>
              </Menu>
            </div>
          ))}
          {state.suppliers.length && props.onImportQuote ? (
            <Button
              fullWidth
              size="xs"
              variant="subtle"
              mt={6}
              leftSection={<FaIcon icon="fas fa-file-import" />}
              onClick={() => props.onImportQuote?.()}
            >
              Doldurulmuş Teklifi Yükle (Excel)
            </Button>
          ) : null}
          {state.suppliers.length ? (
            <Button
              fullWidth
              size="xs"
              variant="light"
              mt={6}
              leftSection={<FaIcon icon="fas fa-scale-balanced" />}
              onClick={props.onExpand}
            >
              Teklifleri Karşılaştır
            </Button>
          ) : null}
        </section>

        <SupplierSuggestions
          codes={state.items.map((i) => i.code)}
          addedNames={addedNames}
          onAdd={props.onAddSuggested}
        />
      </div>

      <footer className={classes.foot}>
        <Button variant="default" size="sm" leftSection={<FaIcon icon="fas fa-floppy-disk" />} onClick={props.onSaveDraft}>
          Taslak Kaydet
        </Button>
        <Button size="sm" leftSection={<FaIcon icon="fas fa-paper-plane" />} loading={props.submitting} onClick={props.onSubmit}>
          {props.submitting ? 'Gönderiliyor...' : 'Gönder'}
        </Button>
      </footer>
    </aside>
  );
}

/** The minimized talep: a bar at the bottom right that opens the panel again. */
export function TalepDock({ state, onOpen }: { state: PrState; onOpen: () => void }) {
  return (
    <button type="button" className={classes.dock} onClick={onOpen} aria-label="Talebi aç">
      <i className="fas fa-file-invoice" aria-hidden />
      <span>
        <strong>Talep</strong>
        {` · ${state.items.length} malzeme · ${state.suppliers.length} tedarikçi`}
      </span>
      <i className="fas fa-chevron-up" aria-hidden />
    </button>
  );
}
