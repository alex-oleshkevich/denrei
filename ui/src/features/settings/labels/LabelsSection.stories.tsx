import { INTERACTION_BUDGET_MS, p95ToFrameReady, typeInto } from "@denrei/kit/test/perf"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import type { WorkspaceLabel } from "@/features/issues"
import { api } from "@/lib/api"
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

const bug = sampleLabels[0] as WorkspaceLabel
const duplicateName = "A label with this name already exists here or in the workspace."

/** Workspace labels settings: filter, sort, groups, archived labels collapsed, inline rename and row menu. */
const meta = preview.meta({
    title: "Blocks/Labels/Labels",
    component: LabelsSection,
    parameters: { layout: "padded" },
    args: {
        labels: sampleLabels,
        onNew: fn(),
        onNewGroup: fn(),
        onRename: fn(async () => undefined),
        onEdit: fn(),
        onMerge: fn(),
        onArchive: fn(),
        onUnarchive: fn(),
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        for (const group of ["Area", "Effort", "Platform"]) {
            await expect(canvas.getByRole("heading", { name: group })).toHaveTextContent(new RegExp(`^${group}$`))
        }
        await expect(canvas.getByRole("button", { name: "Archived" })).toHaveAttribute("aria-expanded", "false")
        await expect(canvas.queryByText("Legacy")).toBeNull()
    },
})

export const Filtered = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Filter labels" }), "pe")
        await waitFor(() => expect(canvas.queryByText("Bug")).toBeNull())
        for (const name of ["Performance", "Permissions", "Open source"]) {
            await expect(canvas.getByText(name)).toBeVisible()
        }
        await expect(canvas.getByRole("heading", { name: "Area" })).toBeVisible()
        await expect(canvas.queryByRole("heading", { name: "Effort" })).toBeNull()
        await expect(canvas.queryByRole("button", { name: "Archived" })).toBeNull()
    },
})

export const NoMatch = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Filter labels" }), "zzz")
        await waitFor(() => expect(canvas.getByText("No labels match")).toBeVisible())
        await userEvent.click(canvas.getByRole("button", { name: "Clear filters" }))
        await expect(canvas.queryByText("No labels match")).toBeNull()
    },
})

export const SortedZtoA = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: /^Sort labels:/ }))
        await userEvent.click(await screen.findByRole("option", { name: "Name Z–A" }))
        const names = canvas.getAllByText(/^(Tech debt|Bug)$/).map((element) => element.textContent)
        await expect(names).toEqual(["Tech debt", "Bug"])
    },
})

export const ArchivedOpen = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Archived" }))
        await expect(canvas.getByText("Legacy")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Legacy" }))
        await expect(await screen.findAllByRole("menuitem")).toHaveLength(1)
    },
})

export const Empty = meta.story({
    args: { labels: [] },
    play: async ({ args, canvas, userEvent }) => {
        await expect(canvas.getByText("No labels yet")).toBeVisible()
        await userEvent.click(canvas.getAllByRole("button", { name: "New label" })[1] as HTMLElement)
        await expect(args.onNew).toHaveBeenCalled()
    },
})

export const EmptyWithArchived = meta.story({
    args: { labels: sampleLabels.filter((label) => label.archived_at) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("No labels yet")).toBeVisible()
        await expect(canvas.getByRole("button", { name: "Archived" })).toBeVisible()
    },
})

/** Enter saves the new name; Escape leaves the label as it was. Both put focus back on the row's menu button. */
export const Rename = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        const bugMenu = canvas.getByRole("button", { name: "Actions for Bug" })
        await userEvent.click(bugMenu)
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        const input = await canvas.findByRole("textbox", { name: "Rename Bug" })
        await waitFor(() => expect(input).toHaveFocus())
        await userEvent.keyboard("Defect{Enter}")
        await waitFor(() => expect(args.onRename).toHaveBeenCalledWith(bug.label_id, "Defect"))
        await waitFor(() => expect(canvas.queryByRole("textbox", { name: "Rename Bug" })).toBeNull())
        await expect(bugMenu).toHaveFocus()

        const featureMenu = canvas.getByRole("button", { name: "Actions for Feature" })
        await userEvent.click(featureMenu)
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        await userEvent.type(await canvas.findByRole("textbox", { name: "Rename Feature" }), "Epic{Escape}")
        await expect(canvas.queryByRole("textbox", { name: "Rename Feature" })).toBeNull()
        await expect(featureMenu).toHaveFocus()
        await expect(args.onRename).toHaveBeenCalledTimes(1)
    },
})

/** Leaving the field saves it, like Enter, and focus goes back to the row's menu button. */
export const RenameOnBlur = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        await waitFor(() => expect(canvas.getByRole("textbox", { name: "Rename Bug" })).toHaveFocus())
        await userEvent.keyboard("Defect")
        await userEvent.click(canvas.getByRole("heading", { name: "Area" }))
        await waitFor(() => expect(args.onRename).toHaveBeenCalledWith(bug.label_id, "Defect"))
        await waitFor(() => expect(canvas.getByRole("button", { name: "Actions for Bug" })).toHaveFocus())
    },
})

/** A second Enter while the save is in flight sends nothing. */
export const RenamePending = meta.story({
    args: { onRename: fn(() => new Promise(() => undefined)) },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        await waitFor(() => expect(canvas.getByRole("textbox", { name: "Rename Bug" })).toHaveFocus())
        await userEvent.keyboard("Defect{Enter}{Enter}")
        await expect(args.onRename).toHaveBeenCalledTimes(1)
    },
})

/** Right-click opens the same actions; Rename keeps focus in the field. */
export const RightClickRename = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.pointer({ keys: "[MouseRight]", target: canvas.getByRole("button", { name: "Bug" }) })
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        const input = await canvas.findByRole("textbox", { name: "Rename Bug" })
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
        await expect(input).toHaveFocus()
    },
})

/** A click on the name opens Edit at once; renaming lives in the row menu. */
export const NameClick = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Bug" }))
        await expect(args.onEdit).toHaveBeenCalledWith(bug)
        await expect(canvas.queryByRole("textbox", { name: "Rename Bug" })).toBeNull()
    },
})

export const NewGroup = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "New group" }))
        await expect(args.onNewGroup).toHaveBeenCalled()
    },
})

/** The server refuses a duplicate name with 422; the message shows under the field and the field stays open. */
export const RenameError = meta.story({
    args: {
        onRename: (label_id: string, name: string) => api("PATCH", `/api/workspaces/acme/labels/${label_id}`, { name }),
    },
    beforeEach({ msw }) {
        msw.use(
            http.patch("/api/workspaces/acme/labels/:label_id", () =>
                HttpResponse.json(
                    { message: "The given data was invalid.", errors: { name: [duplicateName] } },
                    { status: 422 },
                ),
            ),
        )
    },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Actions for Bug" }))
        await userEvent.click(await screen.findByRole("menuitem", { name: "Rename" }))
        const input = await canvas.findByRole("textbox", { name: "Rename Bug" })
        await userEvent.clear(input)
        await userEvent.type(input, "Feature{Enter}")
        await expect(await canvas.findByRole("alert")).toHaveTextContent(duplicateName)
        await expect(input).toHaveAttribute("aria-invalid", "true")
    },
})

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
    play: async ({ canvas }) => {
        const input = (await canvas.findByRole("textbox", { name: "Filter labels" })) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
