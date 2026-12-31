import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { IssueSpend } from "./IssueSpend"

const spend = {
    tokens: { input: 698_000, output: 62_000, cached_input: 2_100_000 },
    cost_usd: 4.96,
    is_cost_partial: false,
}

const meta = preview.meta({
    title: "Blocks/Issues/Issue spend",
    component: IssueSpend,
    args: { spend, isLoading: false, hasError: false, onRetry: fn() },
    decorators: [
        (Story) => (
            <div className="w-full max-w-72">
                <Story />
            </div>
        ),
    ],
})

export const CostKnown = meta.story({})
export const PartialCost = meta.story({
    args: {
        spend: {
            tokens: { input: 412_000, output: 38_000, cached_input: 1_200_000 },
            cost_usd: 3.12,
            is_cost_partial: true,
        },
    },
})
export const TokensOnly = meta.story({
    args: {
        spend: {
            tokens: { input: 520_000, output: 61_000, cached_input: 1_800_000 },
            cost_usd: null,
            is_cost_partial: false,
        },
    },
})
export const LargeNumbers = meta.story({
    args: {
        spend: {
            tokens: { input: 184_600_000, output: 12_400_000, cached_input: 2_431_000_000 },
            cost_usd: 1240.18,
            is_cost_partial: true,
        },
    },
})
export const Loading = meta.story({ args: { spend: null, isLoading: true } })
export const LoadError = meta.story({ args: { spend: null, hasError: true } })
