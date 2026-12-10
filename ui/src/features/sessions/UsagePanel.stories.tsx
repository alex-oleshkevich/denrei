import { expect } from "storybook/test"
import { sampleSessionDetails } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import type { SessionDetail } from "./sessions-data"
import { UsagePanel } from "./UsagePanel"

const sessionNamed = (id: string) => sampleSessionDetails.find((session) => session.session_id === id) as SessionDetail

const meta = preview.meta({
    title: "Blocks/Sessions/UsagePanel",
    component: UsagePanel,
    tags: ["autodocs"],
    args: { session: sessionNamed("session-1"), now: Date.now() },
    decorators: [
        (Story) => (
            <div className="w-70">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("84k of 272k tokens", { selector: "p" })).toBeVisible()
        await expect(canvas.getByText("61% used")).toBeVisible()
        await expect(canvas.getByText("$1.84")).toBeVisible()
        await expect(canvas.getByText("At API list prices.")).toBeVisible()
    },
})

export const NearQuotaLimit = meta.story({
    args: { session: sessionNamed("session-2") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Near the limit")).toBeVisible()
    },
})

export const LimitReached = meta.story({
    args: { session: sessionNamed("session-4") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Limit reached")).toBeVisible()
    },
})

export const NothingReported = meta.story({
    args: { session: sessionNamed("session-3") },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Codex has not reported its quotas.")).toBeVisible()
        await expect(canvas.queryByText("$0.00")).toBeNull()
    },
})

export const Dark = meta.story({ ...Default.input, globals: { theme: "dark" } })
