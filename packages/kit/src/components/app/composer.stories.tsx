import { FileTextIcon, XIcon } from "lucide-react"
import { expect, fn, screen, waitFor, within } from "storybook/test"
import preview from "../../../.storybook/preview"
import { closeWithEscape, INTERACTION_BUDGET_MS, OVERLAY_BUDGET_MS, p95ToFrameReady } from "../../test/perf"
import {
    Attachment,
    AttachmentAction,
    AttachmentActions,
    AttachmentContent,
    AttachmentDescription,
    AttachmentGroup,
    AttachmentMedia,
    AttachmentTitle,
} from "../ui/attachment"
import { Toaster } from "../ui/toast"
import { Composer } from "./composer"
import { Chip } from "./pills"
import type { RowMenuAction } from "./row-menu"

const PIXEL =
    "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg=="
const SPEECH_NAMES = ["SpeechRecognition", "webkitSpeechRecognition"] as const
const KEYSTROKES = 5
const SHORTCUT = "Ctrl+Shift+Enter"
const MENU = '[role="menu"]'
const MOBILE = { viewport: { value: "mobile1", isRotated: false } }

const commands = [
    { name: "review", description: "Review the changes in the working folder" },
    { name: "compact", description: "Free context by summarizing the chat" },
    { name: "init", description: "Write project notes for the agent" },
]

const onPick = fn()

const sendMenu =
    (checked: "queue" | "steer"): (() => RowMenuAction[]) =>
    () => [
        {
            id: "queue",
            label: "Send to queue",
            checked: checked === "queue",
            shortcut: checked === "steer" ? SHORTCUT : undefined,
            onSelect: () => onPick("queue"),
        },
        {
            id: "steer",
            label: "Send as steer",
            checked: checked === "steer",
            shortcut: checked === "queue" ? SHORTCUT : undefined,
            onSelect: () => onPick("steer"),
        },
    ]

class FakeRecognition {
    static last: FakeRecognition | undefined
    continuous = false
    interimResults = false
    onresult: ((event: { resultIndex: number; results: unknown[] }) => void) | null = null
    onerror: ((event: { error: string }) => void) | null = null
    onend: (() => void) | null = null
    constructor() {
        FakeRecognition.last = this
    }
    start() {}
    stop() {
        this.onend?.()
    }
}

function stubSpeech(recognition: typeof FakeRecognition | undefined) {
    const originals = SPEECH_NAMES.map((name) => Object.getOwnPropertyDescriptor(window, name))
    for (const name of SPEECH_NAMES)
        Object.defineProperty(window, name, { value: recognition, configurable: true, writable: true })
    return () =>
        SPEECH_NAMES.forEach((name, index) => {
            const original = originals[index]
            if (original) Object.defineProperty(window, name, original)
            else Reflect.deleteProperty(window, name)
        })
}

