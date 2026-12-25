import { Chip, Pill } from "@denrei/kit/components/app/pills"
import { formatDay } from "@denrei/kit/lib/dates"
import { CalendarDays } from "lucide-react"
import type { ReactElement, ReactNode } from "react"
import { StatusIcon } from "@/features/issues"
import { type ReleaseData, releaseDate } from "./release-parts"

export type ReleaseHeaderProps = {
    release: ReleaseData
    wrapStatus?: (trigger: ReactElement) => ReactNode
}

export function ReleaseHeader({ release, wrapStatus }: ReleaseHeaderProps) {
    const { status } = release
    const date = releaseDate(release)
    const name = release.name?.trim()

    return (
        <header className="flex flex-col gap-3">
            <h1 className="wrap-anywhere text-doc-title text-fg-primary">
                <span className="tabular tracking-normal">{release.version}</span>
                {name && ` · ${name}`}
            </h1>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-fg-secondary text-meta">
                {wrapStatus ? (
                    wrapStatus(<Chip icon={<StatusIcon status={status} />} label={status.name} />)
                ) : (
                    <Pill
                        icon={
                            <span aria-hidden className="flex">
                                <StatusIcon status={status} />
                            </span>
                        }
                    >
                        {status.name}
                    </Pill>
                )}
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
