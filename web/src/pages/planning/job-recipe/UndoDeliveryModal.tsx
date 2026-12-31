import { Alert, Stack, Text, Textarea } from '@mantine/core';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import {
  jobRecipeKeys,
  undoDelivery,
  type RecipeLine,
  type RecipeReceipt,
} from '@/api/planning/jobRecipe';
import { planningItemKeys } from '@/api/planning/planningItems';
import { purchaseOrderKeys } from '@/api/procurement/purchaseOrders';
import { stockKeys } from '@/api/procurement/stock';
import { countErrorMessage } from '@/api/warehouse/counts';
import { receiptKeys } from '@/api/warehouse/goodsReceipts';
import { jobPartsKeys } from '@/api/warehouse/jobParts';
import { pieceKeys } from '@/api/warehouse/pieces';
import { formatDate } from '@/lib/format';
import { FormModal, notify } from '@/ui';
import { qtyText } from './recipeShared';

// "Teslimatı Geri Al": a Teslim Al booked by mistake (the material never came,
// or the wrong line was picked) is taken back. The backend refuses when the
// material was handed out, moved or used, and keeps who did it and why.

const STOCK_TEXT: Record<NonNullable<RecipeReceipt['stock']>, string> = {
  back: 'Bu teslimatla stoğa giren miktar stoktan düşülecek.',
  unchanged:
    'Bu teslimatın stok hareketi yok: yalnızca "teslim alındı" işareti kalkar, stok miktarı değişmez. ' +
    'Malzeme işin stoğunda görünüyorsa sayımla düzeltilmelidir.',
  pieces: 'Sacları / boyları parça stoğunda: bu teslimat buradan geri alınamaz.',
  none: 'Bu kart stokta tutulmuyor: yalnızca "teslim alındı" işareti kalkar.',
};

export function UndoDeliveryModal({
  row,
  receipt,
  onClose,
}: {
  row: RecipeLine;
  receipt: RecipeReceipt;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [reason, setReason] = useState('');
  const undo = useMutation({
    mutationFn: () => undoDelivery(row.planning_item_id!, receipt.delivery_id!, reason.trim()),
    onSuccess: () => {
      notify.success('Teslimat geri alındı');
      onClose();
    },
    // After a refusal too: someone else may have taken it back already.
    onSettled: () => {
      for (const queryKey of [
        jobRecipeKeys.all,
        planningItemKeys.all,
        purchaseOrderKeys.all,
        stockKeys.all,
        pieceKeys.all,
        jobPartsKeys.all,
        receiptKeys.all,
      ]) {
        void queryClient.invalidateQueries({ queryKey });
      }
    },
  });
  return (
    <FormModal
      opened
      onClose={onClose}
      title="Teslimatı Geri Al"
      subtitle={`${row.job_no} · ${row.description || row.item.name}`}
      icon="fas fa-undo"
      size="md"
      submitLabel="Geri Al"
      submitIcon="fas fa-undo"
      cancelLabel="Vazgeç"
      submitDisabled={!reason.trim()}
      submitting={undo.isPending}
      error={undo.error ? countErrorMessage(undo.error, 'Teslimat geri alınamadı') : undefined}
      onSubmit={(event) => {
        event.preventDefault();
        if (reason.trim() && !undo.isPending) undo.mutate();
      }}
    >
      <Stack gap="sm">
        <Text size="sm">
          {receipt.date ? `${formatDate(receipt.date)} tarihinde ` : ''}
          {receipt.by ? `${receipt.by} tarafından ` : ''}teslim alınan{' '}
          <strong>{qtyText(receipt.quantity, row.item.unit)}</strong> geri alınacak ve yeniden
          bekleniyor görünecek.
        </Text>
        {receipt.stock ? (
          <Alert color={receipt.stock === 'back' ? 'orange' : 'blue'}>
            {STOCK_TEXT[receipt.stock]}
          </Alert>
        ) : null}
        <Textarea
          label="Neden"
          withAsterisk
          placeholder="Örn. parça gelmedi, yanlış satır seçildi"
          maxLength={255}
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.currentTarget.value)}
          data-autofocus
        />
      </Stack>
    </FormModal>
  );
}
