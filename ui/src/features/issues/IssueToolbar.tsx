import { Toolbar } from "@denrei/kit/components/app/chrome"
import type { PersonOption } from "@denrei/kit/components/app/pickers"
import { ResponsiveTabs, type ResponsiveTabsProps, TabPills } from "@denrei/kit/components/app/responsive"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Columns3, Rows3 } from "lucide-react"
import { memo, useEffect, useRef } from "react"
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
    const isMobile = useIsMobile()
    const tab = search.tab ?? "active"
    const phoneTabs = useRef<HTMLDivElement>(null)
    const tabs: ResponsiveTabsProps<IssueTab | "active"> = {
        items: ISSUE_TAB_ITEMS,
        value: tab,
        onChange: (next) => onSearchChange({ ...search, tab: next === "active" ? undefined : next }),
        "aria-label": "Issue views",
    }

    useEffect(() => {
        if (isMobile) {
            const index = ISSUE_TAB_ITEMS.findIndex((item) => item.value === tab)
            phoneTabs.current?.querySelectorAll('[role="tab"]')[index]?.scrollIntoView({
                block: "nearest",
                inline: "nearest",
            })
        }
    }, [isMobile, tab])

    return (
        <Toolbar
            left={
                isMobile ? (
                    <div ref={phoneTabs} className="min-w-0 flex-1">
                        <TabPills {...tabs} className="overflow-x-auto px-1 py-1 [scrollbar-width:none]" />
                    </div>
                ) : (
                    <ResponsiveTabs {...tabs} />
                )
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
                            <div className="mx-1 hidden items-center rounded-lg border border-line-primary p-px md:flex">
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="aria-pressed:bg-muted aria-pressed:text-foreground"
                                    aria-label="List"
                                    aria-pressed={!board}
                                    onClick={() => onSearchChange({ ...search, layout: undefined })}
                                >
                                    <Rows3 />
                                </Button>
                                <Button
                                    variant="ghost"
                                    size="icon-sm"
                                    className="aria-pressed:bg-muted aria-pressed:text-foreground"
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
