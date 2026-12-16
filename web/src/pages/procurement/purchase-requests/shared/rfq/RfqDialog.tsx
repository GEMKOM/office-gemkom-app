import {
  Alert,
  Button,
  Checkbox,
  Grid,
  Group,
  Modal,
  NativeSelect,
  NumberInput,
  SegmentedControl,
  Stack,
  Table,
  Text,
  Textarea,
  TextInput,
} from '@mantine/core';
import { useQuery } from '@tanstack/react-query';
import { useState, type ChangeEvent } from 'react';
import { activePaymentTermsQueryOptions } from '@/api/procurement/purchaseRequests';
import { supplierQueryOptions, type Supplier } from '@/api/procurement/suppliers';
import type { AuthUser } from '@/auth/authService';
import { addDaysIso, isoDate } from '@/lib/workdays';
import {
  FaIcon,
  ModalBody,
  ModalFooter,
  ModalHeader,
  modalClassNames,
  notify,
  Panel,
  PaperPrintCopy,
  usePaperPrint,
} from '@/ui';
import {
  rfqFileName,
  rfqNumber,
  rfqProblems,
  type RfqDoc,
  type RfqLine,
  type RfqParty,
  type RfqSource,
  type RfqSupplierOption,
} from './rfq';
import { exportRfqExcel } from './rfqExcel';
import classes from './Rfq.module.css';
import { RfqDocument, RfqPrintPage } from './RfqDocument';
import { defaultRfqTerms, type RfqLang } from './rfqTemplate';

// "Teklif İste": the buyer picks what goes to a supplier, adjusts it, and
// downloads the company's one RFQ template as Excel or prints it as PDF.
// Nothing here writes back to the talep or the request.

const PHONE_KEY = 'rfqBuyerPhone';
const RESPONSE_DAYS = 7;
const EMPTY_PARTY: RfqParty = { name: '', contact: '', phone: '', email: '' };

function readBuyer(): RfqDoc['buyer'] {
  let user: AuthUser | null = null;
  let phone = '';
  try {
    const raw = localStorage.getItem('user');
    user = raw ? (JSON.parse(raw) as AuthUser) : null;
    phone = localStorage.getItem(PHONE_KEY) ?? '';
  } catch {
    // Blocked storage.
  }
  const name =
    user?.first_name && user.last_name
      ? `${user.first_name} ${user.last_name}`
      : (user?.username ?? '');
  return { name, email: user?.email ?? '', phone };
}

function rememberPhone(phone: string) {
  try {
    localStorage.setItem(PHONE_KEY, phone);
  } catch {
    // Blocked storage.
  }
}

function partyOf(option: RfqSupplierOption | undefined): RfqParty {
  if (!option) return EMPTY_PARTY;
  return { name: option.name, contact: option.contact, phone: option.phone, email: option.email };
}

/** Blank fields take the supplier card's values; what the buyer typed stays. */
function fillFrom(
  party: RfqParty,
  supplier: Supplier,
  touched: ReadonlySet<keyof RfqParty>,
): RfqParty {
  return {
    name: touched.has('name') ? party.name : party.name || supplier.name || '',
    contact: touched.has('contact')
      ? party.contact
      : party.contact || supplier.contact_person || '',
    phone: touched.has('phone') ? party.phone : party.phone || supplier.phone || '',
    email: touched.has('email') ? party.email : party.email || supplier.email || '',
  };
}

function paymentTermsName(
  supplier: Supplier | undefined,
  option: RfqSupplierOption | undefined,
  active: { id: number; name: string }[],
): string | null {
  if (supplier?.payment_terms_name) return supplier.payment_terms_name;
  const ref = supplier?.default_payment_terms ?? option?.paymentTermsId;
  if (ref && typeof ref === 'object') return ref.name ?? null;
  if (ref === null || ref === undefined || ref === '') return null;
  return active.find((t) => String(t.id) === String(ref))?.name ?? null;
}

export interface RfqDialogProps {
  source: RfqSource;
  /** Address the RFQ to this supplier (its key in source.suppliers). */
  initialSupplierKey?: string | null;
  onClose: () => void;
}

