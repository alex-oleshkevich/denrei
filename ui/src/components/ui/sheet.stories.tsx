import { expect, screen, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"
import {
    Sheet,
    SheetClose,
    SheetContent,
    SheetDescription,
    SheetFooter,
    SheetHeader,
    SheetTitle,
    SheetTrigger,
} from "./sheet"

const meta = preview.meta({
    component: SheetContent,
    title: "Primitives/Sheet",
    tags: ["autodocs"],
    args: { side: "right" },
    render: (args) => (
        <Sheet>
            <SheetTrigger render={<Button variant="outline" />}>Open menu</SheetTrigger>
            <SheetContent {...args}>
                <SheetHeader>
                    <SheetTitle>Navigation</SheetTitle>
                    <SheetDescription>Inbox, issues and settings.</SheetDescription>
                </SheetHeader>
                <SheetFooter>
                    <SheetClose render={<Button variant="outline" />}>Done</SheetClose>
                </SheetFooter>
            </SheetContent>
        </Sheet>
    ),
})

export const Right = meta.story({
    play: async ({ canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Open menu" }))
        const sheet = await screen.findByRole("dialog", { name: "Navigation" })
        await waitFor(() => expect(sheet).toBeVisible())
        await userEvent.keyboard("{Escape}")
        await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument())
    },
})

/** The mobile navigation drawer opens from the left. */
export const Left = meta.story({ args: { side: "left" } })
