import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { PageSyncNotice } from "./PageSyncNotice"

const meta = preview.meta({
    title: "Blocks/Pages/PageSyncNotice",
    component: PageSyncNotice,
    args: { state: "connecting", onCopyMine: fn() },
    decorators: [
        (Story) => (
            <div className="@container/main">
                <Story />
            </div>
        ),
    ],
})

export const Connecting = meta.story({})

export const Reconnecting = meta.story({ args: { state: "reconnecting" } })

export const TooLong = meta.story({ name: "Too long", args: { state: "too_long" } })

export const NoAccess = meta.story({ name: "No access", args: { state: "no_access" } })

export const All = meta.story({
    render: (args) => (
        <>
            {(["connecting", "reconnecting", "too_long", "no_access"] as const).map((state) => (
                <PageSyncNotice key={state} {...args} state={state} />
            ))}
        </>
    ),
})
