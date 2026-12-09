import type { Reference, ReferenceSource } from "@denrei/editor"
import { Breadcrumb, ViewHeader } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, SplitView } from "@denrei/kit/components/app/responsive"
import { ErrorState } from "@denrei/kit/components/app/route-states"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import { useQueryClient } from "@tanstack/react-query"
import { Link, linkOptions, useLocation, useNavigate, useRouter } from "@tanstack/react-router"
import { Plus, Trash2 } from "lucide-react"
import { useCallback, useEffect, useMemo, useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useWorkspacePeople } from "@/features/issues"
import { ProjectHeader } from "@/features/projects"
import { PanelLayout } from "@/layouts/PanelLayout"
import { ApiError } from "@/lib/api"
import { pageIdFromRef, pageLink } from "@/lib/page-path"
import { useFileTransfer } from "@/lib/uploads"
import { MoveToPicker } from "./MoveToPicker"
import { PageAside } from "./PageAside"
import { PageDocument } from "./PageDocument"
import { PageMenu } from "./PageMenu"
import { PageReferenceChip } from "./PageReferenceChip"
import { PagesLoading, PagesNotFound } from "./PageStates"
import {
    type PageChange,
    type PageConflict,
    type PageDetailData,
    pageConflict,
    pageQueryKey,
    useIndexPage,
    usePage,
    usePageActions,
} from "./pages-data"
import { useHome, useHomes } from "./use-home"
import { useNewPage } from "./use-new-page"

const NEW_PAGE_TITLE = "Untitled"
const WIKI_HOME = "wiki"
const NO_REFERENCES: readonly ReferenceSource[] = []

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
    if (error) {
        return (
            <ErrorState
                message={error.message}
                onReload={() => location.reload()}
                home={<Link to="/$workspace/inbox" params={{ workspace }} />}
            />
        )
    }
    return <PagesLoading />
}

export type HomeIndexProps = { workspace: string; projectKey?: string }

export function HomeIndex({ workspace, projectKey }: HomeIndexProps) {
    const home = useHome(workspace, projectKey)
    if (home.status === "missing") return <PagesNotFound workspace={workspace} />
    if (home.status === "loading") return <PagesLoading />
    return <IndexById key={home.project_id ?? WIKI_HOME} workspace={workspace} project_id={home.project_id} />
}

function IndexById({ workspace, project_id }: { workspace: string; project_id: string | null }) {
    const { page, error } = useIndexPage(workspace, project_id)
    if (page) return <PageView workspace={workspace} page={page} />
    if (error) {
        return (
            <ErrorState
                message={error.message}
                onReload={() => location.reload()}
                home={<Link to="/$workspace/inbox" params={{ workspace }} />}
            />
        )
    }
    return <PagesLoading />
}

type PageViewProps = { workspace: string; page: PageDetailData }

function PageView({ workspace, page }: PageViewProps) {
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
    const unsavedBody = useRef("")
    const latest = useRef(page)
    latest.current = page
    const discardTimer = useRef<number>(undefined)

    const renderReference = useCallback(
        ({ kind, id }: Reference) =>
            kind === "page" ? <PageReferenceChip workspace={workspace} page_id={id} linked /> : undefined,
        [workspace],
    )

    const link = pageLink(workspace, page)
    const homeLink = pageLink(workspace, { ...page, is_index: true })
    const allPagesLink =
        page.home === WIKI_HOME
            ? linkOptions({ to: "/$workspace/wiki/all", params: { workspace } })
            : linkOptions({ to: "/$workspace/projects/$key/pages/all", params: { workspace, key: page.home } })
    const href = router.buildLocation(link).pathname
    const isTrashed = page.deleted_at !== null
    const page_id = page.page_id

    useEffect(() => {
        if (pathname.includes(page_id) && href !== pathname) router.history.replace(href)
    }, [href, pathname, page_id, router])

    useEffect(() => {
        const discardBlank = (keepalive: boolean) => {
            if (isBlank(latest.current)) void actions.discardPage(latest.current.page_id, keepalive).catch(() => {})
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
            if (change.body !== undefined) unsavedBody.current = change.body
            actions.updatePage(page_id, change).catch((failure) => {
                const conflicting = pageConflict(failure)
                if (conflicting) setConflict(conflicting)
                else reportFailure("Could not save the page")(failure)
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

    const restore = () => actions.restorePage(page_id).catch(reportFailure("Could not restore the page"))
    const trash = () =>
        actions.trashPage(page_id).then(() => {
            toast.add({
                title: `“${page.title}” moved to trash`,
                actionProps: { children: "Undo", onClick: restore },
            })
            return navigate(homeLink)
        }, reportFailure("Could not move the page to the trash"))

    const homeLabel = homes.find((home) => home.project_id === page.project_id)?.label ?? page.home
    const url = new URL(router.buildLocation(link).href, location.origin).href
    usePageCommandContext({
        pages: { create: newPage },
        page: { rename: renameTitle, copyLink: () => void copyToClipboard(url, "link") },
    })
    const author = useMemo(() => people.find((person) => person.id === page.author_id), [people, page.author_id])

    const header = page.is_index ? (
        <ProjectHeader
            workspace={workspace}
            projectKey={page.home === WIKI_HOME ? undefined : page.home}
            crumbs={[{ label: "Pages" }]}
            actions={
                <>
                    <Button variant="ghost" render={<Link {...allPagesLink} />}>
                        All pages
                    </Button>
                    <Button variant="ghost" onClick={newPage}>
                        <Plus />
                        <CollapsibleLabel>New page</CollapsibleLabel>
                    </Button>
                </>
            }
        />
    ) : (
        <ViewHeader
            title={
                <Breadcrumb
                    items={[
                        { id: page.home, label: homeLabel, render: <Link {...homeLink} /> },
                        { id: page_id, label: page.title || NEW_PAGE_TITLE },
                    ]}
                />
            }
            actions={
                isTrashed ? undefined : (
                    <>
                        <PageMenu
                            url={url}
                            isIndex={false}
                            onRename={renameTitle}
                            onMoveTo={() => setMoving(true)}
                            onTrash={trash}
                        />
                        <MoveToPicker
                            homes={homes}
                            value={page.project_id}
                            onChange={(project_id) =>
                                actions
                                    .updatePage(page_id, { project_id })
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
                                className="size-0 overflow-hidden"
                            />
                        </MoveToPicker>
                    </>
                )
            }
        />
    )

    return (
        <PanelLayout header={header}>
            <SplitView
                asideLabel="Properties"
                asideFirstWhenStacked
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
                            references={NO_REFERENCES}
                            renderReference={renderReference}
                            upload={upload}
                            resolveFile={resolveFile}
                            conflict={conflict}
                            onChange={onChange}
                            onReload={onReload}
                            onCopyMine={onCopyMine}
                        />
                    </>
                }
                aside={<PageAside page={page} author={author} workspace={workspace} />}
            />
        </PanelLayout>
    )
}
