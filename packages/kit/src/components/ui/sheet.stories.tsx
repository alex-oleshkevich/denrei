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

export const Right = meta.story({})

/** The mobile navigation drawer opens from the left. */
export const Left = meta.story({ args: { side: "left" } })
