import { createContext, Fragment, useCallback, useContext, useEffect, useId, useMemo, useState } from 'react'
import type { Dispatch } from 'react'
import {
  applyNodeChanges,
  Background,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  ReactFlowProvider,
} from '@xyflow/react'
import type { Connection, Edge, EdgeChange, Node, NodeChange, NodeProps } from '@xyflow/react'
import type { Mcd } from '../model/mcd'
import type { McdAction } from '../model/mcdReducer'
import type { ExamMpdColumn, ExamMpdEdge, ExamMpdTable, ExamWork } from '../model/examWork'
import type { MpdSettings, MpdTable, SqlDialect } from '../model/mpd'
import { buildMpd, SQL_DIALECTS } from '../model/mpd'
import { mcdToMld } from '../model/mld'
import { ARIA_LABELS } from '../canvas/ariaLabels'
import { useTheme } from '../lib/useTheme'
import { useLanguage } from '../lib/useLanguage'
import { t } from '../i18n/runtime'
import { newId } from '../lib/id'
import { saveFileAs } from '../lib/download'
import { Select } from './ui/Select'
import { Button } from './ui/Button'
import { SqlTypeControl } from './SqlTypeControl'
import { useToast } from './ui/toastContext'

interface ExamMpdViewProps {
  mcd: Mcd
  settings: MpdSettings
  exam?: ExamWork
  dispatch: Dispatch<McdAction>
  readOnly?: boolean
  onDialectChange: (dialect: SqlDialect) => void
  onOverrideChange: (columnId: string, value: string) => void
  isActive: boolean
}

interface ExamMpdColumnView {
  id: string
  name: string
  sqlType: string
  isPrimaryKey: boolean
  isForeignKey: boolean
  isCustom: boolean
}

interface ExamMpdTableView {
  id: string
  name: string
  isCustom: boolean
  columns: ExamMpdColumnView[]
}

interface ExamMpdActions {
  readOnly: boolean
  onRenameTable: (tableId: string, name: string) => void
  onDeleteTable: (tableId: string) => void
  onAddColumn: (tableId: string) => void
  onUpdateColumn: (tableId: string, colId: string, patch: Partial<ExamMpdColumn>) => void
  onDeleteColumn: (tableId: string, colId: string) => void
}

const ExamMpdActionsContext = createContext<ExamMpdActions | null>(null)

type ExamTableFlowNode = Node<{ table: ExamMpdTableView }, 'examTable'>

