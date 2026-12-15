import { Person } from "@denrei/kit/components/app/people"
import { CircleDot } from "lucide-react"
import { expect } from "storybook/test"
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
    play: async ({ canvas }) => {
        await expect(canvas.getByText("@Mira Chen")).toBeVisible()
    },
})

export const Missing = meta.story({
    args: { label: "Removed reference", missing: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Missing" })).toBeVisible()
        await expect(canvas.getByText("Removed reference")).toHaveClass("line-through")
    },
})

export const MissingWithHint = meta.story({
    args: { label: "Unknown page", missing: true, missingHint: "This page was deleted or moved to the trash." },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Unknown page").closest("[aria-description]")).toHaveAttribute(
            "aria-description",
            "This page was deleted or moved to the trash.",
        )
    },
})

export const Struck = meta.story({
    args: { label: "Trashed page", struck: true },
    play: async ({ canvas }) => {
        await expect(canvas.getByText("Trashed page")).toHaveClass("line-through")
        await expect(canvas.queryByRole("img", { name: "Missing" })).toBeNull()
    },
})

export const StruckDark = meta.story({ ...Struck.input, name: "Struck dark", globals: { theme: "dark" } })

export const LongLabel = meta.story({
    args: {
        label: "Refund emails are missing the amount when the payment was split across two cards and one of them expired",
    },
    play: async ({ canvas }) => {
        const label = canvas.getByText(/^Refund emails/)
        await expect(label.scrollWidth).toBeGreaterThan(label.clientWidth)
    },
})
