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
})

/** On touch screens the search text is 16 px, so iOS does not zoom in on focus. */
export const Mobile = meta.story({ ...Default.input, globals: { viewport: { value: "mobile1", isRotated: false } } })
