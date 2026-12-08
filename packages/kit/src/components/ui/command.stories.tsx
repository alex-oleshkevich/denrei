import { expect, waitFor } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Command, CommandEmpty, CommandGroup, CommandInput, CommandItem, CommandList, CommandShortcut } from "./command"

const meta = preview.meta({ component: Command, title: "Primitives/Command", tags: ["autodocs"] })

export const Default = meta.story({
    render: () => (
        <Command className="max-w-sm border">
            <CommandInput placeholder="Search" />
            <CommandEmpty>No results</CommandEmpty>
            <CommandList>
                <CommandGroup heading="Pages">
                    <CommandItem>
                        Inbox <CommandShortcut>G I</CommandShortcut>
                    </CommandItem>
                    <CommandItem>Views</CommandItem>
                </CommandGroup>
            </CommandList>
        </Command>
    ),
    play: async ({ canvas, userEvent }) => {
        await userEvent.type(canvas.getByRole("combobox"), "zzz")
        await waitFor(() => expect(canvas.getByText("No results")).toBeVisible())
    },
})
