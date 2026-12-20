import { Pill } from "@denrei/kit/components/app/pills"
import { CalendarDays } from "lucide-react"
import { formatDay } from "@/lib/dates"
import { RELEASE_STAGE_LABEL, type ReleaseData, ReleaseStageIcon, releaseLabel } from "./release-parts"

export type ReleaseHeaderProps = { release: ReleaseData }

export function ReleaseHeader({ release }: ReleaseHeaderProps) {
    const { stage, target_date, released_on } = release
    const date =
        stage === "released" && released_on
            ? `Released ${formatDay(released_on)}`
            : target_date && `Target ${formatDay(target_date)}`

    return (
        <header className="flex flex-col gap-3">
            <h1 className="wrap-anywhere font-semibold text-doc-title text-fg-primary">{releaseLabel(release)}</h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-fg-secondary text-meta">
                <Pill icon={<ReleaseStageIcon stage={stage} />}>{RELEASE_STAGE_LABEL[stage]}</Pill>
                {date && (
                    <span className="tabular flex items-center gap-1.5">
                        <CalendarDays aria-hidden className="size-3.5 text-fg-tertiary" />
                        {date}
                    </span>
                )}
            </div>
        </header>
    )
}
