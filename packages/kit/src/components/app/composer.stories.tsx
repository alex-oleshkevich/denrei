import { FileTextIcon, XIcon } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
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
const SHORTCUT = "Ctrl+Shift+Enter"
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

export const Default = meta.story({})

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

export const KeptDraft = meta.story({
    args: { draft: { text: "Make the last step clearer.", onChange: fn() } },
})

export const WithHint = meta.story({
    args: { hint: "The agent is working. Your message waits until it finishes." },
})

export const Disabled = meta.story({
    args: { disabled: true, placeholder: "This conversation is closed." },
})

export const CannotSubmit = meta.story({
    args: { canSubmit: false },
})

export const Sending = meta.story({
    args: { onSubmit: () => new Promise(() => undefined) },
})

export const SubmitFails = meta.story({
    args: { onSubmit: fn(() => Promise.reject(new Error("failed"))) },
})

export const LongText = meta.story({})

export const SlashMenu = meta.story({
    args: { commands },
})

export const SlashFilter = meta.story({
    args: { commands },
})

export const SlashKeyboard = meta.story({
    args: { commands },
})

export const SlashTab = meta.story({
    args: { commands },
})

export const SlashClick = meta.story({
    args: { commands },
})

export const SlashEscape = meta.story({
    args: { commands },
})

export const SlashNoMatch = meta.story({
    args: { commands },
})

export const SlashWithoutCommands = meta.story({})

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
})

export const NoAttachButton = meta.story({})

export const Dictating = meta.story({})

export const DictationBlocked = meta.story({})

export const NoDictation = meta.story({
    beforeEach: () => stubSpeech(undefined),
})

export const WithSendMenu = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
})

export const WithSendMenuSteer = meta.story({
    args: { sendLabel: "Send as steer", sendMenu: sendMenu("steer") },
})

export const SendMenuOpen = meta.story({
    args: { sendLabel: "Send as steer", sendMenu: sendMenu("steer") },
})

export const Editing = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
})

export const EditingBlank = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
})

export const EditingCancel = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
})

export const EditingUpdates = meta.story({
    args: { sendLabel: "Update message", showsSendLabel: true, onCancel: fn() },
})

export const ClickSends = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
})

export const ArrowOpensSendMenu = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
})

export const RightClickOpensSendMenu = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
})

export const PickSends = meta.story({
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
})

export const EscapeCancels = meta.story({
    args: { onCancel: fn() },
})

export const ClearsAfterSend = meta.story({})

export const KeepsOnlyTheNewTextTypedWhileSending = meta.story({
    args: {
        onSubmit: fn(async () => {
            const field = document.querySelector("textarea") as HTMLTextAreaElement
            typeInto(field, `${field.value} and more`)
        }),
    },
})

export const Dark = meta.story({ ...WithChips.input, globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { ...WithChips.input.args, ...WithAttachments.input.args, commands, hint: "Runs in a temporary folder." },
    globals: MOBILE,
})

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
})

export const EditingMobileDark = meta.story({ ...EditingMobile.input, globals: { ...MOBILE, theme: "dark" } })

const typeInto = (field: HTMLTextAreaElement, text: string) => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, text)
    field.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
}

export const PerfKeystroke = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfOpenSlashMenu = meta.story({
    tags: ["perf", "!dev"],
    args: { commands },
})

export const PerfOpenSendMenu = meta.story({
    tags: ["perf", "!dev"],
    args: { sendLabel: "Send to queue", sendMenu: sendMenu("queue") },
})
