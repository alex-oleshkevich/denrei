export type FileNameProps = { name: string }

export function FileName({ name }: FileNameProps) {
    const dot = name.lastIndexOf(".")
    const stem = dot > 0 ? name.slice(0, dot) : name
    const extension = dot > 0 ? name.slice(dot) : ""

    return (
        <span title={name} className="flex min-w-0">
            <span className="truncate">{stem}</span>
            <span className="shrink-0">{extension}</span>
        </span>
    )
}
