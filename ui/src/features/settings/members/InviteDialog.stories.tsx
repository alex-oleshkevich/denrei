import { Button } from "@denrei/kit/components/ui/button"
import { DIALOG_BUDGET_MS, INTERACTION_BUDGET_MS, p95ToFrameReady, press } from "@denrei/kit/test/perf"
import { useState } from "react"
import { expect, fn, screen, waitFor } from "storybook/test"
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
export const Default = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Invite members" }))
        await screen.findByRole("dialog", { name: "Invite members" })
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    },
})

/** Empty: the send button stays disabled until an address is typed. */
export const Open = meta.story({
    args: { open: true },
    play: async () => {
        await expect(await screen.findByRole("button", { name: "Send invites" })).toBeDisabled()
    },
})

export const CopyLink = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        Object.defineProperty(navigator, "clipboard", {
            value: { writeText: () => Promise.resolve() },
            configurable: true,
        })
        await expect(await screen.findByRole("button", { name: "Copy invite link" })).toBeDisabled()
        await userEvent.type(screen.getByLabelText("Email addresses"), "jane@acme.dev")
        await userEvent.click(screen.getByRole("button", { name: "Copy invite link" }))
        await waitFor(() => expect(onCreateLink).toHaveBeenCalledWith("jane@acme.dev", "member"))
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    },
})

/** A link is made for one address, so two addresses disable it. */
export const CopyLinkNeedsOneAddress = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Email addresses"), "jane@acme.dev, omar@acme.dev")
        await expect(screen.getByRole("button", { name: "Copy invite link" })).toBeDisabled()
    },
})

export const DarkOpen = meta.story({ args: { open: true }, globals: { theme: "dark" } })

/** Error: a malformed address is named and Send stays disabled. */
export const InvalidAddress = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Email addresses"), "jane@acme.dev, omar@acme")
        await expect(screen.getByText("Not an email: omar@acme")).toBeVisible()
        await expect(screen.getByRole("button", { name: "Send invites" })).toBeDisabled()
    },
})

export const SeveralAddresses = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.type(
            await screen.findByLabelText("Email addresses"),
            "jane@acme.dev, omar@acme.dev\nJANE@acme.dev",
        )
        await expect(screen.getByRole("button", { name: "Send invites" })).toBeEnabled()
    },
})

/** Loading: the request never settles, so the dialog stays in its sending state. */
export const Sending = meta.story({
    args: { open: true, onInvite: () => new Promise(() => undefined) },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Email addresses"), "jane@acme.dev")
        await userEvent.click(screen.getByRole("button", { name: "Send invites" }))
        await expect(await screen.findByRole("button", { name: "Sending…" })).toBeDisabled()
    },
})

/** Error: the server rejects an address and its message appears under the field. */
export const ServerError = meta.story({
    args: {
        open: true,
        onInvite: async () => {
            throw new ApiError(422, "jane@acme.dev is already a member.")
        },
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Email addresses"), "jane@acme.dev")
        await userEvent.click(screen.getByRole("button", { name: "Send invites" }))
        await waitFor(() => expect(screen.getByText("jane@acme.dev is already a member.")).toBeVisible())
        await userEvent.type(screen.getByLabelText("Email addresses"), "x")
        await expect(screen.queryByText("jane@acme.dev is already a member.")).toBeNull()
    },
})

export const NetworkError = meta.story({
    args: {
        open: true,
        onInvite: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Email addresses"), "jane@acme.dev")
        await userEvent.click(screen.getByRole("button", { name: "Send invites" }))
        await waitFor(() => expect(screen.getByText("Could not reach the server. Try again.")).toBeVisible())
    },
})

const longAddresses = Array.from(
    { length: 12 },
    (_, index) => `engineer.with.a-very-long-name-${index}@subdomain.engineering.example-company.com`,
).join(", ")

export const LongContent = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByLabelText("Email addresses"))
        await userEvent.paste(longAddresses)
        await expect(screen.getByRole("button", { name: "Send invites" })).toBeEnabled()
    },
})

export const Mobile = meta.story({
    args: { open: true },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const PerfOpen = meta.story({
    tags: ["perf", "!dev"],
    play: async ({ canvas }) => {
        const trigger = await canvas.findByRole("button", { name: "Invite members" })
        const p95 = await p95ToFrameReady({
            prepare: async () => {
                if (screen.queryByRole("dialog")) press(await screen.findByRole("button", { name: "Cancel" }))
                await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
            },
            run: () => press(trigger),
        })
        await expect(p95).toBeLessThanOrEqual(DIALOG_BUDGET_MS)
    },
})

/** `typeInto` in test/perf.ts only drives inputs, so this sets the textarea value the same way. */
function typeIntoTextarea(field: HTMLTextAreaElement, text: string) {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")?.set?.call(field, field.value + text)
    field.dispatchEvent(new InputEvent("input", { bubbles: true, data: text, inputType: "insertText" }))
}

export const PerfType = meta.story({
    tags: ["perf", "!dev"],
    args: { open: true },
    play: async () => {
        const field = (await screen.findByLabelText("Email addresses")) as HTMLTextAreaElement
        const p95 = await p95ToFrameReady({ run: () => typeIntoTextarea(field, "a") })
        await expect(p95).toBeLessThanOrEqual(INTERACTION_BUDGET_MS)
    },
})

export const RolePickerOpen = meta.story({
    args: { open: true },
    play: async ({ userEvent }) => {
        await userEvent.click(await screen.findByRole("button", { name: "Invite role: Member" }))
        const admin = await screen.findByRole("option", { name: /Admin/ })
        await waitFor(() => expect(admin).toBeVisible())
    },
})
