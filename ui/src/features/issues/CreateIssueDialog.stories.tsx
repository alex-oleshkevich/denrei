import { Toaster } from "@denrei/kit/components/ui/toast"
import { useEffect, useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
import { ApiError } from "@/lib/api"
import {
    sampleEpics,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleProjects,
    sampleStatuses,
} from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { CreateIssueDialog } from "./CreateIssueDialog"

const [created] = sampleIssues
const people = sampleMembers.map((member) => ({
    id: member.user_id,
    name: member.name,
    email: member.email,
    hue: "indigo" as const,
}))

const meta = preview.meta({
    title: "Blocks/Issues/Create issue dialog",
    component: CreateIssueDialog,
    args: {
        open: true,
        onOpenChange: fn(),
        projects: sampleProjects,
        projectId: sampleProjects[1]?.project_id ?? "",
        onProjectChange: fn(),
        statuses: sampleStatuses,
        people,
        assignable: people,
        labels: sampleLabels,
        onCreate: fn(async () => created ?? sampleIssues[0] ?? Promise.reject(new Error("no sample issue"))),
        onOpenIssue: fn(),
    },
    parameters: { layout: "fullscreen" },
})

const dialog = () => screen.findByRole("dialog", { name: "New issue" })

const createButton = async () => {
    const button = await screen.findByRole("button", { name: /^Create issue/ })
    await waitFor(() => expect(button).toBeEnabled())
    return button
}

export const Open = meta.story({
    play: async () => {
        await dialog()
        await waitFor(async () => expect(await dialog()).toBeVisible())
        await expect(screen.getByRole("button", { name: /^Create issue/ })).toBeDisabled()
    },
})

export const CreatesWithTitleAndType = meta.story({
    play: async ({ args, userEvent }) => {
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "Fix login")
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Bug/ }))
        await userEvent.click(await createButton())
        await expect(args.onCreate).toHaveBeenCalledWith(
            expect.objectContaining({ title: "Fix login", type: "bug", priority: 0 }),
        )
        await expect(args.onOpenChange).toHaveBeenCalledWith(false)
    },
})

export const CreatesWithLabels = meta.story({
    play: async ({ args, userEvent }) => {
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "Fix login")
        await userEvent.click(screen.getByRole("button", { name: "Labels" }))
        await expect(screen.queryByRole("option", { name: "Legacy" })).toBeNull()
        await userEvent.click(await screen.findByRole("option", { name: "Bug" }))
        await userEvent.click(screen.getByRole("option", { name: "iOS" }))
        await userEvent.keyboard("{Escape}")
        await expect(screen.getByRole("button", { name: "Bug iOS" })).toBeVisible()

        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Task/ }))
        await userEvent.click(await createButton())
        await expect(args.onCreate).toHaveBeenCalledWith(
            expect.objectContaining({
                label_ids: sampleLabels
                    .filter(({ name }) => name === "Bug" || name === "iOS")
                    .map(({ label_id }) => label_id),
            }),
        )
    },
})

export const SubmitsWithTheKeyboard = meta.story({
    play: async ({ args, userEvent }) => {
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "Fix login")
        await userEvent.keyboard("{Control>}{Enter}{/Control}")
        await expect(args.onCreate).toHaveBeenCalledTimes(1)
    },
})

export const SubmitWithoutPickingATypeCreatesATask = meta.story({
    play: async ({ args, userEvent }) => {
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "Fix login")
        await userEvent.click(await createButton())
        await expect(args.onCreate).toHaveBeenCalledWith(expect.objectContaining({ title: "Fix login", type: "task" }))
    },
})

export const CreateMoreKeepsTheDialogOpen = meta.story({
    play: async ({ args, userEvent }) => {
        await dialog()
        await userEvent.click(screen.getByRole("switch", { name: "Create more" }))
        await userEvent.type(screen.getByLabelText("Issue title"), "One")
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Task/ }))
        await userEvent.click(await createButton())
        await expect(await screen.findByLabelText("Issue title")).toHaveValue("")
        await expect(args.onOpenChange).not.toHaveBeenCalled()
    },
})

