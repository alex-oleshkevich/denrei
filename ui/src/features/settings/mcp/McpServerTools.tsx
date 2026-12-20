import { EmptyState } from "@denrei/kit/components/app/chrome"
import { Pill } from "@denrei/kit/components/app/pills"
import { SearchField } from "@denrei/kit/components/app/search-field"
import { SettingsBox, SettingsRow } from "@denrei/kit/components/app/settings/layout"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { Switch } from "@denrei/kit/components/ui/switch"
import { Wrench } from "lucide-react"
import { memo, type ReactNode, useState } from "react"
import type { McpToolData, McpToolMode } from "./mcp-data"

const SKELETON_ROW_IDS = ["first", "second", "third"]

export type McpServerToolsProps = {
    mode: McpToolMode
    tools: readonly McpToolData[]
    isLoading?: boolean
    error?: string
    onModeChange: (mode: McpToolMode) => void
    onToolToggle: (name: string, is_enabled: boolean) => void
}

export const McpServerTools = memo(function McpServerTools({
    mode,
    tools,
    isLoading = false,
    error,
    onModeChange,
    onToolToggle,
}: McpServerToolsProps) {
    const [query, setQuery] = useState("")

    if (mode === "automatic") {
        return (
            <SettingsBox>
                <SettingsRow
                    title="All tools exposed"
                    description="Every tool from this server is exposed, new tools included."
                    control={
                        <Button variant="outline" size="sm" onClick={() => onModeChange("manual")}>
                            Choose tools
                        </Button>
                    }
                />
            </SettingsBox>
        )
    }

    const needle = query.trim().toLowerCase()
    const visible = tools.filter((tool) => `${tool.name} ${tool.description}`.toLowerCase().includes(needle))

    let rows: ReactNode
    if (error) {
        rows = (
            <p role="alert" className="py-10 text-center text-error text-ui">
                {error}
            </p>
        )
    } else if (isLoading) {
        rows = (
            <SettingsBox>
                {SKELETON_ROW_IDS.map((row_id) => (
                    <div key={row_id} className="flex min-h-14 items-center gap-3 p-4">
                        <Skeleton className="h-4 w-36" />
                        <Skeleton className="ml-auto h-4 w-8 rounded-full" />
                    </div>
                ))}
            </SettingsBox>
        )
    } else if (visible.length === 0) {
        rows = (
            <EmptyState
                icon={<Wrench />}
                title={needle ? "No matching tools" : "No tools found"}
                description={needle ? "Try a different search." : "Refresh the server to load its tools."}
            />
        )
    } else {
        rows = (
            <SettingsBox>
                {visible.map((tool) => (
                    <SettingsRow
                        key={tool.name}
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
                                onCheckedChange={(checked) => onToolToggle(tool.name, checked)}
                                aria-label={`Expose ${tool.name}`}
                            />
                        }
                    />
                ))}
            </SettingsBox>
        )
    }

    return (
        <div className="flex flex-col gap-3">
            <div className="flex items-center gap-2">
                <SearchField value={query} onValueChange={setQuery} label="Search tools" placeholder="Search tools…" />
                <Button variant="outline" size="sm" className="shrink-0" onClick={() => onModeChange("automatic")}>
                    Expose all tools
                </Button>
            </div>
            {rows}
        </div>
    )
})
