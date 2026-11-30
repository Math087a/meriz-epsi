import { useContext, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { useReactFlow } from '@xyflow/react'
import type { NodeProps } from '@xyflow/react'
import type { PointerEvent as ReactPointerEvent } from 'react'
import { McdDispatchContext } from './dispatchContext'
import type { PostItFlowNode } from './mcdToFlow'
import { mcdToMld } from '../model/mld'
import { validate, validationErrors } from '../model/validate'
import { EXAM_MODE } from '../lib/examMode'

const POSTIT_MIN_WIDTH = 224
const POSTIT_MAX_WIDTH = 800

export function PostItNode({ id, data, selected, positionAbsoluteX }: NodeProps<PostItFlowNode>) {
  const dispatch = useContext(McdDispatchContext)
  const { getZoom, setNodes } = useReactFlow()
  const { postit, mcd } = data
  const [content, setContent] = useState(postit.content)
  const [isEditingTitle, setIsEditingTitle] = useState(false)
  const [width, setWidth] = useState(256)
  const textareaRef = useRef<HTMLTextAreaElement>(null)
  const isMldMode = !EXAM_MODE && postit.mode === 'mld'
  const [title, setTitle] = useState(postit.title || (isMldMode ? 'MLD Dynamique' : 'Mémo'))

  useLayoutEffect(() => {
    const el = textareaRef.current
    if (!el || isMldMode) return
    el.style.height = 'auto'
    el.style.height = `${Math.max(72, el.scrollHeight)}px`
  }, [content, width, isMldMode])

  const handleLeftResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const startClientX = event.clientX
    const startWidth = width
    const startNodeX = positionAbsoluteX
    const zoom = getZoom() || 1
    let latestNodeX = startNodeX

    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const dx = (moveEvent.clientX - startClientX) / zoom
      const nextWidth = Math.round(Math.min(POSTIT_MAX_WIDTH, Math.max(POSTIT_MIN_WIDTH, startWidth - dx)))
      const deltaNodeX = startWidth - nextWidth
      latestNodeX = startNodeX + deltaNodeX
      setWidth(nextWidth)
      setNodes((nodes) =>
        nodes.map((n) => (n.id === id ? { ...n, position: { ...n.position, x: latestNodeX } } : n)),
      )
    }

    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
      setNodes((nodes) => {
        const node = nodes.find((n) => n.id === id)
        if (node && dispatch) {
          dispatch({ type: 'MOVE_NODE', id, position: { x: latestNodeX, y: node.position.y } })
        }
        return nodes
      })
    }

    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp, { once: true })
  }

  const handleRightResizeDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    event.stopPropagation()
    event.preventDefault()
    const handle = event.currentTarget
    handle.setPointerCapture(event.pointerId)
    const startClientX = event.clientX
    const startWidth = width
    const zoom = getZoom() || 1

    const onMove = (moveEvent: globalThis.PointerEvent) => {
      const dx = (moveEvent.clientX - startClientX) / zoom
      const nextWidth = Math.round(Math.min(POSTIT_MAX_WIDTH, Math.max(POSTIT_MIN_WIDTH, startWidth + dx)))
      setWidth(nextWidth)
    }

    const onUp = () => {
      handle.removeEventListener('pointermove', onMove)
    }

    handle.addEventListener('pointermove', onMove)
    handle.addEventListener('pointerup', onUp, { once: true })
  }

  useEffect(() => {
    setContent(postit.content)
  }, [postit.content])

  useEffect(() => {
    setTitle(postit.title || (isMldMode ? 'MLD Dynamique' : 'Mémo'))
  }, [postit.title, isMldMode])

  const handleBlurContent = () => {
    dispatch?.({ type: 'UPDATE_POSTIT', id: postit.id, patch: { content } })
  }

  const handleBlurTitle = () => {
    setIsEditingTitle(false)
    dispatch?.({ type: 'UPDATE_POSTIT', id: postit.id, patch: { title } })
  }

  const handleDelete = () => {
    dispatch?.({ type: 'DELETE_POSTIT', id: postit.id })
  }

  const mldTables = (() => {
    if (!isMldMode || validationErrors(validate(mcd)).length > 0) return []
    try {
      return mcdToMld(mcd)
    } catch {
      return []
    }
  })()

  return (
    <div
      style={{ width }}
      className={`relative flex flex-col rounded-lg border p-3 font-sans shadow-md transition-shadow ${
        postit.color === 'blue'
          ? 'border-sky-300 bg-sky-50 text-sky-950 dark:border-sky-800 dark:bg-sky-950/80 dark:text-sky-100'
          : postit.color === 'green'
          ? 'border-emerald-300 bg-emerald-50 text-emerald-950 dark:border-emerald-800 dark:bg-emerald-950/80 dark:text-emerald-100'
          : 'border-amber-300 bg-amber-50 text-amber-950 dark:border-amber-800 dark:bg-amber-950/80 dark:text-amber-100'
      } ${
        selected
          ? 'ring-2 ring-mark ring-offset-2 ring-offset-canvas'
          : ''
      }`}
    >
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionner la largeur du post-it à gauche"
        title="Glisser le bord gauche pour redimensionner la largeur"
        onPointerDown={handleLeftResizeDown}
        className="nodrag nopan group absolute bottom-2 -left-1.5 top-2 flex w-3 cursor-ew-resize items-center justify-center"
      >
        <span className={`h-8 w-1 rounded-full transition-colors ${selected ? 'bg-mark' : 'bg-black/20 group-hover:bg-mark dark:bg-white/25'}`} />
      </div>
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="Redimensionner la largeur du post-it à droite"
        title="Glisser le bord droit pour redimensionner la largeur"
        onPointerDown={handleRightResizeDown}
        className="nodrag nopan group absolute bottom-2 -right-1.5 top-2 flex w-3 cursor-ew-resize items-center justify-center"
      >
        <span className={`h-8 w-1 rounded-full transition-colors ${selected ? 'bg-mark' : 'bg-black/20 group-hover:bg-mark dark:bg-white/25'}`} />
      </div>
      <div className="mb-2 flex items-center justify-between border-b border-black/10 pb-1.5 dark:border-white/10">
        <div className="flex items-center gap-1.5">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="opacity-70">
            <path d="M16 3H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2V8Z" />
            <path d="M15 3v5h5" />
          </svg>
          {isEditingTitle ? (
            <input
              type="text"
              value={title}
              autoFocus
              className="w-32 rounded bg-white/70 px-1 py-0.5 text-xs font-semibold text-ink dark:bg-black/40"
              onChange={(e) => setTitle(e.target.value)}
              onBlur={handleBlurTitle}
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleBlurTitle()
                e.stopPropagation()
              }}
              onPointerDown={(e) => e.stopPropagation()}
            />
          ) : (
            <span
              onClick={() => setIsEditingTitle(true)}
              className="cursor-pointer text-xs font-bold tracking-tight hover:underline"
              title="Cliquer pour renommer"
            >
              {title}
            </span>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={handleDelete}
            className="rounded p-0.5 opacity-60 transition-opacity hover:bg-danger/20 hover:text-danger hover:opacity-100"
            title="Supprimer ce post-it"
            onPointerDown={(e) => e.stopPropagation()}
          >
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2">
              <path d="M18 6 6 18M6 6l12 12" />
            </svg>
          </button>
        </div>
      </div>

      {!isMldMode ? (
        <textarea
          ref={textareaRef}
          value={content}
          placeholder="Écrivez vos notes, consignes ou mémos ici..."
          rows={1}
          className="w-full resize-none overflow-hidden rounded border-0 bg-transparent p-1 font-mono text-xs leading-relaxed focus:outline-none focus:ring-1 focus:ring-black/20 dark:focus:ring-white/20"
          onChange={(e) => setContent(e.target.value)}
          onBlur={handleBlurContent}
          onKeyDown={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
        />
      ) : (
        <div className="pr-1 text-micro leading-5 font-mono">
          {mldTables.length === 0 ? (
            <p className="italic opacity-60">Aucune table MLD générée.</p>
          ) : (
            <div className="space-y-1.5">
              {mldTables.map((table) => (
                <div
                  key={table.id}
                  className={`rounded p-1.5 ${
                    table.fromAssociation
                      ? 'border border-accent-ink/30 bg-accent-soft text-ink'
                      : 'bg-black/5 dark:bg-white/5'
                  }`}
                >
                  <span className="font-bold">{table.name}</span> (
                  {table.columns.map((col, idx) => (
                    <span key={col.id || idx}>
                      {idx > 0 && ', '}
                      {col.references && <span className="opacity-80 font-semibold">#</span>}
                      <span className={col.isPrimaryKey ? 'font-semibold underline underline-offset-2' : ''}>
                        {col.name}
                      </span>
                    </span>
                  ))}
                  )
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  )
}
