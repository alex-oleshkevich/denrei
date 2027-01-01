import { fn } from "storybook/test"
import type { WorkspaceLabel } from "@/features/issues"
import preview from "../../../../.storybook/preview"
import { LabelsSection } from "./LabelsSection"

const LABEL_SEED: [string, WorkspaceLabel["hue"], string | null, string][] = [
    ["Bug", "red", null, "Something is broken"],
    ["Feature", "blue", null, "New behavior that users asked for"],
    ["Performance", "amber", null, ""],
    ["Security", "orange", null, "Vulnerabilities and hardening"],
    ["Tech debt", "purple", null, ""],
    ["Good first issue", "green", null, "Small and well scoped"],
    ["Frontend", "blue", "Area", ""],
    ["Backend", "teal", "Area", ""],
    ["API", "indigo", "Area", "Public HTTP and MCP surface"],
    ["Database", "teal", "Area", ""],
    ["Design system", "pink", "Area", ""],
    ["Search", "amber", "Area", ""],
    ["Payments", "green", "Area", ""],
    ["Permissions", "red", "Area", "Roles, policies and access"],
    ["Small", "green", "Effort", ""],
    ["Medium", "amber", "Effort", ""],
    ["Large", "orange", "Effort", ""],
    ["Spike", "purple", "Effort", "Time-boxed research"],
    ["Needs design", "pink", "Effort", ""],
    ["Unplanned", "red", "Effort", ""],
    ["iOS", "indigo", "Platform", ""],
    ["Android", "green", "Platform", ""],
    ["Web", "blue", "Platform", ""],
    ["macOS", "indigo", "Platform", ""],
    ["Windows", "blue", "Platform", ""],
    ["Linux", "amber", "Platform", ""],
    ["Desktop", "teal", "Platform", ""],
    ["Mobile web", "purple", "Platform", ""],
    ["Open source", "green", "Platform", ""],
    ["Self-hosted", "orange", "Platform", ""],
]

const ARCHIVED_SEED: [string, WorkspaceLabel["hue"]][] = [
    ["Legacy", "orange"],
    ["Wontfix", "red"],
]

const label = (
    index: number,
    name: string,
    hue: WorkspaceLabel["hue"],
    group_name: string | null,
    description = "",
    archived_at: string | null = null,
): WorkspaceLabel => ({
    label_id: `01900000-0000-7000-8000-00000000${String(index).padStart(4, "0")}`,
    project_id: null,
    name,
    hue,
    group_name,
    description,
    archived_at,
})

const sampleLabels: WorkspaceLabel[] = [
    ...LABEL_SEED.map(([name, hue, group_name, description], index) =>
        label(index, name, hue, group_name, description),
    ),
    ...ARCHIVED_SEED.map(([name, hue], index) =>
        label(LABEL_SEED.length + index, name, hue, null, "", "2026-11-02T09:00:00Z"),
    ),
]

/** Workspace labels settings: filter, sort, groups, archived labels collapsed, and row menu. */
const meta = preview.meta({
    title: "Blocks/Labels/Labels",
    component: LabelsSection,
    parameters: { layout: "padded" },
    args: {
        labels: sampleLabels,
        onNew: fn(),
        onNewGroup: fn(),
        onEdit: fn(),
        onMerge: fn(),
        onArchive: fn(),
        onUnarchive: fn(),
        onDelete: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const Filtered = meta.story({})

export const NoMatch = meta.story({})

export const SortedZtoA = meta.story({})

export const ArchivedOpen = meta.story({})

export const Empty = meta.story({
    args: { labels: [] },
})

export const EmptyWithArchived = meta.story({
    args: { labels: sampleLabels.filter((label) => label.archived_at) },
})

/** A click on the name opens Edit at once. */
export const NameClick = meta.story({})

export const NewGroup = meta.story({})

export const LongNames = meta.story({
    args: {
        labels: [
            label(
                0,
                "Customer escalation from the enterprise support queue that needs a reply today",
                "red",
                null,
                "Raised by an enterprise customer through the support queue; the account team follows it until the customer confirms the fix in production.",
            ),
            label(
                1,
                "Cross-platform synchronisation and offline conflict resolution",
                "teal",
                "A group name that is far longer than anyone should ever type into the group field",
            ),
            ...sampleLabels.slice(0, 4),
        ],
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

/** A keystroke in the filter reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
})
