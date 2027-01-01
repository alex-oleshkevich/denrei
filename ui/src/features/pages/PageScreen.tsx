import { editorMarkdown, type ReferenceSource, type RenderReference } from "@denrei/editor"
import type { BreadcrumbItem } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { useQueryClient } from "@tanstack/react-query"
import {
    Link,
    linkOptions,
    useBlocker,
    useLocation,
    useNavigate,
    useRouteContext,
    useRouter,
} from "@tanstack/react-router"
import { FileText, Trash2 } from "lucide-react"
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react"
import { type CommandContext, usePageCommandContext, useRunCommand } from "@/commands"
import { AssistantButton, AssistantDock, useIsAssistantOpen } from "@/features/assistant"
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
import type { PageDocumentState } from "@/lib/page-document"
import { pageIdFromRef, pageLink } from "@/lib/page-path"
import { MANAGER_ROLES } from "@/lib/roles"
import { useFileTransfer } from "@/lib/uploads"
import { FavoriteButton } from "./FavoriteButton"
import { MoveToPicker } from "./MoveToPicker"
import { PageAside } from "./PageAside"
import { PageCrumbMenu } from "./PageCrumbMenu"
import { PageDocument } from "./PageDocument"
import { PageMenu } from "./PageMenu"
import { PagePresence } from "./PagePresence"
import { PagesLoading, PagesNotFound } from "./PageStates"
import type { PageSyncState } from "./PageSyncNotice"
import { moveTargetsOf } from "./page-tree"
import {
    type PageChange,
    type PageDetailData,
    pageQueryKey,
    useFavoritePages,
    useHomePages,
    usePage,
    usePageActions,
} from "./pages-data"
import { Subpages } from "./Subpages"
import { useHomes } from "./use-home"
import { useNewPage } from "./use-new-page"
import { usePageDocument, usePagePeople } from "./use-page-document"

const NEW_PAGE_TITLE = "Untitled"
const PAGE_BODY = "[data-page-body]"
const WIKI_HOME = "wiki"
const NO_ISSUES: readonly IssueData[] = []
const NO_STATUSES: readonly StatusData[] = []

const failureTitle = (failure: unknown, fallback: string) => (failure instanceof Error ? failure.message : fallback)
const reportFailure = (fallback: string) => (failure: unknown) =>
    toast.add({ title: failureTitle(failure, fallback), type: "error" })

const isBlank = (page: PageDetailData) => page.discardable && page.title === NEW_PAGE_TITLE && page.icon === null

function syncNotice(shared: PageDocumentState | undefined, isTrashed: boolean): PageSyncState | undefined {
    if (isTrashed) return shared?.hasUnsent() ? "failed" : undefined
    if (shared?.ending) return shared.ending === "no_access" ? "no_access" : "failed"
    if (!shared?.isSynced) return "connecting"
    if (shared.isOffline) return "reconnecting"
    if (shared.isTooLong) return "too_long"
}

// The text in the editor; the cached body is only what the page held when it was first loaded.
const liveBody = () => {
    const body = document.querySelector<HTMLElement>(PAGE_BODY)
    return body ? editorMarkdown(body) : undefined
}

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
                home={<Link to="/$workspace/" params={{ workspace }} />}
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

type ProjectReferences = {
    project_id?: string
    project?: ProjectData
    issues: readonly IssueData[]
    statuses: readonly StatusData[]
}

const NO_PROJECT: ProjectReferences = { issues: NO_ISSUES, statuses: NO_STATUSES }

type ProjectLoaderProps = { workspace: string; project_id: string; onLoad: (references: ProjectReferences) => void }

function ProjectLoader({ workspace, project_id, onLoad }: ProjectLoaderProps) {
    const { projects } = useWorkspaceProjects(workspace)
    const { issues, statuses } = useProjectIssues(workspace, project_id)
    const project = projects.find((candidate) => candidate.project_id === project_id)
    useEffect(() => onLoad({ project_id, project, issues, statuses }), [onLoad, project_id, project, issues, statuses])
    return null
}

