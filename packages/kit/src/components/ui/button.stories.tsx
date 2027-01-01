import { PlusIcon, Trash2Icon } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { ListRow, RowTitleLink } from "../app/list"
import { Button } from "./button"

const meta = preview.meta({
    component: Button,
    title: "Primitives/Button",
    tags: ["autodocs"],
    args: { children: "Create issue", onClick: fn() },
})

export const Default = meta.story({})

export const Variants = meta.story({
    render: (args) => (
        <div className="flex flex-wrap items-center gap-2">
            {(["default", "outline", "secondary", "ghost", "destructive", "link"] as const).map((variant) => (
                <Button key={variant} {...args} variant={variant}>
                    {variant}
                </Button>
            ))}
        </div>
    ),
})

export const Sizes = meta.story({
    render: (args) => (
        <div className="flex flex-wrap items-center gap-2">
            {(["xs", "sm", "default", "lg"] as const).map((size) => (
                <Button key={size} {...args} size={size}>
                    {size}
                </Button>
            ))}
            <Button {...args} size="icon" aria-label="New issue">
                <PlusIcon />
            </Button>
        </div>
    ),
})

export const WithIcon = meta.story({
    args: {
        variant: "destructive",
        children: (
            <>
                <Trash2Icon data-icon="inline-start" /> Delete
            </>
        ),
    },
})

export const States = meta.story({
    parameters: { pseudo: { hover: "#state-hover", focusVisible: "#state-focus", active: "#state-active" } },
    render: (args) => (
        <div className="flex flex-wrap items-center gap-2">
            <Button {...args} id="state-hover">
                Hover
            </Button>
            <Button {...args} id="state-focus">
                Focus visible
            </Button>
            <Button {...args} id="state-active">
                Active
            </Button>
        </div>
    ),
})

// As a finger leaves them while it is down.
export const Press = meta.story({
    render: (args) => (
        <div className="flex max-w-sm flex-col items-start gap-2">
            <Button {...args} data-press="on">
                Pressed button
            </Button>
            <ListRow id="press-row" data-press="on" selected className="w-full">
                <RowTitleLink link={<a href="#press-row" />}>Pressed row, selected</RowTitleLink>
            </ListRow>
        </div>
    ),
})

export const Toggle = meta.story({
    render: (args) => (
        <div className="flex flex-wrap items-center gap-2">
            <Button {...args} variant="toggle" size="sm" aria-pressed={false}>
                Off
            </Button>
            <Button {...args} variant="toggle" size="sm" aria-pressed>
                Pressed
            </Button>
        </div>
    ),
})

export const Disabled = meta.story({
    args: { disabled: true },
})
