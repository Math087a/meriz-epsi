import { useState } from "react"
import { EXAM_MODE } from "../lib/examMode"
import { t } from "../i18n/runtime"
import { useLanguage } from "../lib/useLanguage"
import type { ApiError } from '../lib/apiClient'
import type { DocumentRepository } from '../lib/documentRepository'
import { AccountStatus } from './AccountStatus'
import { DocumentList } from './DocumentList'
import { ImportFileButton } from './ImportFileButton'
import { PreferencesControl } from './ui/PreferencesControl'
import { ThemeSwitch } from './ui/ThemeSwitch'
import { Button } from './ui/Button'
import { Card } from './ui/Card'
import { Lockup } from './ui/Lockup'
import { Notice } from './ui/Notice'
import { SkipLink } from './ui/SkipLink'

interface DocumentsHomeProps {
  /** Espace courant : documents de cet appareil, ou cache d'un compte hors ligne. */
  repository: DocumentRepository
  cloud: boolean
  /** Le navigateur refuse le stockage : rien ne survivra à la fermeture. */
  storageWarning: boolean
  /** Ouvre un document : l'erreur est affichée, sinon l'éditeur s'ouvre. */
  onOpenDocument: (id: string) => Promise<ApiError | null>
  onNewDocument: () => Promise<ApiError | null>
  onOpenExample: () => Promise<ApiError | null>
  /** Importe un fichier comme nouveau document : message d'erreur, ou null. */
  onImportFile: (file: File) => Promise<string | null>
  onShowSignIn: () => void
  onShowSignUp: () => void
  /** Message à annoncer à l'arrivée (ex. connexion réussie). */
  announcement: string | null
  /** Avis persistant (session expirée, travail mis de côté). */
  notice: string | null
  onClearNotice: () => void
}

const steps: { title: string; text: string }[] = EXAM_MODE
  ? [
      {
        get title() { return t("Dictionnaire") },
        get text() { return t("Saisissez manuellement la liste des données sans ajout automatique dans le MCD.") },
      },
      {
        get title() { return t("MCD") },
        get text() { return t("Dessinez le modèle conceptuel : entités, associations, cardinalités, héritage (sans vérification automatique).") },
      },
      {
        get title() { return t("MLD") },
        get text() { return t("Rédigez manuellement votre modèle logique relationnel comme sur feuille.") },
      },
      {
        get title() { return t("MPD") },
        get text() { return t("Rédigez manuellement votre modèle physique (tables, types SQL, clés).") },
      },
      {
        get title() { return t("SQL") },
        get text() { return t("Rédigez manuellement votre script CREATE TABLE prêt pour la remise au professeur.") },
      },
    ]
  : [
      {
        get title() { return t("Dictionnaire") },
        get text() { return t("La liste maîtresse des propriétés : chaque donnée est définie une seule fois, puis placée dans une entité ou une association.") },
      },
      {
        get title() { return t("MCD") },
        get text() { return t("Dessinez le modèle conceptuel : entités, associations, cardinalités. La validation signale les problèmes en direct.") },
      },
      {
        get title() { return t("MLD") },
        get text() { return t("Le modèle logique suit le MCD : tables, clés étrangères et tables de jonction, selon les règles de passage Merise.") },
      },
      {
        get title() { return t("MPD") },
        get text() { return t("Le schéma physique : types SQL concrets et clés étrangères fléchées entre les tables.") },
      },
      {
        get title() { return t("SQL") },
        get text() { return t("Le script CREATE TABLE prêt à exécuter dans MySQL ou PostgreSQL, à copier en un clic.") },
      },
    ]

function Kbd({ children }: { children: string }) {
  useLanguage()
  return (
    <kbd className="rounded-md border border-line-strong bg-surface-soft px-1.5 font-mono text-micro text-ink">
      {children}
    </kbd>
  )
}

/**
 * Accueil sans compte (ou d'un compte gardé hors ligne) : bienvenue,
 * documents de l'espace courant, prise en main. Tout est utilisable au
 * clavier et chaque action est annoncée.
 */
