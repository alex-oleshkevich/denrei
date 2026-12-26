import { createFileRoute } from "@tanstack/react-router"
import { PageScreen, usePage } from "@/features/pages"
import { DocumentTitle } from "@/lib/document-title"
import { pageIdFromRef } from "@/lib/page-path"

export const Route = createFileRoute("/$workspace/pages/$page_ref")({
    component: PageRoute,
})

function PageRoute() {
    const { workspace, page_ref } = Route.useParams()
    const page_id = pageIdFromRef(page_ref)
    return (
        <>
            {page_id && <PageTitle key={page_id} workspace={workspace} page_id={page_id} />}
            <PageScreen workspace={workspace} pageRef={page_ref} />
        </>
    )
}

type PageTitleProps = { workspace: string; page_id: string }

function PageTitle({ workspace, page_id }: PageTitleProps) {
    const { page } = usePage(workspace, page_id)
    return <DocumentTitle parts={[page?.title]} />
}
