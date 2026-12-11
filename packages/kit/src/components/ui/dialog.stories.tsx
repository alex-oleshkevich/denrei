import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { closeWithEscape, DIALOG_BUDGET_MS, p95ToFrameReady, press } from "../../test/perf"
import { Button } from "./button"
import {
    Dialog,
    DialogClose,
    DialogContent,
    DialogDescription,
    DialogFooter,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
} from "./dialog"
import { Field, FieldError, FieldLabel } from "./field"
import { Input } from "./input"

const onInvite = fn()

type InviteDialogProps = {
    email?: string
    error?: string
    isSubmitting?: boolean
    description?: string
    open?: boolean
    onOpenChange?: (open: boolean, eventDetails: unknown) => void
}

/** The invite-by-email dialog of the members settings page. */
function InviteDialog({
    email = "",
    error,
    isSubmitting = false,
    description = "They get an email with a link to join this workspace.",
    open,
    onOpenChange,
}: InviteDialogProps) {
    return (
        <Dialog defaultOpen={open} onOpenChange={onOpenChange}>
            <DialogTrigger render={<Button variant="outline" />}>Invite member</DialogTrigger>
            <DialogContent>
                <DialogHeader>
                    <DialogTitle>Invite by email</DialogTitle>
                    <DialogDescription>{description}</DialogDescription>
                </DialogHeader>
                <Field data-invalid={error ? true : undefined}>
                    <FieldLabel htmlFor="invite-email">Email</FieldLabel>
                    <Input id="invite-email" type="email" defaultValue={email} aria-invalid={Boolean(error)} />
                    {error && <FieldError>{error}</FieldError>}
                </Field>
                <DialogFooter>
                    <DialogClose render={<Button variant="outline" />}>Cancel</DialogClose>
                    <Button disabled={isSubmitting} onClick={onInvite}>
                        {isSubmitting ? "Sending…" : "Send invite"}
                    </Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    )
}

const meta = preview.meta({
    title: "Primitives/Dialog",
    tags: ["autodocs"],
    component: InviteDialog,
    args: { onOpenChange: fn() },
})

export const Default = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Invite member" }))
        const dialog = await screen.findByRole("dialog", { name: "Invite by email" })
        await waitFor(() => expect(dialog).toBeVisible())
        await userEvent.click(screen.getByRole("button", { name: "Close" }))
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
        await expect(args.onOpenChange).toHaveBeenLastCalledWith(false, expect.anything())
        await userEvent.click(canvas.getByRole("button", { name: "Invite member" }))
        await screen.findByRole("dialog", { name: "Invite by email" })
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    },
})

export const Open = meta.story({ args: { open: true } })

/** A confirmation without the X: the footer carries the built-in Close button. */
export const WithoutCloseButton = meta.story({
    render: () => (
        <Dialog defaultOpen>
            <DialogContent showCloseButton={false}>
                <DialogHeader>
                    <DialogTitle>Remove 3 members?</DialogTitle>
                    <DialogDescription>They lose access to this workspace right away.</DialogDescription>
                </DialogHeader>
                <DialogFooter showCloseButton>
                    <Button>Remove</Button>
                </DialogFooter>
            </DialogContent>
        </Dialog>
    ),
})

/** Content stays mounted but hidden while closed, so opening skips the mount cost. */
export const KeepMounted = meta.story({
    render: () => (
        <Dialog>
            <DialogTrigger render={<Button variant="outline" />}>Open</DialogTrigger>
            <DialogContent keepMounted>
                <DialogHeader>
                    <DialogTitle>Kept mounted</DialogTitle>
                    <DialogDescription>Hidden from focus and screen readers until opened.</DialogDescription>
                </DialogHeader>
                <Input aria-label="Name" />
            </DialogContent>
        </Dialog>
    ),
    play: async ({ canvas, userEvent }) => {
        await expect(screen.queryByRole("textbox")).toBeNull()
        await expect(document.querySelector("input[aria-label=Name]")).not.toBeVisible()
        await userEvent.click(canvas.getByRole("button", { name: "Open" }))
        await waitFor(() => expect(screen.getByRole("textbox", { name: "Name" })).toBeVisible())
    },
})

/** Submitting: the button is disabled and says what is happening. */
export const Loading = meta.story({ args: { open: true, email: "sam.rivera@example.com", isSubmitting: true } })

export const ErrorState = meta.story({
    name: "Error",
    args: { open: true, email: "sam.rivera@example", error: "Enter a valid email address." },
})

export const LongContent = meta.story({
    args: {
        open: true,
        email: "a-very-long-address.that-keeps-going.and-going@subdomain.engineering.example-company.com",
        description:
            "They get an email with a link to join this workspace. The link expires in seven days, and you can resend or revoke it from the members list at any time while the invite is pending.",
    },
})

/** Opening the dialog shows within 25 ms. */
export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Invite member" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                await closeWithEscape("[role=dialog]")
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(DIALOG_BUDGET_MS)
    },
})
