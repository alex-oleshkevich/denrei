import { ShieldCheck } from "lucide-react"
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
const disabledMember: PersonData = { name: "Grace Hopper (deleted)", hue: "indigo", initials: "GH" }

/** Avatar for members and agents; humans are circles, agents rounded squares with a brand dot. */
const meta = preview.meta({
    title: "Components/App/People",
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

/** Disabled members keep their avatar; "(deleted)" follows the name in the row, not here. */
export const DisabledMember = meta.story({ args: { person: disabledMember } })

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
        <div className="flex items-center gap-4">
            {SIZES.map((size) => (
                <Person key={size} person={member} size={size} />
            ))}
            {SIZES.map((size) => (
                <Person key={`agent-${size}`} person={agent} size={size} />
            ))}
        </div>
    ),
})
