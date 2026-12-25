import { Toolbar } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useMemo, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { useWorkspacePeople } from "@/features/issues"
import { ProjectHeader } from "@/features/projects"
import { pageLink } from "@/lib/page-path"
import { PageFilters } from "./PageFilters"
import { PageList } from "./PageList"
import { PagesLoading, PagesNotFound } from "./PageStates"
import { type PageSummaryData, useHomePages, useMovePage, usePageActions } from "./pages-data"
import { PAGE_TAB_ITEMS, type PagesSearch } from "./pages-search"
import { useHome, useHomes } from "./use-home"
import { useNewPage } from "./use-new-page"

export type HomePagesProps = {
    workspace: string
    projectKey?: string
    viewerId: string
    search: PagesSearch
    onSearchChange: (next: PagesSearch) => void
}

export function HomePages({ workspace, projectKey, viewerId, search, onSearchChange }: HomePagesProps) {
    const home = useHome(workspace, projectKey)
    if (home.status === "missing") return <PagesNotFound workspace={workspace} />
    if (home.status === "loading") return <PagesLoading />
    return (
        <HomePagesList
            workspace={workspace}
            projectKey={projectKey}
            project_id={home.project_id}
            viewerId={viewerId}
            search={search}
            onSearchChange={onSearchChange}
        />
    )
}

type HomePagesListProps = HomePagesProps & { project_id: string | null }

function HomePagesList({ workspace, projectKey, project_id, viewerId, search, onSearchChange }: HomePagesListProps) {
    const [query, setQuery] = useState("")
    const { pages: allPages, isLoading, error, retry } = useHomePages(workspace, project_id, search.trashed === true)
    const pages = useMemo(
        () => (search.author === "me" ? allPages.filter((page) => page.author_id === viewerId) : allPages),
        [allPages, search.author, viewerId],
    )
    const { restorePage, deleteForever, duplicatePage, trashPage, updatePage } = usePageActions(workspace)
    const navigate = useNavigate()
    const movePage = useMovePage(workspace, project_id)
    const newPage = useNewPage(workspace, project_id)
    const homes = useHomes(workspace)
    const { people } = useWorkspacePeople(workspace)
    const authors = useMemo(() => new Map(people.map((person) => [person.id, person.name])), [people])
    usePageCommandContext({ pages: { create: newPage } })
    const report = (failure: unknown) =>
        toast.add({ title: failure instanceof Error ? failure.message : "Could not change the page", type: "error" })

    const duplicate = (page: PageSummaryData) =>
        duplicatePage(page.page_id).then(
            (copy) => navigate(pageLink(workspace, copy)),
            (failure) => report(failure),
        )
    const trash = (page: PageSummaryData) =>
        trashPage(page.page_id).then(() => {
            toast.add({
                title: `“${page.title}” moved to trash`,
                actionProps: { children: "Undo", onClick: () => restorePage(page.page_id).catch(report) },
            })
        }, report)

    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={projectKey}
                crumbs={[{ label: "Pages" }]}
                create={
                    <Button variant="ghost" onClick={() => newPage()}>
                        <Plus />
                        <CollapsibleLabel>New page</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    <Toolbar
                        left={
                            <ResponsiveTabs
                                items={PAGE_TAB_ITEMS}
                                value={search.author ?? "all"}
                                onChange={(author) =>
                                    onSearchChange({ ...search, author: author === "me" ? "me" : undefined })
                                }
                                aria-label="Page views"
                            />
                        }
                        search={
                            <SearchField
                                label="Search pages"
                                placeholder="Search pages"
                                value={query}
                                onValueChange={setQuery}
                                className="md:w-48"
                            />
                        }
                        right={<PageFilters search={search} onSearchChange={onSearchChange} />}
                    />
                }
            />
            <PageList
                pages={pages}
                homePages={allPages}
                isLoading={isLoading}
                error={error}
                onRetry={retry}
                query={query}
                isTrash={search.trashed === true}
                onClearFilters={() => {
                    setQuery("")
                    onSearchChange({})
                }}
                onCreate={() => newPage()}
                workspace={workspace}
                onRestore={(page_id) => restorePage(page_id).catch(report)}
                onDeleteForever={(page_id) => deleteForever(page_id).catch(report)}
                nested={search.author !== "me"}
                onAddSubpage={(parent_id) => newPage(parent_id)}
                onMovePage={(page_id, move) => movePage(page_id, move).catch(report)}
                onDuplicatePage={duplicate}
                onTrashPage={trash}
                homes={homes}
                authors={authors}
                onMovePageTo={(page_id, change) => updatePage(page_id, change).catch(report)}
            />
        </>
    )
}
