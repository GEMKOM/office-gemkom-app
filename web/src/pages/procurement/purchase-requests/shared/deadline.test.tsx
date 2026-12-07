import { screen } from '@testing-library/react';
import { renderWithProviders } from '@/test/render';
import { DeadlineBadge, deadlineInfo } from './deadline';

// Due Monday 7 Dec 2026, 17:00 Istanbul (14:00 UTC).
const DUE = '2026-12-07T14:00:00+00:00';

describe('deadlineInfo', () => {
  it('is open before the last day, today on it, late after 17:00', () => {
    expect(deadlineInfo(DUE, new Date('2026-12-04T09:00:00+03:00'))?.state).toBe('open');
    expect(deadlineInfo(DUE, new Date('2026-12-07T08:00:00+03:00'))?.state).toBe('today');
    expect(deadlineInfo(DUE, new Date('2026-12-07T16:59:00+03:00'))?.state).toBe('today');
    expect(deadlineInfo(DUE, new Date('2026-12-07T17:00:00+03:00'))?.state).toBe('late');
    expect(deadlineInfo(DUE, new Date('2026-12-09T10:00:00+03:00'))?.state).toBe('late');
  });

  it('is nothing without a deadline', () => {
    expect(deadlineInfo(null)).toBeNull();
    expect(deadlineInfo(undefined)).toBeNull();
    expect(deadlineInfo('')).toBeNull();
  });
});

describe('DeadlineBadge', () => {
  it('names the state in words', () => {
    const { rerender } = renderWithProviders(
      <DeadlineBadge dueAt={DUE} now={new Date('2026-12-04T09:00:00+03:00')} />,
    );
    expect(screen.getByTestId('approval-deadline')).toHaveAttribute('data-state', 'open');
    expect(screen.getByTestId('approval-deadline')).toHaveTextContent(/^Son gün: /);

    rerender(<DeadlineBadge dueAt={DUE} now={new Date('2026-12-07T08:00:00+03:00')} />);
    expect(screen.getByTestId('approval-deadline')).toHaveTextContent(/^Bugün .*'e kadar$/);

    rerender(<DeadlineBadge dueAt={DUE} now={new Date('2026-12-08T08:00:00+03:00')} />);
    expect(screen.getByTestId('approval-deadline')).toHaveAttribute('data-state', 'late');
    expect(screen.getByTestId('approval-deadline')).toHaveTextContent(/^Gecikti · /);
  });

  it('renders nothing without a deadline', () => {
    renderWithProviders(<DeadlineBadge dueAt={null} />);
    expect(screen.queryByTestId('approval-deadline')).not.toBeInTheDocument();
  });
});
