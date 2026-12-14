import { INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ConnectAgent } from "./ConnectAgent"

const meta = preview.meta({
    title: "Blocks/Connect/ConnectAgent",
    component: ConnectAgent,
    args: { appUrl: "https://denrei.example" },
})

export const ClaudeCode = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("tabpanel", { name: "Claude Code" })).toBeVisible()
        await expect(
            canvas.getByText("claude mcp add --transport http denrei https://denrei.example/mcp"),
        ).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Read the full guide" })).toHaveAttribute(
            "href",
            "https://denrei.example/.well-known/agent-skills/denrei/SKILL.md",
        )
    },
})

export const ProjectUrlHint = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByText("https://denrei.example/mcp/PAY")).toBeVisible()
    },
})

export const Codex = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("tab", { name: "Codex" }))
        await expect(canvas.getByRole("tabpanel", { name: "Codex" })).toBeVisible()
        await expect(canvas.getByText("codex mcp login denrei")).toBeVisible()
        await expect(canvas.getByText("npx skills add https://denrei.example -a codex -g")).toBeVisible()
    },
})

export const Other = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("tab", { name: "Other" }))
        await expect(canvas.getByText("https://denrei.example/mcp")).toBeVisible()
        await expect(canvas.getByText("npx skills add https://denrei.example -g")).toBeVisible()
    },
})

export const Keyboard = meta.story({
    play: async ({ canvas, userEvent }) => {
        canvas.getByRole("tab", { name: "Claude Code" }).focus()
        await userEvent.keyboard("{ArrowRight}")
        await expect(canvas.getByRole("tab", { name: "Codex" })).toHaveAttribute("aria-selected", "true")
        await userEvent.keyboard("{End}")
        await expect(canvas.getByRole("tab", { name: "Other" })).toHaveAttribute("aria-selected", "true")
        await userEvent.keyboard("{Home}")
        await expect(canvas.getByRole("tab", { name: "Claude Code" })).toHaveAttribute("aria-selected", "true")
    },
})

export const LongUrl = meta.story({
    args: {
        appUrl: "https://a-very-long-workspace-name.denrei-self-hosted.internal.example-company-domain.example.com",
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

export const PerfSwitchTab = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const codex = await canvas.findByRole("tab", { name: "Codex" })
        const claude = canvas.getByRole("tab", { name: "Claude Code" })
        let toCodex = true
        const p95 = await p95ToFrameReady({
            run: () => {
                press(toCodex ? codex : claude)
                toCodex = !toCodex
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
