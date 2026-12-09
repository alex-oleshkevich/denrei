import { toast } from "@denrei/kit/components/ui/toast"
import { PanelLayout } from "@/layouts/PanelLayout"
import { HomeHeader } from "./HomeHeader"
import { PageList } from "./PageList"
import { PagesLoading, PagesNotFound } from "./PageStates"
import { useHomePages, usePageActions } from "./pages-data"
import type { PagesSearch } from "./pages-search"
import { useHome } from "./use-home"
import { useNewPage } from "./use-new-page"

export type HomePagesProps = {
    workspace: string
    projectKey?: string
    search: PagesSearch
    onSearchChange: (next: PagesSearch) => void
}

export function HomePages({ workspace, projectKey, search, onSearchChange }: HomePagesProps) {
    const home = useHome(workspace, projectKey)
    if (home.status === "missing") return <PagesNotFound workspace={workspace} />
    if (home.status === "loading") return <PagesLoading />
    return (
        <HomePagesList
            workspace={workspace}
            projectKey={projectKey}
            project_id={home.project_id}
            label={home.label}
            search={search}
            onSearchChange={onSearchChange}
        />
    )
}

type HomePagesListProps = HomePagesProps & { project_id: string | null; label: string }

function HomePagesList({ workspace, projectKey, project_id, label, search, onSearchChange }: HomePagesListProps) {
    const { pages, isLoading, error, retry } = useHomePages(workspace, project_id, search.trashed === true)
    const { restorePage, deleteForever } = usePageActions(workspace)
    const newPage = useNewPage(workspace, project_id)
    const report = (failure: unknown) =>
        toast.add({ title: failure instanceof Error ? failure.message : "Could not change the page", type: "error" })

    return (
        <PanelLayout
            header={<HomeHeader home={label} workspace={workspace} projectKey={projectKey} onNewPage={newPage} />}
        >
            <PageList
                pages={pages}
                isLoading={isLoading}
                error={error}
                onRetry={retry}
                search={search}
                onSearchChange={onSearchChange}
                workspace={workspace}
                onRestore={(page_id) => restorePage(page_id).catch(report)}
                onDeleteForever={(page_id) => deleteForever(page_id).catch(report)}
            />
        </PanelLayout>
    )
}
