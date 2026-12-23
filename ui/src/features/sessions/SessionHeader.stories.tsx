import { fn } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionHeader, sessionsCrumb } from "./SessionHeader"
import type { SessionDetail, SessionStatus } from "./sessions-data"

const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const ofStatus = (status: SessionStatus) =>
    sampleSessionDetails.find((session) => session.status === status) as SessionDetail

const meta = preview.meta({
    title: "Blocks/Sessions/SessionHeader",
    component: SessionHeader,
    tags: ["autodocs"],
    args: {
        crumb: sessionsCrumb("acme"),
        session: ofStatus("running"),
        onStop: fn(async () => undefined),
        canRelease: false,
        onRelease: fn(async () => undefined),
    },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Running = meta.story({})

export const Asking = meta.story({
    args: { session: ofStatus("asking") },
})

export const Idle = meta.story({
    args: { session: ofStatus("idle") },
})

export const Closed = meta.story({
    args: { session: ofStatus("closed") },
})

export const LongTitle = meta.story({
    args: { session: sampleSessionDetails.find((session) => session.session_id === "session-8") as SessionDetail },
    globals: MOBILE,
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
