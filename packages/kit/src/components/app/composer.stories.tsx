import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { INTERACTION_BUDGET_MS, p95ToFrameReady } from "../../test/perf"
import { Composer } from "./composer"
import { Chip } from "./pills"

const meta = preview.meta({
    title: "Components/Composer",
    tags: ["autodocs"],
    component: Composer,
    args: { "aria-label": "Message", placeholder: "Reply to the team…", onSubmit: fn() },
    decorators: [
        (Story) => (
            <div className="@container/panel w-full max-w-2xl">
                <Story />
            </div>
        ),
    ],
})

export const Default = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await userEvent.type(field, "Ship it{Shift>}{Enter}{/Shift}now")
        await expect(args.onSubmit).not.toHaveBeenCalled()
        await userEvent.keyboard("{Enter}")
        await expect(args.onSubmit).toHaveBeenCalledWith("Ship it\nnow")
        await expect(field).toHaveValue("")
    },
})

export const WithChips = meta.story({
    args: {
        chips: (
            <>
                <Chip label="Claude Code" />
                <Chip label="sonnet" />
                <Chip label="high" />
            </>
        ),
    },
})

export const WithHint = meta.story({
    args: { hint: "The agent is working. Your message waits for the current step." },
})

export const Disabled = meta.story({
    args: { disabled: true, placeholder: "This conversation is closed." },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Message" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const LongText = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(
            canvas.getByRole("textbox", { name: "Message" }),
            "A long message that wraps over several lines so the field grows with its content. ".repeat(3),
        )
    },
})

export const Dark = meta.story({ ...WithChips.input, globals: { theme: "dark" } })

const KEYSTROKES = 5

export const PerfKeystroke = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const field = (await canvas.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
        const setValue = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set
        const p95 = await p95ToFrameReady({
            run: () => {
                for (let key = 0; key < KEYSTROKES; key++) {
                    setValue?.call(field, `${field.value}a`)
                    field.dispatchEvent(new InputEvent("input", { bubbles: true, data: "a", inputType: "insertText" }))
                }
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})
