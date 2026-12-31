import { Toaster } from "@denrei/kit/components/ui/toast"
import { useEffect, useState } from "react"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import {
    sampleApps,
    sampleEpics,
    sampleIssues,
    sampleLabels,
    sampleMembers,
    sampleProjects,
    sampleReleaseViews,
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

const agents = [{ id: "agent-1", name: "Build Agent", hue: "indigo" as const, agent: true }]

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
        people: [...people, ...agents],
        assignable: people,
        agents,
        labels: sampleLabels,
        releases: sampleReleaseViews,
        onReloadRelease: fn(),
        apps: sampleApps,
        onCreate: fn(async () => created ?? sampleIssues[0] ?? Promise.reject(new Error("no sample issue"))),
        onOpenIssue: fn(),
    },
    parameters: { layout: "fullscreen" },
})

export const Open = meta.story({})

export const CreatesWithTitleAndType = meta.story({})

export const CreatesWithLabels = meta.story({})

export const SubmitsWithTheKeyboard = meta.story({})

export const SubmitWithoutPickingATypeCreatesATask = meta.story({})

export const CreateMoreKeepsTheDialogOpen = meta.story({})

export const CreateMoreToastIsClickable = meta.story({
    decorators: [
        (Story) => {
            const [dialogMounted, setDialogMounted] = useState(false)
            useEffect(() => setDialogMounted(true), [])
            return <Toaster>{dialogMounted && <Story />}</Toaster>
        },
    ],
})

export const ServerError = meta.story({
    args: {
        onCreate: fn(async () => {
            throw new ApiError(422, "Invalid", { title: "The title field is required." })
        }),
    },
})

export const DelegateRejected = meta.story({
    args: {
        onCreate: fn(async () => {
            throw new ApiError(422, "Invalid", { delegate_id: "Choose an agent." })
        }),
    },
})

export const DefaultStatusFromGroup = meta.story({
    args: { defaultStatusId: sampleStatuses[2]?.status_id },
})

export const FallbackStatusFromTab = meta.story({
    args: { fallbackCategories: ["unstarted", "started"] },
})

export const Narrow = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const NarrowCreateFailed = meta.story({
    globals: { viewport: { value: "mobile1", isRotated: false } },
    args: { onCreate: fn(async () => Promise.reject(new Error("Simulated failure"))) },
})

export const StatusesFailedToLoad = meta.story({
    args: { statuses: [], hasStatusesError: true, onRetryStatuses: fn() },
})

export const LoadingStatuses = meta.story({ args: { statuses: [], isLoadingStatuses: true } })

const parent = {
    issue_id: sampleIssues[1]?.issue_id ?? "",
    key: "MOB-11",
    project_id: sampleProjects[1]?.project_id ?? "",
}

export const WithParent = meta.story({
    args: { parent },
})

export const ParentRemovable = meta.story({
    args: { parent },
})

export const ParentKeptAcrossCreateMore = meta.story({
    args: { parent },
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
})

export const WithRelease = meta.story({
    args: { release: { release_id: "r1", project_id: epic.project_id } },
})

export const WithParentAndEpic = meta.story({ args: { parent, epic } })

export const EpicRemovable = meta.story({
    args: { epic },
})

export const EpicKeptAcrossCreateMore = meta.story({
    args: { epic },
})

export const EpicRejected = meta.story({
    args: {
        epic,
        onCreate: fn(async () => {
            throw new ApiError(422, "Invalid", { epic_id: "This epic does not belong to the project." })
        }),
    },
})

// A sub-issue with no chosen release sends none, so the server takes the parent's.
export const ReleaseAndAppsChips = meta.story({ args: { parent } })

export const ReleaseRejected = meta.story({
    args: {
        onCreate: fn(async () => {
            throw new ApiError(422, "Release 3.1 is released.", { release_id: "Release 3.1 is released." })
        }),
    },
})
