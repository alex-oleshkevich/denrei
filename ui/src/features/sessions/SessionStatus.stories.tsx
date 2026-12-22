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
})

export const RunnerOffline = meta.story({
    render: () => (
        <ul className="flex flex-col gap-2">
            {SESSION_STATUSES.map((status) => (
                <li key={status}>
                    <SessionStatusLabel status={status} isRunnerOffline />
                </li>
            ))}
        </ul>
    ),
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
