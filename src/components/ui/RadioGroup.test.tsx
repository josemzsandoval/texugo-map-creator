import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';

import { RadioGroup, type RadioOption, type RadioSource } from './RadioGroup';

function Harness({
  options,
  columns,
  onSource,
  initial = 'a',
}: {
  options: RadioOption<string>[];
  columns?: number;
  onSource?: (s: RadioSource) => void;
  initial?: string | null;
}) {
  const [value, setValue] = useState<string | null>(initial);
  return (
    <>
      <button type="button">before</button>
      <RadioGroup
        label="Pick"
        value={value}
        options={options}
        columns={columns}
        onChange={(v, source) => {
          setValue(v);
          onSource?.(source);
        }}
        itemClassName={() => ''}
      />
      <button type="button">after</button>
    </>
  );
}

const ABC: RadioOption<string>[] = [
  { value: 'a', label: 'A' },
  { value: 'b', label: 'B', disabled: true },
  { value: 'c', label: 'C' },
];

describe('RadioGroup', () => {
  it('is a single Tab stop on the checked option', async () => {
    render(<Harness options={ABC} initial="c" />);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'C' })).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'after' })).toHaveFocus();
  });

  it('moves and selects with the arrow keys, skipping disabled options', async () => {
    const onSource = vi.fn();
    render(<Harness options={ABC} onSource={onSource} />);
    screen.getByRole('radio', { name: 'A' }).focus();
    await userEvent.keyboard('{ArrowRight}');
    const c = screen.getByRole('radio', { name: 'C' });
    expect(c).toHaveFocus();
    expect(c).toHaveAttribute('aria-checked', 'true');
    expect(onSource).toHaveBeenLastCalledWith('keyboard');
    await userEvent.keyboard('{ArrowRight}'); // wraps
    expect(screen.getByRole('radio', { name: 'A' })).toHaveAttribute('aria-checked', 'true');
    await userEvent.keyboard('{End}');
    expect(c).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(screen.getByRole('radio', { name: 'A' }));
    expect(onSource).toHaveBeenLastCalledWith('pointer');
  });

  it('moves by rows in a grid', async () => {
    const grid = ['1', '2', '3', '4', '5', '6'].map((v) => ({ value: v, label: v }));
    render(<Harness options={grid} columns={3} initial="2" />);
    screen.getByRole('radio', { name: '2' }).focus();
    await userEvent.keyboard('{ArrowDown}');
    expect(screen.getByRole('radio', { name: '5' })).toHaveAttribute('aria-checked', 'true');
  });

  it('is reachable when nothing is checked', async () => {
    render(<Harness options={ABC} initial={null} />);
    await userEvent.tab();
    await userEvent.tab();
    expect(screen.getByRole('radio', { name: 'A' })).toHaveFocus();
  });
});