function ExamTableNode({ data, selected }: NodeProps<ExamTableFlowNode>) {
  useLanguage()
  const { table } = data
  const actions = useContext(ExamMpdActionsContext)
  const readOnly = actions?.readOnly ?? true

  return (
    <div
      className={`min-w-60 rounded-node border bg-surface text-ink shadow-soft ${
        selected ? 'border-mark ring-3 ring-mark/45 ring-offset-2 ring-offset-canvas' : 'border-line-strong'
      }`}
    >
      <div
        className={`flex items-center justify-between gap-2 rounded-t-node border-b border-line px-3 py-2 text-sm font-semibold tracking-tight ${
          table.isCustom ? 'bg-accent text-on-accent' : 'bg-accent-soft text-ink'
        }`}
      >
        {table.isCustom && !readOnly ? (
          <input
            type="text"
            value={table.name}
            onChange={(e) => actions?.onRenameTable(table.id, e.target.value)}
            onPointerDown={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
            className="nodrag nopan min-w-0 flex-1 rounded bg-black/15 px-1.5 py-0.5 text-center text-sm font-semibold text-on-accent placeholder:text-on-accent/70 focus:outline-none"
          />
        ) : (
          <span className="flex-1 text-center">{table.name}</span>
        )}
        {table.isCustom && !readOnly && (
          <button
            type="button"
            title={t('Supprimer cette table')}
            aria-label={t('Supprimer cette table')}
            onClick={() => actions?.onDeleteTable(table.id)}
            onPointerDown={(e) => e.stopPropagation()}
            className="nodrag nopan shrink-0 rounded px-1 text-xs opacity-80 hover:bg-black/20 hover:opacity-100"
          >
            ✕
          </button>
        )}
      </div>
      <ul className="py-1.5 font-mono text-xs leading-6">
        {table.columns.length === 0 ? (
          <li className="px-3 py-1 italic text-ink-soft">{t('Aucune colonne')}</li>
        ) : (
          table.columns.map((column) => (
            <li key={column.id} className="relative flex items-center gap-2 px-3 py-0.5 hover:bg-surface-soft">
              <Handle
                type="target"
                id={`target:${column.id}`}
                position={Position.Left}
                className="!h-2.5 !w-2.5 !border-line-strong !bg-surface hover:!bg-accent"
              />
              <Handle
                type="source"
                id={`source-left:${column.id}`}
                position={Position.Left}
                className="!h-2.5 !w-2.5 !border-line-strong !bg-surface opacity-0 hover:opacity-100 hover:!bg-accent"
              />
              {column.isCustom && !readOnly ? (
                <>
                  <input
                    type="text"
                    value={column.name}
                    onChange={(e) => actions?.onUpdateColumn(table.id, column.id, { name: e.target.value })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    className={`nodrag nopan min-w-20 flex-1 rounded border border-line bg-shell/40 px-1 py-0.5 text-xs ${
                      column.isPrimaryKey ? 'font-medium underline decoration-accent-ink underline-offset-2' : ''
                    }`}
                  />
                  <input
                    type="text"
                    value={column.sqlType}
                    onChange={(e) => actions?.onUpdateColumn(table.id, column.id, { sqlType: e.target.value })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onKeyDown={(e) => e.stopPropagation()}
                    className="nodrag nopan w-20 rounded border border-line bg-shell/40 px-1 py-0.5 text-xs text-ink-soft"
                  />
                  <button
                    type="button"
                    onClick={() => actions?.onUpdateColumn(table.id, column.id, { isPrimaryKey: !column.isPrimaryKey })}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`nodrag nopan rounded-full px-1.5 text-nano font-medium ${
                      column.isPrimaryKey ? 'bg-accent text-on-accent' : 'border border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    {t('clé')}
                  </button>
                  <button
                    type="button"
                    onClick={() => actions?.onUpdateColumn(table.id, column.id, { isForeignKey: !column.isForeignKey })}
                    onPointerDown={(e) => e.stopPropagation()}
                    className={`nodrag nopan rounded-full px-1.5 text-nano font-medium ${
                      column.isForeignKey ? 'bg-accent-soft text-accent-ink ring-1 ring-accent-ink/40' : 'border border-line text-ink-soft hover:text-ink'
                    }`}
                  >
                    {t('FK')}
                  </button>
                  <button
                    type="button"
                    title={t('Supprimer cette colonne')}
                    aria-label={t('Supprimer cette colonne')}
                    onClick={() => actions?.onDeleteColumn(table.id, column.id)}
                    onPointerDown={(e) => e.stopPropagation()}
                    className="nodrag nopan rounded px-1 text-micro text-ink-soft hover:bg-danger-soft hover:text-danger"
                  >
                    ✕
                  </button>
                </>
              ) : (
                <>
                  <span className={column.isPrimaryKey ? 'font-medium underline decoration-accent-ink underline-offset-2' : ''}>
                    {column.name}
                  </span>
                  <span className="ml-auto text-ink-soft">{column.sqlType}</span>
                  {column.isPrimaryKey && (
                    <span className="rounded-full bg-accent-soft px-1.5 text-nano font-medium text-accent-ink">
                      {t('clé')}
                    </span>
                  )}
                </>
              )}
              <Handle
                type="target"
                id={`target-right:${column.id}`}
                position={Position.Right}
                className="!h-2.5 !w-2.5 !border-line-strong !bg-surface opacity-0 hover:opacity-100 hover:!bg-accent"
              />
              <Handle
                type="source"
                id={`source:${column.id}`}
                position={Position.Right}
                className="!h-2.5 !w-2.5 !border-line-strong !bg-surface hover:!bg-accent"
              />
            </li>
          ))
        )}
      </ul>
      {!readOnly && (
        <div className="border-t border-line px-3 py-1">
          <button
            type="button"
            onClick={() => actions?.onAddColumn(table.id)}
            onPointerDown={(e) => e.stopPropagation()}
            className="nodrag nopan text-micro font-medium text-accent-ink hover:underline"
          >
            + {t('Colonne')}
          </button>
        </div>
      )}
    </div>
  )
}

const nodeTypes = { examTable: ExamTableNode }

function rawMcdToExamTables(mcd: Mcd, settings: MpdSettings): MpdTable[] {
  return buildMpd(
    mcdToMld({
      properties: mcd.properties,
      entities: mcd.entities,
      associations: [],
    }),
    settings,
  )
}

function buildExamNodes(tables: ExamMpdTableView[]): ExamTableFlowNode[] {
  const cols = Math.max(1, Math.ceil(Math.sqrt(tables.length)))
  return tables.map((table, index) => ({
    id: table.id,
    type: 'examTable',
    position: {
      x: (index % cols) * 320 + 40,
      y: Math.floor(index / cols) * 260 + 40,
    },
    data: { table },
  }))
}

/**
 * Vue MPD en Mode Contrôle :
 * - Affiche uniquement les tables brutes issues des entités du MCD (sans FK ni tables de jonction automatiques).
 * - Permet à l'étudiant de tirer manuellement des flèches entre les propriétés.
 * - Affiche le panneau de droite pour choisir le dialecte et mapper les types SQL.
 */
export function ExamMpdView({
  mcd,
  settings,
  exam,
  dispatch,
  readOnly = false,
  onDialectChange,
  onOverrideChange,
  isActive,
}: ExamMpdViewProps) {
  useLanguage()
  const toast = useToast()
  const dialectSelectId = useId()
  const mappingPanelId = useId()
  const [mappingOpen, setMappingOpen] = useState(true)
  const visibilityClass = isActive ? 'flex min-h-0 flex-1 flex-col' : 'hidden'

  const baseTables = useMemo(() => rawMcdToExamTables(mcd, settings), [mcd, settings])
  const storedMpdTables = useMemo(() => exam?.mpdTables ?? [], [exam?.mpdTables])
  const tables: ExamMpdTableView[] = useMemo(() => {
    const extraByTableId = new Map<string, ExamMpdColumn[]>()
    const customTables: ExamMpdTable[] = []
    for (const tEntry of storedMpdTables) {
      if (tEntry.isCustom) customTables.push(tEntry)
      else extraByTableId.set(tEntry.id, tEntry.columns)
    }
    const entityViews: ExamMpdTableView[] = baseTables.map((tbl) => ({
      id: tbl.id,
      name: tbl.name,
      isCustom: false,
      columns: [
        ...tbl.columns.map((c) => ({
          id: c.id,
          name: c.name,
          sqlType: c.sqlType,
          isPrimaryKey: c.isPrimaryKey,
          isForeignKey: false,
          isCustom: false,
        })),
        ...(extraByTableId.get(tbl.id) ?? []).map((c) => ({
          id: c.id,
          name: c.name,
          sqlType: c.sqlType,
          isPrimaryKey: Boolean(c.isPrimaryKey),
          isForeignKey: Boolean(c.isForeignKey),
          isCustom: true,
        })),
      ],
    }))
    const customViews: ExamMpdTableView[] = customTables.map((tbl) => ({
      id: tbl.id,
      name: tbl.name,
      isCustom: true,
      columns: tbl.columns.map((c) => ({
        id: c.id,
        name: c.name,
        sqlType: c.sqlType,
        isPrimaryKey: Boolean(c.isPrimaryKey),
        isForeignKey: Boolean(c.isForeignKey),
        isCustom: true,
      })),
    }))
    return [...entityViews, ...customViews]
  }, [baseTables, storedMpdTables])

  const updateMpdTables = useCallback(
    (updater: (prev: ExamMpdTable[]) => ExamMpdTable[]) => {
      if (readOnly) return
      dispatch({ type: 'UPDATE_EXAM_WORK', patch: { mpdTables: updater(storedMpdTables) } })
    },
    [readOnly, storedMpdTables, dispatch],
  )

  const handleAddTable = () => {
    const idx = storedMpdTables.filter((tEntry) => tEntry.isCustom).length + 1
    updateMpdTables((prev) => [
      ...prev,
      { id: newId(), name: `Table_${idx}`, isCustom: true, columns: [] },
    ])
  }

  const mpdActions = useMemo<ExamMpdActions>(
    () => ({
      readOnly,
      onRenameTable: (tableId, name) =>
        updateMpdTables((prev) => prev.map((tbl) => (tbl.id === tableId ? { ...tbl, name } : tbl))),
      onDeleteTable: (tableId) => {
        updateMpdTables((prev) => prev.filter((tbl) => tbl.id !== tableId))
        dispatch({
          type: 'UPDATE_EXAM_WORK',
          patch: { mpdEdges: (exam?.mpdEdges ?? []).filter((e) => e.source !== tableId && e.target !== tableId) },
        })
      },
      onAddColumn: (tableId) => {
        const newCol: ExamMpdColumn = {
          id: newId(),
          name: 'colonne',
          sqlType: 'INT',
          isForeignKey: true,
        }
        updateMpdTables((prev) => {
          const exists = prev.some((tbl) => tbl.id === tableId)
          if (exists) {
            return prev.map((tbl) => (tbl.id === tableId ? { ...tbl, columns: [...tbl.columns, newCol] } : tbl))
          }
          return [...prev, { id: tableId, name: '', isCustom: false, columns: [newCol] }]
        })
      },
      onUpdateColumn: (tableId, colId, patch) =>
        updateMpdTables((prev) =>
          prev.map((tbl) =>
            tbl.id === tableId
              ? { ...tbl, columns: tbl.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c)) }
              : tbl,
          ),
        ),
      onDeleteColumn: (tableId, colId) =>
        updateMpdTables((prev) =>
          prev.map((tbl) =>
            tbl.id === tableId ? { ...tbl, columns: tbl.columns.filter((c) => c.id !== colId) } : tbl,
          ),
        ),
    }),
    [readOnly, updateMpdTables, dispatch, exam?.mpdEdges],
  )

  const [nodes, setNodes] = useState<ExamTableFlowNode[]>(() => buildExamNodes(tables))
  const [revealed, setRevealed] = useState(isActive)

  useEffect(() => {
    if (isActive) setRevealed(true)
  }, [isActive])

  useEffect(() => {
    setNodes((current) => {
      const byId = new Map(current.map((n) => [n.id, n]))
      return buildExamNodes(tables).map((node) => {
        const existing = byId.get(node.id)
        return existing ? { ...node, position: existing.position } : node
      })
    })
  }, [tables])

  const onNodesChange = useCallback((changes: NodeChange<ExamTableFlowNode>[]) => {
    setNodes((current) => applyNodeChanges(changes, current))
  }, [])

  const rawEdges = useMemo(() => exam?.mpdEdges ?? [], [exam?.mpdEdges])
  const [selectedEdgeIds, setSelectedEdgeIds] = useState<Set<string>>(() => new Set())
  const [straightEdgeIds, setStraightEdgeIds] = useState<Set<string>>(() => new Set())
  const flowEdges: Edge[] = useMemo(() => {
    const posById = new Map(nodes.map((n) => [n.id, n.position]))
    return rawEdges.map((e) => {
      const srcPos = posById.get(e.source)
      const tgtPos = posById.get(e.target)
      const srcCol = e.sourceHandle.replace(/^(source-left|source):/, '')
      const tgtCol = e.targetHandle.replace(/^(target-right|target):/, '')
      const goLeft = srcPos && tgtPos ? tgtPos.x + 110 < srcPos.x : false
      return {
        id: e.id,
        source: e.source,
        sourceHandle: goLeft ? `source-left:${srcCol}` : `source:${srcCol}`,
        target: e.target,
        targetHandle: goLeft ? `target-right:${tgtCol}` : `target:${tgtCol}`,
        selected: selectedEdgeIds.has(e.id),
        type: straightEdgeIds.has(e.id) ? 'straight' : 'smoothstep',
        markerEnd: { type: MarkerType.ArrowClosed },
        style: { strokeWidth: selectedEdgeIds.has(e.id) ? 2.5 : 1.8, cursor: 'pointer' },
      }
    })
  }, [rawEdges, nodes, selectedEdgeIds, straightEdgeIds])

  const isValidConnection = useCallback(
    (connection: Edge | Connection) => {
      if (!connection.source || !connection.target || !connection.sourceHandle || !connection.targetHandle) return false
      if (connection.source === connection.target && connection.sourceHandle.replace('source:', '') === connection.targetHandle.replace('target:', '')) return false
      return !rawEdges.some(
        (e) =>
          e.source === connection.source &&
          e.target === connection.target &&
          e.sourceHandle === connection.sourceHandle &&
          e.targetHandle === connection.targetHandle,
      )
    },
    [rawEdges],
  )

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (readOnly || !isValidConnection(connection)) return
      const nextEdge: ExamMpdEdge = {
        id: newId(),
        source: connection.source!,
        sourceHandle: connection.sourceHandle!,
        target: connection.target!,
        targetHandle: connection.targetHandle!,
      }
      dispatch({ type: 'UPDATE_EXAM_WORK', patch: { mpdEdges: [...rawEdges, nextEdge] } })
    },
    [readOnly, isValidConnection, rawEdges, dispatch],
  )

  const handleEdgesChange = useCallback(
    (changes: EdgeChange[]) => {
      const nextSelected = new Set(selectedEdgeIds)
      let selectionChanged = false
      for (const c of changes) {
        if (c.type === 'select') {
          selectionChanged = true
          if (c.selected) nextSelected.add(c.id)
          else nextSelected.delete(c.id)
        }
      }
      if (selectionChanged) setSelectedEdgeIds(nextSelected)
      if (readOnly) return
      const removedIds = new Set(changes.filter((c) => c.type === 'remove').map((c) => c.id))
      if (removedIds.size > 0) {
        dispatch({ type: 'UPDATE_EXAM_WORK', patch: { mpdEdges: rawEdges.filter((e) => !removedIds.has(e.id)) } })
      }
    },
    [readOnly, rawEdges, selectedEdgeIds, dispatch],
  )

  const handleExport = async () => {
    const tableById = new Map(tables.map((tbl) => [tbl.id, tbl]))
    const colName = (tableId: string, handle: string) => {
      const colId = handle.replace(/^(source|target):/, '')
      const tbl = tableById.get(tableId)
      const col = tbl?.columns.find((c) => c.id === colId)
      return `${tbl?.name ?? tableId}.${col?.name ?? colId}`
    }
    const lines = tables.map((tbl) => {
      const cols = tbl.columns
        .map((c) => `${c.name} ${c.sqlType}${c.isPrimaryKey ? ' PK' : ''}${c.isForeignKey ? ' FK' : ''}`)
        .join(', ')
      return `${tbl.name} (${cols})`
    })
    const links = rawEdges.map((e) => `${colName(e.source, e.sourceHandle)} -> ${colName(e.target, e.targetHandle)}`)
    const content = [...lines, ...(links.length ? ['', '# Liaisons manuelles :', ...links] : [])].join('\n')
    const res = await saveFileAs('mpd.txt', new Blob([content], { type: 'text/plain;charset=utf-8' }), t('MPD (Modèle Physique de Données)'), {
      'text/plain': ['.txt'],
    })
    toast(res === 'cancelled' ? t('Export annulé.') : t('Module exporté ({0}).', ['mpd.txt']))
  }

  const theme = useTheme()
  const ariaLabels = useMemo(() => ({ ...ARIA_LABELS }), [])

  return (
    <section aria-label={t('Vue MPD')} className={visibilityClass}>
      <div className="flex flex-wrap items-center gap-3 border-b border-line bg-surface px-4 py-2">
        <label htmlFor={dialectSelectId} className="text-xs font-medium text-ink-soft">
          {t('Dialecte SQL')}
        </label>
        <Select
          id={dialectSelectId}
          value={settings.dialect}
          disabled={readOnly}
          onValueChange={(value) => onDialectChange(value as SqlDialect)}
          className="rounded-lg border border-line-strong px-1.5 py-1 font-mono text-xs"
        >
          {SQL_DIALECTS.map((dialect) => (
            <option key={dialect.id} value={dialect.id}>
              {dialect.label}
            </option>
          ))}
        </Select>
        <Button
          size="sm"
          aria-expanded={mappingOpen}
          aria-controls={mappingPanelId}
          onClick={() => setMappingOpen((open) => !open)}
        >
          <span aria-hidden="true" className="text-ink-soft">
            {mappingOpen ? '▸' : '◂'}
          </span>
          {t('Mappage des types')}
        </Button>
        {!readOnly && (
          <Button size="sm" variant="ghost" onClick={handleAddTable}>
            + {t('Nouvelle table')}
          </Button>
        )}
        <Button size="sm" onClick={() => void handleExport()} disabled={tables.length === 0}>
          {t('Exporter ce module (.txt)')}
        </Button>
        {!readOnly && (
          <p className="text-xs text-ink-soft">
            {t('Tirez des flèches entre les propriétés pour définir les clés étrangères (Suppr pour retirer une flèche).')}
          </p>
        )}
      </div>

      <div className="flex min-h-0 flex-1">
        <div className="min-h-0 flex-1 bg-canvas">
          {tables.length === 0 ? (
            <div className="flex h-full items-center justify-center p-6 text-sm text-ink-soft">
              {t('Aucune table dans le MCD. Créez d’abord des entités dans le MCD.')}
            </div>
          ) : (
            revealed && (
              <ExamMpdActionsContext.Provider value={mpdActions}>
              <ReactFlowProvider>
                <ReactFlow<ExamTableFlowNode>
                  nodes={nodes}
                  edges={flowEdges}
                  nodeTypes={nodeTypes}
                  onNodesChange={onNodesChange}
                  onEdgeClick={(_event, edge) => {
                    setStraightEdgeIds((prev) => {
                      const next = new Set(prev)
                      if (next.has(edge.id)) next.delete(edge.id)
                      else next.add(edge.id)
                      return next
                    })
                  }}
                  onEdgesChange={handleEdgesChange}
                  onConnect={handleConnect}
                  isValidConnection={isValidConnection}
                  nodesConnectable={!readOnly}
                  nodesDraggable={!readOnly}
                  elementsSelectable
                  ariaLabelConfig={ariaLabels}
                  colorMode={theme.resolved}
                  deleteKeyCode={readOnly ? null : ['Backspace', 'Delete']}
                  proOptions={{ hideAttribution: true }}
                  fitView
                  fitViewOptions={{ padding: 0.2, maxZoom: 1 }}
                >
                  <Background gap={16} />
                </ReactFlow>
              </ReactFlowProvider>
              </ExamMpdActionsContext.Provider>
            )
          )}
        </div>

        {mappingOpen && (
          <section
            id={mappingPanelId}
            aria-label={t('Mappage des types')}
            className="w-full min-w-0 shrink-0 overflow-auto border-l border-line bg-surface p-3 sm:w-1/2 sm:p-4"
          >
            <table className="w-full border-separate border-spacing-0 overflow-hidden rounded-card border border-line text-sm shadow-soft">
              <thead className="sticky top-0 z-10">
                <tr>
                  {[t('Colonne'), t('Type proposé'), t('Type SQL')].map((label) => (
                    <th
                      key={label}
                      scope="col"
                      className="border-b border-line bg-shell px-3 py-2 text-left text-xs font-semibold uppercase tracking-wide text-ink-soft"
                    >
                      {label}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {baseTables.map((table) => (
                  <Fragment key={table.id}>
                    <tr>
                      <th
                        scope="colgroup"
                        colSpan={3}
                        className="border-b border-line bg-accent-soft px-3 py-1.5 text-left text-xs font-semibold tracking-tight text-ink"
                      >
                        {table.name}
                      </th>
                    </tr>
                    {table.columns.map((column, index) => (
                      <tr key={column.id} className={index % 2 === 1 ? 'bg-shell/50' : ''}>
                        <td className="border-b border-line px-3 py-1.5 font-mono text-code">
                          {column.name}
                          {column.isPrimaryKey && (
                            <span className="ml-1.5 rounded-sm border border-line bg-accent-soft px-1 text-nano font-medium text-accent-ink">
                              {t('clé')}
                            </span>
                          )}
                        </td>
                        <td className="border-b border-line px-3 py-1.5 font-mono text-code text-ink-soft">
                          {column.proposedType}
                        </td>
                        <td className="border-b border-line px-3 py-1.5">
                          <span className="flex items-center gap-1.5">
                            <SqlTypeControl compact property={{ id: column.id, name: column.name, type: column.conceptualType }} />
                            {column.overridden && (
                              <button
                                type="button"
                                aria-label={t('Revenir au type proposé pour {0}', [column.name])}
                                disabled={readOnly}
                                title={t('Revenir à {0}', [column.proposedType])}
                                onClick={() => onOverrideChange(column.id, '')}
                                className="shrink-0 rounded-control border border-line-strong px-1.5 py-0.5 text-xs hover:bg-surface-soft"
                              >
                                ↺
                              </button>
                            )}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </section>
  )
}
