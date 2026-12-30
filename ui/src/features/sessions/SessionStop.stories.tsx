import { fn } from "storybook/test"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionStop } from "./SessionStop"
import type { SessionDetail } from "./sessions-data"

const running = sampleSessionDetails.find(({ session_id }) => session_id === "session-1") as SessionDetail

const meta = preview.meta({
    title: "Blocks/Sessions/SessionStop",
    component: SessionStop,
    args: {
        session: running,
        onStop: fn(async () => undefined),
        canRelease: false,
        onRelease: fn(async () => undefined),
    },
})

export const Running = meta.story({})

export const Stopping = meta.story({ args: { onStop: () => new Promise(() => undefined) } })
