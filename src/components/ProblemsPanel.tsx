import { t } from "../i18n/runtime"
import { useLanguage } from "../lib/useLanguage"
import type { Dispatch } from 'react'
import type { Mcd } from '../model/mcd'
import type { McdAction } from '../model/mcdReducer'
import type { ValidationProblem } from '../model/validate'
import { validationErrors, validationWarnings } from '../model/validate'
import { findAssociation, findEntity, findLeg } from '../model/queries'
import { useToast } from './ui/toastContext'

interface ProblemsPanelProps {
  problems: ValidationProblem[]
  mcd: Mcd
  onSelectElement: (elementId: string, elementIds?: string[]) => void
  dispatch?: Dispatch<McdAction>
}

function isSelectable(mcd: Mcd, elementId: string): boolean {
  return (
    findEntity(mcd, elementId) !== undefined ||
    findAssociation(mcd, elementId) !== undefined ||
    findLeg(mcd, elementId) !== undefined
  )
}

interface ProblemGroupProps {
  title: string
  icon: string
  problems: ValidationProblem[]
  mcd: Mcd
  onSelectElement: (elementId: string, elementIds?: string[]) => void
  dispatch?: Dispatch<McdAction>
  toneClass: string
}

function ProblemGroup({ title, icon, problems, mcd, onSelectElement, dispatch, toneClass }: ProblemGroupProps) {
  useLanguage()
  const toast = useToast()
  if (problems.length === 0) {
    return null
  }
  return (
    <div className="mt-2">
      <h3 className="text-xs font-semibold text-ink-soft">
        {title} ({problems.length})
      </h3>
      <ul className="mt-1 flex flex-col gap-1">
        {problems.map((problem, index) => {
          const targetIds = (problem.elementIds && problem.elementIds.length > 0
            ? problem.elementIds
            : problem.elementId
              ? [problem.elementId]
              : []
          ).filter((id) => isSelectable(mcd, id))
          const firstId = targetIds[0]
          const selectable = firstId !== undefined
          const body = (
            <>
              <div>
                <span aria-hidden="true">{icon} </span>
                {problem.message}
              </div>
              {problem.hint && (
                <p className="mt-1 text-micro leading-snug opacity-85">
                  {problem.hint}
                </p>
              )}
            </>
          )
          const fixButton = problem.fix && dispatch ? (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                for (const action of problem.fix!.actions) {
                  dispatch(action)
                }
                toast(t("Correction appliquée. Ctrl+Z permet d’annuler."))
              }}
              className="mt-1.5 inline-flex items-center rounded border border-line-strong bg-surface px-2 py-0.5 text-micro font-medium text-ink shadow-soft hover:bg-accent-soft hover:text-accent-ink"
            >
              {t("Corriger")} : {problem.fix.label}
            </button>
          ) : null
          return (
            <li key={index}>
              {selectable ? (
                <div className={`rounded-lg border px-2 py-1 text-xs ${toneClass}`}>
                  <button
                    type="button"
                    onClick={() => onSelectElement(firstId, targetIds)}
                    className="w-full text-left"
                  >
                    {body}
                  </button>
                  {fixButton}
                </div>
              ) : (
                <div className={`rounded-lg border px-2 py-1 text-xs ${toneClass}`}>
                  {body}
                  {fixButton}
                </div>
              )}
            </li>
          )
        })}
      </ul>
    </div>
  )
}

/**
 * Rapport de vérification, mis à jour en direct : erreurs (bloquent la
 * génération) puis avertissements (informent). Seul le résumé est en
 * région live : annoncer chaque message à chaque frappe serait du
 * bavardage pour un lecteur d'écran.
 */
export function ProblemsPanel({ problems, mcd, onSelectElement, dispatch }: ProblemsPanelProps) {
  useLanguage()
  const errors = validationErrors(problems)
  const warnings = validationWarnings(problems)

  const summary =
    errors.length === 0 && warnings.length === 0
      ? t("Aucun problème. Le modèle est prêt à être transformé.")
      : errors.length === 0
        ? t("Aucune erreur, {0} avertissement{1}. Le modèle est prêt à être transformé.", [warnings.length, warnings.length > 1 ? 's' : ''])
        : t("{0} erreur{1} et {2} avertissement{3}. Les erreurs bloquent la génération.", [errors.length, errors.length > 1 ? 's' : '', warnings.length, warnings.length > 1 ? 's' : ''])

  return (
    <section aria-label={t("Rapport de vérification")} className="p-3">
      <h2 className="text-sm font-semibold">{t("Vérification")}</h2>
      <p role="status" aria-live="polite" className="mt-1 text-xs text-ink-soft">
        {summary}
      </p>
      <ProblemGroup
        title={t("Erreurs")}
        icon="✕"
        problems={errors}
        mcd={mcd}
        onSelectElement={onSelectElement}
        dispatch={dispatch}
        toneClass="border-danger/50 bg-danger-soft hover:border-danger"
      />
      <ProblemGroup
        title={t("Avertissements")}
        icon="⚠"
        problems={warnings}
        mcd={mcd}
        onSelectElement={onSelectElement}
        dispatch={dispatch}
        toneClass="border-warning/50 bg-warning-soft hover:border-warning"
      />
    </section>
  )
}
