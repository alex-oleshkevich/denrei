import { X } from "lucide-react"
import { type FormEvent, memo, type ReactNode, type RefObject, useCallback, useLayoutEffect, useState } from "react"
import { cn } from "../../lib/utils"
import { Button } from "../ui/button"
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from "../ui/dialog"
import { KeyboardInset, mobileSheetBackdrop } from "../ui/mobile-sheet"
import { Switch } from "../ui/switch"

const DEFAULT_WIDTH_PX = 640

export type DialogShellProps = {
    open: boolean
    onOpenChange: (open: boolean) => void
    title: string
    description?: ReactNode
    crumb?: ReactNode
    children: ReactNode
    onSubmit?: () => void
    secondary?: { label?: string; onClick?: () => void } | false
    primary?: {
        label: string
        icon?: ReactNode
        hint?: ReactNode
        disabled?: boolean
        tone?: "danger"
        onClick?: () => void
        ref?: RefObject<HTMLButtonElement | null>
    }
    footer?: ReactNode
    footerStart?: ReactNode
    createMore?: { checked: boolean; onChange: (checked: boolean) => void }
    width?: number
    /** A short confirm: stays a small centered dialog on phones instead of filling the screen. */
    compact?: boolean
    className?: string
    /** The field that takes focus on open. */
    initialFocus?: RefObject<HTMLElement | null>
}

const FOCUSABLE_SELECTOR = "a[href], button, input, select, textarea, [tabindex]"

function useKeyboardScrollable() {
    const [scrollable, setScrollable] = useState(false)
    const ref = useCallback((body: HTMLElement | null) => {
        if (!body) return
        const measure = () =>
            setScrollable(body.scrollHeight > body.clientHeight && !body.querySelector(FOCUSABLE_SELECTOR))
        const observer = new ResizeObserver(measure)
        observer.observe(body)
        for (const child of body.children) observer.observe(child)
        measure()
        return () => observer.disconnect()
    }, [])
    return { ref, scrollable }
}

// Base UI focuses only after the open animation; the microtask lets it note the previous focus first, so closing restores it.
function FocusOnMount({ target }: { target?: RefObject<HTMLElement | null> }) {
    useLayoutEffect(() => queueMicrotask(() => target?.current?.focus({ preventScroll: true })), [target])
    return null
}

const formClass = "flex min-h-0 flex-col"
// On phones the content ends at the top of the on-screen keyboard, so the footer stays in view.
const fullScreenFormClass = "max-md:mb-(--keyboard-inset) max-md:flex-1"

const solidDangerClass = (primary: NonNullable<DialogShellProps["primary"]>) =>
    primary.tone === "danger" && !primary.disabled && "bg-error text-background shadow-none hover:bg-error"

