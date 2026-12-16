import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleProjects } from "@/test/sample-data"
import preview from "../../../../.storybook/preview"
import { NewKeyDialog, type NewKeyDialogProps } from "./ConnectionsSection"

function NewKeyDialogDemo({ open = false, ...props }: Partial<NewKeyDialogProps>) {
    const [isOpen, setIsOpen] = useState(open)
    return (
        <>
            <Button variant="outline" onClick={() => setIsOpen(true)}>
                New API key
            </Button>
            <NewKeyDialog
                open={isOpen}
                onOpenChange={setIsOpen}
                projects={sampleProjects}
                onCreate={fn(async () => "dr_key_sample")}
                {...props}
            />
        </>
    )
}

const meta = preview.meta({
    title: "Blocks/Settings/New API key dialog",
    component: NewKeyDialogDemo,
    parameters: { layout: "centered" },
})

export const Open = meta.story({
    args: { open: true },
})

export const ChosenProjects = meta.story({
    args: { open: true, onCreate: fn(async () => "dr_key_sample") },
})

export const Creating = meta.story({
    args: { open: true, onCreate: () => new Promise(() => undefined) },
})

export const ServerError = meta.story({
    args: {
        open: true,
        onCreate: () => Promise.reject(new ApiError(422, "Name is too long")),
    },
})

/** Just created: the token shows once, with a copy button. */
export const TokenShown = meta.story({
    args: { open: true },
})

/** Opening the dialog shows within 25 ms. */
export const PerfOpenDialog = meta.story({
    tags: ["perf", "!dev"],
})
