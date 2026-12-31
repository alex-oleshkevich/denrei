import preview from "../../../.storybook/preview"
import { Button } from "./button"
import { Popover, PopoverContent, PopoverDescription, PopoverHeader, PopoverTitle, PopoverTrigger } from "./popover"

const changes = Array.from({ length: 40 }, (_, index) => `Change ${index + 1}`)

const meta = preview.meta({
    component: Popover,
    title: "Primitives/Popover",
    tags: ["autodocs"],
    render: (args) => (
        <Popover {...args}>
            <PopoverTrigger render={<Button variant="outline" />}>Details</PopoverTrigger>
            <PopoverContent>
                <PopoverHeader>
                    <PopoverTitle>Limit</PopoverTitle>
                    <PopoverDescription>Maximum items shown.</PopoverDescription>
                </PopoverHeader>
            </PopoverContent>
        </Popover>
    ),
})

export const Default = meta.story({})

/** Below 768 px the popover opens as a bottom sheet. */
export const OpenMobile = meta.story({
    args: { defaultOpen: true },
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})

export const LongMobile = meta.story({
    parameters: { layout: "fullscreen" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
    render: () => (
        <Popover defaultOpen>
            <PopoverTrigger render={<Button variant="outline" />}>History</PopoverTrigger>
            <PopoverContent aria-label="History">
                <input aria-label="Search history" placeholder="Search" />
                {changes.map((change) => (
                    <p key={change}>{change}</p>
                ))}
            </PopoverContent>
        </Popover>
    ),
})
