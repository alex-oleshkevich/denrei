import { UserPlus } from "lucide-react"
import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { Field, FieldError, FieldLabel } from "../ui/field"
import { Input } from "../ui/input"
import { DialogShell, type DialogShellProps } from "./dialog-shell"

type InviteShellProps = Partial<DialogShellProps> & { email?: string; error?: string }

function InviteShell({ email = "", error, open = false, primary, ...props }: InviteShellProps) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                Invite member
            </Button>
            <DialogShell
                open={isOpen}
                onOpenChange={setIsOpen}
                crumb="Members"
                title="Invite by email"
                description="They get an email with a link to join this workspace."
                onSubmit={() => setIsOpen(false)}
                primary={{ label: "Send invite", icon: <UserPlus />, ...primary }}
                {...props}
            >
                <Field data-invalid={error ? true : undefined}>
                    <FieldLabel htmlFor="invite-email">Email</FieldLabel>
                    <Input id="invite-email" type="email" defaultValue={email} aria-invalid={Boolean(error)} />
                    {error && <FieldError>{error}</FieldError>}
                </Field>
            </DialogShell>
        </>
    )
}

const meta = preview.meta({
    title: "Components/Dialog shell",
    tags: ["autodocs"],
    component: InviteShell,
})

/** Escape closes the dialog and focus goes back to the button that opened it. */
export const Default = meta.story({})

export const Open = meta.story({ args: { open: true } })

export const Loading = meta.story({
    args: { open: true, email: "sam.rivera@example.com", primary: { label: "Sending…", disabled: true } },
})

export const ErrorState = meta.story({
    name: "Error",
    args: {
        open: true,
        email: "sam.rivera@example",
        error: "Enter a valid email address.",
        footerStart: <span className="text-error text-ui">Invite not sent.</span>,
    },
})

export const LongContent = meta.story({
    args: {
        open: true,
        email: "a-very-long-address.that-keeps-going.and-going@subdomain.engineering.example-company.com",
        description:
            "They get an email with a link to join this workspace. The link expires in seven days, and you can resend or revoke it from the members list at any time while the invite is pending.",
    },
})

const tallRows = Array.from({ length: 60 }, (_, index) => `Row ${index + 1}`)

export const TallContent = meta.story({
    render: () => (
        <DialogShell open onOpenChange={fn()} title="Long list" primary={{ label: "Save" }}>
            {tallRows.map((row) => (
                <p key={row} className="text-fg-secondary text-ui">
                    {row}
                </p>
            ))}
        </DialogShell>
    ),
})

export const DisableMember = meta.story({
    render: () => (
        <DialogShell
            open
            onOpenChange={fn()}
            crumb="Members"
            title="Disable Sam Rivera"
            description="They lose access to this workspace. Their name stays on past work, shown as (deleted)."
            primary={{ label: "Disable member", tone: "danger", onClick: fn() }}
        >
            <p className="text-fg-secondary text-ui">You can add them back later.</p>
        </DialogShell>
    ),
})

export const CreateMore = meta.story({
    render: () => (
        <DialogShell
            open
            onOpenChange={fn()}
            title="New item"
            createMore={{ checked: false, onChange: fn() }}
            primary={{ label: "Create" }}
        >
            <p className="text-fg-secondary text-ui">Fields go here.</p>
        </DialogShell>
    ),
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

/** Below 768 px the dialog fills the screen and its footer stays above the on-screen keyboard. */
export const OpenMobile = meta.story({
    ...CreateMore.input,
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
