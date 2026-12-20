import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Pill } from "@denrei/kit/components/app/pills"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { SettingsBox, SettingsBoxSkeleton, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { VirtualList } from "@denrei/kit/components/app/virtual-list"
import { Button } from "@denrei/kit/components/ui/button"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Wrench } from "lucide-react"
import { memo, type ReactNode, useDeferredValue, useMemo, useState } from "react"
import type { McpToolData } from "./mcp-data"

const ROW_ESTIMATE_PX = 72

export type McpServerToolsProps = {
    allTools: boolean
    tools: readonly McpToolData[]
    isLoading?: boolean
    error?: string
    onAllToolsChange: (all_tools: boolean) => void
    onToolToggle: (tool_id: string, is_enabled: boolean) => void
}

export function McpServerTools({
    allTools,
    tools,
    isLoading = false,
    error,
    onAllToolsChange,
    onToolToggle,
}: McpServerToolsProps) {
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
                        <Button variant="outline" size="sm" onClick={() => onAllToolsChange(false)}>
                            Choose tools
                        </Button>
                    }
                />
            </SettingsBox>
        )
    }

    let rows: ReactNode
    if (error) {
        rows = (
            <p role="alert" className="py-10 text-center text-error text-ui">
                {error}
            </p>
        )
    } else if (isLoading) {
        rows = <SettingsBoxSkeleton />
    } else if (visible.length === 0) {
        rows = (
            <EmptyState
                icon={<Wrench />}
                title={needle ? "No matching tools" : "No tools found"}
                description={needle ? "Try a different search." : "Refresh the server to load its tools."}
            />
        )
    } else {
        rows = <ToolRows tools={visible} onToolToggle={onToolToggle} />
    }

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
                <SearchField value={query} onValueChange={setQuery} label="Search tools" placeholder="Search tools…" />
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => onAllToolsChange(true)}>
                    Expose all tools
                </Button>
            </div>
            {rows}
        </div>
    )
}

type ToolRowsProps = Pick<McpServerToolsProps, "tools" | "onToolToggle">

const ToolRows = memo(function ToolRows({ tools, onToolToggle }: ToolRowsProps) {
    return (
        <VirtualList
            render={<SettingsBox />}
            items={tools}
            estimateSize={ROW_ESTIMATE_PX}
            getKey={(tool) => tool.tool_id}
            renderItem={(tool) => (
                <SettingsRow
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
            )}
        />
    )
})
