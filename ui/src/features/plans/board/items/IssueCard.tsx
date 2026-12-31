import type { Hue } from "@denrei/kit/components/app/initial-mark"
import { HueDot, Pill } from "@denrei/kit/components/app/pills"
import { cn } from "@denrei/kit/lib/utils"
import { StatusIcon } from "@/features/issues"
import { PLAN_TITLE_MAX_LENGTH } from "../../PlanRow"
import type { PlanIssue } from "../../plans-data"
import { InlineText } from "./InlineText"
import { hueStyle } from "./item-style"

export type IssueCardProps = {
    issue: PlanIssue
    epicTitle: string
    hue: Hue
    isSelected: boolean
}

/** An issue of the plan. A draft has a dashed border, and one for later is quieter. */
export function IssueCard({
    issue: { plan_item_id, title, is_later, issue },
    epicTitle,
    hue,
    isSelected,
}: IssueCardProps) {
    return (
        <div
            title={title}
            className={cn(
                "flex min-w-0 flex-1 flex-col gap-1.5 rounded-card border bg-card p-3",
                "border-line-primary border-l-(--item-hue) border-l-4",
                issue ? "shadow-card" : "border-dashed [border-left-style:solid]",
                isSelected && "ring-2 ring-focus",
            )}
            style={hueStyle(hue)}
        >
            <span className="flex min-w-0 items-center gap-1.5 text-fg-tertiary text-meta">
                {issue ? (
                    <>
                        <StatusIcon status={issue.status} />
                        <span className="shrink-0">{issue.key}</span>
                    </>
                ) : (
                    <HueDot hue={hue} />
                )}
                <span className="min-w-0 flex-1 truncate" title={epicTitle}>
                    {epicTitle}
                </span>
                {is_later && <Pill>Later</Pill>}
            </span>
            <InlineText
                id={plan_item_id}
                text={title}
                label="Issue title"
                maxLength={PLAN_TITLE_MAX_LENGTH}
                className={cn(
                    "text-ui [&:is(span)]:line-clamp-2",
                    is_later ? "text-fg-tertiary" : "font-medium text-fg-primary",
                )}
            />
        </div>
    )
}
