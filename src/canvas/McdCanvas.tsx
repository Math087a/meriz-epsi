import { t } from "../i18n/runtime"
import { useLanguage } from "../lib/useLanguage"
import { selectionBoxInFlow } from './selectionBox'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  ConnectionMode,
  ReactFlow,
  SelectionMode,
  useReactFlow,
  useStoreApi,
} from '@xyflow/react'
import type {
  Connection,
  EdgeChange,
  IsValidConnection,
  NodeChange,
  OnConnectEnd,
  OnConnectStart,
  OnNodeDrag,
  OnSelectionChangeFunc,
} from '@xyflow/react'
import { anchorBox, pickAnchors, pickAnchorsTowards } from './anchors'
import { mcdToFlow } from './mcdToFlow'
import type { EdgeDisplayMode, LegFlowEdge, McdFlowNode } from './mcdToFlow'
import { EntityNode } from './EntityNode'
import { ARIA_LABELS } from './ariaLabels'
import { AssociationNode } from './AssociationNode'
import { InheritanceNode } from './InheritanceNode'
import { PostItNode } from './PostItNode'
import { LegEdge } from './LegEdge'
import type { McdAction, McdEditorState } from '../model/mcdReducer'
import { canCreateLeg } from '../model/queries'
import type { CanvasSelection } from './selection'
import { McdDispatchContext } from './dispatchContext'
import { useGestureStream } from './gestureStream'
import { CommentPins } from './CommentPins'
import type { CommentPin } from './CommentPins'
import { RemoteSelectionContext } from './remoteSelectionContext'
import { RemoteSelections } from './RemoteSelections'
import { RemoteCursors } from './RemoteCursors'
import { RemoteDraftLinks } from './RemoteDraftLinks'
import { RemoteInk } from './RemoteInk'
import type { RemotePresence, CollabSelectionBox } from '../model/collabProvider'
import { useTheme } from '../lib/useTheme'
import { appendInkPoint } from '../model/inkTrace'
import type { Comment } from '../lib/commentsApi'
import type { CollabInk } from '../model/collabProvider'
import type { InkPoint } from '../model/inkTrace'

// Déclarés hors composant pour garder des références stables.
const nodeTypes = {
  entity: EntityNode,
  association: AssociationNode,
  inheritance: InheritanceNode,
  postit: PostItNode,
}
const edgeTypes = { leg: LegEdge }

interface McdCanvasProps {
  state: McdEditorState
  dispatch: Dispatch<McdAction>
  selection: CanvasSelection
  onSelectionChange: Dispatch<SetStateAction<CanvasSelection>>
  /** Vue MCD affichée ou non : masquée, ses raccourcis Suppr sont coupés. */
  isActive: boolean
  /** Curseurs des autres participants, en co-édition. */
  others?: RemotePresence[]
  /** Ma position de pointeur, pour que les autres me voient. */
  onPointerFlow?: (position: { x: number; y: number } | null) => void
  onSelectionBox?: (box: CollabSelectionBox | null) => void
  /**
   * La liaison que je tire, pour que les autres la voient se dessiner.
   * Null au lâcher. Ce tracé ne passe jamais par le modèle.
   */
  onDraftLink?: (from: { x: number; y: number } | null) => void
  /** Faux entre pairs d'un groupe : aucune étiquette prof sur les curseurs. */
  teacherTag?: boolean
  /** Bulles de commentaires posées sur le schéma. */
  pins?: CommentPin[]
  onOpenPin?: (commentId: string) => void
  /** Bulle à montrer et à focaliser, rejouable par son jeton. */
  revealedPin?: { id: string; nonce: number } | null
  /** Mode « poser une bulle » : le prochain clic donne une position. */
  placing?: boolean
  onPlacePin?: (position: { x: number; y: number }) => void
  /**
   * Crayon rouge : le trait part dans la présence et n'entre jamais dans
   * le modèle. Absent : aucun geste de dessin n'est possible.
   */
  savedInk?: Comment[]
  hideInk?: boolean
  ink?: { preview?: CollabInk | null; active: boolean; onStroke: (points: InkPoint[] | null) => void }
  highlight?: { ids: string[]; nonce: number }
  /**
   * Consultation seule : on parcourt, on zoome, on sélectionne pour lire,
   * mais rien ne se déplace, ne se relie ni ne se supprime.
   */
  readOnly?: boolean
}

/**
 * Zone de dessin du MCD. Le modèle + layout reste la source de vérité,
 * mais les nœuds et liens passent par un état local de vue : pendant un
 * glisser, React Flow met à jour cet état image par image (fluide, sans
 * clignotement), et la position n'est validée dans le layout qu'en fin
 * de geste. Toute autre interaction dispatche une action du reducer,
 * puis l'effet de resynchronisation redérive la vue depuis le modèle.
 */
