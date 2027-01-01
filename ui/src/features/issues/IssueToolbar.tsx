import { Toolbar } from "@denrei/kit/components/app/chrome"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { ResponsiveTabs } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { Columns3, Rows3 } from "lucide-react"
import { memo } from "react"
import type { AppView } from "@/features/apps"
import type { ReleaseView } from "@/features/releases/releases-data"
import { DisplayOptions } from "./DisplayOptions"
import { IssueFilters } from "./IssueFilters"
import type { WorkspaceLabel } from "./labels-data"
import { ISSUE_TAB_ITEMS, type IssueTab, type IssueViewSearch } from "./view-search"

export type IssueToolbarProps = {
    search: IssueViewSearch
    onSearchChange: (next: IssueViewSearch) => void
    people: readonly PersonOption[]
    labels: readonly WorkspaceLabel[]
    releases: readonly ReleaseView[]
    apps: readonly AppView[]
}

export const IssueToolbar = memo(function IssueToolbar({
    search,
    onSearchChange,
    people,
    labels,
    releases,
    apps,
}: IssueToolbarProps) {
    const board = search.layout === "board"
    return (
        <Toolbar
            left={
                <ResponsiveTabs
                    items={ISSUE_TAB_ITEMS}
                    value={search.tab ?? "active"}
                    onChange={(tab) =>
                        onSearchChange({ ...search, tab: tab === "active" ? undefined : (tab as IssueTab) })
                    }
                    aria-label="Issue views"
                />
            }
            right={
                <>
                    <IssueFilters
                        search={search}
                        onSearchChange={onSearchChange}
                        people={people}
                        labels={labels}
                        releases={releases}
                        apps={apps}
                    />
                    {search.tab !== "trashed" && (
                        <>
                            <div className="mx-1 flex items-center rounded-lg border border-line-primary p-px max-md:gap-3">
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="aria-pressed:bg-muted aria-pressed:text-foreground max-md:size-8"
                                    aria-label="List"
                                    aria-pressed={!board}
                                    onClick={() => onSearchChange({ ...search, layout: undefined })}
                                >
                                    <Rows3 />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="aria-pressed:bg-muted aria-pressed:text-foreground max-md:size-8"
                                    aria-label="Board"
                                    aria-pressed={board}
                                    onClick={() => onSearchChange({ ...search, layout: "board" })}
                                >
                                    <Columns3 />
                                </Button>
                            </div>
                            <DisplayOptions search={search} onChange={onSearchChange} />
                        </>
                    )}
                </>
            }
        />
    )
})
