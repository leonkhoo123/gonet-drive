/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { render, screen } from '@testing-library/react';
import { toast } from 'sonner';
import { describe, expect, it, vi } from 'vitest';
import { SonnerToastCustom } from './soonerToast';

const indexCss = readFileSync(`${process.cwd()}/src/index.css`, 'utf8');

vi.mock('@/components/theme-provider', () => ({
  useTheme: () => ({ theme: 'light' }),
}));

describe('SonnerToastCustom', () => {
  it('renders toasts with desktop styling and a mobile-specific marker/offset', async () => {
    render(<SonnerToastCustom closeButton />);

    toast.success('Transfer complete', {
      description: '3 files copied to Documents',
      action: { label: 'Undo', onClick: vi.fn() },
    });

    const title = await screen.findByText('Transfer complete');
    const toastEl = title.closest<HTMLElement>('[data-sonner-toast]');
    const toaster = title.closest<HTMLElement>('[data-sonner-toaster]');

    expect(toastEl).not.toBeNull();
    expect(toastEl).toHaveClass('sonner-toast-custom');
    expect(toastEl).toHaveClass('rounded-3xl');
    expect(toastEl).toHaveClass('md:rounded-xl');
    expect(toastEl).toHaveClass('w-80');

    expect(toaster).not.toBeNull();
    expect(toaster).toHaveClass('sonner-toaster-custom');
    expect(toaster?.style.getPropertyValue('--offset-bottom')).toBe('100px');
    expect(toaster?.style.getPropertyValue('--mobile-offset-bottom')).toBe(
      'calc(1rem + env(safe-area-inset-bottom))',
    );

    expect(screen.getByText('3 files copied to Documents')).toBeInTheDocument();
    const actionButton = screen.getByRole('button', { name: 'Undo' });
    expect(actionButton).toHaveAttribute('data-button');
    expect(actionButton).toHaveAttribute('data-action');
    const closeButton = screen.getByRole('button', { name: 'Close toast' });
    expect(closeButton).toHaveAttribute('data-close-button');
  });

  it('scopes mobile CSS to the marked toaster and keeps the bottom offset single-sourced', () => {
    expect(indexCss).toContain('[data-sonner-toaster].sonner-toaster-custom');
    expect(indexCss).not.toMatch(/^\s*\[data-sonner-toaster\]\s*\{/m);
    expect(indexCss).toContain(
      '[data-sonner-toaster].sonner-toaster-custom[data-y-position="bottom"]',
    );
    expect(indexCss).toContain('bottom: var(--mobile-offset-bottom');
    expect(indexCss).not.toContain('bottom: calc(1rem + env(safe-area-inset-bottom))');
    expect(indexCss).toContain('[data-close-button]');
    expect(indexCss).toContain('var(--primary)');
  });
});
