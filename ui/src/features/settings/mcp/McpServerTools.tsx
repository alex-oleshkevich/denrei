import { EmptyState } from "@denrei/kit/components/app/chrome"
import { positionStyle } from "@denrei/kit/components/app/list"
import { Pill } from "@denrei/kit/components/app/pills"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Wrench } from "lucide-react"
import { memo, useDeferredValue, useMemo, useState } from "react"
import { usePageVirtualizer } from "@/lib/use-page-virtualizer"
import type { McpTool } from "./mcp-servers-data"

const ROW_ESTIMATE_PX = 72

export type McpServerToolsProps = {
    allTools: boolean
    tools: readonly McpTool[]
    onAllToolsChange: (all_tools: boolean) => void
    onToolToggle: (tool_id: string, is_enabled: boolean) => void
}

export function McpServerTools({ allTools, tools, onAllToolsChange, onToolToggle }: McpServerToolsProps) {
    const [query, setQuery] = useState("")
    const needle = useDeferredValue(query.trim().toLowerCase())
    const visible = useMemo(
        () =>
            allTools || !needle
                ? tools
                : tools.filter((tool) => `${tool.name} ${tool.description}`.toLowerCase().includes(needle)),
        [allTools, tools, needle],
    )

    if (allTools) {
        return (
            <SettingsBox>
                <SettingsRow
                    title="All tools exposed"
                    description="Every tool from this server is exposed, new tools included."
                    control={
                        <Button
                            variant="outline"
                            size="sm"
                            className="max-md:hidden"
                            onClick={() => onAllToolsChange(false)}
                        >
                            Choose tools
                        </Button>
                    }
                />
            </SettingsBox>
        )
    }

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
                <SearchField value={query} onValueChange={setQuery} label="Search tools" placeholder="Search tools…" />
                <Button
                    variant="outline"
                    size="sm"
                    className="shrink-0 max-md:hidden"
                    onClick={() => onAllToolsChange(true)}
                >
                    Expose all tools
                </Button>
            </div>
            {visible.length === 0 ? (
                <EmptyState
                    icon={<Wrench />}
                    title={needle ? "No matching tools" : "No tools found"}
                    description={needle ? "Try a different search." : "Refresh the server to load its tools."}
                />
            ) : (
                <ToolRows tools={visible} onToolToggle={onToolToggle} />
            )}
        </div>
    )
}

type ToolRowsProps = Pick<McpServerToolsProps, "tools" | "onToolToggle">

const ToolRows = memo(function ToolRows({ tools, onToolToggle }: ToolRowsProps) {
    const { virtualizer, listRef, scrollMargin } = usePageVirtualizer({
        count: tools.length,
        rowEstimatePx: ROW_ESTIMATE_PX,
        getItemKey: (index) => tools[index]?.tool_id ?? index,
    })

    return (
        <SettingsBox>
            <div ref={listRef} className="relative" style={{ height: virtualizer.getTotalSize() }}>
                {virtualizer.getVirtualItems().map((virtualItem) => {
                    const tool = tools[virtualItem.index]
                    if (!tool) return null
                    return (
                        <SettingsRow
                            key={virtualItem.key}
                            ref={virtualizer.measureElement}
                            data-index={virtualItem.index}
                            style={positionStyle(virtualItem.start - scrollMargin)}
                            className={virtualItem.index > 0 ? "border-settings-line border-t" : undefined}
                            columns
                            title={
                                <span className="flex min-w-0 flex-wrap items-center gap-1.5">
                                    <span className="font-mono">{tool.name}</span>
                                    {tool.is_read_only && <Pill>Read-only</Pill>}
                                    {tool.is_destructive && <Pill tone="danger">Destructive</Pill>}
                                </span>
                            }
                            description={tool.description}
                            control={
                                <Switch
                                    checked={tool.is_enabled}
                                    onCheckedChange={(checked) => onToolToggle(tool.tool_id, checked)}
                                    aria-label={`Expose ${tool.name}`}
                                />
                            }
                        />
                    )
                })}
            </div>
        </SettingsBox>
    )
})
