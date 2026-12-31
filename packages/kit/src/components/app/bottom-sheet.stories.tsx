import { Calendar, Circle, Palette, Tag } from "lucide-react"
import { useState } from "react"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { BottomSheet } from "./bottom-sheet"
import { Person } from "./people"
import { PropGroup, PropRow } from "./properties"

function OpenSheet({ title }: { title: string }) {
    const [open, setOpen] = useState(true)
    return (
        <div className="p-4">
            <Button onClick={() => setOpen(true)}>Open sheet</Button>
            <BottomSheet open={open} onOpenChange={setOpen} title={title}>
                <PropGroup title="Details">
                    <PropRow label="Color" icon={<Palette />}>
                        Blue
                    </PropRow>
                    <PropRow label="Date" icon={<Calendar />}>
                        Tomorrow
                    </PropRow>
                    <PropRow label="Category" icon={<Tag />}>
                        Travel
                    </PropRow>
                    <PropRow label="Owner" icon={<Person size={16} />} />
                    <PropRow label="Folder" icon={<Circle />} emptyText="No folder" />
                </PropGroup>
            </BottomSheet>
        </div>
    )
}

const phone = { viewport: { value: "mobile1", isRotated: false } }

const meta = preview.meta({
    title: "Components/Bottom sheet",
    tags: ["autodocs"],
    component: OpenSheet,
    args: { title: "Details" },
    globals: phone,
})

export const Mobile = meta.story({})

export const Dark = meta.story({ globals: { ...phone, theme: "dark" } })

export const LongTitle = meta.story({
    args: { title: "A very long sheet title that has to truncate on one line instead of wrapping to a second" },
})

const versions = Array.from({ length: 40 }, (_, index) => `Version ${index + 1}`)

function LongSheet({ title }: { title: string }) {
    const [open, setOpen] = useState(true)
    return (
        <div className="p-4">
            <Button onClick={() => setOpen(true)}>Open sheet</Button>
            <BottomSheet open={open} onOpenChange={setOpen} title={title}>
                {versions.map((version) => (
                    <p key={version} className="px-2 py-2">
                        {version}
                    </p>
                ))}
            </BottomSheet>
        </div>
    )
}

export const LongList = meta.story({ render: ({ title }) => <LongSheet title={title} /> })
