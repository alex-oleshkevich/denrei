import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import preview from "../../../.storybook/preview"
import { CreateProjectDialog, type CreateProjectDialogProps } from "./CreateProjectDialog"

const onCreate = fn(async () => undefined)

function CreateProjectDialogDemo({ open = false, ...props }: Partial<CreateProjectDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                New project
            </Button>
            <CreateProjectDialog open={isOpen} onOpenChange={setIsOpen} onCreate={onCreate} {...props} />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Projects/Create project dialog",
    component: CreateProjectDialogDemo,
    parameters: { layout: "centered" },
})

export const Default = meta.story({
    args: { open: true },
})

export const SuggestsKey = meta.story({
    args: { open: true },
})

export const KeyError = meta.story({
    args: {
        open: true,
        onCreate: async () => {
            throw new ApiError(422, "The key is invalid.", { key: "This key is already in use." })
        },
    },
})

export const Creating = meta.story({
    args: { open: true, onCreate: () => new Promise(() => undefined) },
})

export const NetworkError = meta.story({
    args: {
        open: true,
        onCreate: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
})

export const LongName = meta.story({
    args: { open: true },
})

export const Opens = meta.story({})

export const PerfTypeName = meta.story({
    tags: ["perf", "!dev"],
    args: { open: true },
})
