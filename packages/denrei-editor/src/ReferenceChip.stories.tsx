import { Person } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import preview from "../.storybook/preview"
import { ReferenceChip } from "./ReferenceChip"

const meta = preview.meta({
    component: ReferenceChip,
    title: "Components/Reference chip",
    tags: ["autodocs"],
    args: { label: "Card payments fail on retry", icon: <CircleDot /> },
})

export const Default = meta.story()

export const PersonChip = meta.story({
    name: "Person",
    args: {
        label: "Mira Chen",
        person: true,
        icon: <Person person={{ name: "Mira Chen", hue: "indigo" }} size={16} />,
    },
})

export const Missing = meta.story({
    args: { label: "Removed reference", missing: true },
})

export const MissingWithHint = meta.story({
    args: { label: "Unknown page", missing: true, missingHint: "This page was deleted or moved to the trash." },
})

export const Struck = meta.story({
    args: { label: "Trashed page", struck: true },
})

export const StruckDark = meta.story({ ...Struck.input, name: "Struck dark", globals: { theme: "dark" } })

export const LongLabel = meta.story({
    args: {
        label: "Refund emails are missing the amount when the payment was split across two cards and one of them expired",
    },
})
