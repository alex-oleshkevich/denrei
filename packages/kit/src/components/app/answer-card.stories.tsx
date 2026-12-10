import { expect, fn, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AnswerCard } from "./answer-card"

const meta = preview.meta({
    title: "Components/AnswerCard",
    tags: ["autodocs"],
    component: AnswerCard,
    args: {
        label: "Waiting for approval",
        title: "Run `rm -rf build && npm run build` in the project folder?",
        choices: [
            { id: "allow_once", label: "Allow once" },
            { id: "allow_always", label: "Always allow" },
            { id: "reject", label: "Reject" },
        ],
        onChoose: fn(),
    },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full max-w-xl">
                <Story />
            </div>
        ),
    ],
})

export const Approval = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: /Reject/ }))
        await expect(args.onChoose).toHaveBeenCalledWith("reject")
    },
})

export const FocusRing = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.tab()
        const button = canvas.getByRole("button", { name: /Allow once/ })
        await expect(button).toHaveFocus()
        await waitFor(() => expect(getComputedStyle(button).boxShadow).toContain("0px 0px 0px 2px"))
    },
})

export const Question = meta.story({
    args: {
        label: "Waiting for your answer",
        title: "Which period should the report cover?",
        choices: [
            { id: "week", label: "This week" },
            { id: "seven_days", label: "Last 7 days" },
        ],
        other: { label: "Other answer…", onSelect: fn() },
    },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Other answer…" }))
        await expect(args.other?.onSelect).toHaveBeenCalled()
    },
})

export const WithNote = meta.story({
    args: { note: "The runner is offline. Stop the session or wait for it to come back." },
})

export const Disabled = meta.story({
    args: {
        disabled: true,
        other: { label: "Other answer…", onSelect: fn() },
        note: "The runner is offline. Stop the session or wait for it to come back.",
    },
    play: async ({ canvas, args, userEvent }) => {
        for (const button of canvas.getAllByRole("button")) await expect(button).toBeDisabled()
        canvas.getByRole("region", { name: "Waiting for approval" }).focus()
        await userEvent.keyboard("1")
        await expect(args.onChoose).not.toHaveBeenCalled()
    },
})

export const AnswerByKey = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        canvas.getByRole("button", { name: /Allow once/ }).focus()
        await userEvent.keyboard("1")
        await expect(args.onChoose).toHaveBeenCalledWith("allow_once")
        await userEvent.keyboard("3")
        await expect(args.onChoose).toHaveBeenLastCalledWith("reject")
    },
})

export const Dark = meta.story({ ...Question.input, globals: { theme: "dark" } })