export function McdCanvas({
  state,
  dispatch,
  selection,
  onSelectionChange,
  isActive,
  others,
  onPointerFlow,
  onSelectionBox,
  onDraftLink,
  teacherTag = true,
  pins,
  onOpenPin,
  revealedPin = null,
  placing = false,
  onPlacePin,
  ink,
  savedInk,
  hideInk,
  highlight,
  readOnly = false,
}: McdCanvasProps) {
  const locale = useLanguage()
  const canvasOthers = useMemo(() => (others ?? []).filter((other) => !other.view || other.view === 'mcd'), [others])
  const selectionBoxReporter = useRef(onSelectionBox)
  selectionBoxReporter.current = onSelectionBox
  const store = useStoreApi<McdFlowNode, LegFlowEdge>()
  const annotationTool = placing || ink?.active === true
  useEffect(() => {
    store.setState({ userSelectionActive: false, userSelectionRect: null, nodesSelectionActive: false })
    selectionBoxReporter.current?.(null)
  }, [annotationTool, store])
  const ariaLabels = useMemo(() => { void locale; return { ...ARIA_LABELS } }, [locale])
  const theme = useTheme()
  const { screenToFlowPosition, fitView } = useReactFlow()
  const [activeHighlightIds, setActiveHighlightIds] = useState<Set<string>>(() => new Set())
  useEffect(() => {
    if (!highlight || highlight.ids.length === 0) return
    setActiveHighlightIds(new Set(highlight.ids))
    void fitView({
      nodes: highlight.ids.map((id) => ({ id })),
      duration: 300,
      padding: 0.35,
      maxZoom: 1.1,
    })
    const timer = window.setTimeout(() => {
      setActiveHighlightIds(new Set())
    }, 2000)
    return () => window.clearTimeout(timer)
  }, [highlight, fitView])
  // Réutilise le rectangle réel de React Flow, y compris son zoom et son auto-pan.
  useEffect(() => {
    const clear = () => selectionBoxReporter.current?.(null)
    if (!isActive) { clear(); return }
    let cancelled = false
    const cancel = () => { cancelled = true; clear() }
    const publish = (state: ReturnType<typeof store.getState>) => {
      if (!state.userSelectionActive || !state.userSelectionRect) {
        cancelled = false
        clear()
      } else if (!cancelled) {
        selectionBoxReporter.current?.(selectionBoxInFlow(state.userSelectionRect, state.transform))
      }
    }
    publish(store.getState())
    const unsubscribe = store.subscribe((next, previous) => {
      if (next.userSelectionRect !== previous.userSelectionRect || next.userSelectionActive !== previous.userSelectionActive || next.transform !== previous.transform) publish(next)
    })
    window.addEventListener('pointerup', cancel, true)
    window.addEventListener('pointercancel', cancel, true)
    window.addEventListener('blur', cancel)
    return () => {
      unsubscribe()
      window.removeEventListener('pointerup', cancel, true)
      window.removeEventListener('pointercancel', cancel, true)
      window.removeEventListener('blur', cancel)
      clear()
    }
  }, [isActive, store])

  // Un geste de souris se diffuse pendant qu'il se fait, et ne compte
  // que pour une seule étape d'annulation.
  const gesture = useGestureStream(dispatch)
  const paneRef = useRef<HTMLElement | null>(null)

  /*
   * Les gestes de la zone de dessin passent tous par une écoute en phase
   * de capture, sur l'élément : React Flow arrête la propagation de ces
   * évènements, donc un gestionnaire React posé plus haut ne les verrait
   * jamais passer. Elle porte la position du pointeur qu'on diffuse aux
   * autres, la pose d'une bulle, et le trait du crayon.
   */
  const strokeRef = useRef<InkPoint[] | null>(null)
  const capturedPointer = useRef<number | null>(null)
  /*
   * Les écouteurs se posent une fois pour toutes, et lisent l'état du
   * moment dans une ref. Les relier aux props les ferait reposer à chaque
   * rendu, et le nettoyage effacerait le trait en cours : or le canevas
   * se rend à la cadence des curseurs des autres.
   */
  const gestureRef = useRef({ onPointerFlow, placing, onPlacePin, ink })
  gestureRef.current = { onPointerFlow, placing, onPlacePin, ink }
  useEffect(() => {
    if (isActive && ink?.active) return
    const pointer = capturedPointer.current
    capturedPointer.current = null
    const pane = paneRef.current
    if (pointer !== null && pane?.hasPointerCapture(pointer)) pane.releasePointerCapture(pointer)
    if (strokeRef.current !== null) {
      strokeRef.current = null
      gestureRef.current.ink?.onStroke(null)
    }
  }, [isActive, ink?.active])


  /*
   * Une seule porte pour les gestes d'outil. Posée sur la section, en
   * capture, elle passe avant React Flow : un stopPropagation() y suffit
   * pour qu'un clic de bulle ou un trait de crayon ne devienne ni une
   * sélection au rectangle, ni un déplacement de nœud.
   */
  useEffect(() => {
    const pane = paneRef.current
    if (pane === null) {
      return
    }
    const flowAt = (event: PointerEvent) => {
      const point = screenToFlowPosition({ x: event.clientX, y: event.clientY })
      return { x: Math.max(-1_000_000, Math.min(1_000_000, point.x)), y: Math.max(-1_000_000, Math.min(1_000_000, point.y)) }
    }

    const onDown = (event: PointerEvent) => {
      if ((event.target as HTMLElement).closest?.('button,input,select,textarea,a')) return
      const { placing: placingNow, onPlacePin: place, ink: inkNow } = gestureRef.current
      if (placingNow && place) {
        event.stopPropagation()
        event.preventDefault()
        place(flowAt(event))
        return
      }
      if (inkNow?.active === true && event.button === 0 && event.isPrimary) {
        event.stopPropagation()
        event.preventDefault()
        capturedPointer.current = event.pointerId
        pane.setPointerCapture(event.pointerId)
        strokeRef.current = appendInkPoint([], flowAt(event))
        inkNow.onStroke(strokeRef.current)
      }
    }

    const endStroke = () => {
      const pointer = capturedPointer.current
      capturedPointer.current = null
      if (pointer !== null && pane.hasPointerCapture(pointer)) pane.releasePointerCapture(pointer)
      if (strokeRef.current !== null) {
        strokeRef.current = null
        gestureRef.current.ink?.onStroke(null)
      }
    }

    const onMove = (event: PointerEvent) => {
      if (strokeRef.current !== null) {
        // Le mouvement n'est arrêté que pendant un trait : hors geste, la
        // position du pointeur doit continuer de partir aux autres.
        event.stopPropagation()
        strokeRef.current = appendInkPoint(strokeRef.current, flowAt(event))
        gestureRef.current.ink?.onStroke(strokeRef.current)
        return
      }
      gestureRef.current.onPointerFlow?.(flowAt(event))
    }

    const onLeave = () => gestureRef.current.onPointerFlow?.(null)
    const onClickCapture = (event: MouseEvent) => {
      // Sinon le volet vide la sélection juste après avoir posé la bulle.
      if (gestureRef.current.placing) {
        event.stopPropagation()
        event.preventDefault()
      }
    }

    pane.addEventListener('lostpointercapture', endStroke, true)
    window.addEventListener('blur', endStroke)
    pane.addEventListener('pointerdown', onDown, true)
    pane.addEventListener('pointermove', onMove, true)
    pane.addEventListener('pointerleave', onLeave, true)
    window.addEventListener('pointerup', endStroke, true)
    pane.addEventListener('pointerup', endStroke, true)
    pane.addEventListener('pointercancel', endStroke, true)
    pane.addEventListener('click', onClickCapture, true)
    return () => {
      pane.removeEventListener('lostpointercapture', endStroke, true)
      window.removeEventListener('blur', endStroke)
      pane.removeEventListener('pointerdown', onDown, true)
      pane.removeEventListener('pointermove', onMove, true)
      pane.removeEventListener('pointerleave', onLeave, true)
      window.removeEventListener('pointerup', endStroke, true)
      pane.removeEventListener('pointerup', endStroke, true)
      pane.removeEventListener('pointercancel', endStroke, true)
      pane.removeEventListener('click', onClickCapture, true)
      endStroke()
    }
  }, [screenToFlowPosition])
  const [nodes, setNodes] = useState<McdFlowNode[]>([])
  const [edges, setEdges] = useState<LegFlowEdge[]>([])

  /*
   * Resynchronise la vue depuis le modèle. Un nœud en cours de glisser
   * garde sa position locale, plus fraîche que le layout.
   *
   * La mesure d'un nœud se conserve d'un relevé à l'autre : les objets
   * sont neufs à chaque fois, et un nœud qui perdrait sa taille au
   * milieu d'un glisser ne serait plus déplaçable pour React Flow.
   */
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  const lastEmittedSelectionRef = useRef<CanvasSelection | null>(null)

  useEffect(() => {
    void locale // Les noms accessibles suivent la langue, sans changer les identifiants.
    const derived = mcdToFlow(state.mcd, state.layout)
    const currentSelection = selectionRef.current
    setNodes((current) => {
      const byId = new Map(current.map((node) => [node.id, node]))
      return derived.nodes.map((node) => {
        const existing = byId.get(node.id)
        const measured = existing?.measured ? { measured: existing.measured } : {}
        if (existing?.dragging) {
          return {
            ...node,
            ...measured,
            position: existing.position,
            dragging: true,
            selected: existing.selected,
          }
        }
        return { ...node, ...measured, selected: currentSelection.nodeIds.has(node.id) }
      })
    })
    setEdges(derived.edges.map((edge) => ({ ...edge, selected: currentSelection.edgeIds.has(edge.id) })))
  }, [state.mcd, state.layout, locale])

  useEffect(() => {
    if (lastEmittedSelectionRef.current === selection) {
      return
    }
    setNodes((current) => {
      let changed = false
      const next = current.map((node) => {
        const shouldSelect = selection.nodeIds.has(node.id)
        if (Boolean(node.selected) === shouldSelect) return node
        changed = true
        return { ...node, selected: shouldSelect }
      })
      return changed ? next : current
    })
    setEdges((current) => {
      let changed = false
      const next = current.map((edge) => {
        const shouldSelect = selection.edgeIds.has(edge.id)
        if (Boolean(edge.selected) === shouldSelect) return edge
        changed = true
        return { ...edge, selected: shouldSelect }
      })
      return changed ? next : current
    })
  }, [selection])

  /*
   * Le côté d'accroche de chaque patte, recalculé à chaque image depuis les
   * positions vivantes et les tailles mesurées. Le modèle, lui, n'est écrit
   * qu'à la cadence du geste : s'y fier ferait courir le trait après son
   * bloc. Même idée que la vue MPD, qui dérive ses liens de ses nœuds.
   *
   * On ne touche jamais à l'état `edges` : il reste le seul propriétaire de
   * la sélection. Et quand aucun côté ne change, on rend le tableau reçu,
   * donc React Flow ne réconcilie pas les liens pour rien.
   */
  const [edgeModes, setEdgeModes] = useState<Map<string, EdgeDisplayMode>>(() => new Map())
  const anchoredCacheRef = useRef<Map<string, { base: LegFlowEdge; result: LegFlowEdge }>>(new Map())
  const anchoredListRef = useRef<LegFlowEdge[]>([])

  const anchoredEdges = useMemo(() => {
    const boxes = new Map(nodes.map((node) => [node.id, anchorBox(node)]))
    const nextCache = new Map<string, { base: LegFlowEdge; result: LegFlowEdge }>()

    // 1. Calculer les ancrages de base et répartir les enfants d'héritage sur les 3 points du bas.
    const inhChildGroups = new Map<string, LegFlowEdge[]>()
    for (const edge of edges) {
      if (edge.id.startsWith('inh-c-')) {
        const list = inhChildGroups.get(edge.source) ?? []
        list.push(edge)
        inhChildGroups.set(edge.source, list)
      }
    }
    const inhChildHandles = new Map<string, string>()
    for (const group of inhChildGroups.values()) {
      const sorted = [...group].sort((a, b) => {
        const ba = boxes.get(a.target)
        const bb = boxes.get(b.target)
        const ax = ba ? ba.x + ba.width / 2 : 0
        const bx = bb ? bb.x + bb.width / 2 : 0
        return ax !== bx ? ax - bx : a.id.localeCompare(b.id)
      })
      const n = sorted.length
      const slots =
        n === 1
          ? ['bottom']
          : n === 2
            ? ['bottom-left', 'bottom-right']
            : ['bottom-left', 'bottom', 'bottom-right']
      sorted.forEach((edge, i) => {
        const slot = n <= 3 ? slots[i] : slots[Math.round((i * 2) / (n - 1))]
        inhChildHandles.set(edge.id, slot)
      })
    }

    interface ResolvedEdge {
      edge: LegFlowEdge
      edgeMode: EdgeDisplayMode
      sourceHandle?: string
      targetHandle?: string
      sourceBox?: ReturnType<typeof anchorBox>
      targetBox?: ReturnType<typeof anchorBox>
    }

    const resolved: ResolvedEdge[] = edges.map((edge) => {
      const hasCustom = Boolean(edge.data?.labelPosition)
      const edgeMode = edgeModes.get(edge.id) ?? (hasCustom ? 'curved' : 'step')
      const source = boxes.get(edge.source)
      const target = boxes.get(edge.target)
      if (!source || !target) {
        return { edge, edgeMode, sourceHandle: edge.sourceHandle ?? undefined, targetHandle: edge.targetHandle ?? undefined }
      }
      const useLabelAnchor = edgeMode === 'curved' || edgeMode === 'straight-offset'
      if (edge.id.startsWith('inh-p-')) {
        const targetAnchors = pickAnchors(source, target)
        return {
          edge,
          edgeMode,
          sourceHandle: 'top',
          targetHandle: targetAnchors.targetHandle,
          sourceBox: source,
          targetBox: target,
        }
      }
      if (edge.id.startsWith('inh-c-')) {
        const targetAnchors = pickAnchors(source, target)
        return {
          edge,
          edgeMode,
          sourceHandle: inhChildHandles.get(edge.id) ?? 'bottom',
          targetHandle: targetAnchors.targetHandle,
          sourceBox: source,
          targetBox: target,
        }
      }
      const anchors = pickAnchorsTowards(source, target, useLabelAnchor ? edge.data?.labelPosition : undefined)
      return {
        edge,
        edgeMode,
        sourceHandle: anchors.sourceHandle,
        targetHandle: anchors.targetHandle,
        sourceBox: source,
        targetBox: target,
      }
    })

    // 2. Séparer les branches qui partagent le même point d'ancrage (évite le chevauchement).
    const sourceOffsets = new Map<string, { x: number; y: number }>()
    const targetOffsets = new Map<string, { x: number; y: number }>()
    const stepPositions = new Map<string, number>()

    const sourceGroups = new Map<string, ResolvedEdge[]>()
    const targetGroups = new Map<string, ResolvedEdge[]>()
    for (const item of resolved) {
      if (item.sourceHandle && item.sourceBox && item.targetBox) {
        const key = `${item.edge.source}:${item.sourceHandle}`
        const list = sourceGroups.get(key) ?? []
        list.push(item)
        sourceGroups.set(key, list)
      }
      if (item.targetHandle && item.sourceBox && item.targetBox) {
        const key = `${item.edge.target}:${item.targetHandle}`
        const list = targetGroups.get(key) ?? []
        list.push(item)
        targetGroups.set(key, list)
      }
    }

    for (const group of sourceGroups.values()) {
      if (group.length < 2) continue
      const handle = group[0].sourceHandle!
      const horizontal = handle === 'left' || handle === 'right'
      const sorted = [...group].sort((a, b) => {
        const ca = horizontal ? a.targetBox!.y + a.targetBox!.height / 2 : a.targetBox!.x + a.targetBox!.width / 2
        const cb = horizontal ? b.targetBox!.y + b.targetBox!.height / 2 : b.targetBox!.x + b.targetBox!.width / 2
        return ca !== cb ? ca - cb : a.edge.id.localeCompare(b.edge.id)
      })
      const n = sorted.length
      sorted.forEach((item, i) => {
        const delta = i - (n - 1) / 2
        const spread = Math.round(delta * 8)
        sourceOffsets.set(item.edge.id, horizontal ? { x: 0, y: spread } : { x: spread, y: 0 })
        const stepPos = Math.max(0.2, Math.min(0.8, Number((0.5 + delta * 0.14).toFixed(3))))
        stepPositions.set(item.edge.id, stepPos)
      })
    }

    for (const group of targetGroups.values()) {
      if (group.length < 2) continue
      const handle = group[0].targetHandle!
      const horizontal = handle === 'left' || handle === 'right'
      const sorted = [...group].sort((a, b) => {
        const ca = horizontal ? a.sourceBox!.y + a.sourceBox!.height / 2 : a.sourceBox!.x + a.sourceBox!.width / 2
        const cb = horizontal ? b.sourceBox!.y + b.sourceBox!.height / 2 : b.sourceBox!.x + b.sourceBox!.width / 2
        return ca !== cb ? ca - cb : a.edge.id.localeCompare(b.edge.id)
      })
      const n = sorted.length
      sorted.forEach((item, i) => {
        const delta = i - (n - 1) / 2
        const spread = Math.round(delta * 8)
        targetOffsets.set(item.edge.id, horizontal ? { x: 0, y: spread } : { x: spread, y: 0 })
      })
    }

    const next = resolved.map(({ edge, edgeMode, sourceHandle, targetHandle }) => {
      const sOff = sourceOffsets.get(edge.id)
      const tOff = targetOffsets.get(edge.id)
      const stepPos = stepPositions.get(edge.id)
      const cached = anchoredCacheRef.current.get(edge.id)
      const sameOffsets = (a?: { x: number; y: number }, b?: { x: number; y: number }) =>
        (a?.x ?? 0) === (b?.x ?? 0) && (a?.y ?? 0) === (b?.y ?? 0)
      if (
        cached &&
        cached.base === edge &&
        cached.result.sourceHandle === sourceHandle &&
        cached.result.targetHandle === targetHandle &&
        cached.result.data?.edgeMode === edgeMode &&
        sameOffsets(cached.result.data?.sourceOffset, sOff) &&
        sameOffsets(cached.result.data?.targetOffset, tOff) &&
        cached.result.data?.stepPosition === stepPos
      ) {
        nextCache.set(edge.id, cached)
        return cached.result
      }
      const result: LegFlowEdge = {
        ...edge,
        ...(sourceHandle !== undefined ? { sourceHandle } : {}),
        ...(targetHandle !== undefined ? { targetHandle } : {}),
        data: {
          ...edge.data,
          edgeMode,
          ...(sOff ? { sourceOffset: sOff } : {}),
          ...(tOff ? { targetOffset: tOff } : {}),
          ...(stepPos !== undefined ? { stepPosition: stepPos } : {}),
        },
      }
      nextCache.set(edge.id, { base: edge, result })
      return result
    })
    anchoredCacheRef.current = nextCache
    const prevList = anchoredListRef.current
    if (next.length === prevList.length && next.every((edge, index) => edge === prevList[index])) {
      return prevList
    }
    anchoredListRef.current = next
    return next
  }, [edges, nodes, edgeModes])

  const onNodesChange = useCallback(
    (changes: NodeChange<McdFlowNode>[]) => {
      setNodes((current) => applyNodeChanges(changes, current))
      for (const change of changes) {
        if (change.type === 'position' && change.position && change.dragging !== true) {
          /*
           * Deux cas arrivent ici. Les flèches du clavier, sans geste en
           * cours : position finale immédiate, fondue par cible comme
           * avant. Et la fin d'un glisser de souris, que React Flow
           * écrit juste avant d'appeler onNodeDragStop : le jeton la
           * rattache alors au geste, donc un glisser groupé reste une
           * seule étape d'annulation.
           */
          dispatch({
            type: 'MOVE_NODE',
            id: change.id,
            position: change.position,
            gesture: gesture.token() ?? undefined,
          })
        }
      }
    },
    [dispatch, gesture],
  )

  const onNodeDragStart = useCallback<OnNodeDrag<McdFlowNode>>(() => {
    gesture.begin()
  }, [gesture])

  /*
   * Pendant le glisser, les positions intermédiaires partent à cadence
   * tenue : l'autre participant voit le mouvement, au lieu d'attendre
   * le lâcher. Celui qui glisse garde sa fluidité, parce que l'effet de
   * resynchronisation préserve la position locale d'un nœud en cours de
   * glisser.
   */
  const onNodeDrag = useCallback<OnNodeDrag<McdFlowNode>>(
    (_event, _node, draggedNodes) => {
      gesture.push({
        type: 'MOVE_NODES',
        moves: draggedNodes.map((dragged) => ({ id: dragged.id, position: dragged.position })),
        gesture: gesture.token() ?? gesture.begin(),
      })
    },
    [gesture],
  )

  // Lâcher : les positions exactes, et le geste se referme. L'attente
  // est jetée, sinon une image en retard reposerait le nœud à côté.
  const onNodeDragStop = useCallback<OnNodeDrag<McdFlowNode>>(
    (_event, _node, draggedNodes) => {
      gesture.commit({
        type: 'MOVE_NODES',
        moves: draggedNodes.map((dragged) => ({ id: dragged.id, position: dragged.position })),
        gesture: gesture.token() ?? undefined,
      })
    },
    [gesture],
  )

  const onEdgesChange = useCallback(
    (changes: EdgeChange<LegFlowEdge>[]) => {
      setEdges((current) => applyEdgeChanges(changes, current))
    },
    [],
  )

  const handleFlowSelectionChange = useCallback<OnSelectionChangeFunc<McdFlowNode, LegFlowEdge>>(
    ({ nodes: selectedNodes, edges: selectedEdges }) => {
      onSelectionChange((previous) => {
        if (
          previous.nodeIds.size === selectedNodes.length &&
          previous.edgeIds.size === selectedEdges.length &&
          selectedNodes.every((n) => previous.nodeIds.has(n.id)) &&
          selectedEdges.every((e) => previous.edgeIds.has(e.id))
        ) {
          return previous
        }
        const next: CanvasSelection = {
          nodeIds: new Set(selectedNodes.map((n) => n.id)),
          edgeIds: new Set(selectedEdges.map((e) => e.id)),
        }
        lastEmittedSelectionRef.current = next
        return next
      })
    },
    [onSelectionChange],
  )

  /*
   * Le sens est imposé : une patte va d'une association vers une entité.
   * La forme des ronds le dit déjà, `source` d'un côté et `target` de
   * l'autre, mais c'est la règle du modèle qui le prouve, et c'est elle qui
   * est couverte par un test.
   */
  const isValidConnection = useCallback<IsValidConnection<LegFlowEdge>>(
    (connection) => {
      if (canCreateLeg(state.mcd, connection.source, connection.target)) return true
      if (canCreateLeg(state.mcd, connection.target, connection.source)) return true
      const isInheritanceLink =
        (state.mcd.inheritances?.some((i) => i.id === connection.source) &&
          state.mcd.entities.some((e) => e.id === connection.target)) ||
        (state.mcd.inheritances?.some((i) => i.id === connection.target) &&
          state.mcd.entities.some((e) => e.id === connection.source))
      if (isInheritanceLink) return true
      const bothEntities =
        connection.source !== connection.target &&
        state.mcd.entities.some((e) => e.id === connection.source) &&
        state.mcd.entities.some((e) => e.id === connection.target)
      return bothEntities
    },
    [state.mcd],
  )

  const onConnect = useCallback(
    (connection: Connection) => {
      if (canCreateLeg(state.mcd, connection.source, connection.target)) {
        dispatch({ type: 'ADD_LEG', associationId: connection.source, entityId: connection.target })
        return
      }
      if (canCreateLeg(state.mcd, connection.target, connection.source)) {
        dispatch({ type: 'ADD_LEG', associationId: connection.target, entityId: connection.source })
        return
      }

      const inhFromSource = state.mcd.inheritances?.find((i) => i.id === connection.source)
      if (inhFromSource && state.mcd.entities.some((e) => e.id === connection.target)) {
        if (connection.sourceHandle === 'top') {
          dispatch({ type: 'UPDATE_INHERITANCE', id: inhFromSource.id, patch: { parentId: connection.target } })
        } else {
          const children = inhFromSource.childIds.includes(connection.target)
            ? inhFromSource.childIds
            : [...inhFromSource.childIds, connection.target]
          dispatch({ type: 'UPDATE_INHERITANCE', id: inhFromSource.id, patch: { childIds: children } })
        }
        return
      }

      const inhFromTarget = state.mcd.inheritances?.find((i) => i.id === connection.target)
      if (inhFromTarget && state.mcd.entities.some((e) => e.id === connection.source)) {
        if (connection.targetHandle === 'top') {
          dispatch({ type: 'UPDATE_INHERITANCE', id: inhFromTarget.id, patch: { parentId: connection.source } })
        } else {
          const children = inhFromTarget.childIds.includes(connection.source)
            ? inhFromTarget.childIds
            : [...inhFromTarget.childIds, connection.source]
          dispatch({ type: 'UPDATE_INHERITANCE', id: inhFromTarget.id, patch: { childIds: children } })
        }
        return
      }

      if (
        connection.source !== connection.target &&
        state.mcd.entities.some((e) => e.id === connection.source) &&
        state.mcd.entities.some((e) => e.id === connection.target)
      ) {
        const srcPos = state.layout[connection.source] ?? { x: 120, y: 120 }
        const tgtPos = state.layout[connection.target] ?? { x: 120, y: 120 }
        dispatch({
          type: 'ADD_INHERITANCE',
          position: {
            x: Math.round((srcPos.x + tgtPos.x) / 2),
            y: Math.round((srcPos.y + tgtPos.y) / 2),
          },
          parentId: connection.target,
          childIds: [connection.source],
          constraint: 'none',
        })
      }
    },
    [dispatch, state.layout, state.mcd],
  )

  /*
   * Un tracé en cours ne passe jamais par le modèle : il part dans la
   * présence, comme un curseur, et disparaît au lâcher. L'ancrage se lit
   * dans le store, donc le trait des autres part exactement d'où part le
   * mien.
   */
  const onConnectStart = useCallback<OnConnectStart>(() => {
    const { connection } = store.getState()
    onDraftLink?.(connection.inProgress ? { x: connection.from.x, y: connection.from.y } : null)
  }, [store, onDraftLink])

  const onConnectEnd = useCallback<OnConnectEnd>(() => {
    onDraftLink?.(null)
  }, [onDraftLink])

  const onNodesDelete = useCallback(
    (deleted: McdFlowNode[]) => {
      for (const node of deleted) {
        dispatch(
          node.type === 'entity'
            ? { type: 'DELETE_ENTITY', id: node.id }
            : node.type === 'association'
            ? { type: 'DELETE_ASSOCIATION', id: node.id }
            : node.type === 'inheritance'
            ? { type: 'DELETE_INHERITANCE', id: node.id }
            : { type: 'DELETE_POSTIT', id: node.id },
        )
      }
      // React Flow n'émet pas de désélection pour un nœud supprimé :
      // on purge la sélection pour ne pas garder d'ids morts.
      onSelectionChange((previous) => {
        const nodeIds = new Set(previous.nodeIds)
        for (const node of deleted) {
          nodeIds.delete(node.id)
        }
        return { ...previous, nodeIds }
      })
    },
    [dispatch, onSelectionChange],
  )

  // Suppression groupée : au-delà de deux éléments d'un coup, une
  // confirmation modale. L'erreur reste annulable avec Ctrl+Z.
  // React Flow attend la résolution de la promesse pendant que la
  // boîte est ouverte.
  const [pendingDelete, setPendingDelete] = useState<{
    count: number
    resolve: (confirmed: boolean) => void
  } | null>(null)

  const onBeforeDelete = useCallback(
    ({ nodes, edges }: { nodes: McdFlowNode[]; edges: LegFlowEdge[] }) => {
      const count = nodes.length + edges.length
      if (count <= 2) {
        return Promise.resolve(true)
      }
      return new Promise<boolean>((resolve) => {
        setPendingDelete({ count, resolve })
      })
    },
    [],
  )

  const closePendingDelete = useCallback(
    (confirmed: boolean) => {
      pendingDelete?.resolve(confirmed)
      setPendingDelete(null)
    },
    [pendingDelete],
  )

  const onEdgesDelete = useCallback(
    (deleted: LegFlowEdge[]) => {
      for (const edge of deleted) {
        if (edge.id.startsWith('inh-p-')) {
          const inhId = edge.id.slice(6)
          dispatch({ type: 'UPDATE_INHERITANCE', id: inhId, patch: { parentId: '' } })
        } else if (edge.id.startsWith('inh-c-')) {
          const rest = edge.id.slice(6)
          const inh = state.mcd.inheritances?.find((i) => rest.startsWith(`${i.id}-`))
          if (inh) {
            const childId = rest.slice(inh.id.length + 1)
            dispatch({
              type: 'UPDATE_INHERITANCE',
              id: inh.id,
              patch: { childIds: inh.childIds.filter((cid) => cid !== childId) },
            })
          }
        } else {
          dispatch({ type: 'DELETE_LEG', id: edge.id })
        }
      }
      onSelectionChange((previous) => {
        const edgeIds = new Set(previous.edgeIds)
        for (const edge of deleted) {
          edgeIds.delete(edge.id)
        }
        return { ...previous, edgeIds }
      })
    },
    [dispatch, onSelectionChange, state.mcd],
  )

  const renderedNodes = useMemo(
    () =>
      activeHighlightIds.size === 0
        ? nodes
        : nodes.map((node) =>
            activeHighlightIds.has(node.id)
              ? { ...node, className: `${node.className ? `${node.className} ` : ''}meriz-problem-blink` }
              : node,
          ),
    [nodes, activeHighlightIds],
  )

  return (
    <section ref={paneRef} aria-label={t("Zone de dessin du MCD")} className="relative min-h-0 min-w-0 flex-1 bg-canvas">
      <McdDispatchContext.Provider value={dispatch}>
      <RemoteSelectionContext.Provider value={canvasOthers}>
      <ReactFlow<McdFlowNode, LegFlowEdge>
        nodes={renderedNodes}
        edges={anchoredEdges}
        nodeTypes={nodeTypes}
        edgeTypes={edgeTypes}
        onNodesChange={onNodesChange}
        onEdgesChange={onEdgesChange}
        onSelectionChange={handleFlowSelectionChange}
        connectionMode={ConnectionMode.Loose}
        onEdgeClick={(_event, edge) => {
          setEdgeModes((prev) => {
            const next = new Map(prev)
            const hasCustom = Boolean((edge.data as { labelPosition?: unknown } | undefined)?.labelPosition)
            const current = prev.get(edge.id) ?? (hasCustom ? 'curved' : 'step')
            const updated: EdgeDisplayMode = !hasCustom
              ? (current === 'step' ? 'straight-axis' : 'step')
              : current === 'curved'
                ? 'straight-offset'
                : current === 'straight-offset'
                  ? 'straight-axis'
                  : current === 'straight-axis'
                    ? 'step'
                    : 'curved'
            next.set(edge.id, updated)
            return next
          })
        }}
        onNodeDragStart={onNodeDragStart}
        onNodeDrag={onNodeDrag}
        onNodeDragStop={onNodeDragStop}
        onConnect={readOnly ? undefined : onConnect}
        onConnectStart={readOnly ? undefined : onConnectStart}
        onConnectEnd={readOnly ? undefined : onConnectEnd}
        isValidConnection={isValidConnection}
        onNodesDelete={onNodesDelete}
        onEdgesDelete={onEdgesDelete}
        onBeforeDelete={onBeforeDelete}
        nodesDraggable={!readOnly && !annotationTool}
        nodesConnectable={!readOnly && !annotationTool}
        deleteKeyCode={isActive && !readOnly && !annotationTool ? ['Backspace', 'Delete'] : null}
        edgesFocusable
        fitView
        minZoom={0.1}
        fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
        // Sélection multiple : glisser gauche = zone de sélection
        // (toucher un élément suffit), Shift/Ctrl+clic = ajout.
        // Le déplacement de la vue passe au bouton du milieu ou droit,
        // et à la molette.
        connectionLineStyle={{ stroke: 'var(--c-mark)', strokeWidth: 1.5 }}
        ariaLabelConfig={ariaLabels}
        colorMode={theme.resolved}
        elementsSelectable={!annotationTool}
        selectionKeyCode={annotationTool ? null : 'Shift'}
        selectionOnDrag={!annotationTool}
        selectionMode={SelectionMode.Partial}
        multiSelectionKeyCode={['Shift', 'Control', 'Meta']}
        panOnDrag={annotationTool ? false : [1, 2]}
        panOnScroll
        proOptions={{ hideAttribution: true }}
      >
        <Background gap={16} />
        <RemoteSelections others={canvasOthers} nodes={nodes} />
        <RemoteInk others={canvasOthers} localInk={ink?.preview} saved={savedInk} hidden={hideInk} />
        {others && others.length > 0 && <RemoteDraftLinks others={canvasOthers} />}
        {others && others.length > 0 && <RemoteCursors others={canvasOthers} teacherTag={teacherTag} />}
        {pins && pins.length > 0 && onOpenPin && (
          <CommentPins
            pins={pins}
            onOpen={onOpenPin}
            revealed={revealedPin}
            muted={placing || ink?.active === true}
          />
        )}
      </ReactFlow>
      {annotationTool && <div className="absolute inset-0 z-20 touch-none cursor-crosshair" data-annotation-surface="true" aria-hidden="true" />}
      </RemoteSelectionContext.Provider>
      </McdDispatchContext.Provider>
      <ConfirmDialog
        open={pendingDelete !== null}
        title={t("Suppression groupée")}
        message={t("Supprimer {0} éléments d'un coup ? Vous pourrez annuler avec Ctrl+Z.", [pendingDelete?.count ?? 0])}
        confirmLabel={t("Oui, supprimer")}
        onConfirm={() => closePendingDelete(true)}
        onCancel={() => closePendingDelete(false)}
      />
    </section>
  )
}
