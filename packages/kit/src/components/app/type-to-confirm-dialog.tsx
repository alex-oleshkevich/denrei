import { memo, type ReactNode, useRef, useState } from "react"
import { Field, FieldLabel } from "../ui/field"
import { Input } from "../ui/input"
import { DialogShell } from "./dialog-shell"

const DIALOG_WIDTH_PX = 480

export type TypeToConfirmDialogProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: string
    phrase: string
    confirmLabel: string
    onConfirm: () => Promise<unknown>
    children: ReactNode
}

export const TypeToConfirmDialog = memo(function TypeToConfirmDialog({
    open,
    onOpenChange,
    title,
    phrase,
    confirmLabel,
    onConfirm,
    children,
}: TypeToConfirmDialogProps) {
    const [typed, setTyped] = useState("")
    const [isPending, setIsPending] = useState(false)
    const input = useRef<HTMLInputElement>(null)
    const isMatch = typed.trim() === phrase

    const change = (next: boolean) => {
        onOpenChange(next)
        if (!next) setTyped("")
    }

    const confirm = async () => {
        if (!isMatch || isPending) return
        setIsPending(true)
        await onConfirm().then(
            () => change(false),
            () => undefined,
        )
        setIsPending(false)
    }

    return (
        <DialogShell
            open={open}
            onOpenChange={change}
            title={title}
            width={DIALOG_WIDTH_PX}
            compact
            initialFocus={input}
            onSubmit={confirm}
            primary={{ label: confirmLabel, tone: "danger", disabled: !isMatch || isPending }}
        >
            <p className="text-fg-secondary text-ui">{children}</p>
            <Field>
                <FieldLabel htmlFor="type-to-confirm">
                    <span>
                        Type <strong className="break-all font-medium text-fg-primary">{phrase}</strong> to confirm
                    </span>
                </FieldLabel>
                <Input
                    id="type-to-confirm"
                    ref={input}
                    autoComplete="off"
                    value={typed}
                    onChange={(event) => setTyped(event.target.value)}
                />
            </Field>
        </DialogShell>
    )
})
