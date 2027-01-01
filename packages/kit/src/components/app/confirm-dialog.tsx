import { type ComponentProps, type ReactElement, type ReactNode, useState } from "react"
import {
    AlertDialog,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "../ui/alert-dialog"
import { Button } from "../ui/button"

export type ConfirmDialogProps = {
    title: ReactNode
    description: ReactNode
    confirmLabel: string
    tone?: "danger" | "default"
    onConfirm: () => void
    children?: ReactElement
    open?: boolean
    onOpenChange?: (open: boolean) => void
    finalFocus?: ComponentProps<typeof AlertDialogContent>["finalFocus"]
}

export function ConfirmDialog({
    title,
    description,
    confirmLabel,
    tone = "danger",
    onConfirm,
    children,
    open: openProp,
    onOpenChange,
    finalFocus,
}: ConfirmDialogProps) {
    const [inner, setInner] = useState(false)
    const [closing, setClosing] = useState<{ title: ReactNode; description: ReactNode }>()
    const open = openProp ?? inner
    // A caller clears the row it names on close, while the dialog is still on screen.
    const shown = (!open && closing) || { title, description }
    const setOpen = (next: boolean) => {
        if (!next) setClosing({ title, description })
        setInner(next)
        onOpenChange?.(next)
    }

    return (
        <AlertDialog open={open} onOpenChange={setOpen}>
            {children && <AlertDialogTrigger render={children} />}
            <AlertDialogContent
                className="bg-popover p-5 text-fg-primary shadow-medium ring-line-primary"
                finalFocus={finalFocus}
            >
                <AlertDialogHeader className="wrap-anywhere">
                    <AlertDialogTitle className="text-fg-primary text-heading max-md:font-semibold">
                        {shown.title}
                    </AlertDialogTitle>
                    <AlertDialogDescription className="text-fg-tertiary text-ui">
                        {shown.description}
                    </AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="-mx-5 -mb-5 border-line-secondary bg-transparent px-5 py-4">
                    <AlertDialogCancel variant="ghost" size="sm">
                        Cancel
                    </AlertDialogCancel>
                    <Button
                        variant={tone === "danger" ? "destructive" : "default"}
                        size="sm"
                        onClick={() => {
                            if (!open) return
                            onConfirm()
                            setOpen(false)
                        }}
                    >
                        {confirmLabel}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
