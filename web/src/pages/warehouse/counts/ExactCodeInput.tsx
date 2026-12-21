import { Text, TextInput } from '@mantine/core';
import { useDebouncedValue } from '@mantine/hooks';
import { useQuery } from '@tanstack/react-query';
import type { KeyboardEventHandler, ReactNode, Ref } from 'react';
import {
  CODE_MESSAGES,
  normalizeCode,
  type CodeLookup,
  type CodeStatus,
} from '@/api/procurement/stockCodes';
import { lookupPieceCard, pieceKeys, type PieceCard, type PieceKind } from '@/api/warehouse/pieces';
import { mono } from './countShared';

export interface ExactCode<T> {
  /** The typed code as looked up ('' when nothing is typed). */
  term: string;
  /** The lookup's answer for exactly this code; null while typing or checking. */
  status: CodeStatus | null;
  /** The one card with exactly this code; null otherwise. */
  card: T | null;
  /** The lookup failed (network / server). */
  failed: boolean;
}

/**
 * Sayım's stock code: the code read off the material, typed in full. Nothing
 * is offered while it is typed; once it is a whole code, exactly that card
 * (or none, with the reason).
 */
export function useExactCode<T>(
  text: string,
  queryKey: readonly unknown[],
  lookup: (code: string, signal: AbortSignal) => Promise<CodeLookup<T>>,
  debounceMs = 250,
): ExactCode<T> {
  const term = normalizeCode(text);
  const [debounced] = useDebouncedValue(term, debounceMs);
  const query = useQuery({
    queryKey: [...queryKey, debounced],
    queryFn: ({ signal }) => lookup(debounced, signal),
    enabled: debounced !== '',
    staleTime: 30_000,
  });
  // Only an answer for what is typed now counts: never a card for an older code.
  const settled = term !== '' && debounced === term;
  const answer = settled ? query.data : undefined;
  return {
    term,
    status: answer?.status ?? null,
    card: answer?.status === 'found' ? answer.card : null,
    failed: settled && query.isError,
  };
}

/** Why there is no card to pick (a warning on Ekle), or null when there is one. */
export function codeProblem(code: ExactCode<unknown>, excludedMessage: string): string | null {
  if (code.card) return null;
  if (!code.term) return 'Stok kodunu girin';
  if (code.failed) return 'Kod kontrol edilemedi';
  if (code.status === null) return 'Kod kontrol ediliyor…';
  if (code.status === 'excluded') return excludedMessage;
  if (code.status === 'found') return CODE_MESSAGES.none;
  return CODE_MESSAGES[code.status];
}

/**
 * The code field: no list to click, so no wrong card can be picked. Under it,
 * the card the code belongs to, or why there is none.
 */
export function ExactCodeInput<T>({
  label,
  placeholder = 'Kodu tam girin',
  text,
  onTextChange,
  code,
  describe,
  excludedMessage,
  description,
  inputRef,
  onKeyDown,
  disabled,
  w,
}: {
  label: string;
  placeholder?: string;
  text: string;
  onTextChange: (text: string) => void;
  code: ExactCode<T>;
  /** The found card as shown under the field (code — name • unit). */
  describe: (card: T) => string;
  /** Why a card that exists cannot be picked here. */
  excludedMessage: string;
  /** Shown while nothing is typed. */
  description?: ReactNode;
  inputRef?: Ref<HTMLInputElement>;
  onKeyDown?: KeyboardEventHandler<HTMLInputElement>;
  disabled?: boolean;
  w?: number | string;
}) {
  let hint: ReactNode = description;
  let error: ReactNode;
  if (code.card) {
    hint = (
      <Text span size="xs" c="teal.8" fw={600}>
        {describe(code.card)}
      </Text>
    );
  } else if (code.failed) {
    error = 'Kod kontrol edilemedi';
  } else if (code.status === 'partial') {
    hint = CODE_MESSAGES.partial;
  } else if (code.status === 'excluded') {
    error = excludedMessage;
  } else if (code.status === 'none' || code.status === 'ambiguous') {
    error = CODE_MESSAGES[code.status];
  }
  return (
    <TextInput
      ref={inputRef}
      label={label}
      placeholder={placeholder}
      value={text}
      onChange={(e) => onTextChange(e.currentTarget.value)}
      onKeyDown={onKeyDown}
      disabled={disabled}
      w={w}
      autoComplete="off"
      spellCheck={false}
      styles={{ input: mono }}
      inputWrapperOrder={['label', 'input', 'description', 'error']}
      description={hint}
      error={error}
    />
  );
}

/** The Sac / Boy föy's card: exactly the typed code, of this kind. */
export function usePieceCode(text: string, kind: PieceKind): ExactCode<PieceCard> {
  return useExactCode(text, [...pieceKeys.all, 'code', kind], (code, signal) =>
    lookupPieceCard(code, kind, signal),
  );
}

/** A card that exists but is not of the föy's kind. */
export const NOT_PIECE_KIND: Record<PieceKind, string> = {
  plate: 'Bu kod sac kartı değil: burada yalnız sac kartları sayılır',
  boy: 'Bu kod boy kartı değil: burada yalnız boy kartları sayılır',
};

export const pieceCardText = (card: PieceCard) => `${card.code} — ${card.name}`;
