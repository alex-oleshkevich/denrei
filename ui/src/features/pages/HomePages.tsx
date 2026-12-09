import { Toolbar } from "@denrei/kit/components/app/chrome"
import { CollapsibleLabel, ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { toast } from "@denrei/kit/components/ui/toast"
import { Link } from "@tanstack/react-router"
import { Plus } from "lucide-react"
import { useMemo, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { ProjectHeader } from "@/features/projects"
import { PageFilters } from "./PageFilters"
import { PageList } from "./PageList"
import { PagesLoading, PagesNotFound } from "./PageStates"
import { useHomePages, usePageActions } from "./pages-data"
import { PAGE_TAB_ITEMS, type PagesSearch } from "./pages-search"
import { useHome } from "./use-home"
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
    const { restorePage, deleteForever } = usePageActions(workspace)
    const indexLink = projectKey ? (
        <Link to="/$workspace/projects/$key/$section" params={{ workspace, key: projectKey, section: "pages" }} />
    ) : (
        <Link to="/$workspace/wiki" params={{ workspace }} />
    )
    const newPage = useNewPage(workspace, project_id)
    usePageCommandContext({ pages: { create: newPage } })
    const report = (failure: unknown) =>
        toast.add({ title: failure instanceof Error ? failure.message : "Could not change the page", type: "error" })

    return (
        <>
            <ProjectHeader
                workspace={workspace}
                projectKey={projectKey}
                crumbs={[{ id: "pages", label: "Pages", render: indexLink }, { label: "All pages" }]}
                actions={
                    <Button variant="ghost" onClick={newPage}>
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
                        right={
                            <>
                                <SearchField
                                    label="Search pages"
                                    placeholder="Search pages"
                                    value={query}
                                    onValueChange={setQuery}
                                    className="w-48"
                                />
                                <PageFilters search={search} onSearchChange={onSearchChange} />
                            </>
                        }
                    />
                }
            />
            <PageList
                pages={pages}
                isLoading={isLoading}
                error={error}
                onRetry={retry}
                query={query}
                isTrash={search.trashed === true}
                onClearFilters={() => {
                    setQuery("")
                    onSearchChange({})
                }}
                workspace={workspace}
                onRestore={(page_id) => restorePage(page_id).catch(report)}
                onDeleteForever={(page_id) => deleteForever(page_id).catch(report)}
            />
        </>
    )
}
