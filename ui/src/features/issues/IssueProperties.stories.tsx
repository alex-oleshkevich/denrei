import { Toaster } from "@denrei/kit/components/ui/toast"
import { INTERACTION_BUDGET_MS, OVERLAY_BUDGET_MS, p95ToFrameReady, press, typeInto } from "@denrei/kit/test/perf"
import { HttpResponse, http } from "msw"
import { expect, fn, screen, waitFor } from "storybook/test"
import { sampleEpics, sampleIssue, sampleIssues, sampleLabels, sampleMembers, sampleStatuses } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { IssueProperties, type IssuePropertiesProps } from "./IssueProperties"
import { useIssueProperties } from "./use-issue-properties"

const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))
const agents = [
    { id: "01900000-0000-7000-8000-0000000000b1", name: "Builder", hue: "indigo" as const },
    { id: "01900000-0000-7000-8000-0000000000b2", name: "Reviewer", hue: "indigo" as const },
]
const issue = sampleIssue

function ControlledProperties(props: IssuePropertiesProps) {
    const { open, openChange } = useIssueProperties()
    return <IssueProperties {...props} open={open} onOpenChange={openChange} />
}

const meta = preview.meta({
    title: "Blocks/Issues/Issue properties",
    component: IssueProperties,
    args: {
        workspace: "acme",
        issue,
        projectKey: "MOB",
        issues: sampleIssues,
        epics: sampleEpics,
        statuses: sampleStatuses,
        people,
        assignable: people,
        agents,
        labels: sampleLabels,
        onChange: fn(),
        open: null,
        onOpenChange: () => fn(),
    },
    render: (args) => <ControlledProperties {...args} />,
    decorators: [
        (Story) => (
            <Toaster>
                <div className="w-72 p-4">
                    <Story />
                </div>
            </Toaster>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("heading", { name: "Properties" })).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: /^Backlog/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Done/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ status_id: sampleStatuses[3]?.status_id })
    },
})

export const Unassigned = meta.story({ args: { issue: { ...issue, assignee_id: null, type: "task" } } })

export const ChangesAssignee = meta.story({
    args: { issue: { ...issue, assignee_id: null } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Assign/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Grace Hopper/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ assignee_id: sampleMembers[1]?.user_id })
    },
})

export const DelegatesToAgent = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Delegate/ }))
        await expect(screen.queryByRole("option", { name: /Grace Hopper/ })).toBeNull()
        await userEvent.click(await screen.findByRole("option", { name: /Builder/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ delegate_id: agents[0]?.id })
    },
})

export const ClearsDelegate = meta.story({
    args: { issue: { ...issue, delegate_id: agents[0]?.id ?? null }, people: [...people, ...agents] },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Builder/ }))
        await userEvent.click(await screen.findByRole("option", { name: /No agent/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ delegate_id: null })
    },
})

/** Opening the agent picker reaches the next frame within one 120 Hz frame. */
export const PerfOpenAgentPicker = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: /Delegate/ })
        const p95 = await p95ToFrameReady({
            prepare: () => {
                if (trigger.getAttribute("aria-expanded") === "true") press(trigger)
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const DelegatedDark = meta.story({
    args: { issue: { ...issue, delegate_id: agents[0]?.id ?? null }, people: [...people, ...agents] },
    globals: { theme: "dark" },
})

const labelIds = (...names: string[]) =>
    names.map((name) => sampleLabels.find((label) => label.name === name)?.label_id ?? "")

export const WithLabels = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Bug", "Frontend") } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /^Labels:/ })).toHaveTextContent("BugFrontend")
    },
})

export const ArchivedLabelShowsButIsNotOffered = meta.story({
    args: { issue: { ...issue, label_ids: labelIds("Legacy") } },
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("button", { name: /^Labels:/ })).toHaveTextContent("Legacy")
        await userEvent.click(canvas.getByRole("button", { name: /^Labels:/ }))
        await expect(await screen.findByRole("option", { name: "Bug" })).toBeInTheDocument()
        await expect(screen.getByRole("option", { name: "iOS" })).toBeInTheDocument()
        await expect(screen.queryByRole("option", { name: /Legacy/ })).toBeNull()
        await expect(screen.queryByRole("option", { name: /Refunds/ })).toBeNull()

        await userEvent.click(screen.getByRole("option", { name: "Bug" }))
        await expect(args.onChange).toHaveBeenCalledWith({ label_ids: labelIds("Legacy", "Bug") })
    },
})

export const ManyLabelsWrap = meta.story({
    args: {
        issue: {
            ...issue,
            label_ids: labelIds("Bug", "Performance", "Frontend", "Backend", "iOS", "Legacy"),
        },
    },
})

const LABELS_URL = "/api/workspaces/create-label/labels"