export function RfqDialog({ source, initialSupplierKey, onClose }: RfqDialogProps) {
  const [today] = useState(() => isoDate(new Date()));
  const [lang, setLang] = useState<RfqLang>('tr');
  const [supplierKey, setSupplierKey] = useState(
    () => source.suppliers.find((s) => s.key === initialSupplierKey)?.key ?? '',
  );
  const option = source.suppliers.find((s) => s.key === supplierKey);
  const [party, setParty] = useState<RfqParty>(() => partyOf(option));
  const [number, setNumber] = useState(() => rfqNumber(source));
  const [responseDue, setResponseDue] = useState(() => addDaysIso(today, RESPONSE_DAYS));
  const [neededDate, setNeededDate] = useState(source.neededDate);
  const [buyer, setBuyer] = useState(readBuyer);
  const [notes, setNotes] = useState('');
  const [customTerms, setCustomTerms] = useState<string | null>(null);
  const [lines, setLines] = useState<(Omit<RfqLine, 'quantity'> & { quantity: number | string })[]>(
    () => source.lines.map((l) => ({ ...l })),
  );

  const [touchedPartyFields, setTouchedPartyFields] = useState<Set<keyof RfqParty>>(new Set());

  const numericQuantity = (v: number | string): number =>
    typeof v === 'number' ? v : parseFloat(String(v).replace(',', '.')) || 0;

  const supplierId = option?.supplierId ?? null;
  const detail = useQuery({
    ...supplierQueryOptions(supplierId ?? 0),
    enabled: supplierId !== null && supplierId !== '',
  });
  const activeTerms = useQuery(activePaymentTermsQueryOptions()).data ?? [];
  // The supplier card fills what the talep did not carry, once per supplier.
  const [filledFor, setFilledFor] = useState<string | null>(null);
  if (detail.data && option && filledFor !== option.key) {
    setFilledFor(option.key);
    setParty((p) => fillFrom(p, detail.data, touchedPartyFields));
  }
  const supplierCard = option && detail.data ? detail.data : undefined;
  const terms =
    customTerms ?? defaultRfqTerms(lang, paymentTermsName(supplierCard, option, activeTerms));

  const selectedCount = lines.filter((l) => l.selected).length;
  const allSelected = selectedCount === lines.length && lines.length > 0;

  const doc: RfqDoc = {
    lang,
    number: number.trim(),
    date: today,
    responseDue,
    neededDate,
    requestNumber: source.requestNumber ?? '',
    buyer,
    supplier: party,
    supplierKey: option?.key,
    notes,
    terms,
    lines: lines
      .filter((l) => l.selected)
      .map((l) => ({ ...l, quantity: numericQuantity(l.quantity) })),
  };
  const { printing, print } = usePaperPrint(rfqFileName(doc));

  const pickSupplier = (key: string) => {
    setSupplierKey(key);
    setFilledFor(null);
    setParty(partyOf(source.suppliers.find((s) => s.key === key)));
    setTouchedPartyFields(new Set());
  };
  type EditableLine = Omit<RfqLine, 'quantity'> & { quantity: number | string };
  const setLine = (key: string, patch: Partial<EditableLine>) =>
    setLines((prev) => prev.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  // Lines still on the request's date follow a new header date.
  const changeNeededDate = (value: string) => {
    setLines((prev) =>
      prev.map((l) => (l.neededDate === neededDate ? { ...l, neededDate: value } : l)),
    );
    setNeededDate(value);
  };

  const ready = (): boolean => {
    const numericLines = lines.map((l) => ({ ...l, quantity: numericQuantity(l.quantity) }));
    const problems = rfqProblems(numericLines);
    if (!number.trim()) problems.unshift('Teklif isteme numarası boş olamaz.');
    if (problems.length) {
      notify.warning(
        <>
          {problems.slice(0, 5).map((p) => (
            <div key={p}>{p}</div>
          ))}
        </>,
      );
      return false;
    }
    if (buyer.phone) rememberPhone(buyer.phone);
    return true;
  };
  const downloadExcel = async () => {
    if (!ready()) return;
    try {
      await exportRfqExcel(doc);
    } catch (error) {
      notify.error(`Excel oluşturulamadı: ${(error as Error).message}`);
    }
  };
  const printPdf = () => {
    if (ready()) print();
  };

  const party$ = (key: keyof RfqParty) => ({
    value: party[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.currentTarget.value;
      setParty((p) => ({ ...p, [key]: value }));
      setTouchedPartyFields((prev) => new Set(prev).add(key));
    },
  });
  const buyer$ = (key: keyof RfqDoc['buyer']) => ({
    value: buyer[key],
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const value = e.currentTarget.value;
      setBuyer((b) => ({ ...b, [key]: value }));
    },
  });

  return (
    <>
      <Modal
        opened
        onClose={onClose}
        size="90rem"
        withCloseButton={false}
        classNames={modalClassNames}
        padding={0}
      >
        <ModalHeader
          title="Teklif İste"
          subtitle="Tedarikçiye gönderilecek teklif isteme formu. Buradaki değişiklikler talebi değiştirmez."
          icon="fas fa-envelope-open-text"
          actions={
            <SegmentedControl
              size="xs"
              aria-label="Form dili"
              value={lang}
              onChange={(v) => setLang(v as RfqLang)}
              data={[
                { value: 'tr', label: 'Türkçe' },
                { value: 'en', label: 'English' },
              ]}
            />
          }
        />
        <ModalBody>
          <Stack gap="md">
            <Grid gap="md">
              <Grid.Col span={{ base: 12, lg: 6 }}>
                <Panel title="Tedarikçi" icon="fas fa-handshake">
                  <Grid gap="xs">
                    <Grid.Col span={12}>
                      <NativeSelect
                        size="xs"
                        label="Talepteki tedarikçi"
                        value={supplierKey}
                        onChange={(e) => pickSupplier(e.currentTarget.value)}
                        data={[
                          {
                            value: '',
                            label: source.suppliers.length
                              ? 'Seçilmedi (elle yazın)'
                              : 'Talepte tedarikçi yok (elle yazın)',
                          },
                          ...source.suppliers.map((s) => ({ value: s.key, label: s.name })),
                        ]}
                      />
                    </Grid.Col>
                    <Grid.Col span={6}>
                      <TextInput size="xs" label="Firma" {...party$('name')} />
                    </Grid.Col>
                    <Grid.Col span={6}>
                      <TextInput size="xs" label="İletişim kişisi" {...party$('contact')} />
                    </Grid.Col>
                    <Grid.Col span={6}>
                      <TextInput size="xs" label="Firma telefonu" {...party$('phone')} />
                    </Grid.Col>
                    <Grid.Col span={6}>
                      <TextInput size="xs" label="Firma e-postası" {...party$('email')} />
                    </Grid.Col>
                  </Grid>
                </Panel>
              </Grid.Col>
              <Grid.Col span={{ base: 12, lg: 6 }}>
                <Panel title="Form" icon="fas fa-file-signature">
                  <Grid gap="xs">
                    <Grid.Col span={6}>
                      <TextInput
                        size="xs"
                        label="Teklif isteme no"
                        value={number}
                        onChange={(e) => setNumber(e.currentTarget.value)}
                      />
                    </Grid.Col>
                    <Grid.Col span={3}>
                      <TextInput
                        size="xs"
                        type="date"
                        label="Son teklif tarihi"
                        value={responseDue}
                        onChange={(e) => setResponseDue(e.currentTarget.value)}
                      />
                    </Grid.Col>
                    <Grid.Col span={3}>
                      <TextInput
                        size="xs"
                        type="date"
                        label="İstenen teslim"
                        value={neededDate}
                        onChange={(e) => changeNeededDate(e.currentTarget.value)}
                      />
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <TextInput size="xs" label="Satın almacı" {...buyer$('name')} />
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <TextInput size="xs" label="Satın almacı e-postası" {...buyer$('email')} />
                    </Grid.Col>
                    <Grid.Col span={4}>
                      <TextInput
                        size="xs"
                        label="Satın almacı telefonu"
                        placeholder="Bir kez yazın, hatırlanır"
                        {...buyer$('phone')}
                      />
                    </Grid.Col>
                  </Grid>
                </Panel>
              </Grid.Col>
            </Grid>

            <Panel
              title={`Kalemler · ${selectedCount} / ${lines.length} seçili`}
              icon="fas fa-boxes"
            >
              <Table.ScrollContainer minWidth={1000}>
                <Table
                  className={classes.lines}
                  verticalSpacing={4}
                  aria-label="Teklif istenecek kalemler"
                >
                  <Table.Thead>
                    <Table.Tr>
                      <Table.Th w={36}>
                        <Checkbox
                          size="xs"
                          aria-label="Tümünü seç"
                          checked={allSelected}
                          indeterminate={selectedCount > 0 && !allSelected}
                          onChange={() =>
                            setLines((prev) => prev.map((l) => ({ ...l, selected: !allSelected })))
                          }
                        />
                      </Table.Th>
                      <Table.Th>Kod</Table.Th>
                      <Table.Th miw={200}>Malzeme</Table.Th>
                      <Table.Th miw={240}>Teknik özellik / ölçü</Table.Th>
                      <Table.Th w={120}>Miktar</Table.Th>
                      <Table.Th w={80}>Birim</Table.Th>
                      <Table.Th w={140}>İstenen teslim</Table.Th>
                      <Table.Th miw={160}>Not</Table.Th>
                    </Table.Tr>
                  </Table.Thead>
                  <Table.Tbody>
                    {lines.map((line) => (
                      <Table.Tr
                        key={line.key}
                        data-off={line.selected ? undefined : true}
                        data-testid="rfq-line"
                      >
                        <Table.Td>
                          <Checkbox
                            size="xs"
                            mt={6}
                            aria-label={`${line.code} teklife dahil`}
                            checked={line.selected}
                            onChange={(e) =>
                              setLine(line.key, { selected: e.currentTarget.checked })
                            }
                          />
                        </Table.Td>
                        <Table.Td className={classes.lineCode}>{line.code}</Table.Td>
                        <Table.Td>
                          <TextInput
                            size="xs"
                            aria-label={`${line.code} malzeme`}
                            value={line.name}
                            onChange={(e) => setLine(line.key, { name: e.currentTarget.value })}
                          />
                        </Table.Td>
                        <Table.Td>
                          <Textarea
                            size="xs"
                            rows={2}
                            aria-label={`${line.code} teknik özellik`}
                            value={line.specs}
                            onChange={(e) => setLine(line.key, { specs: e.currentTarget.value })}
                          />
                        </Table.Td>
                        <Table.Td>
                          <NumberInput
                            size="xs"
                            min={0}
                            decimalScale={3}
                            decimalSeparator=","
                            hideControls
                            aria-label={`${line.code} miktar`}
                            value={line.quantity}
                            onChange={(v) => setLine(line.key, { quantity: v })}
                          />
                        </Table.Td>
                        <Table.Td>
                          <TextInput
                            size="xs"
                            aria-label={`${line.code} birim`}
                            value={line.unit}
                            onChange={(e) => setLine(line.key, { unit: e.currentTarget.value })}
                          />
                        </Table.Td>
                        <Table.Td>
                          <TextInput
                            size="xs"
                            type="date"
                            aria-label={`${line.code} istenen teslim`}
                            value={line.neededDate}
                            onChange={(e) =>
                              setLine(line.key, { neededDate: e.currentTarget.value })
                            }
                          />
                        </Table.Td>
                        <Table.Td>
                          <TextInput
                            size="xs"
                            aria-label={`${line.code} not`}
                            value={line.note}
                            onChange={(e) => setLine(line.key, { note: e.currentTarget.value })}
                          />
                        </Table.Td>
                      </Table.Tr>
                    ))}
                  </Table.Tbody>
                </Table>
              </Table.ScrollContainer>
            </Panel>

            <Grid gap="md">
              <Grid.Col span={{ base: 12, lg: 5 }}>
                <Textarea
                  label="Notlar"
                  description="Forma olduğu gibi yazılır."
                  rows={6}
                  value={notes}
                  onChange={(e) => setNotes(e.currentTarget.value)}
                />
              </Grid.Col>
              <Grid.Col span={{ base: 12, lg: 7 }}>
                <Textarea
                  label={
                    <Group gap="xs" component="span">
                      Şartlar
                      {customTerms !== null ? (
                        <Button
                          size="compact-xs"
                          variant="subtle"
                          onClick={() => setCustomTerms(null)}
                        >
                          Standart şartlara dön
                        </Button>
                      ) : null}
                    </Group>
                  }
                  description="Her satır bir madde. Standart şartlar tüm satın almacılar için aynıdır; bu formda değiştirebilirsiniz."
                  rows={6}
                  value={terms}
                  onChange={(e) => setCustomTerms(e.currentTarget.value)}
                />
              </Grid.Col>
            </Grid>

            {lines.some((l) => l.selected && !(numericQuantity(l.quantity) > 0)) ? (
              <Alert color="yellow" p="xs">
                Seçili kalemlerden birinin miktarı sıfır. Göndermeden önce miktarı girin ya da
                kalemi çıkarın.
              </Alert>
            ) : null}
          </Stack>
        </ModalBody>
        <ModalFooter>
          <Text size="sm" c="dimmed" mr="auto">
            {`${selectedCount} kalem forma yazılacak`}
          </Text>
          <Button variant="default" leftSection={<FaIcon icon="fas fa-times" />} onClick={onClose}>
            Kapat
          </Button>
          <Button
            variant="outline"
            color="green"
            leftSection={<FaIcon icon="fas fa-file-excel" />}
            disabled={!selectedCount}
            onClick={() => void downloadExcel()}
          >
            Excel İndir
          </Button>
          <Button
            leftSection={<FaIcon icon="fas fa-file-pdf" />}
            disabled={!selectedCount}
            onClick={printPdf}
          >
            PDF / Yazdır
          </Button>
        </ModalFooter>
      </Modal>

      {printing ? (
        <PaperPrintCopy>
          <RfqPrintPage />
          <RfqDocument doc={doc} />
        </PaperPrintCopy>
      ) : null}
    </>
  );
}
