import { toast } from "@denrei/kit/components/ui/toast"
import { useNavigate } from "@tanstack/react-router"
import { pageLink } from "@/lib/page-path"
import { usePageActions } from "./pages-data"

export function useNewPage(workspace: string, project_id: string | null) {
    const { createPage } = usePageActions(workspace)
    const navigate = useNavigate()
    return () =>
        createPage(project_id).then(
            (page) => navigate(pageLink(workspace, page)),
            (failure) =>
                toast.add({
                    title: failure instanceof Error ? failure.message : "Could not create the page",
                    type: "error",
                }),
        )
}
