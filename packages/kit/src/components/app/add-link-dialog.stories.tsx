import { expect, fn, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { AddLinkDialog } from "./add-link-dialog"

const onAdd = fn()

const meta = preview.meta({
    title: "Components/Add link dialog",
    tags: ["autodocs"],
    component: AddLinkDialog,
    args: { open: true, onOpenChange: fn(), onAdd },
    beforeEach: () => onAdd.mockClear(),
})

export const Open = meta.story({
    play: async () => {
        await expect(await screen.findByRole("button", { name: "Add link" })).toBeDisabled()
    },
})

export const AddsWithTheSiteNameByDefault = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Address"), "https://docs.stripe.com/payments{Enter}")
        await waitFor(() =>
            expect(onAdd).toHaveBeenCalledWith({
                url: "https://docs.stripe.com/payments",
                name: "docs.stripe.com",
            }),
        )
    },
})

export const KeepsTheTypedName = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Address"), "https://example.com")
        await userEvent.type(screen.getByLabelText("Name"), "Payments guide")
        await userEvent.click(screen.getByRole("button", { name: "Add link" }))
        await expect(onAdd).toHaveBeenCalledWith({ url: "https://example.com", name: "Payments guide" })
    },
})

export const RejectsOtherSchemes = meta.story({
    play: async ({ userEvent }) => {
        await userEvent.type(await screen.findByLabelText("Address"), "javascript:alert(1)")
        await waitFor(() => expect(screen.getByText("Enter a full http or https address.")).toBeVisible())
        await expect(screen.getByRole("button", { name: "Add link" })).toBeDisabled()
    },
})
