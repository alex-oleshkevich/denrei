import { Toolbar } from "@denrei/kit/components/app/chrome"
import { ConfirmDialog } from "@denrei/kit/components/app/confirm-dialog"
import { CollapsibleLabel, ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { Button } from "@denrei/kit/components/ui/button"
import { Plus } from "lucide-react"
import { useCallback, useState } from "react"
import { openOverlay, usePageCommandContext } from "@/commands"
import { ShellHeader } from "@/layouts/PanelLayout"
import { MANAGER_ROLES } from "@/lib/roles"
import { LoopFilters } from "./LoopFilters"
import { LoopList } from "./LoopList"
import { type LoopSummary, useLoops } from "./loops-data"
import { LOOP_TAB_ITEMS, type LoopsSearch, tabOf, withTab } from "./loops-search"
import { LOOPS_PAGE, useLoopCommands } from "./use-loop-commands"

export type LoopViewer = { user_id: string; role: string }

export type LoopsPageProps = {
    workspace: string
    viewer: LoopViewer
    search: LoopsSearch
    onSearchChange: (next: LoopsSearch) => void
}

export function LoopsPage({ workspace, viewer, search, onSearchChange }: LoopsPageProps) {
    const [query, setQuery] = useState("")
    const [deleting, setDeleting] = useState<LoopSummary>()
    const [isConfirmingDelete, setConfirmingDelete] = useState(false)
    usePageCommandContext({ loopsPage: LOOPS_PAGE })
    const { loops, isLoading, error, retry } = useLoops(workspace)
    const { commandsFor, openLoop, remove } = useLoopCommands(workspace)
    const canManage = MANAGER_ROLES.includes(viewer.role)
    const hasNoLoops = !isLoading && !error && loops.length === 0
    const create = useCallback(() => openOverlay("createLoop"), [])

    const getCommands = useCallback(
        (loop: LoopSummary) =>
            commandsFor(loop, {
                canEdit: canManage || loop.owner.user_id === viewer.user_id,
                canChangeOwner: canManage,
                remove: () => {
                    setDeleting(loop)
                    setConfirmingDelete(true)
                },
            }),
        [canManage, viewer.user_id, commandsFor],
    )

    return (
        <>
            <ShellHeader
                crumbs={[{ label: "Loops" }]}
                actions={
                    <Button variant="ghost" onClick={create}>
                        <Plus />
                        <CollapsibleLabel>New loop</CollapsibleLabel>
                    </Button>
                }
                toolbar={
                    !hasNoLoops && (
                        <Toolbar
                            left={
                                <ResponsiveTabs
                                    items={LOOP_TAB_ITEMS}
                                    value={tabOf(search)}
                                    onChange={(tab) => onSearchChange(withTab(search, tab))}
                                    aria-label="Loop owner"
                                />
                            }
                            right={
                                <>
                                    <SearchField
                                        label="Search loops"
                                        placeholder="Search loops"
                                        value={query}
                                        onValueChange={setQuery}
                                        className="w-48"
                                    />
                                    <LoopFilters search={search} onSearchChange={onSearchChange} />
                                </>
                            }
                        />
                    )
                }
            />
            <LoopList
                query={query}
                loops={loops}
                isLoading={isLoading}
                error={error}
                onRetry={retry}
                workspace={workspace}
                viewerId={viewer.user_id}
                search={search}
                onClearFilters={() => {
                    setQuery("")
                    onSearchChange({ owner: search.owner })
                }}
                onCreate={create}
                onOpenLoop={openLoop}
                getCommands={getCommands}
            />
            <ConfirmDialog
                title="Delete this loop?"
                description={`“${deleting?.title}” stops running. Its past runs stay in Sessions.`}
                confirmLabel="Delete"
                open={isConfirmingDelete}
                onOpenChange={setConfirmingDelete}
                onConfirm={() => deleting && remove(deleting)}
            />
        </>
    )
}
