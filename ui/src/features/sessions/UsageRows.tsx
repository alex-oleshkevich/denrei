import type { ReactNode } from "react"
import type { SessionSummary } from "./sessions-data"
import { costText, tokens } from "./usage-format"

export type UsageRowProps = { term: string; children: ReactNode }

export const UsageRow = ({ term, children }: UsageRowProps) => (
    <div className="flex justify-between gap-3">
        <dt className="text-fg-secondary">{term}</dt>
        <dd className="tabular text-right text-fg-primary">{children}</dd>
    </div>
)

export type UsageRowsProps = Pick<SessionSummary, "tokens" | "cost_usd"> & { isCostPartial?: boolean }

/** The token and cost rows of a `dl`. */
export function UsageRows({ tokens: tokenUsage, cost_usd, isCostPartial }: UsageRowsProps) {
    return (
        <>
            {tokenUsage && (
                <>
                    <UsageRow term="Tokens">
                        {tokens(tokenUsage.input)} in, {tokens(tokenUsage.output)} out
                    </UsageRow>
                    <UsageRow term="Cached">{tokens(tokenUsage.cached_input)}</UsageRow>
                </>
            )}
            {cost_usd !== null && (
                <UsageRow term="Cost at API prices">
                    {costText(cost_usd)}
                    {isCostPartial && "+"}
                </UsageRow>
            )}
        </>
    )
}
