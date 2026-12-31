import { Copy } from "lucide-react"
import { useEffect, useRef } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { SelectionToolbar, type SelectionToolbarProps } from "./selection-toolbar"

function Selected(props: SelectionToolbarProps) {
    const paragraph = useRef<HTMLParagraphElement>(null)
    useEffect(() => {
        if (paragraph.current) window.getSelection()?.selectAllChildren(paragraph.current)
    }, [])

    return (
        <div className="min-h-48 p-4">
            <p ref={paragraph} data-sample-text className="max-w-md text-body text-fg-primary">
                Every server release goes through the same steps, so anyone on the team can run it.
            </p>
            <SelectionToolbar {...props} />
        </div>
    )
}

const meta = preview.meta({
    title: "Components/Selection toolbar",
    tags: ["autodocs"],
    component: SelectionToolbar,
    render: (args) => <Selected {...args} />,
    args: {
        "aria-label": "Selected text",
        within: "[data-sample-text]",
        onSelectionChange: fn(),
        children: (
            <Button variant="ghost" size="sm">
                <Copy /> Copy quote
            </Button>
        ),
    },
})

export const Default = meta.story({})

export const Phone = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
