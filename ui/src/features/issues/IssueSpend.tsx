import { LoadedPropGroup } from "@denrei/kit/components/app/properties"
import { UsageRows } from "@/features/sessions"
import type { IssueSpendData } from "./issue-spend-data"

export type IssueSpendProps = {
    spend: IssueSpendData | null
    isLoading: boolean
    hasError: boolean
    onRetry: () => void
}

export function IssueSpend({ spend, ...group }: IssueSpendProps) {
    return (
        <LoadedPropGroup title="Spend" {...group}>
            {spend
                ? [
                      <div key="spend" className="flex flex-col gap-1 px-2 text-ui">
                          <dl className="flex flex-col gap-1">
                              <UsageRows
                                  tokens={spend.tokens}
                                  cost_usd={spend.cost_usd}
                                  isCostPartial={spend.is_cost_partial}
                              />
                          </dl>
                          {spend.is_cost_partial && (
                              <p className="text-fg-tertiary text-meta">Some sessions did not report a cost.</p>
                          )}
                      </div>,
                  ]
                : []}
        </LoadedPropGroup>
    )
}
