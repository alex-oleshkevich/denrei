import { expect, fn, screen, within } from "storybook/test"
import { PanelFrame } from "@/test/screen-story"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionHeader } from "./SessionHeader"
import type { SessionDetail, SessionStatus } from "./sessions-data"

const NOW = Date.now()
const MS_PER_SECOND = 1000
const STOPPING_SECONDS = 2
const UNCONFIRMED_SECONDS = 15
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const ofStatus = (status: SessionStatus) =>
    sampleSessionDetails.find((session) => session.status === status) as SessionDetail
const stoppedSecondsAgo = (seconds: number) => ({
    ...ofStatus("working"),
    stop_requested_at: new Date(NOW - seconds * MS_PER_SECOND).toISOString(),
})

const meta = preview.meta({
    title: "Blocks/Sessions/SessionHeader",
    component: SessionHeader,
    tags: ["autodocs"],
    args: { workspace: "acme", session: ofStatus("working"), onStop: fn(), onForceStop: fn(), now: NOW },
    parameters: { layout: "fullscreen" },
    decorators: [
        (Story) => (
            <PanelFrame>
                <Story />
            </PanelFrame>
        ),
    ],
})

export const Working = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await expect(
            canvas.getByRole("heading", { level: 2, name: "Login button does nothing on Safari" }),
        ).toBeVisible()
        await expect(canvas.getByText("Working", { selector: "span" })).toBeVisible()
        await expect(canvas.getByRole("link", { name: /MOB-12/ })).toHaveAttribute("href", "/acme/issue/MOB-12")
        await userEvent.click(canvas.getByRole("button", { name: "Stop" }))
        await expect(args.onStop).toHaveBeenCalled()
    },
})

export const NeedsApproval = meta.story({ args: { session: ofStatus("needs_approval") } })

export const NeedsAnswer = meta.story({ args: { session: ofStatus("needs_answer") } })

export const RunnerOffline = meta.story({ args: { session: ofStatus("runner_offline") } })

export const Waiting = meta.story({
    args: { session: ofStatus("waiting") },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Stop" })).toBeNull()
    },
})

export const Failed = meta.story({ args: { session: ofStatus("failed") } })

export const PlanReady = meta.story({ args: { session: ofStatus("plan_ready") } })

export const Done = meta.story({ args: { session: ofStatus("done") } })

export const Stopped = meta.story({ args: { session: ofStatus("stopped") } })

export const Closed = meta.story({ args: { session: ofStatus("closed") } })

export const Stopping = meta.story({
    args: { session: stoppedSecondsAgo(STOPPING_SECONDS) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Stopping…")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Stop" })).toBeNull()
    },
})

export const ForceStop = meta.story({
    args: { session: stoppedSecondsAgo(UNCONFIRMED_SECONDS) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Force stop" }))
        await expect(await screen.findByRole("alertdialog", { name: "Force stop the session?" })).toBeVisible()
    },
})

export const ForceStopConfirmed = meta.story({
    args: { session: stoppedSecondsAgo(UNCONFIRMED_SECONDS) },
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Force stop" }))
        const dialog = await screen.findByRole("alertdialog", { name: "Force stop the session?" })
        await userEvent.click(await within(dialog).findByRole("button", { name: "Force stop" }))
        await expect(args.onForceStop).toHaveBeenCalled()
    },
})

export const Standalone = meta.story({
    args: { session: { ...ofStatus("working"), issue: null, project: null, branch: null } },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("link")).toBeNull()
    },
})

export const LongContent = meta.story({
    args: {
        session: {
            ...ofStatus("working"),
            title: "Investigate why the Safari login button does nothing after the third retry when the network flaps between wifi and cellular",
            branch: "fix/mob-12-safari-login-button-does-nothing-after-network-flaps-between-wifi-and-cellular",
            started_by: { user_id: "u-long", name: "Alexandria Ocasio-Cortez-Montgomery" },
        },
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: MOBILE })
