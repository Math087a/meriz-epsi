import { t } from "../i18n/runtime"
import { useLanguage } from "../lib/useLanguage"
import { useContext, useRef, useState } from 'react'
import type { Dispatch, PointerEvent } from 'react'
import { BaseEdge, EdgeLabelRenderer, getSmoothStepPath, getStraightPath, useReactFlow } from '@xyflow/react'
import type { EdgeProps } from '@xyflow/react'
import type { LegFlowEdge } from './mcdToFlow'
import { RemoteSelectionContext } from './remoteSelectionContext'
import { displayName } from '../lib/authApi'
import { McdDispatchContext } from './dispatchContext'
import { useGestureStream } from './gestureStream'
import type { McdAction } from '../model/mcdReducer'
import type { Position } from '../model/layout'

/** Hors contexte de dispatch : rien à écrire, et une identité stable. */
const IGNORE_ACTION: Dispatch<McdAction> = () => {}

/**
 * Lien patte : trait entre une association et une entité, avec une
 * étiquette de cardinalité (et de rôle) déplaçable. Quand on la
 * déplace, la ligne se courbe pour passer par elle ; sa position est
 * enregistrée dans le layout (donc annulable et sauvegardée).
 */
export function LegEdge({ id, sourceX, sourceY, targetX, targetY, sourcePosition, targetPosition, data, selected }: EdgeProps<LegFlowEdge>) {
  useLanguage()
  const remoteSelections = useContext(RemoteSelectionContext).filter((other) => other.selection.includes(id))
  const dispatch = useContext(McdDispatchContext)
  const { screenToFlowPosition } = useReactFlow()
  const [dragPosition, setDragPosition] = useState<Position | null>(null)
  const dragStartRef = useRef<{ x: number; y: number } | null>(null)
  const hasDraggedRef = useRef(false)
  // Même geste que pour un nœud : diffusé pendant qu'il se fait, et une
  // seule étape d'annulation au bout.
  const gesture = useGestureStream(dispatch ?? IGNORE_ACTION)

  const sx = sourceX + (data?.sourceOffset?.x ?? 0)
  const sy = sourceY + (data?.sourceOffset?.y ?? 0)
  const tx = targetX + (data?.targetOffset?.x ?? 0)
  const ty = targetY + (data?.targetOffset?.y ?? 0)
  const dist = Math.hypot(tx - sx, ty - sy)
  const stepOffset = Math.max(6, Math.min(24, dist / 4))
  const stepRadius = Math.min(12, Math.max(4, dist / 4))

  // 4 modes : rectangulaire (step), droit dans l'axe (straight-axis), arrondi (curved), droit décalé (straight-offset).
  const [stepPath, stepLabelX, stepLabelY] = getSmoothStepPath({
    sourceX: sx,
    sourceY: sy,
    targetX: tx,
    targetY: ty,
    sourcePosition,
    targetPosition,
    borderRadius: stepRadius,
    offset: stepOffset,
    stepPosition: data?.stepPosition ?? 0.5,
  })
  const [straightPath, straightLabelX, straightLabelY] = getStraightPath({ sourceX: sx, sourceY: sy, targetX: tx, targetY: ty })
  const mode = dragPosition ? 'curved' : (data?.edgeMode ?? (data?.labelPosition ? 'curved' : 'step'))
  const label =
    mode === 'step'
      ? { x: stepLabelX, y: stepLabelY }
      : mode === 'straight-axis'
        ? { x: straightLabelX, y: straightLabelY }
        : (dragPosition ?? data?.labelPosition ?? { x: stepLabelX, y: stepLabelY })
  const controlX = 2 * label.x - (sx + tx) / 2
  const controlY = 2 * label.y - (sy + ty) / 2
  const path =
    mode === 'step'
      ? stepPath
      : mode === 'straight-axis'
        ? straightPath
        : mode === 'straight-offset'
          ? `M ${sx},${sy} L ${label.x},${label.y} L ${tx},${ty}`
          : `M ${sx},${sy} Q ${controlX},${controlY} ${tx},${ty}`

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (!dispatch) return
    event.preventDefault()
    event.stopPropagation()
    event.currentTarget.setPointerCapture(event.pointerId)
    dragStartRef.current = { x: event.clientX, y: event.clientY }
    hasDraggedRef.current = false
  }
  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }
    const start = dragStartRef.current
    if (!hasDraggedRef.current) {
      if (!start || Math.hypot(event.clientX - start.x, event.clientY - start.y) <= 3) {
        return
      }
      hasDraggedRef.current = true
      gesture.begin()
    }
    const position = screenToFlowPosition({ x: event.clientX, y: event.clientY })
    setDragPosition(position)
    gesture.push({
      type: 'MOVE_NODE',
      id,
      position,
      gesture: gesture.token() ?? gesture.begin(),
    })
  }
  const onPointerUp = (event: PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) {
      return
    }
    event.currentTarget.releasePointerCapture(event.pointerId)
    if (hasDraggedRef.current && dragPosition && dispatch) {
      // La position de l'étiquette vit dans le layout, indexée par
      // l'id de la patte : même canal que les nœuds, même undo.
      gesture.commit({
        type: 'MOVE_NODE',
        id,
        position: dragPosition,
        gesture: gesture.token() ?? undefined,
      })
    }
    dragStartRef.current = null
    hasDraggedRef.current = false
    setDragPosition(null)
  }

  const isDark = typeof document !== 'undefined' && document.documentElement.getAttribute('data-theme') === 'dark'
  const canvasColor = isDark ? '#1b172d' : '#fcfaf5'
  const lineColor = isDark ? '#827ba0' : '#8a8070'
  const markColor = isDark ? '#818cf8' : '#4f46e5'

  return (
    <>
      {remoteSelections.map((other, index) => (
        <g key={other.clientId} data-remote-selection={id} data-participant={other.user.id} role="img" aria-label={t("Sélection de ")+displayName(other.user)}>
          <title>{t("Sélection de ")+displayName(other.user)}</title>
          <path d={path} fill="none" stroke={other.user.avatarBg} strokeWidth={7+index*4} pointerEvents="none" />
          <path d={path} fill="none" stroke={other.user.avatarFg} strokeWidth={1} pointerEvents="none" />
        </g>
      ))}
      <path
        d={path}
        fill="none"
        stroke={`var(--c-canvas, ${canvasColor})`}
        strokeWidth={6}
        strokeLinejoin="round"
        pointerEvents="none"
      />
      <BaseEdge
        id={id}
        path={path}
        style={
          selected
            ? { stroke: `var(--c-mark, ${markColor})`, strokeWidth: 2.25, cursor: 'pointer' }
            : { stroke: `var(--c-line-strong, ${lineColor})`, strokeWidth: 1.5, cursor: 'pointer' }
        }
      />
      {data && data.cardinality && (
        <EdgeLabelRenderer>
          <div
            style={{
              top: 0,
              left: 0,
              transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)`,
              pointerEvents: 'all',
            }}
            className={`nodrag nopan absolute select-none cursor-move touch-none rounded-control border bg-surface px-2 py-0.5 font-mono text-micro font-medium shadow-soft ${
              selected ? 'border-mark font-semibold text-accent-ink' : 'border-line-strong text-ink'
            }`}
            title={t("Glisser pour déplacer l'étiquette")}
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerCancel={() => { setDragPosition(null) }}
          >
            {data.cardinality.min},{data.cardinality.max}
            {data.role !== undefined && ` · ${data.role}`}
          </div>
        </EdgeLabelRenderer>
      )}
    </>
  )
}