export function DocumentsHome({
  repository,
  cloud,
  storageWarning,
  onOpenDocument,
  onNewDocument,
  onOpenExample,
  onImportFile,
  onShowSignIn,
  onShowSignUp,
  announcement,
  notice,
  onClearNotice,
}: DocumentsHomeProps) {
  useLanguage()
  const [examImportError, setExamImportError] = useState<string | null>(null)
  const handleExamImport = async (file: File) => {
    setExamImportError(null)
    const err = await onImportFile(file)
    if (err) setExamImportError(err)
  }
  return (
    <div className="h-dvh overflow-y-auto bg-shell font-sans text-ink">
      <SkipLink />

      <header className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line bg-surface px-4 py-2.5 sm:px-6">
        <Lockup size={30} label={t("Merise EPSI Edition")} />
        <div className="ml-auto flex flex-wrap items-center gap-3">
          <ThemeSwitch />
          {!EXAM_MODE && <AccountStatus onShowSignIn={onShowSignIn} onShowSignUp={onShowSignUp} />}
          <PreferencesControl />
        </div>
      </header>

      <main id="contenu" className="meriz-page-enter mx-auto w-full max-w-6xl px-4 py-8 sm:px-6 md:px-8">
        <section
          aria-labelledby="bienvenue-titre"
          className="rounded-panel bg-accent-soft px-6 py-7 sm:px-8"
        >
          <h1 id="bienvenue-titre" className="text-3xl font-semibold tracking-tight text-ink sm:text-4xl">
            {t(EXAM_MODE ? "Bienvenue en Mode Contrôle / Examen" : "Bienvenue dans Merise EPSI Edition")}</h1>
          <p className="mt-2 max-w-2xl text-base leading-7 text-ink">
            {EXAM_MODE
              ? t("Environnement d'évaluation Merise sans génération automatique ni vérification : réalisez votre dictionnaire, votre MCD, votre MLD, votre MPD et votre script SQL comme sur feuille, puis enregistrez votre fichier pour le remettre à votre professeur.")
              : (
                <>
                  {t("La modélisation Merise dans le navigateur : dessinez votre MCD, l'outil vérifie sa cohérence puis en tire le modèle logique, le schéma physique et le SQL.")}{' '}
                  {cloud
                    ? t("Vos documents sont enregistrés dans votre compte et vous suivent partout.")
                    : t("Vos documents sont enregistrés dans ce navigateur.")}
                </>
              )}
          </p>
        </section>

        {notice && (
          <Notice
            tone="warning"
            className="mt-5"
            action={
              <Button size="sm" onClick={onClearNotice}>
                {t("Compris")}</Button>
            }
          >
            {notice}
          </Notice>
        )}

        {storageWarning && (
          <Notice tone="warning" announce={false} className="mt-5">
            {t("Ce navigateur refuse le stockage local : vos documents seront perdus à la fermeture de la page. Pensez à les enregistrer en fichier.")}</Notice>
        )}

        <div className="mt-8 grid grid-cols-1 gap-8 lg:grid-cols-3">
          <div className="lg:col-span-2">
            {EXAM_MODE ? (
              <Card className="flex flex-col items-start gap-4 p-6">
                <h2 className="text-xl font-semibold text-ink">{t("Démarrer votre évaluation")}</h2>
                <p className="text-sm leading-6 text-ink-soft">
                  {t("En Mode Contrôle, l'ouverture de fichiers existants et la liste des autres documents de l'appareil sont désactivées. Vous partez d'une copie vierge, sans aide ni génération automatique.")}
                </p>
                <p className="text-sm leading-6 text-ink-soft">
                  {t("À la fin de l'épreuve, enregistrez votre copie en fichier (.meriz.json) ou exportez chaque module individuellement pour les transmettre à votre intervenant.")}
                </p>
                <div className="flex flex-wrap items-center gap-3">
                  <Button size="md" variant="primary" onClick={() => void onNewDocument()}>
                    {t("Nouveau contrôle")}
                  </Button>
                  <ImportFileButton
                    accept=".json,application/json"
                    onFile={(file) => void handleExamImport(file)}
                    className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-control border border-line-strong bg-surface px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-surface-soft"
                  >
                    {t("Ouvrir un contrôle")}
                  </ImportFileButton>
                </div>
                {examImportError && (
                  <Notice tone="error" className="w-full">
                    {examImportError}
                  </Notice>
                )}
              </Card>
            ) : (
              <DocumentList
                repository={repository}
                cloud={cloud}
                heading={cloud ? t("Documents de votre compte") : t("Documents de cet appareil")}
                onOpenDocument={onOpenDocument}
                onNewDocument={onNewDocument}
                onOpenExample={onOpenExample}
                onImportFile={onImportFile}
                announcement={announcement}
              />
            )}
          </div>

          <aside aria-label={t("Prise en main")} className="flex flex-col gap-4">
            <Card>
              <h2 className="text-base font-semibold text-ink">{t("La démarche, dans l'ordre")}</h2>
              <ol className="mt-3 flex flex-col gap-3">
                {steps.map((step, index) => (
                  <li key={step.title} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-accent font-mono text-xs font-semibold text-on-accent"
                    >
                      {index + 1}
                    </span>
                    <span>
                      <span className="block text-sm font-semibold text-ink">{step.title}</span>
                      <span className="block text-sm leading-6 text-ink-soft">{step.text}</span>
                    </span>
                  </li>
                ))}
              </ol>
            </Card>

            <Card tone="soft">
              <h2 className="text-base font-semibold text-ink">{t("L'essentiel du canvas")}</h2>
              <ul className="mt-3 flex flex-col gap-2 text-sm leading-6 text-ink-soft">
                <li>
                  <span className="font-medium text-ink">{t("Relier :")}</span> {t(" tirez un trait depuis un rond du bord d'une association vers une entité, ou utilisez « Relier à une entité » dans l'inspecteur.")}</li>
                <li>
                  <span className="font-medium text-ink">{t("Sélection multiple :")}</span> {t(" tracez une zone à la souris, ou")}{' '}
                  <Kbd>{t("Maj")}</Kbd>{t("+clic.")}</li>
                <li>
                  <Kbd>{t("Ctrl+Z")}</Kbd> {t(" annule, ")}<Kbd>{t("Ctrl+Y")}</Kbd> {t(" rétablit, ")}<Kbd>{t("Suppr")}</Kbd> {t(" efface la sélection.")}</li>
                <li>
                  {t("« Enregistrer » exporte le document en fichier ")}<span className="font-mono">{t(".meriz.json")}</span>{t(", pour le partager ou l'archiver.")}</li>
              </ul>
            </Card>
          </aside>
        </div>
      </main>
    </div>
  )
}
