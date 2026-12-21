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
    const open = openProp ?? inner
    const setOpen = (next: boolean) => {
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
                    <AlertDialogTitle className="text-fg-primary text-heading">{title}</AlertDialogTitle>
                    <AlertDialogDescription className="text-fg-tertiary text-ui">{description}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter className="-mx-5 -mb-5 border-line-secondary bg-transparent px-5 py-4">
                    <AlertDialogCancel variant="ghost" size="sm">
                        Cancel
                    </AlertDialogCancel>
                    <Button
                        variant={tone === "danger" ? "destructive" : "default"}
                        size="sm"
                        onClick={() => {
                            setOpen(false)
                            onConfirm()
                        }}
                    >
                        {confirmLabel}
                    </Button>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    )
}