// A page that moves to another home stays the same page: only the loader of its project's issues changes.
function PageView({ workspace, page }: PageViewProps) {
    const [loaded, setLoaded] = useState(NO_PROJECT)
    const { project, issues, statuses } = page.project_id && loaded.project_id === page.project_id ? loaded : NO_PROJECT
    const { people, assignable } = useWorkspacePeople(workspace)
    const { renderLinkedReference } = useReferenceChips(workspace, project, issues, statuses, people)
    const references = useReferenceSources(workspace, project, undefined, issues, statuses, assignable)
    return (
        <>
            {page.project_id && (
                <ProjectLoader
                    key={page.project_id}
                    workspace={workspace}
                    project_id={page.project_id}
                    onLoad={setLoaded}
                />
            )}
            <PageViewBody
                workspace={workspace}
                page={page}
                references={references}
                renderReference={renderLinkedReference}
            />
        </>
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
    const viewer_id = useRouteContext({ from: "/$workspace", select: (context) => context.user.user_id })
    const viewerRole = useRouteContext({ from: "/$workspace", select: (context) => context.workspace.role })
    const [isMoving, setMoving] = useState(false)
    const [isDuplicating, setDuplicating] = useState(false)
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
    const shared = usePageDocument(workspace, page_id, isTrashed)
    const { present, collaboration } = usePagePeople(shared, viewer_id, people)
    const latestShared = useRef(shared)
    latestShared.current = shared
    const runCommandById = useRunCommand()
    const isMobile = useIsMobile()
    // On a phone the chat is a sheet, so the Properties row stays.
    const isChatBeside = useIsAssistantOpen() && !isMobile && !isTrashed
    const isUnsafeToLeave = () =>
        latestShared.current?.hasUnsent() === true || latestShared.current?.isUploading() === true
    const leaving = useBlocker({
        // A rename changes the address of this same page, which is no leaving.
        shouldBlockFn: ({ next }) => isUnsafeToLeave() && !next.pathname.includes(latest.current.page_id),
        enableBeforeUnload: isUnsafeToLeave,
        withResolver: true,
    })

    useLayoutEffect(
        () => () => {
            const body = liveBody()
            if (body === undefined) return
            queryClient.setQueryData<PageDetailData>(pageQueryKey(workspace, page_id), (cached) =>
                cached ? { ...cached, body } : cached,
            )
        },
        [queryClient, workspace, page_id],
    )

    useEffect(() => {
        if (pathname.includes(page_id) && href !== pathname) router.history.replace(href)
    }, [href, pathname, page_id, router])

    useEffect(() => {
        const discardBlank = (keepalive: boolean) => {
            if (!hasSentChange.current && isBlank(latest.current) && latestShared.current?.isBlank())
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
            return actions
                .updatePage(page_id, change)
                .then(() => true)
                .catch((failure) => {
                    reportFailure("Could not save the page")(failure)
                    return false
                })
        },
        [actions, page_id],
    )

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
    const moveTargets = useMemo(() => moveTargetsOf(page_id, homePages), [homePages, page_id])

    const isFavorite = useFavoritePages(workspace).some((favorite) => favorite.page_id === page_id)
    const toggleFavorite = () =>
        actions.setFavorite(page_id, !isFavorite).catch(reportFailure("Could not change the favorite"))

    const url = new URL(router.buildLocation(link).href, location.origin).href
    const notice = syncNotice(shared, isTrashed)
    const offersCopy = notice === "no_access" || notice === "failed"
    // an open menu makes the page inert, so focus waits until it closes
    const commands: NonNullable<CommandContext["page"]> = {
        title: page.title || NEW_PAGE_TITLE,
        rename: () => void setTimeout(renameTitle),
        copyLink: () => void copyToClipboard(url, "page link"),
        copyText: offersCopy ? () => void copyToClipboard(liveBody() ?? page.body, "text") : undefined,
        newSubpage: () => newPage(page_id),
        duplicate,
        openPicker: () => setMoving(true),
        toggleFullWidth,
        trash,
        isFullWidth: page.full_width,
        isFavorite,
        toggleFavorite,
        restore,
        isTrashed,
    }
    usePageCommandContext({ pages: { create: newPage }, page: commands })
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
            phoneTitle="Pages"
            wideActions={isTrashed ? undefined : <FavoriteButton isFavorite={isFavorite} onToggle={toggleFavorite} />}
            actions={
                isTrashed ? undefined : (
                    <>
                        <PagePresence people={present} />
                        <AssistantButton />
                        <PageMenu workspace={workspace} commands={commands} />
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
                            title="Move to"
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
            <div className="relative flex min-h-0 flex-1 max-md:contents">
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
                                    <span className="min-w-0 flex-1 max-md:basis-[calc(100%-1.5rem)]">
                                        This page is in the trash
                                    </span>
                                    <Button
                                        variant="outline"
                                        size="sm"
                                        render={<Link {...homeLink} />}
                                        className="max-md:flex-1"
                                    >
                                        Back to pages
                                    </Button>
                                    <Button size="sm" onClick={restore} className="max-md:flex-1">
                                        Restore
                                    </Button>
                                </div>
                            )}
                            <PageDocument
                                page={page}
                                references={references}
                                renderReference={renderReference}
                                upload={upload}
                                resolveFile={resolveFile}
                                collaboration={collaboration}
                                notice={notice}
                                editable={!isTrashed && !shared?.ending}
                                onCopyMine={() => runCommandById("copy-page-text")}
                                onChange={onChange}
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
                    aside={
                        isChatBeside ? undefined : (
                            <PageAside page={page} author={author} workspace={workspace} linkedFrom={linkedFrom} />
                        )
                    }
                />
                {!isTrashed && (
                    <AssistantDock
                        workspace={workspace}
                        projectId={page.project_id ?? undefined}
                        subject={{
                            label: page.title || NEW_PAGE_TITLE,
                            icon: page.icon ?? <FileText />,
                            input: { page_id },
                        }}
                        selectionWithin={PAGE_BODY}
                        canManageAgents={MANAGER_ROLES.includes(viewerRole)}
                    />
                )}
            </div>
            <ConfirmDialog
                open={leaving.status === "blocked"}
                onOpenChange={(open) => !open && leaving.reset?.()}
                title="Leave without your latest changes?"
                description="Some of your changes or files have not reached the server yet. They are lost if you leave now."
                confirmLabel="Leave"
                onConfirm={() => {
                    latestShared.current?.dropUploads()
                    leaving.proceed?.()
                }}
            />
        </>
    )
}