const meta = preview.meta({
    title: "Components/Composer",
    tags: ["autodocs"],
    component: Composer,
    args: { "aria-label": "Message", placeholder: "Reply to the team…", onSubmit: fn() },
    beforeEach: () => stubSpeech(FakeRecognition),
    decorators: [
        (Story) => (
            <Toaster>
                <div className="@container/panel mt-48 w-full max-w-2xl">
                    <Story />
                </div>
            </Toaster>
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
        await waitFor(() => expect(field).toHaveValue(""))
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
    args: { hint: "The agent is working. Your message waits until it finishes." },
})

export const Disabled = meta.story({
    args: { disabled: true, placeholder: "This conversation is closed." },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("textbox", { name: "Message" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
    },
})

export const CannotSubmit = meta.story({
    args: { canSubmit: false },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Wait for the upload{Enter}")
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(args.onSubmit).not.toHaveBeenCalled()
    },
})

export const Sending = meta.story({
    args: { onSubmit: () => new Promise(() => undefined) },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Slow one{Enter}")
        await expect(canvas.getByRole("button", { name: "Send" })).toBeDisabled()
        await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue("Slow one")
    },
})

export const SubmitFails = meta.story({
    args: { onSubmit: fn(() => Promise.reject(new Error("failed"))) },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Try again{Enter}")
        await waitFor(() => expect(canvas.getByRole("button", { name: "Send" })).toBeEnabled())
        await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue("Try again")
        await expect(args.onSubmit).toHaveBeenCalledTimes(1)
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

export const SlashMenu = meta.story({
    args: { commands },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "/")
        await expect(canvas.getAllByRole("option").map((option) => option.textContent)).toEqual([
            "/reviewReview the changes in the working folder",
            "/compactFree context by summarizing the chat",
            "/initWrite project notes for the agent",
        ])
    },
})

export const SlashFilter = meta.story({
    args: { commands },
    play: async ({ canvas, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/rev")
        await expect(canvas.getAllByRole("option")).toHaveLength(1)
        await userEvent.keyboard("{Enter}")
        await expect(field).toHaveValue("/review ")
        await expect(canvas.queryByRole("option")).toBeNull()
    },
})

export const SlashKeyboard = meta.story({
    args: { commands },
    play: async ({ canvas, args, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/")
        await userEvent.keyboard("{ArrowDown}{ArrowDown}")
        await waitFor(() =>
            expect(field).toHaveAttribute("aria-activedescendant", canvas.getByRole("option", { name: /^\/init/ }).id),
        )
        await userEvent.keyboard("{ArrowUp}")
        await waitFor(() =>
            expect(field).toHaveAttribute(
                "aria-activedescendant",
                canvas.getByRole("option", { name: /^\/compact/ }).id,
            ),
        )
        await userEvent.keyboard("{Enter}")
        await expect(field).toHaveValue("/compact ")
        await expect(canvas.queryByRole("option")).toBeNull()
        await expect(field).toHaveFocus()
        await expect(args.onSubmit).not.toHaveBeenCalled()

        await userEvent.clear(field)
        await userEvent.type(field, "/")
        await expect(canvas.getAllByRole("option")).toHaveLength(3)
        await userEvent.keyboard("{Escape}")
        await expect(canvas.queryByRole("option")).toBeNull()
        await expect(field).toHaveValue("/")
        await expect(field).toHaveFocus()
    },
})

export const SlashTab = meta.story({
    args: { commands },
    play: async ({ canvas, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/i")
        await userEvent.keyboard("{Tab}")
        await expect(field).toHaveValue("/init ")
        await expect(field).toHaveFocus()
    },
})

export const SlashClick = meta.story({
    args: { commands },
    play: async ({ canvas, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/")
        await userEvent.click(canvas.getByRole("option", { name: /^\/compact/ }))
        await expect(field).toHaveValue("/compact ")
        await expect(field).toHaveFocus()
    },
})

export const SlashEscape = meta.story({
    args: { commands },
    play: async ({ canvas, args, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/rev")
        await expect(canvas.getAllByRole("option")).toHaveLength(1)
        await userEvent.keyboard("{Escape}")
        await expect(canvas.queryByRole("option")).toBeNull()
        await expect(field).toHaveValue("/rev")
        await expect(field).toHaveFocus()
        await expect(args.onSubmit).not.toHaveBeenCalled()
    },
})

export const SlashNoMatch = meta.story({
    args: { commands },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "/zzz")
        await expect(canvas.getByText("No matching command")).toBeVisible()
    },
})

export const SlashWithoutCommands = meta.story({
    play: async ({ canvas, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "/rev")
        await expect(field).toHaveValue("/rev")
        await expect(canvas.queryByRole("listbox")).toBeNull()
    },
})

const attached = (
    <AttachmentGroup>
        <Attachment>
            <AttachmentMedia variant="image">
                <img src={PIXEL} alt="" />
            </AttachmentMedia>
            <AttachmentContent>
                <AttachmentTitle>safari-15.png</AttachmentTitle>
                <AttachmentDescription>248 KB</AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
                <AttachmentAction aria-label="Remove safari-15.png">
                    <XIcon />
                </AttachmentAction>
            </AttachmentActions>
        </Attachment>
        <Attachment>
            <AttachmentMedia>
                <FileTextIcon />
            </AttachmentMedia>
            <AttachmentContent>
                <AttachmentTitle>console.log</AttachmentTitle>
                <AttachmentDescription>3.3 KB</AttachmentDescription>
            </AttachmentContent>
            <AttachmentActions>
                <AttachmentAction aria-label="Remove console.log">
                    <XIcon />
                </AttachmentAction>
            </AttachmentActions>
        </Attachment>
    </AttachmentGroup>
)

export const WithAttachments = meta.story({
    args: { attachments: attached, onAddFiles: fn(), accept: "image/png,text/*,.md" },
    play: async ({ canvas, canvasElement, args, userEvent }) => {
        await expect(canvas.getByRole("button", { name: "Attach files" })).toBeEnabled()
        const picked = new File(["# Notes"], "notes.md", { type: "text/markdown" })
        await userEvent.upload(canvasElement.querySelector("input[type=file]") as HTMLInputElement, picked)
        await expect(args.onAddFiles).toHaveBeenLastCalledWith([picked])

        const pasted = new File([new Uint8Array(4)], "pasted.png", { type: "image/png" })
        const clipboard = new DataTransfer()
        clipboard.items.add(pasted)
        await userEvent.click(canvas.getByRole("textbox", { name: "Message" }))
        await userEvent.paste(clipboard)
        await expect(args.onAddFiles).toHaveBeenLastCalledWith([pasted])
        await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue("")
    },
})

export const NoAttachButton = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: "Attach files" })).toBeNull()
    },
})

