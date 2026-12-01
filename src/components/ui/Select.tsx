import { createPortal } from 'react-dom'
import { forwardRef, useEffect, useId, useImperativeHandle, useMemo, useRef, useState } from 'react'
import type { ComponentPropsWithoutRef, CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react'
import { selectEntries } from './selectOptions'
import type { SelectOption } from './selectOptions'

interface SelectProps extends Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'value' | 'onChange'> {
  children: ReactNode
  value: string
  onValueChange: (value: string) => void
}

interface MenuLayout {
  top: number
  left: number
  triggerWidth: number
  availableHeight: number
}

const SIDE_OFFSET = 5
const COLLISION_PADDING = 12

function computeMenuLayout(trigger: HTMLButtonElement): MenuLayout {
  const rect = trigger.getBoundingClientRect()
  const vw = window.innerWidth
  const vh = window.innerHeight
  const spaceBelow = Math.max(120, vh - rect.bottom - SIDE_OFFSET - COLLISION_PADDING)
  const spaceAbove = Math.max(120, rect.top - SIDE_OFFSET - COLLISION_PADDING)
  const openAbove = spaceBelow < 200 && spaceAbove > spaceBelow
  const availableHeight = openAbove ? spaceAbove : spaceBelow
  const top = openAbove
    ? Math.max(COLLISION_PADDING, rect.top - SIDE_OFFSET - Math.min(availableHeight, 512))
    : Math.min(vh - COLLISION_PADDING, rect.bottom + SIDE_OFFSET)
  const minWidth = Math.max(rect.width, 160)
  const left = Math.max(
    COLLISION_PADDING,
    Math.min(rect.left, vw - COLLISION_PADDING - Math.min(minWidth, vw - 2 * COLLISION_PADDING)),
  )
  return { top, left, triggerWidth: rect.width, availableHeight }
}

/** Même présentation en clair/sombre, y compris dans les fenêtres <dialog>, sans boucle de ref React 19. */
export const Select = forwardRef<HTMLButtonElement, SelectProps>(function Select({
  children, value, onValueChange, disabled, className = '', title, onKeyDown, ...props
}, forwardedRef) {
  const triggerRef = useRef<HTMLButtonElement>(null)
  const contentRef = useRef<HTMLDivElement>(null)
  const listboxId = useId()
  useImperativeHandle(forwardedRef, () => triggerRef.current!)

  const [open, setOpen] = useState(false)
  const [container, setContainer] = useState<HTMLElement | null>(null)
  const [layout, setLayout] = useState<MenuLayout | null>(null)
  const [highlightedValue, setHighlightedValue] = useState<string | null>(null)

  useEffect(() => {
    if (disabled) setOpen(false)
  }, [disabled])

  const entries = useMemo(() => selectEntries(children), [children])
  const flatOptions = useMemo(
    () => entries.flatMap((entry) => (entry.kind === 'option' ? [entry] : entry.options)),
    [entries],
  )
  const enabledOptions = useMemo(
    () => flatOptions.filter((opt) => !opt.disabled),
    [flatOptions],
  )
  const selected = flatOptions.find((option) => option.value === value)

  const openMenu = () => {
    if (disabled || !triggerRef.current) return
    const dialog = triggerRef.current.closest('dialog[open]')
    setContainer((dialog instanceof HTMLElement ? dialog : null) ?? document.body)
    setLayout(computeMenuLayout(triggerRef.current))
    const initial = enabledOptions.find((o) => o.value === value)?.value ?? enabledOptions[0]?.value ?? null
    setHighlightedValue(initial)
    setOpen(true)
  }

  const closeMenu = (restoreFocus = false) => {
    setOpen(false)
    if (restoreFocus) {
      triggerRef.current?.focus()
    }
  }

  const chooseOption = (item: SelectOption) => {
    if (item.disabled || disabled) return
    onValueChange(item.value)
    closeMenu(true)
  }

  useEffect(() => {
    if (!open) return
    const handlePointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null
      if (!target) return
      if (triggerRef.current?.contains(target) || contentRef.current?.contains(target)) return
      setOpen(false)
    }
    const handleScrollOrResize = (event: Event) => {
      if (event.target instanceof Node && contentRef.current?.contains(event.target)) return
      if (triggerRef.current) {
        setLayout(computeMenuLayout(triggerRef.current))
      }
    }
    document.addEventListener('pointerdown', handlePointerDown, true)
    window.addEventListener('resize', handleScrollOrResize)
    window.addEventListener('scroll', handleScrollOrResize, true)
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true)
      window.removeEventListener('resize', handleScrollOrResize)
      window.removeEventListener('scroll', handleScrollOrResize, true)
    }
  }, [open])

  useEffect(() => {
    if (open) {
      contentRef.current?.focus()
    }
  }, [open])

  const moveHighlight = (delta: number) => {
    if (enabledOptions.length === 0) return
    const currentIndex = enabledOptions.findIndex((o) => o.value === highlightedValue)
    const nextIndex = currentIndex === -1
      ? 0
      : (currentIndex + delta + enabledOptions.length) % enabledOptions.length
    setHighlightedValue(enabledOptions[nextIndex].value)
  }

  const handleTriggerKeyDown = (event: ReactKeyboardEvent<HTMLButtonElement>) => {
    onKeyDown?.(event)
    // Les touches de sélection ne doivent pas piloter le canevas derrière le menu.
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp' || event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      event.stopPropagation()
      openMenu()
    }
  }

  const handleListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    event.stopPropagation()
    if (event.key === 'Escape') {
      event.preventDefault()
      closeMenu(true)
      return
    }
    if (event.key === 'Tab') {
      closeMenu(false)
      return
    }
    if (event.key === 'ArrowDown') {
      event.preventDefault()
      moveHighlight(1)
      return
    }
    if (event.key === 'ArrowUp') {
      event.preventDefault()
      moveHighlight(-1)
      return
    }
    if (event.key === 'Home') {
      event.preventDefault()
      if (enabledOptions[0]) setHighlightedValue(enabledOptions[0].value)
      return
    }
    if (event.key === 'End') {
      event.preventDefault()
      const last = enabledOptions[enabledOptions.length - 1]
      if (last) setHighlightedValue(last.value)
      return
    }
    if (event.key === 'Enter' || event.key === ' ') {
      event.preventDefault()
      const target = enabledOptions.find((o) => o.value === highlightedValue)
      if (target) chooseOption(target)
    }
  }

  const renderOption = (item: SelectOption, keyPrefix: string) => {
    const isSelected = item.value === value
    const isHighlighted = !item.disabled && item.value === highlightedValue
    return (
      <div
        key={`${keyPrefix}:${item.value}`}
        role="option"
        aria-selected={isSelected}
        aria-disabled={item.disabled || undefined}
        data-value={item.value}
        data-state={isSelected ? 'checked' : 'unchecked'}
        data-highlighted={isHighlighted ? '' : undefined}
        data-disabled={item.disabled ? '' : undefined}
        lang={item.lang}
        className="meriz-select-option"
        onMouseEnter={() => {
          if (!item.disabled) setHighlightedValue(item.value)
        }}
        onClick={(event) => {
          event.stopPropagation()
          chooseOption(item)
        }}
      >
        {isSelected && (
          <span className="meriz-select-indicator" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
              <path d="m5 12 4 4L19 6" />
            </svg>
          </span>
        )}
        <span className="meriz-select-option-text">{item.label}</span>
      </div>
    )
  }

  const contentStyle: CSSProperties | undefined = layout
    ? ({
        position: 'fixed',
        top: layout.top,
        left: layout.left,
        '--radix-select-trigger-width': `${layout.triggerWidth}px`,
        '--radix-select-content-available-height': `${layout.availableHeight}px`,
      } as CSSProperties)
    : undefined

  return (
    <>
      <button
        {...props}
        type="button"
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={open ? listboxId : undefined}
        disabled={disabled}
        data-state={open ? 'open' : 'closed'}
        data-value={value}
        ref={triggerRef}
        title={title ?? selected?.text}
        className={'meriz-select-trigger ' + className}
        onClick={(event) => {
          event.stopPropagation()
          if (open) closeMenu(false)
          else openMenu()
        }}
        onKeyDown={handleTriggerKeyDown}
      >
        <span className="meriz-select-value">{selected?.label}</span>
        <svg className="meriz-select-chevron" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true">
          <path d="m6 9 6 6 6-6" />
        </svg>
      </button>
      {open && container && layout && createPortal(
        <div
          ref={contentRef}
          id={listboxId}
          role="listbox"
          tabIndex={-1}
          className="meriz-select-content"
          style={contentStyle}
          onKeyDown={handleListKeyDown}
        >
          <div className="meriz-select-viewport" style={{ overflowY: 'auto' }}>
            {entries.map((entry, index) =>
              entry.kind === 'option' ? (
                renderOption(entry, `opt-${index}`)
              ) : (
                <div key={`group:${index}`} role="group" aria-label={entry.label}>
                  <div className="meriz-select-group">{entry.label}</div>
                  {entry.options.map((opt, optIndex) => renderOption(opt, `grp-${index}-${optIndex}`))}
                </div>
              ),
            )}
          </div>
        </div>,
        container,
      )}
    </>
  )
})
