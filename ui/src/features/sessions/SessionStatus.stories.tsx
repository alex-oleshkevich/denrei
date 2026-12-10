import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { RunnerOfflineMarker, SessionStatusIcon, SessionStatusLabel } from "./session-status"
import { SESSION_STATUSES } from "./sessions-data"

const meta = preview.meta({
    title: "Blocks/Sessions/SessionStatus",
    component: SessionStatusLabel,
    tags: ["autodocs"],
    args: { status: "running" },
})

export const AllStatuses = meta.story({
    render: () => (
        <ul className="flex flex-col gap-2">
            {SESSION_STATUSES.map((status) => (
                <li key={status}>
                    <SessionStatusLabel status={status} />
                </li>
            ))}
        </ul>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getAllByRole("listitem")).toHaveLength(SESSION_STATUSES.length)
        await expect(canvas.getByRole("img", { name: "Asking" })).toBeVisible()
        await expect(canvas.getByText("Closed")).toBeVisible()
    },
})

export const RunnerOffline = meta.story({
    args: { status: "idle", offlineRunner: "laptop" },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("laptop offline")).toBeVisible()
    },
})

export const OfflineMarker = meta.story({
    render: () => <RunnerOfflineMarker runnerName="ci-box-3" />,
    play: async ({ canvas }) => {
        await expect(canvas.getByText("ci-box-3 offline")).toBeVisible()
    },
})

export const IconOnly = meta.story({
    render: () => (
        <div className="flex gap-2">
            {SESSION_STATUSES.map((status) => (
                <SessionStatusIcon key={status} status={status} />
            ))}
        </div>
    ),
})

export const Dark = meta.story({
    ...AllStatuses.input,
    globals: { theme: "dark" },
})

export const DarkRunnerOffline = meta.story({ ...RunnerOffline.input, globals: { theme: "dark" } })
