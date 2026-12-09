import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useNavigate } from "@tanstack/react-router"
import { useEffect, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { closeOverlay, openOverlay, useActiveOverlay } from "@/commands"
import { api } from "@/lib/api"
import { pageLink } from "@/lib/page-path"
import { GoToPageDialog } from "./GoToPageDialog"
import type { PageSummaryData } from "./pages-data"

const SEARCH_DEBOUNCE_MS = 150
const NO_PAGES: PageSummaryData[] = []

export type GoToPageHostProps = { workspace: string }

export function GoToPageHost({ workspace }: GoToPageHostProps) {
    const { getToken } = useAuthAdapter()
    const navigate = useNavigate()
    const open = useActiveOverlay() === "goToPage"
    const [query, setQuery] = useState("")
    const [debounced, setDebounced] = useState("")
    useEffect(() => {
        const timer = setTimeout(() => setDebounced(query), SEARCH_DEBOUNCE_MS)
        return () => clearTimeout(timer)
    }, [query])
    const { data } = useQuery({
        queryKey: ["go-to-page", workspace, debounced],
        queryFn: () =>
            api<PageSummaryData[]>(
                "GET",
                `/api/workspaces/${encodeURIComponent(workspace)}/pages/search?q=${encodeURIComponent(debounced)}`,
                undefined,
                getToken,
            ),
        enabled: open,
        placeholderData: keepPreviousData,
    })

    return (
        <GoToPageDialog
            open={open}
            onOpenChange={(next) => (next ? openOverlay("goToPage") : closeOverlay())}
            pages={data ?? NO_PAGES}
            onQueryChange={setQuery}
            onSelect={(page) => {
                closeOverlay()
                navigate(pageLink(workspace, page))
            }}
        />
    )
}
