import { Select, Stack, Text, Textarea } from '@mantine/core';
import { useState, type FormEvent } from 'react';
import { useConfirmReturn } from '@/api/design/drawingQuality';
import type { DrawingReturn } from '@/api/projects/design';
import { FormModal, ModalSection, notify } from '@/ui';
import { apiErrorText } from './apiErrorText';
import { CAUSE_OPTIONS, DESIGN_ERROR, ERROR_TYPE_OPTIONS } from './returnCategories';

/**
 * An external reviewer confirms ("doğrula", never "onayla": on these screens
 * that word is the approval of a drawing) why a drawing came back, or corrects it. The
 * form opens on the value that counts now; the first value stays on record.
 */
export function ConfirmReturnModal({
  drawingReturn,
  onClose,
}: {
  drawingReturn: DrawingReturn;
  onClose: () => void;
}) {
  const confirmReturn = useConfirmReturn();
  const [cause, setCause] = useState(drawingReturn.effective_cause || '');
  const [errorType, setErrorType] = useState(drawingReturn.effective_error_type || '');
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ cause?: string; error_type?: string }>({});

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const missing: typeof errors = {};
    if (!cause) missing.cause = 'Neden türü seçilmelidir';
    if (cause === DESIGN_ERROR && !errorType) missing.error_type = 'Hata türü seçilmelidir';
    setErrors(missing);
    if (Object.keys(missing).length) return;
    try {
      await confirmReturn.mutateAsync({
        id: drawingReturn.id,
        cause,
        ...(cause === DESIGN_ERROR ? { error_type: errorType } : {}),
        ...(note.trim() ? { note: note.trim() } : {}),
      });
      notify.success('Neden kaydedildi');
      onClose();
    } catch (error) {
      console.error('Error confirming return:', error);
      notify.error(apiErrorText(error, 'Neden kaydedilirken hata oluştu'));
    }
  };

  return (
    <FormModal
      opened
      onClose={onClose}
      title="Nedeni Doğrula veya Düzelt"
      subtitle={[drawingReturn.job_order_no, drawingReturn.revision].filter(Boolean).join(' · ')}
      icon="fas fa-clipboard-check"
      size={560}
      submitLabel="Kaydet"
      submitting={confirmReturn.isPending}
      onSubmit={(event) => void submit(event)}
    >
      <ModalSection title="Geri Dönüş Nedeni" icon="fas fa-clipboard-check">
        <Stack gap="sm">
          <Text size="sm" c="dimmed">
            İlk seçilen: {drawingReturn.cause_display || 'Sınıflandırılmamış'}
            {drawingReturn.error_type_display ? ` · ${drawingReturn.error_type_display}` : ''}. İlk
            değer silinmez; yaptığınız değişiklik adınızla ve tarihle kaydedilir.
          </Text>
          <Select
            label="Neden Türü"
            withAsterisk
            placeholder="Seçin"
            data={CAUSE_OPTIONS}
            value={cause || null}
            error={errors.cause}
            allowDeselect={false}
            onChange={(value) => {
              setCause(value ?? '');
              if (value !== DESIGN_ERROR) setErrorType('');
              setErrors({});
            }}
          />
          {cause === DESIGN_ERROR ? (
            <Select
              label="Hata Türü"
              withAsterisk
              placeholder="Seçin"
              data={ERROR_TYPE_OPTIONS}
              value={errorType || null}
              error={errors.error_type}
              allowDeselect={false}
              onChange={(value) => {
                setErrorType(value ?? '');
                setErrors({});
              }}
            />
          ) : null}
          <Textarea
            label="Not"
            description="Opsiyonel"
            rows={2}
            value={note}
            onChange={(event) => setNote(event.currentTarget.value)}
          />
        </Stack>
      </ModalSection>
    </FormModal>
  );
}
