import { Bot, ShieldCheck } from "lucide-react"
import { expect } from "storybook/test"
import preview from "../../../.storybook/preview"
import { type AvatarSize, Person, type PersonData } from "./people"

const SIZES: AvatarSize[] = [16, 18, 20, 24, 28, 32, 40]

const member: PersonData = { name: "Ada Lovelace", hue: "indigo" }
const agent: PersonData = { name: "Review Bot", hue: "indigo", agent: true }
const longName: PersonData = {
    name: "Maximilian Alexander Featherstonehaugh-Cholmondeley the Third",
    hue: "indigo",
}
const oneWordName: PersonData = { name: "Madonna", hue: "indigo" }

/** Avatar for members and agents; humans are circles, agents rounded squares with a brand dot. */
const meta = preview.meta({
    title: "Components/Person",
    tags: ["autodocs"],
    component: Person,
    args: { person: member, size: 28 },
})

export const Member = meta.story({
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Ada Lovelace" })).toHaveTextContent("AL")
    },
})

export const Agent = meta.story({
    args: { person: agent },
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Review Bot · agent" })).toBeInTheDocument()
    },
})

/** Initials come from the first and last word of the name, however long. */
export const LongName = meta.story({ args: { person: longName } })

export const WithBadge = meta.story({
    args: { size: 32, badge: <ShieldCheck className="size-2.5 text-fg-secondary" /> },
})

/** At 16 and 18 px the avatar shows one initial; larger sizes show two. */
export const AllSizes = meta.story({
    play: async ({ canvas }) => {
        const [small, medium] = canvas.getAllByRole("img", { name: "Ada Lovelace" })
        await expect(small).toHaveTextContent(/^A$/)
        await expect(medium).toHaveTextContent(/^A$/)
    },
    render: () => (
        <div className="flex flex-col gap-3">
            {SIZES.map((size) => (
                <div key={size} className="flex items-center gap-3 text-fg-tertiary text-meta">
                    <span className="tabular w-6">{size}</span>
                    <Person person={member} size={size} />
                    <Person person={oneWordName} size={size} />
                    <Person person={agent} size={size} />
                </div>
            ))}
        </div>
    ),
})

export const Dark = meta.story({ ...AllSizes.input, globals: { theme: "dark" } })

export const Unassigned = meta.story({
    render: () => <Person size={28} />,
    play: async ({ canvas }) => {
        await expect(canvas.getByRole("img", { name: "Unassigned" })).toBeVisible()
    },
})

export const WithIcon = meta.story({
    args: { person: { name: "Review Bot", hue: "green", agent: true, icon: <Bot className="size-[70%]" /> }, size: 32 },
    play: async ({ canvas }) => {
        const avatar = canvas.getByRole("img", { name: "Review Bot · agent" })
        await expect(avatar.querySelector("svg")).not.toBeNull()
        await expect(avatar).not.toHaveTextContent("R")
    },
})
