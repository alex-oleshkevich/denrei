const PERCENT = 100

export type BarChartBar = { label: string; value: number }

export type BarChartProps = {
    title: string
    bars: readonly BarChartBar[]
    formatValue?: (value: number) => string
}

export function BarChart({ title, bars, formatValue = String }: BarChartProps) {
    const max = Math.max(1, ...bars.map(({ value }) => value))

    return (
        <figure className="flex flex-col gap-1.5">
            <figcaption className="text-pretty font-medium text-fg-primary text-ui">{title}</figcaption>
            <ul
                aria-label={title}
                className="flex h-36 w-fit max-w-full items-end gap-0.5 border-line-primary border-b pt-7"
            >
                {bars.map(({ label, value }) => {
                    const height = (value / max) * PERCENT
                    return (
                        <li
                            key={label}
                            // biome-ignore lint/a11y/noNoninteractiveTabindex: a bar shows its value on focus
                            tabIndex={0}
                            aria-label={`${label}: ${formatValue(value)}`}
                            className="group relative flex h-full w-12 min-w-0 items-end rounded-t-sm outline-none focus-visible:ring-2 focus-visible:ring-focus"
                        >
                            <span
                                aria-hidden
                                style={{ bottom: `calc(${height}% + 0.25rem)` }}
                                className="pointer-events-none absolute left-1/2 z-10 -translate-x-1/2 whitespace-nowrap rounded-md bg-popover px-1.5 py-0.5 text-fg-primary text-meta tabular-nums hidden shadow-high ring-1 ring-line-primary group-hover:block group-focus-visible:block"
                            >
                                {label}: {formatValue(value)}
                            </span>
                            <span
                                aria-hidden
                                style={{ height: `${height}%` }}
                                className="w-full rounded-t-sm bg-primary group-hover:bg-primary/80"
                            />
                        </li>
                    )
                })}
            </ul>
            <div aria-hidden className="flex w-fit max-w-full gap-0.5">
                {bars.map(({ label }) => (
                    <span key={label} className="w-12 min-w-0 truncate text-center text-fg-tertiary text-meta">
                        {label}
                    </span>
                ))}
            </div>
        </figure>
    )
}