export const CreatesLabelFromQuery = meta.story({
    args: { workspace: "create-label" },
    beforeEach({ msw }) {
        msw.use(
            http.post(LABELS_URL, async ({ request }) => {
                const input = (await request.json()) as { name: string; hue: string }
                return HttpResponse.json(
                    {
                        ...input,
                        label_id: "new-label",
                        project_id: null,
                        group_name: null,
                        description: "",
                        archived_at: null,
                    },
                    { status: 201 },
                )
            }),
        )
    },
    play: async ({ canvas, args, userEvent }) => {
        // GIVEN the issue properties labels row WHEN a new name is typed and Enter is pressed THEN POST creates the workspace label and the issue PATCH includes the new label id, and the pill shows
        await userEvent.click(canvas.getByRole("button", { name: "Add label" }))
        await userEvent.type(await screen.findByPlaceholderText("Change labels…"), "Urgent{Enter}")
        await waitFor(() =>
            expect(args.onChange).toHaveBeenCalledWith({ label_ids: [...issue.label_ids, "new-label"] }),
        )
    },
})

export const CreateLabelFails = meta.story({
    args: { workspace: "create-label" },
    beforeEach({ msw }) {
        msw.use(
            http.post(LABELS_URL, () =>
                HttpResponse.json(
                    {
                        message: "The given data was invalid.",
                        errors: { name: ["A label with this name already exists."] },
                    },
                    { status: 422 },
                ),
            ),
        )
    },
    play: async ({ canvas, args, userEvent }) => {
        // GIVEN the API returns 422 THEN an error toast shows and the picker keeps the query
        await userEvent.click(canvas.getByRole("button", { name: "Add label" }))
        const input = await screen.findByPlaceholderText("Change labels…")
        await userEvent.type(input, "Urgent{Enter}")
        await waitFor(() => expect(screen.getByText(/invalid|already exists/i)).toBeVisible())
        await expect(input).toHaveValue("Urgent")
        await expect(args.onChange).not.toHaveBeenCalled()
    },
})

export const NoLabels = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Add label" })).toBeVisible()
    },
})

/** A keystroke in the label search reaches the next frame within one 120 Hz frame. */
export const PerfSearch = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(await canvas.findByRole("button", { name: "Add label" }))
        const input = (await screen.findByPlaceholderText("Change labels…")) as HTMLInputElement
        const p95 = await p95ToFrameReady({ run: () => typeInto(input, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const WithLabelsDark = meta.story({ ...WithLabels.input, globals: { theme: "dark" } })

export const WithParent = meta.story({
    args: { issue: { ...issue, parent_id: sampleIssues[1]?.issue_id ?? null } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: /^MOB-11 / })).toBeVisible()
    },
})

export const PicksParent = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await expect(canvas.getByRole("button", { name: "None" })).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "None" }))
        await expect(screen.queryByRole("option", { name: /^MOB-12 / })).toBeNull()
        await userEvent.click(await screen.findByRole("option", { name: /^MOB-11 / }))
        await expect(args.onChange).toHaveBeenCalledWith({ parent_id: sampleIssues[1]?.issue_id })
    },
})

export const SearchPutsTheMatchingIssueBeforeNoParent = meta.story({
    args: { issues: sampleIssues.map((item, index) => (index === 1 ? { ...item, title: "Parent issue" } : item)) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "None" }))
        await userEvent.keyboard("Parent")
        await waitFor(() => expect(screen.getByRole("option", { selected: true })).toHaveTextContent("Parent issue"))
        await userEvent.keyboard("{Enter}")
        await expect(args.onChange).toHaveBeenCalledWith({ parent_id: sampleIssues[1]?.issue_id })
    },
})

export const ClearsParent = meta.story({
    args: { issue: { ...issue, parent_id: sampleIssues[1]?.issue_id ?? null } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /^MOB-11 / }))
        await userEvent.click(await screen.findByRole("option", { name: "No parent" }))
        await expect(args.onChange).toHaveBeenCalledWith({ parent_id: null })
    },
})

export const WithEpic = meta.story({
    args: { issue: { ...issue, epic_id: "e1" } },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Offline sync" })).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Open epic" })).toHaveAttribute(
            "href",
            "/acme/projects/MOB/epics/e1",
        )
    },
})

export const PicksEpic = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        // GIVEN an issue with no epic WHEN "Payments v2" is picked THEN the change carries its epic_id
        await expect(canvas.queryByRole("link", { name: "Open epic" })).toBeNull()
        await userEvent.click(canvas.getByRole("button", { name: "No epic" }))
        await userEvent.click(await screen.findByRole("option", { name: /Payments v2/ }))
        await expect(args.onChange).toHaveBeenCalledWith({ epic_id: "e2" })
    },
})

export const ClearsEpic = meta.story({
    args: { issue: { ...issue, epic_id: "e1" } },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Offline sync" }))
        await userEvent.click(await screen.findByRole("option", { name: "No epic" }))
        await expect(args.onChange).toHaveBeenCalledWith({ epic_id: null })
    },
})

export const LongEpicTitleDark = meta.story({
    args: { issue: { ...issue, epic_id: "e3" } },
    globals: { theme: "dark" },
})
