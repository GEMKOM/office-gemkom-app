import { Button, Card, Group, Modal, Stack, Text } from '@mantine/core';
import { useMemo, type ReactNode, type Ref, type RefObject } from 'react';
import type { CurrencyRates } from '@/api/procurement/purchaseRequests';
import type { SupplierSuggestion } from '@/api/procurement/talepLines';
import {
  DataTable,
  FaIcon,
  ModalBody,
  ModalFooter,
  ModalHeader,
  modalClassNames,
  Panel,
  type CellEdit,
  type RowAction,
} from '@/ui';
import { ComparisonTable } from '../../shared/ComparisonTable';
import { itemColumns } from '../itemColumns';
import { comparisonData, type PrItem, type PrState, type PrSupplier, type RowMark } from '../model';
import { SupplierCards } from '../SupplierCards';
import { SupplierSuggestions } from './SupplierSuggestions';
import { TalepFields, type Touched } from './TalepFields';

// The talep at full width (Genişlet): its lines with inline editing, the
// suppliers' offers and the comparison, as the create page showed them
// before the line list took the page.

export interface TalepFullViewProps {
  state: PrState;
  update: (fn: (s: PrState) => PrState) => void;
  errors: Partial<Record<keyof Touched, string | undefined>>;
  touch: (key: keyof Touched) => void;
  titleRef?: Ref<HTMLInputElement>;
  comparisonRef: RefObject<HTMLDivElement | null>;
  rates: CurrencyRates | null;
  marks?: Record<string, RowMark>;
  submitting: boolean;
  savedLabel?: ReactNode;
  onCollapse: () => void;
  onSaveDraft: () => void;
  onShowDrafts: () => void;
  onSubmit: () => void;
  onCellEdit: (edit: CellEdit<PrItem>) => void;
  onRemoveItem: (item: PrItem) => void;
  onMerge: () => void;
  onClearItems: () => void;
  onAddSupplier: () => void;
  onOffer: (supplier: PrSupplier) => void;
  onEditSupplier: (supplier: PrSupplier) => void;
  onDeleteSupplier: (supplier: PrSupplier) => void;
  onClearSuppliers: () => void;
  onAddSuggested: (suggestion: SupplierSuggestion) => void;
  /** Teklif İste: the RFQ form, addressed to a supplier when one is given. */
  onRequestQuote?: (supplier?: PrSupplier) => void;
  /** Teklif Yükle: read a supplier's filled RFQ Excel into Teklif Gir. */
  onImportQuote?: (supplier?: PrSupplier) => void;
  /** Actions on the talep's planning lines (assign, attach to a PR, files). */
  lineActions?: ReactNode;
}

