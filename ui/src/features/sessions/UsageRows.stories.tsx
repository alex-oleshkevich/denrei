import preview from "../../../.storybook/preview"
import { UsageRows } from "./UsageRows"

const meta = preview.meta({
    title: "Blocks/Sessions/Usage rows",
    component: UsageRows,
    args: { tokens: { input: 698_000, output: 62_000, cached_input: 2_100_000 }, cost_usd: 4.96 },
    decorators: [
        (Story) => (
            <dl className="flex w-64 flex-col gap-1 text-ui">
                <Story />
            </dl>
        ),
    ],
})

export const CostKnown = meta.story({})
export const PartialCost = meta.story({ args: { isCostPartial: true } })
export const TokensOnly = meta.story({ args: { cost_usd: null } })
export const CostOnly = meta.story({ args: { tokens: null } })