export const CreateMoreToastIsClickable = meta.story({
    decorators: [
        (Story) => {
            const [dialogMounted, setDialogMounted] = useState(false)
            useEffect(() => setDialogMounted(true), [])
            return <Toaster>{dialogMounted && <Story />}</Toaster>
        },
    ],
    play: async ({ args, userEvent }) => {
        await dialog()
        await userEvent.click(screen.getByRole("switch", { name: "Create more" }))
        await userEvent.type(screen.getByLabelText("Issue title"), "One")
        await userEvent.click(await createButton())
        const open = await screen.findByRole("button", { name: "Open" })
        const { x, y, width, height } = open.getBoundingClientRect()
        await expect(open.contains(document.elementFromPoint(x + width / 2, y + height / 2))).toBe(true)
        await userEvent.click(open)
        await expect(args.onOpenIssue).toHaveBeenCalled()
    },
})

export const ServerError = meta.story({
    args: {
        onCreate: fn(async () => {
            throw new ApiError(422, "Invalid", { title: "The title field is required." })
        }),
    },
    play: async ({ userEvent }) => {
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "x")
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Task/ }))
        await userEvent.click(await createButton())
        await expect(await screen.findByRole("alert")).toHaveTextContent("The title field is required.")
    },
})

export const DefaultStatusFromGroup = meta.story({
    args: { defaultStatusId: sampleStatuses[2]?.status_id },
    play: async () => {
        await waitFor(() => expect(screen.getByRole("button", { name: /In Progress/ })).toBeVisible())
    },
})

export const FallbackStatusFromTab = meta.story({
    args: { fallbackCategories: ["unstarted", "started"] },
    play: async () => {
        await waitFor(() => expect(screen.getByRole("button", { name: /Todo/ })).toBeVisible())
    },
})

export const Narrow = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const NarrowCreateFailed = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    args: { onCreate: fn(async () => Promise.reject(new Error("Simulated failure"))) },
    play: async ({ userEvent }) => {
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "Fix login")
        await userEvent.click(await createButton())
        const alert = await screen.findByRole("alert")
        await expect(alert.getBoundingClientRect().width).toBeGreaterThan(100)
    },
})

export const StatusesFailedToLoad = meta.story({
    args: { statuses: [], hasStatusesError: true, onRetryStatuses: fn() },
    play: async ({ args, userEvent }) => {
        await dialog()
        await expect(await screen.findByRole("alert")).toHaveTextContent("Could not load statuses.")
        await userEvent.click(screen.getByRole("button", { name: "Retry" }))
        await expect(args.onRetryStatuses).toHaveBeenCalledTimes(1)
    },
})

export const LoadingStatuses = meta.story({ args: { statuses: [], isLoadingStatuses: true } })

const parent = {
    issue_id: sampleIssues[1]?.issue_id ?? "",
    key: "MOB-11",
    project_id: sampleProjects[1]?.project_id ?? "",
}

export const WithParent = meta.story({
    args: { parent },
    play: async ({ args, userEvent }) => {
        await dialog()
        await waitFor(() => expect(screen.getByText("MOB-11")).toBeVisible())
        await userEvent.type(screen.getByLabelText("Issue title"), "Fix login")
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Bug/ }))
        await userEvent.click(await createButton())
        await expect(args.onCreate).toHaveBeenCalledWith(expect.objectContaining({ parent_id: parent.issue_id }))
    },
})

export const ParentRemovable = meta.story({
    args: { parent },
    play: async ({ userEvent }) => {
        // AC-3 GIVEN the create dialog opened from a parent THEN the chip shows and is removable, and it is kept across "Create more".
        await dialog()
        await userEvent.click(await screen.findByRole("button", { name: "Remove parent" }))
        await expect(screen.queryByText("MOB-11")).toBeNull()
    },
})

