import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { SessionPane } from './SessionPane'
import { card, ok } from './sessionPaneTestData'

describe('SessionPane beside the list', () => {
  it('lets Tab and Shift+Tab leave the pane', async () => {
    const user = userEvent.setup()
    render(
      <>
        <button type="button">Row</button>
        <SessionPane
          address="p1"
          card={card()}
          onBack={vi.fn()}
          fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
        />
        <button type="button">After</button>
      </>
    )
    await screen.findByText('x')
    screen.getByRole('region', { name: 'Output' }).focus()
    await user.tab()
    expect(screen.getByRole('button', { name: 'After' })).toHaveFocus()
    screen.getByRole('link', { name: 'All sessions' }).focus()
    await user.tab({ shift: true })
    expect(screen.getByRole('button', { name: 'Row' })).toHaveFocus()
  })

  it('has no backdrop to cover the list', async () => {
    const { container } = render(
      <SessionPane
        address="p1"
        card={card()}
        onBack={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    await screen.findByText('x')
    expect(container.querySelector('.drawer-backdrop')).toBeNull()
    expect(container.firstElementChild).toHaveClass('pane')
  })
})
