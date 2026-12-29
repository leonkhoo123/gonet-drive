import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { TruncatedText } from '@/components/custom/truncatedText'
import { formatBytes } from '@/utils/utils'

describe('frontend test harness', () => {
  it('formats existing utilities', () => {
    expect(formatBytes(1024)).toBe('1 KB')
  })

  it('renders a component and supports user events in jsdom', async () => {
    const user = userEvent.setup()
    const onClick = vi.fn()

    render(<TruncatedText text="Report.pdf" onClick={onClick} />)

    const label = screen.getByText('Report.pdf')
    expect(label).toBeVisible()

    await user.click(label)

    expect(onClick).toHaveBeenCalledTimes(1)
  })
})
