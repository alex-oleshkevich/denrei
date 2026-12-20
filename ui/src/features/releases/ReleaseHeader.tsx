import { Pill } from "@denrei/kit/components/app/pills"
import { formatDay } from "@denrei/kit/lib/dates"
import { CalendarDays } from "lucide-react"
import { StatusIcon } from "@/features/issues"
import { RELEASE_STAGE, type ReleaseData, releaseDate } from "./release-parts"

export type ReleaseHeaderProps = { release: ReleaseData }

export function ReleaseHeader({ release }: ReleaseHeaderProps) {
    const stage = RELEASE_STAGE[release.stage]
    const date = releaseDate(release)
    const name = release.name?.trim()

    return (
        <header className="flex flex-col gap-3">
            <h1 className="wrap-anywhere font-semibold text-doc-title text-fg-primary">
                <span className="tabular tracking-normal">{release.version}</span>
                {name && ` · ${name}`}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-fg-secondary text-meta">
                <Pill
                    icon={
                        <span aria-hidden className="flex">
                            <StatusIcon status={stage} />
                        </span>
                    }
                >
                    {stage.name}
                </Pill>
                {date && (
                    <span className="tabular flex items-center gap-1.5">
                        <CalendarDays aria-hidden className="size-3.5 text-fg-tertiary" />
                        {date.label} {formatDay(date.day)}
                    </span>
                )}
            </div>
        </header>
    )
}
