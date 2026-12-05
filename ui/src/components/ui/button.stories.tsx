import { PlusIcon, Trash2Icon } from "lucide-react"
import { expect, fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "./button"

const meta = preview.meta({
    component: Button,
    title: "Components/Primitives/Button",
    args: { children: "Create issue", onClick: fn() },
})

export const Default = meta.story({
    play: async ({ args, canvas, userEvent }) => {
        await userEvent.click(canvas.getByRole("button", { name: "Create issue" }))
        await expect(args.onClick).toHaveBeenCalledOnce()
    },
})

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

export const Disabled = meta.story({
    args: { disabled: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("button", { name: "Create issue" })).toBeDisabled()
    },
})
