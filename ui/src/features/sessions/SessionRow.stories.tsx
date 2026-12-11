import { expect } from "storybook/test"
import { sampleSessionSummaries } from "@/test/session-samples"
import preview from "../../../.storybook/preview"
import { SessionRow } from "./SessionRow"
import type { SessionSummary } from "./sessions-data"

const sessionNamed = (id: string) =>
    sampleSessionSummaries.find((session) => session.session_id === id) as SessionSummary

const withContext = (used_tokens: number): SessionSummary => ({
    ...sessionNamed("session-1"),
    context: { used_tokens, window_tokens: 100 },
})

const meta = preview.meta({
    title: "Blocks/Sessions/SessionRow",
    component: SessionRow,
    args: { session: sessionNamed("session-1"), workspace: "acme" },
})

export const CostReported = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Running" })).toBeVisible()
        await expect(canvas.getByRole("link", { name: "Login button does nothing on Safari" })).toBeVisible()
        await expect(canvas.getByText("Claude Code")).toBeVisible()
        await expect(canvas.getByText("opus-4.5 · high")).toBeVisible()
        await expect(canvas.getByText("31%")).toBeVisible()
        await expect(canvas.getByText("$1.84")).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Context 31%" })).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Cost $1.84" })).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Claude Code · agent" })).toBeVisible()
    },
})

export const TokensOnly = meta.story({
    args: { session: { ...sessionNamed("session-1"), cost_usd: null } },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("450k tokens")).toBeVisible()
        await expect(canvas.queryByText(/^\$/)).toBeNull()
    },
})

export const NothingKnown = meta.story({
    args: { session: sessionNamed("session-8") },
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("img", { name: "Context window" })).toBeNull()
        await expect(canvas.queryByText(/%$/)).toBeNull()
        await expect(canvas.queryByText(/tokens$|^\$/)).toBeNull()
    },
})

export const CodexNoUsage = meta.story({
    args: { session: sessionNamed("session-3") },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Offline" })).toBeVisible()
        await expect(canvas.getByText("15%")).toBeVisible()
        await expect(canvas.getByRole("img", { name: "Codex · agent" })).toBeVisible()
        await expect(canvas.queryByText(/tokens$|^\$/)).toBeNull()
    },
})

export const ContextNormal = meta.story({
    args: { session: withContext(31) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("31%")).toBeVisible()
    },
})

export const ContextWarning = meta.story({
    args: { session: withContext(84) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("84%")).toBeVisible()
    },
})

export const ContextFull = meta.story({
    args: { session: withContext(97) },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("97%")).toBeVisible()
    },
})

const markOf = (canvas: { getByRole: (role: "img", options: { name: string }) => HTMLElement }, name: string) =>
    canvas.getByRole("img", { name }).querySelector("svg path")?.getAttribute("d")?.slice(0, 4)

export const AgentLogos = meta.story({
    args: { session: sessionNamed("session-3") },
    play: async ({ canvas }) => {
        await expect(markOf(canvas, "Codex · agent")).toBe("M22.")
        await expect(canvas.getByText("Codex")).toBeVisible()
    },
})

export const ClaudeLogo = meta.story({
    play: async ({ canvas }) => {
        await expect(markOf(canvas, "Claude Code · agent")).toBe("m4.7")
    },
})

export const UnknownAgent = meta.story({
    args: { session: { ...sessionNamed("session-1"), agent: { user_id: "agent-x", name: "Review Bot" } } },
    play: async ({ canvas }) => {
        const avatar = canvas.getByRole("img", { name: "Review Bot · agent" })
        await expect(avatar.querySelector("svg")).toBeNull()
        await expect(avatar).toHaveTextContent("R")
        await expect(canvas.getByText("Review Bot")).toBeVisible()
    },
})