export const DialogShell = memo(function DialogShell({
    open,
    onOpenChange,
    title,
    description,
    crumb,
    children,
    onSubmit,
    secondary,
    primary,
    footer,
    footerStart,
    createMore,
    width = DEFAULT_WIDTH_PX,
    compact,
    className,
    initialFocus,
}: DialogShellProps) {
    const body = useKeyboardScrollable()
    const submit = (event: FormEvent) => {
        event.preventDefault()
        // A dialog opened from inside another dialog's form still bubbles its submit through the React tree.
        event.stopPropagation()
        if (!primary?.disabled) onSubmit?.()
    }
    const hasFooter = Boolean(footer || primary || footerStart || createMore || secondary !== false)
    const inner = (
        <>
            <header
                className={cn(
                    "flex h-header shrink-0 items-center gap-1.5 px-5 text-ui max-md:px-4",
                    !compact && "max-md:box-content max-md:pt-[env(safe-area-inset-top)]",
                )}
            >
                {crumb != null && (
                    <>
                        <span className="min-w-0 truncate font-medium text-fg-secondary">{crumb}</span>
                        <span aria-hidden className="text-fg-tertiary">
                            ›
                        </span>
                    </>
                )}
                <DialogTitle
                    className={cn(
                        "min-w-0 truncate font-normal text-fg-primary text-ui max-md:font-semibold max-md:text-heading",
                        crumb != null && "shrink-0",
                    )}
                >
                    {title}
                </DialogTitle>
                <DialogClose
                    render={
                        <Button
                            variant="ghost"
                            size="icon-sm"
                            className={cn("ml-auto", secondary !== false && "max-md:hidden")}
                        />
                    }
                >
                    <X />
                    <span className="sr-only">Close</span>
                </DialogClose>
            </header>
            <div
                ref={body.ref}
                tabIndex={body.scrollable ? 0 : undefined}
                className="flex min-h-0 flex-col gap-4 overflow-y-auto p-5 pt-2 max-md:flex-1 max-md:px-4 focus-visible:-outline-offset-2 focus-visible:outline-2 focus-visible:outline-primary"
            >
                {description && (
                    <DialogDescription className="wrap-anywhere text-fg-tertiary text-ui">
                        {description}
                    </DialogDescription>
                )}
                {children}
                <FocusOnMount target={initialFocus} />
            </div>
            {hasFooter && (
                <footer
                    className={cn(
                        "flex shrink-0 flex-wrap items-center gap-2 border-line-secondary border-t px-5 py-4 max-md:px-4",
                        !compact &&
                            "max-md:pb-[max(--spacing(4),calc(env(safe-area-inset-bottom)_-_var(--keyboard-inset,0px)))]",
                    )}
                >
                    {footerStart}
                    {createMore && (
                        // biome-ignore lint/a11y/noLabelWithoutControl: Base UI Switch renders the control inside the label
                        <label className="press-row flex items-center gap-2 whitespace-nowrap text-fg-secondary text-ui max-md:min-h-touch max-md:w-full max-md:flex-row-reverse max-md:justify-between">
                            <Switch
                                className="dark:data-unchecked:bg-fg-quaternary"
                                size="sm"
                                aria-label="Create more"
                                checked={createMore.checked}
                                onCheckedChange={createMore.onChange}
                            />
                            Create more
                        </label>
                    )}
                    <span className="ml-auto flex items-center gap-2">
                        {footer ?? (
                            <>
                                {secondary !== false &&
                                    (secondary?.onClick ? (
                                        <Button variant="ghost" type="button" onClick={secondary.onClick}>
                                            {secondary.label ?? "Cancel"}
                                        </Button>
                                    ) : (
                                        <DialogClose render={<Button variant="ghost" type="button" />}>
                                            {secondary?.label ?? "Cancel"}
                                        </DialogClose>
                                    ))}
                                {primary && (
                                    <Button
                                        type={onSubmit ? "submit" : "button"}
                                        className={solidDangerClass(primary) || undefined}
                                        disabled={primary.disabled}
                                        onClick={primary.onClick}
                                        ref={primary.ref}
                                    >
                                        {primary.icon}
                                        {primary.label}
                                        {primary.hint}
                                    </Button>
                                )}
                            </>
                        )}
                    </span>
                </footer>
            )}
        </>
    )

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent
                showCloseButton={false}
                overlayClassName={compact ? undefined : mobileSheetBackdrop}
                initialFocus={initialFocus}
                style={{ maxWidth: `min(${width}px, calc(100% - 2rem))` }}
                className={cn(
                    "top-[12%] flex max-h-[76dvh] w-full translate-y-0 flex-col gap-0 p-0 text-fg-secondary text-ui shadow-high ring-line-primary sm:max-w-none",
                    !compact &&
                        "phone-sheet max-md:inset-0 max-md:max-h-none max-md:max-w-none! max-md:translate-x-0 max-md:rounded-none max-md:ring-0",
                    className,
                )}
            >
                {/* Inside the popup, so it listens to the keyboard only while the dialog is open. */}
                <KeyboardInset>
                    {onSubmit ? (
                        <form noValidate onSubmit={submit} className={cn(formClass, !compact && fullScreenFormClass)}>
                            {inner}
                        </form>
                    ) : (
                        <div className={cn(formClass, !compact && fullScreenFormClass)}>{inner}</div>
                    )}
                </KeyboardInset>
            </DialogContent>
        </Dialog>
    )
})
