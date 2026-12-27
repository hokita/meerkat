import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'
import { OutputDrawer } from './OutputDrawer'
import { card, ok } from './outputDrawerTestData'

describe('OutputDrawer as a modal', () => {
  it('is marked as a modal dialog', async () => {
    render(
      <OutputDrawer
        address="p1"
        card={card()}
        onClose={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true')
    await screen.findByText('x')
  })

  it('keeps Tab and Shift+Tab inside the dialog', async () => {
    const user = userEvent.setup()
    render(
      <>
        <button type="button">Board card</button>
        <OutputDrawer
          address="p1"
          card={card()}
          onClose={vi.fn()}
          fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
        />
      </>
    )
    await screen.findByText('x')
    const refresh = screen.getByRole('button', { name: 'Refresh' })
    const output = screen.getByRole('region', { name: 'Output' })
    await user.tab()
    expect(output).toHaveFocus()
    await user.tab()
    expect(refresh).toHaveFocus()
    await user.tab({ shift: true })
    expect(output).toHaveFocus()
  })

  it('closes on a click on the backdrop but not on a click inside the drawer', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { container } = render(
      <OutputDrawer
        address="p1"
        card={card()}
        onClose={onClose}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    await user.click(await screen.findByText('x'))
    expect(onClose).not.toHaveBeenCalled()
    const backdrop = container.querySelector('.drawer-backdrop')
    if (!(backdrop instanceof HTMLElement)) throw new Error('backdrop not rendered')
    await user.click(backdrop)
    expect(onClose).toHaveBeenCalledTimes(1)
  })

  it('stays open when a drag starts inside the drawer and ends on the backdrop', async () => {
    const user = userEvent.setup()
    const onClose = vi.fn()
    const { container } = render(
      <OutputDrawer
        address="p1"
        card={card()}
        onClose={onClose}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    const text = await screen.findByText('x')
    const backdrop = container.querySelector('.drawer-backdrop')
    if (!(backdrop instanceof HTMLElement)) throw new Error('backdrop not rendered')
    await user.pointer([
      { keys: '[MouseLeft>]', target: text },
      { target: backdrop },
      { keys: '[/MouseLeft]', target: backdrop },
    ])
    expect(onClose).not.toHaveBeenCalled()
  })

  it('returns focus to the element that opened it when it closes', async () => {
    const opener = document.createElement('button')
    document.body.append(opener)
    opener.focus()
    const { unmount } = render(
      <OutputDrawer
        address="p1"
        card={card()}
        onClose={vi.fn()}
        fetchOutput={vi.fn().mockResolvedValue(ok('x'))}
      />
    )
    await screen.findByText('x')
    expect(opener).not.toHaveFocus()
    unmount()
    expect(opener).toHaveFocus()
    opener.remove()
  })
})
