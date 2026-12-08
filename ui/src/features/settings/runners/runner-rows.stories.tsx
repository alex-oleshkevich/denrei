import { SettingsBox } from "@denrei/kit/components/app/settings/layout"
import { expect, fn } from "storybook/test"
import preview from "../../../../.storybook/preview"
import { RunnerRow } from "./runner-rows"
import type { RunnerData } from "./runners-data"

const longName = "nightly-dependency-upgrade-runner-for-the-staging-cluster-in-the-eu-central-region"
const longValue = "a-very-long-label-value-that-keeps-going-and-going-until-it-has-to-truncate-somewhere"
const onDelete = fn()

const runner: RunnerData = {
    runner_id: "r1",
    name: "laptop",
    agent_user_id: "a-builder",
    agent_name: "Builder",
    labels: { arch: "arm64", os: "macos", team: "infra" },
    agent_info: { name: "claude-code", title: "Claude Code", version: "0.115.1" },
    state: "idle",
    status_reason: null,
    status_changed_at: new Date(Date.now() - 12 * 60_000).toISOString(),
}

const meta = preview.meta({
    title: "Blocks/Runners/Runner rows",
    component: RunnerRow,
    parameters: { layout: "padded" },
    args: { runner, canDelete: true, onDelete },
    decorators: [
        (Story) => (
            <div className="max-w-2xl">
                <SettingsBox>
                    <Story />
                </SettingsBox>
            </div>
        ),
    ],
})

export const Starting = meta.story({ args: { runner: { ...runner, state: "starting" } } })

export const Idle = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Builder · Claude Code 0.115.1")).toBeVisible()
        await expect(canvas.getByText("Idle")).toBeVisible()
        await expect(canvas.queryByRole("button", { name: "Delete laptop" })).toBeNull()
    },
})

export const Working = meta.story({ args: { runner: { ...runner, state: "working" } } })

export const Asking = meta.story({ args: { runner: { ...runner, state: "asking" } } })

export const Disconnected = meta.story({
    args: { runner: { ...runner, state: "disconnected", status_reason: "agent exited (code 1)" } },
    play: async ({ canvas, userEvent }) => {
        await expect(canvas.getByText("12m ago")).toBeVisible()
        await expect(canvas.getByText("agent exited (code 1)")).toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Delete laptop" }))
        await expect(onDelete).toHaveBeenCalledWith(expect.objectContaining({ runner_id: "r1" }))
    },
})

export const NotDeletable = meta.story({
    args: { runner: { ...runner, state: "disconnected" }, canDelete: false },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Delete laptop" })).toBeNull()
    },
})

export const NoAgentInfo = meta.story({ args: { runner: { ...runner, agent_info: null } } })

export const LongText = meta.story({
    args: {
        runner: { ...runner, name: longName, labels: { ...runner.labels, note: longValue }, state: "disconnected" },
    },
})