export const Dictating = meta.story({
    play: async ({ canvas, userEvent }) => {
        const dictate = canvas.getByRole("button", { name: "Dictate" })
        await expect(dictate).toHaveAttribute(
            "title",
            "Dictate. Your browser may send the audio to its speech service.",
        )
        await userEvent.click(dictate)
        await expect(canvas.getByRole("button", { name: "Stop dictation" })).toBeVisible()
        FakeRecognition.last?.onresult?.({
            resultIndex: 0,
            results: [{ isFinal: true, 0: { transcript: "fix the login" } }],
        })
        await waitFor(() => expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue("fix the login"))
        await userEvent.click(canvas.getByRole("button", { name: "Stop dictation" }))
        await expect(canvas.getByRole("button", { name: "Dictate" })).toBeVisible()
    },
})

export const DictationBlocked = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Dictate" }))
        FakeRecognition.last?.onerror?.({ error: "not-allowed" })
        await expect(await screen.findByText("Microphone access is blocked.")).toBeVisible()
    },
})

export const NoDictation = meta.story({
    beforeEach: () => stubSpeech(undefined),
    play: async ({ canvas }) => {
        await expect(canvas.queryByRole("button", { name: /Dictate/ })).toBeNull()
    },
})

export const WithSendMenu = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Send to queue" })).toBeDisabled()
        await expect(canvas.queryByRole("button", { name: "Send" })).toBeNull()
    },
})

export const WithSendMenuSteer = meta.story({
    args: { sendLabel: "Send as steer", sendMenu: sendMenu("steer") },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Send as steer" })).toBeDisabled()
    },
})

export const SendMenuOpen = meta.story({
    args: { sendLabel: "Send as steer", sendMenu: sendMenu("steer") },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Use staging.")
        canvas.getByRole("button", { name: "Send as steer" }).focus()
        await userEvent.keyboard("{ArrowUp}")
        const menu = within(await screen.findByRole("menu"))
        await expect(menu.getAllByRole("menuitem").map((item) => item.textContent)).toEqual([
            "Send to queueCtrl+Shift+Enter",
            "Send as steer",
        ])
        await expect(menu.getByRole("menuitem", { name: "Send as steer" }).querySelector("svg")).not.toBeNull()
    },
})

export const Editing = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Use the staging database.")
        await expect(canvas.getByRole("button", { name: "Update message" })).toHaveTextContent("Update message")
        await expect(canvas.getByRole("button", { name: "Update message" })).toBeEnabled()
        await expect(canvas.getByRole("button", { name: "Cancel" })).toBeVisible()
    },
})

export const EditingBlank = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Update message" })).toBeDisabled()
        await expect(canvas.getByRole("button", { name: "Cancel" })).toBeEnabled()
    },
})

export const EditingCancel = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Changed text")
        await userEvent.click(canvas.getByRole("button", { name: "Cancel" }))
        await expect(args.onCancel).toHaveBeenCalledTimes(1)
        await expect(args.onSubmit).not.toHaveBeenCalled()
    },
})

export const EditingUpdates = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Changed text")
        await userEvent.click(canvas.getByRole("button", { name: "Update message" }))
        await expect(args.onSubmit).toHaveBeenCalledWith("Changed text")
    },
})

export const ClickSends = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Next")
        await userEvent.click(canvas.getByRole("button", { name: "Send to queue" }))
        await expect(args.onSubmit).toHaveBeenCalledTimes(1)
        await expect(args.onSubmit).toHaveBeenCalledWith("Next")
        await expect(screen.queryByRole("menu")).toBeNull()
    },
})

export const ArrowOpensSendMenu = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Next")
        const send = canvas.getByRole("button", { name: "Send to queue" })
        send.focus()
        await userEvent.keyboard("{ArrowUp}")
        const first = await within(await screen.findByRole("menu")).findByRole("menuitem", { name: /^Send to queue/ })
        await waitFor(() => expect(first).toHaveAttribute("data-highlighted"))
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
        await expect(send).toHaveFocus()
    },
})

export const RightClickOpensSendMenu = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Next")
        const send = canvas.getByRole("button", { name: "Send to queue" })
        await userEvent.pointer({ keys: "[MouseRight]", target: send })
        await expect(await screen.findByRole("menu")).toBeVisible()
        await expect(args.onSubmit).not.toHaveBeenCalled()
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("menu")).toBeNull())
        await expect(send).toHaveFocus()
    },
})