export const ParentKeptAcrossCreateMore = meta.story({
    args: { parent },
    play: async ({ args, userEvent }) => {
        // AC-3 GIVEN the create dialog opened from a parent THEN the chip shows and is removable, and it is kept across "Create more".
        await dialog()
        await userEvent.click(screen.getByRole("switch", { name: "Create more" }))
        await userEvent.click(screen.getByRole("button", { name: /^Task/ }))
        await userEvent.click(await screen.findByRole("option", { name: /Bug/ }))
        await userEvent.type(screen.getByLabelText("Issue title"), "First")
        await userEvent.click(await createButton())
        await waitFor(() => expect(args.onCreate).toHaveBeenCalledTimes(1))
        await expect(screen.getByLabelText("Issue title")).toHaveValue("")
        await expect(screen.getByText("MOB-11")).toBeVisible()
        await userEvent.type(screen.getByLabelText("Issue title"), "Second")
        await userEvent.click(await createButton())
        await waitFor(() => expect(args.onCreate).toHaveBeenCalledTimes(2))
        await expect(args.onCreate).toHaveBeenLastCalledWith(expect.objectContaining({ parent_id: parent.issue_id }))
    },
})

const [offlineSync] = sampleEpics
const epic = {
    epic_id: offlineSync?.epic_id ?? "",
    project_id: sampleProjects[1]?.project_id ?? "",
    title: offlineSync?.title ?? "",
    hue: offlineSync?.hue ?? "teal",
}

export const WithEpic = meta.story({
    args: { epic },
    play: async ({ args, userEvent }) => {
        // AC-24 GIVEN the create dialog opened from an epic THEN the pill shows and the request carries the epic id.
        await dialog()
        await waitFor(() => expect(screen.getByText("Offline sync")).toBeVisible())
        await userEvent.type(screen.getByLabelText("Issue title"), "Queue writes")
        await userEvent.click(await createButton())
        await expect(args.onCreate).toHaveBeenCalledWith(expect.objectContaining({ epic_id: epic.epic_id }))
    },
})

export const WithParentAndEpic = meta.story({ args: { parent, epic } })

export const EpicRemovable = meta.story({
    args: { epic },
    play: async ({ args, userEvent }) => {
        // AC-24 WHEN I press "Remove epic" THEN the pill goes and the request has no epic id.
        await dialog()
        await userEvent.click(await screen.findByRole("button", { name: "Remove epic" }))
        await expect(screen.queryByText("Offline sync")).toBeNull()
        await userEvent.type(screen.getByLabelText("Issue title"), "Queue writes")
        await userEvent.click(await createButton())
        await expect(args.onCreate).toHaveBeenCalledWith(expect.objectContaining({ epic_id: undefined }))
    },
})

export const EpicKeptAcrossCreateMore = meta.story({
    args: { epic },
    play: async ({ args, userEvent }) => {
        // AC-24 GIVEN "Create more" WHEN I create two issues THEN both carry the epic and the pill stays.
        await dialog()
        await userEvent.click(screen.getByRole("switch", { name: "Create more" }))
        await userEvent.type(screen.getByLabelText("Issue title"), "First")
        await userEvent.click(await createButton())
        await waitFor(() => expect(args.onCreate).toHaveBeenCalledTimes(1))
        await expect(screen.getByLabelText("Issue title")).toHaveValue("")
        await waitFor(() => expect(screen.getByText("Offline sync")).toBeVisible())
        await userEvent.type(screen.getByLabelText("Issue title"), "Second")
        await userEvent.click(await createButton())
        await waitFor(() => expect(args.onCreate).toHaveBeenCalledTimes(2))
        await expect(args.onCreate).toHaveBeenLastCalledWith(expect.objectContaining({ epic_id: epic.epic_id }))
    },
})

export const EpicRejected = meta.story({
    args: {
        epic,
        onCreate: fn(async () => {
            throw new ApiError(422, "Invalid", { epic_id: "This epic does not belong to the project." })
        }),
    },
    play: async ({ args, userEvent }) => {
        // AC-26 GIVEN the API answers 422 on epic_id THEN the footer shows the message and the dialog stays open.
        await dialog()
        await userEvent.type(screen.getByLabelText("Issue title"), "Queue writes")
        await userEvent.click(await createButton())
        await expect(await screen.findByRole("alert")).toHaveTextContent("This epic does not belong to the project.")
        await expect(args.onOpenChange).not.toHaveBeenCalled()
    },
})
