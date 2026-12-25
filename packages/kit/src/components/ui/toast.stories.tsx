import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"
import { Toaster, toast } from "./toast"

type ToastOptions = Parameters<typeof toast.add>[0]

type ShowToastProps = ToastOptions & { label: string }

/** `toast.add({...})` from anywhere; the app mounts `<Toaster>` once at its root. */
function ShowToast({ label, ...options }: ShowToastProps) {
    return (
        <Button variant="outline" onClick={() => toast.add(options)}>
            {label}
        </Button>
    )
}

const onUndo = fn()

const meta = preview.meta({
    title: "Primitives/Toast",
    tags: ["autodocs"],
    component: ShowToast,
    args: { label: "Show toast", title: "Issue created", description: "DEN-151 Crash when saving a draft", timeout: 0 },
    decorators: [
        (Story) => (
            <Toaster>
                <Story />
            </Toaster>
        ),
    ],
})

export const Default = meta.story({})

export const Success = meta.story({ args: { type: "success", title: "Saved" } })

export const ErrorState = meta.story({
    name: "Error",
    args: { type: "error", title: "Could not save", description: "The server did not answer." },
})

/** A destructive action offers Undo. */
export const WithAction = meta.story({
    args: { title: "3 issues deleted", description: undefined, actionProps: { children: "Undo", onClick: onUndo } },
})

export const LongTitleWithAction = meta.story({
    args: { title: "p".repeat(255), description: undefined, actionProps: { children: "Undo", onClick: onUndo } },
})

/** Below 768 px toasts stack under the header, clear of the tab bar; an open dialog or sheet stays above them. */
export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
