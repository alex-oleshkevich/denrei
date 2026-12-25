import preview from "../../../.storybook/preview"
import { AvatarStack } from "./avatar-stack"
import type { PersonData } from "./people"

type Member = PersonData & { id: string }

const ana: Member = { id: "u1", name: "Ana Kim", hue: "indigo" }
const ben: Member = { id: "u2", name: "Ben Ito", hue: "orange" }
const lea: Member = { id: "u3", name: "Lea Novak", hue: "teal" }
const omar: Member = { id: "u4", name: "Omar Haddad", hue: "red" }
const sara: Member = { id: "u5", name: "Sara Lind", hue: "purple" }

/** Overlapping avatars with a panel ring; the people past `max` collapse into "+N". */
const meta = preview.meta({
    title: "Components/AvatarStack",
    tags: ["autodocs"],
    component: AvatarStack,
    args: { people: [ana, ben, lea], max: 3 },
})

export const One = meta.story({ args: { people: [ana] } })

export const Three = meta.story({})

export const MoreThanMax = meta.story({ name: "More than max", args: { people: [ana, ben, lea, omar, sara] } })

export const LongNames = meta.story({
    name: "Long names",
    args: {
        people: [
            { id: "u6", name: "Maximiliana Alexandrova-Featherstonehaugh", hue: "pink" },
            { id: "u7", name: "Bartholomew Cholmondeley the Third", hue: "blue" },
        ],
    },
})
