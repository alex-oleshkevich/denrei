import type { ReferenceSource, RenderReference } from "@denrei/editor"
import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { useQueryClient } from "@tanstack/react-query"
import { Link, linkOptions, useLocation, useNavigate, useRouter } from "@tanstack/react-router"
import { FileSearch, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { openOverlay, usePageCommandContext } from "@/commands"
import {
    type IssueData,
    type StatusData,
    useLinkedFrom,
    useProjectIssues,
    useReferenceChips,
    useReferenceSources,
    useWorkspacePeople,
} from "@/features/issues"
import { type ProjectData, ProjectHeader, useWorkspaceProjects } from "@/features/projects"
import { ShellHeader } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { pageIdFromRef, pageLink } from "@/lib/page-path"
import { useFileTransfer } from "@/lib/uploads"
import { FavoriteButton } from "./FavoriteButton"
import { MoveToPicker } from "./MoveToPicker"
import { PageAside } from "./PageAside"
import { PageCrumbMenu } from "./PageCrumbMenu"
import { PageDocument } from "./PageDocument"
import { PageMenu } from "./PageMenu"
import { PagesLoading, PagesNotFound } from "./PageStates"
import { groupByParent, parentPath, subtreeIds } from "./page-tree"
import {
    type PageChange,
    type PageConflict,
    type PageDetailData,
    pageConflict,
    pageQueryKey,
    useFavoritePages,
    useHomePages,
    usePage,
    usePageActions,
} from "./pages-data"
import { Subpages } from "./Subpages"
import { useHomes } from "./use-home"
import { useNewPage } from "./use-new-page"

const NEW_PAGE_TITLE = "Untitled"
const WIKI_HOME = "wiki"
const NO_ISSUES: readonly IssueData[] = []
const NO_STATUSES: readonly StatusData[] = []

const failureTitle = (failure: unknown, fallback: string) => (failure instanceof Error ? failure.message : fallback)
const reportFailure = (fallback: string) => (failure: unknown) =>
    toast.add({ title: failureTitle(failure, fallback), type: "error" })

const isBlank = (page: PageDetailData) =>
    page.discardable && page.title === NEW_PAGE_TITLE && page.body === "" && page.icon === null

const renameTitle = () => {
    const title = document.querySelector<HTMLTextAreaElement>("[data-page-title]")
    title?.focus()
    title?.select()
}

function PageError({ workspace, error }: { workspace: string; error: Error }) {
    return (
        <>
            <ShellHeader crumbs={[{ label: "Pages" }]} />
            <ErrorState
                message={error.message}
                onReload={() => location.reload()}
                home={<Link to="/$workspace/inbox" params={{ workspace }} />}
            />
        </>
    )
}

export type PageScreenProps = { workspace: string; pageRef: string }

export function PageScreen({ workspace, pageRef }: PageScreenProps) {
    const page_id = pageIdFromRef(pageRef)
    if (!page_id) return <PagesNotFound workspace={workspace} />
    return <PageById key={page_id} workspace={workspace} page_id={page_id} />
}

function PageById({ workspace, page_id }: { workspace: string; page_id: string }) {
    const { page, error } = usePage(workspace, page_id)
    if (page) return <PageView workspace={workspace} page={page} />
    if (error instanceof ApiError && error.status === 404) return <PagesNotFound workspace={workspace} />
    if (error) return <PageError workspace={workspace} error={error} />
    return <PagesLoading />
}

type PageViewProps = { workspace: string; page: PageDetailData }

function PageView({ workspace, page }: PageViewProps) {
    return page.project_id ? (
        <ProjectPageView workspace={workspace} page={page} project_id={page.project_id} />
    ) : (
        <ReferencedPageView workspace={workspace} page={page} />
    )
}

function ProjectPageView({ workspace, page, project_id }: PageViewProps & { project_id: string }) {
    const { projects } = useWorkspaceProjects(workspace)
    const { issues, statuses } = useProjectIssues(workspace, project_id)
    const project = projects.find((candidate) => candidate.project_id === project_id)
    return (
        <ReferencedPageView workspace={workspace} page={page} project={project} issues={issues} statuses={statuses} />
    )
}

type ReferencedPageViewProps = PageViewProps & {
    project?: ProjectData
    issues?: readonly IssueData[]
    statuses?: readonly StatusData[]
}

function ReferencedPageView({
    workspace,
    page,
    project,
    issues = NO_ISSUES,
    statuses = NO_STATUSES,
}: ReferencedPageViewProps) {
    const { people, assignable } = useWorkspacePeople(workspace)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const references = useReferenceSources(workspace, project, undefined, issues, statuses, assignable)
    return (
        <PageViewBody
            workspace={workspace}
            page={page}
            references={references}
            renderReference={renderLinkedReference}
        />
    )
}

type PageViewBodyProps = PageViewProps & { references: readonly ReferenceSource[]; renderReference: RenderReference }

function PageViewBody({ workspace, page, references, renderReference }: PageViewBodyProps) {
    const router = useRouter()
    const navigate = useNavigate()
    const pathname = useLocation({ select: (location) => location.pathname })
    const queryClient = useQueryClient()
    const actions = usePageActions(workspace)
    const homes = useHomes(workspace)
    const { people } = useWorkspacePeople(workspace)
    const { upload, resolveFile } = useFileTransfer(workspace)
    const newPage = useNewPage(workspace, page.project_id)
    const [conflict, setConflict] = useState<PageConflict>()
    const [reloads, setReloads] = useState(0)
    const [isMoving, setMoving] = useState(false)
    const [isDuplicating, setDuplicating] = useState(false)
    const unsavedBody = useRef("")
    const latest = useRef(page)
    latest.current = page
    const hasSentChange = useRef(false)
    const discardTimer = useRef<number>(undefined)

    const link = pageLink(workspace, page)
    const homeLink =
        page.home === WIKI_HOME
            ? linkOptions({ to: "/$workspace/wiki", params: { workspace } })
            : linkOptions({ to: "/$workspace/projects/$key/pages", params: { workspace, key: page.home } })
    const href = router.buildLocation(link).pathname
    const isTrashed = page.deleted_at !== null
    const page_id = page.page_id

    useEffect(() => {
        if (pathname.includes(page_id) && href !== pathname) router.history.replace(href)
    }, [href, pathname, page_id, router])

    useEffect(() => {
        const discardBlank = (keepalive: boolean) => {
            if (!hasSentChange.current && isBlank(latest.current))
                void actions.discardPage(latest.current.page_id, keepalive).catch(() => {})
        }
        const onPageHide = () => discardBlank(true)
        window.clearTimeout(discardTimer.current)
        window.addEventListener("pagehide", onPageHide)
        return () => {
            window.removeEventListener("pagehide", onPageHide)
            // StrictMode runs this cleanup and the effect again at once; the timer lets the second run cancel it
            discardTimer.current = window.setTimeout(() => discardBlank(false))
        }
    }, [actions])

    const onChange = useCallback(
        (change: PageChange) => {
            hasSentChange.current = true
            if (change.body !== undefined) unsavedBody.current = change.body
            return actions
                .updatePage(page_id, change)
                .then(() => true)
                .catch((failure) => {
                    const conflicting = pageConflict(failure)
                    if (conflicting) setConflict(conflicting)
                    else reportFailure("Could not save the page")(failure)
                    return false
                })
        },
        [actions, page_id],
    )

    const onReload = useCallback(() => {
        if (!conflict) return
        queryClient.setQueryData(pageQueryKey(workspace, page_id), {
            ...latest.current,
            version: conflict.version,
            body: conflict.body,
        })
        setConflict(undefined)
        setReloads((count) => count + 1)
    }, [conflict, queryClient, workspace, page_id])

    const onCopyMine = useCallback(() => void copyToClipboard(unsavedBody.current, "text"), [])

    const toggleFullWidth = () => {
        const key = pageQueryKey(workspace, page_id)
        const full_width = !page.full_width
        queryClient.setQueryData(key, { ...page, full_width })
        actions.updatePage(page_id, { full_width }).catch((failure) => {
            queryClient.setQueryData(key, page)
            reportFailure("Could not change the page width")(failure)
        })
    }

    const restore = () => actions.restorePage(page_id).catch(reportFailure("Could not restore the page"))
    const trash = () =>
        actions.trashPage(page_id).then(() => {
            toast.add({
                title: `“${page.title}” moved to trash`,
                actionProps: { children: "Undo", onClick: restore },
            })
            return navigate(homeLink)
        }, reportFailure("Could not move the page to the trash"))

    const duplicate = () => {
        if (isDuplicating) return
        setDuplicating(true)
        return actions
            .duplicatePage(page_id)
            .then((copy) => {
                toast.add({ title: "Page duplicated" })
                return navigate(pageLink(workspace, copy))
            }, reportFailure("Could not duplicate the page"))
            .finally(() => setDuplicating(false))
    }

    const { pages: homePages } = useHomePages(workspace, page.project_id, false, isMoving)
    const moveTargets = useMemo(() => {
        const excluded = subtreeIds(page_id, groupByParent(homePages))
        const byId = new Map(homePages.map((candidate) => [candidate.page_id, candidate]))
        return homePages
            .filter((candidate) => !excluded.has(candidate.page_id))
            .map((candidate) => ({
                page_id: candidate.page_id,
                title: candidate.title,
                path: parentPath(candidate, byId),
            }))
    }, [homePages, page_id])

    const url = new URL(router.buildLocation(link).href, location.origin).href
    usePageCommandContext({
        pages: { create: newPage },
        page: {
            rename: renameTitle,
            copyLink: () => void copyToClipboard(url, "page link"),
            newSubpage: () => newPage(page_id),
            duplicate,
            isTrashed,
        },
    })
    const isFavorite = useFavoritePages(workspace).some((favorite) => favorite.page_id === page_id)
    const linkedFrom = useLinkedFrom(workspace, `pages/${page_id}/linked-from`, `linked-from:${page_id}`)
    const author = useMemo(() => people.find((person) => person.id === page.author_id), [people, page.author_id])

    const currentCrumb = { page_id, title: page.title, icon: page.icon }
    const crumbs: BreadcrumbItem[] = [
        ...(page.project_id ? [{ id: "pages", label: "Pages", render: <Link {...homeLink} /> }] : []),
        ...page.ancestors.map((ancestor, index) => ({
            id: ancestor.page_id,
            menu: { label: ancestor.title || NEW_PAGE_TITLE, render: <Link {...pageLink(workspace, ancestor)} /> },
            label: isTrashed ? (
                ancestor.title || NEW_PAGE_TITLE
            ) : (
                <PageCrumbMenu
                    workspace={workspace}
                    project_id={page.project_id}
                    crumb={ancestor}
                    isCurrent={false}
                    selectedId={page.ancestors[index + 1]?.page_id ?? page_id}
                />
            ),
        })),
        {
            id: page_id,
            label: isTrashed ? (
                page.title || NEW_PAGE_TITLE
            ) : (
                <PageCrumbMenu
                    workspace={workspace}
                    project_id={page.project_id}
                    crumb={currentCrumb}
                    isCurrent
                    selectedId={page_id}
                />
            ),
        },
    ]

    const header = (
        <ProjectHeader
            workspace={workspace}
            projectKey={page.project_id ? page.home : undefined}
            crumbs={crumbs}
            actions={
                isTrashed ? undefined : (
                    <>
                        <FavoriteButton
                            isFavorite={isFavorite}
                            onToggle={() =>
                                actions
                                    .setFavorite(page_id, !isFavorite)
                                    .catch(reportFailure("Could not change the favorite"))
                            }
                        />
                        <Button variant="ghost" onClick={() => openOverlay("goToPage")}>
                            <FileSearch aria-hidden />
                            <CollapsibleLabel>Go to page</CollapsibleLabel>
                        </Button>
                        <PageMenu
                            url={url}
                            isFullWidth={page.full_width}
                            isDuplicating={isDuplicating}
                            onRename={renameTitle}
                            onMoveTo={() => setMoving(true)}
                            onNewSubpage={() => newPage(page_id)}
                            onDuplicate={duplicate}
                            onGoToPage={() => openOverlay("goToPage")}
                            onToggleFullWidth={toggleFullWidth}
                            onTrash={trash}
                        />
                        <MoveToPicker
                            homes={homes}
                            value={page.project_id}
                            parent_id={page.parent_id}
                            pages={moveTargets}
                            onChange={(project_id) =>
                                actions
                                    .updatePage(page_id, { project_id, parent_id: null })
                                    .catch(reportFailure("Could not move the page"))
                            }
                            onChangeParent={(parent_id) =>
                                actions
                                    .updatePage(page_id, { parent_id })
                                    .catch(reportFailure("Could not move the page"))
                            }
                            open={isMoving}
                            onOpenChange={setMoving}
                            align="end"
                        >
                            <button
                                type="button"
                                tabIndex={-1}
                                aria-label="Move to"
                                className="absolute size-0 overflow-hidden"
                            />
                        </MoveToPicker>
                    </>
                )
            }
        />
    )

    return (
        <>
            {header}
            <SplitView
                asideLabel="Properties"
                storageKey="denrei.page.properties"
                main={
                    <>
                        {isTrashed && (
                            <div
                                role="status"
                                className="mx-4 mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-band px-3 py-2 text-fg-secondary text-ui"
                            >
                                <Trash2 aria-hidden className="size-4" />
                                <span className="min-w-0 flex-1">This page is in the trash</span>
                                <Button variant="outline" size="sm" render={<Link {...homeLink} />}>
                                    Back to pages
                                </Button>
                                <Button size="sm" onClick={restore}>
                                    Restore
                                </Button>
                            </div>
                        )}
                        <PageDocument
                            key={reloads}
                            page={page}
                            references={references}
                            renderReference={renderReference}
                            upload={upload}
                            resolveFile={resolveFile}
                            conflict={conflict}
                            onChange={onChange}
                            onReload={onReload}
                            onCopyMine={onCopyMine}
                            subpages={
                                isTrashed ? undefined : (
                                    <Subpages
                                        workspace={workspace}
                                        pages={page.children}
                                        onAdd={() => newPage(page_id)}
                                    />
                                )
                            }
                        />
                    </>
                }
                aside={<PageAside page={page} author={author} workspace={workspace} linkedFrom={linkedFrom} />}
            />
        </>
    )
}
