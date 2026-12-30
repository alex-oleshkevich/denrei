import preview from "../../../../.storybook/preview"
import { FACT_KIND, FactKindIcon } from "./fact-kinds"
import { FACT_KINDS } from "./facts-data"

const meta = preview.meta({
    title: "Blocks/Plans/Fact kind icon",
    component: FactKindIcon,
    args: { kind: "decision" },
})

export const AllKinds = meta.story({
    render: () => (
        <ul className="flex flex-col gap-2 text-ui">
            {FACT_KINDS.map((kind) => (
                <li key={kind} className="flex items-center gap-2">
                    <FactKindIcon kind={kind} /> {FACT_KIND[kind].name}
                </li>
            ))}
        </ul>
    ),
})
