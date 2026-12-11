import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { SessionStatusIcon, SessionStatusLabel } from "./session-status"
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

export const IdleOffline = meta.story({
    render: () => (
        <ul className="flex flex-col gap-2">
            <li>
                <SessionStatusLabel status="idle" isRunnerOffline />
            </li>
            <li>
                <SessionStatusLabel status="asking" isRunnerOffline />
            </li>
        </ul>
    ),
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Offline")).toBeVisible()
        await expect(canvas.getByText("Asking")).toBeVisible()
        await expect(canvas.queryByText("Idle")).toBeNull()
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
