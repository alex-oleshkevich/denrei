import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../../.storybook/preview"
import { InviteDialog, type InviteDialogProps } from "./InviteDialog"

const INVITE_URL = "https://denrei.dev/invite/token0for0stories"
const onInvite = fn(async () => undefined)
const onCreateLink = fn(async (_email: string, _role: string) => INVITE_URL)

function InviteDialogDemo({ open = false, ...props }: Partial<InviteDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                Invite members
            </Button>
            <InviteDialog
                open={isOpen}
                onOpenChange={setIsOpen}
                onInvite={onInvite}
                onCreateLink={onCreateLink}
                {...props}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Members/Invite dialog",
    component: InviteDialogDemo,
    parameters: { layout: "centered" },
})

/** Closed: the trigger opens it, Escape closes it. */
export const Default = meta.story({})

/** Empty: the send button stays disabled until an address is typed. */
export const Open = meta.story({
    args: { open: true },
})

export const CopyLink = meta.story({
    args: { open: true },
})

/** A link is made for one address, so two addresses disable it. */
export const CopyLinkNeedsOneAddress = meta.story({
    args: { open: true },
})

export const DarkOpen = meta.story({ args: { open: true }, globals: { theme: "dark" } })

/** Error: a malformed address is named and Send stays disabled. */
export const InvalidAddress = meta.story({
    args: { open: true },
})

export const SeveralAddresses = meta.story({
    args: { open: true },
})

/** Loading: the request never settles, so the dialog stays in its sending state. */
export const Sending = meta.story({
    args: { open: true, onInvite: () => new Promise(() => undefined) },
})

/** Error: the server rejects an address and its message appears under the field. */
export const ServerError = meta.story({
    args: {
        open: true,
        onInvite: async () => {
            throw new ApiError(422, "jane@acme.dev is already a member.")
        },
    },
})

export const NetworkError = meta.story({
    args: {
        open: true,
        onInvite: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
})

export const LongContent = meta.story({
    args: { open: true },
})

export const Mobile = meta.story({
    args: { open: true },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
})

export const PerfType = meta.story({
    tags: ["perf", "!dev"],
    args: { open: true },
})

export const RolePickerOpen = meta.story({
    args: { open: true },
})