export function TalepFullView({ comparisonRef, titleRef, ...props }: TalepFullViewProps) {
  const { state } = props;
  const columns = useMemo(() => itemColumns(), []);
  const comparison = useMemo(() => comparisonData(state), [state]);
  const addedNames = new Set(state.suppliers.map((s) => s.name.trim().toLocaleLowerCase('tr')));
  const rowActions = (): RowAction<PrItem>[] => [
    { key: 'delete', label: 'Talepten çıkar', icon: 'fas fa-trash', color: 'danger', onClick: (r) => props.onRemoveItem(r) },
  ];
  return (
    <Modal
      opened
      onClose={props.onCollapse}
      fullScreen
      withCloseButton={false}
      classNames={modalClassNames}
      padding={0}
    >
      <ModalHeader
        title="Satın Alma Talebi Oluştur"
        subtitle={state.savedDraft?.title ? `Taslak: ${state.savedDraft.title}` : undefined}
        icon="fas fa-file-invoice"
        actions={
          <Button
            variant="default"
            size="xs"
            leftSection={<FaIcon icon="fas fa-down-left-and-up-right-to-center" />}
            onClick={props.onCollapse}
          >
            Panele Dön
          </Button>
        }
      />
      <ModalBody>
        <Stack gap="lg">
          <Panel title="Talep Detayları" icon="fas fa-edit">
            <TalepFields
              state={state}
              update={props.update}
              errors={props.errors}
              touch={props.touch}
              titleRef={titleRef}
            />
          </Panel>

          <DataTable
            columnsKey="procurement-talep-items"
            title="Malzeme Listesi"
            icon="fas fa-boxes"
            toolbar={
              <Group gap="xs">
                {props.lineActions}
                <Button size="xs" variant="outline" color="green" leftSection={<FaIcon icon="fas fa-object-group" />} onClick={props.onMerge}>
                  Birleştir
                </Button>
                <Button size="xs" variant="outline" color="red" leftSection={<FaIcon icon="fas fa-trash" />} onClick={props.onClearItems}>
                  Tüm Malzemeleri Sil
                </Button>
              </Group>
            }
            filters={
              <Text size="sm" c="dimmed">
                <i className="fas fa-info-circle" style={{ marginRight: 4 }} />
                Malzemeler planlama talebi kalemleri listesinden eklenir. Miktar, iş no ve açıklamaları düzenlemek için
                hücrelere tıklayabilirsiniz.
              </Text>
            }
            data={state.items}
            columns={columns}
            getRowId={(row) => row.id}
            onCellEdit={props.onCellEdit}
            rowActions={rowActions}
            emptyMessage="Henüz malzeme eklenmemiş."
          />

          <Panel
            title="Tedarikçi Teklifleri"
            icon="fas fa-handshake"
            actions={
              <Group gap="xs">
                {props.onRequestQuote ? (
                  <Button
                    size="xs"
                    variant="outline"
                    leftSection={<FaIcon icon="fas fa-envelope-open-text" />}
                    onClick={() => props.onRequestQuote?.()}
                  >
                    Teklif İste
                  </Button>
                ) : null}
                {props.onImportQuote && state.suppliers.length ? (
                  <Button
                    size="xs"
                    variant="outline"
                    leftSection={<FaIcon icon="fas fa-file-import" />}
                    onClick={() => props.onImportQuote?.()}
                  >
                    Teklif Yükle
                  </Button>
                ) : null}
                <Button size="xs" leftSection={<FaIcon icon="fas fa-plus" />} onClick={props.onAddSupplier}>
                  Tedarikçi Ekle
                </Button>
                <Button size="xs" variant="outline" color="red" leftSection={<FaIcon icon="fas fa-trash" />} onClick={props.onClearSuppliers}>
                  Tüm Tedarikçileri Sil
                </Button>
              </Group>
            }
          >
            <Stack gap="md">
              <SupplierCards
                suppliers={state.suppliers}
                offers={state.offers}
                onOffer={props.onOffer}
                onEdit={props.onEditSupplier}
                onDelete={props.onDeleteSupplier}
                onRequestQuote={props.onRequestQuote}
                onImportQuote={props.onImportQuote}
              />
              <div style={{ maxWidth: 720 }}>
                <SupplierSuggestions
                  codes={state.items.map((i) => i.code)}
                  addedNames={addedNames}
                  onAdd={props.onAddSuggested}
                />
              </div>
            </Stack>
          </Panel>

          <div ref={comparisonRef}>
            <Card padding="md" radius="md" withBorder>
              <ComparisonTable
                data={comparison}
                columns={['unitPrice', 'deliveryDays', 'originalTotal', 'recommendations']}
                rates={props.rates}
                showSummary
                rowMarks={props.marks}
                onRecommendationsChange={(recommendations) => props.update((s) => ({ ...s, recommendations }))}
              />
            </Card>
          </div>
        </Stack>
      </ModalBody>
      <ModalFooter>
        <Text size="sm" c="dimmed" mr="auto">
          {`${state.items.length} malzeme · ${state.suppliers.length} tedarikçi`}
          {props.savedLabel}
        </Text>
        <Button variant="default" leftSection={<FaIcon icon="fas fa-layer-group" />} onClick={props.onShowDrafts}>
          Taslakları Görüntüle
        </Button>
        <Button variant="default" leftSection={<FaIcon icon="fas fa-floppy-disk" />} onClick={props.onSaveDraft}>
          Taslak Kaydet
        </Button>
        <Button leftSection={<FaIcon icon="fas fa-paper-plane" />} loading={props.submitting} onClick={props.onSubmit}>
          {props.submitting ? 'Gönderiliyor...' : 'Gönder'}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