export const PickSends = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Next")
        canvas.getByRole("button", { name: "Send to queue" }).focus()
        await userEvent.keyboard("{ArrowUp}")
        await userEvent.click(
            await within(await screen.findByRole("menu")).findByRole("menuitem", { name: /^Send as steer/ }),
        )
        await expect(onPick).toHaveBeenLastCalledWith("steer")
    },
})

export const EscapeCancels = meta.story({
    args: { onCancel: fn() },
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Half typed{Escape}")
        await expect(args.onCancel).toHaveBeenCalledTimes(1)
        await expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue("Half typed")
    },
})

export const ClearsAfterSend = meta.story({
    play: async ({ canvas, args, userEvent }) => {
        await userEvent.type(canvas.getByRole("textbox", { name: "Message" }), "Next {Shift>}{Enter}{/Shift}")
        await userEvent.click(canvas.getByRole("button", { name: "Send" }))
        await expect(args.onSubmit).toHaveBeenCalledWith("Next")
        await waitFor(() => expect(canvas.getByRole("textbox", { name: "Message" })).toHaveValue(""))
    },
})

export const KeepsOnlyTheNewTextTypedWhileSending = meta.story({
    args: {
        onSubmit: fn(async () => {
            const field = document.querySelector("textarea") as HTMLTextAreaElement
            typeInto(field, `${field.value} and more`)
        }),
    },
    play: async ({ canvas, userEvent }) => {
        const field = canvas.getByRole("textbox", { name: "Message" })
        await userEvent.type(field, "First{Enter}")
        await waitFor(() => expect(field).toHaveValue(" and more"))
    },
})

export const Dark = meta.story({ ...WithChips.input, globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { ...WithChips.input.args, ...WithAttachments.input.args, commands, hint: "Runs in a temporary folder." },
    globals: MOBILE,
})

const overlaps = (a: DOMRect, b: DOMRect) =>
    a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1

export const EditingMobile = meta.story({
    args: {
        chips: (
            <>
                <Chip label="Default model" />
                <Chip label="Default effort" />
            </>
        ),
        onAddFiles: fn(),
        sendLabel: "Update message",
        showsSendLabel: true,
        onCancel: fn(),
    },
    globals: MOBILE,
    play: async ({ canvas }) => {
        const parts = [
            canvas.getByText("Default model"),
            canvas.getByText("Default effort"),
            canvas.getByRole("button", { name: "Attach files" }),
            canvas.getByRole("button", { name: "Cancel" }),
            canvas.getByRole("button", { name: "Update message" }),
        ]
        const boxes = parts.map((part) => part.getBoundingClientRect())
        const group = (
            canvas.getByRole("textbox", { name: "Message" }).closest("[data-slot=input-group]") as HTMLElement
        ).getBoundingClientRect()
        for (const [index, box] of boxes.entries()) {
            await expect(box.left).toBeGreaterThanOrEqual(group.left)
            await expect(box.right).toBeLessThanOrEqual(group.right + 1)
            for (const other of boxes.slice(index + 1)) await expect(overlaps(box, other)).toBe(false)
        }
    },
})

export const EditingMobileDark = meta.story({ ...EditingMobile.input, globals: { ...MOBILE, theme: "dark" } })

const typeInto = (field: HTMLTextAreaElement, text: string) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, text)
    field.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
}

export const PerfKeystroke = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const field = (await canvas.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
        const p95 = await p95ToFrameReady({
            run: () => {
                for (let key = 0; key < KEYSTROKES; key++) typeInto(field, `${field.value}a`)
            },
        })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const PerfOpenSlashMenu = meta.story({
    tags: ["perf", "!dev"],
    args: { commands },
    play: async ({ canvas }) => {
        const field = (await canvas.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                typeInto(field, "")
                await waitFor(() => expect(canvas.queryByRole("listbox")).toBeNull())
            },
            run: () => typeInto(field, "/"),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})

export const PerfOpenSendMenu = meta.story({
    tags: ["perf", "!dev"],
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
    play: async ({ canvas }) => {
        const field = (await canvas.findByRole("textbox", { name: "Message" })) as HTMLTextAreaElement
        typeInto(field, "Next")
        const send = await canvas.findByRole("button", { name: "Send to queue" })
        await waitFor(() => expect(send).toBeEnabled())
        const p95 = await p95ToFrameReady({
            prepare: () => closeWithEscape(MENU),
            run: () => send.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true })),
        })
        await expect(p95).toBeLessThanOrEqual(OVERLAY_BUDGET_MS)
    },
})
