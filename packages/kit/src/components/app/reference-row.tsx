import { File as FileIcon, FileText, Film, Link2 } from "lucide-react"
import { type KeyboardEvent, memo, useState } from "react"
import { safeUrl } from "../../lib/safe-url"
import { RowMenu, type RowMenuAction } from "./row-menu"

export type ReferenceRowKind = "image" | "pdf" | "video" | "html" | "link" | "file"

export type ReferenceRowProps = {
    name: string
    kind: ReferenceRowKind
    url?: string
    summary: string
    onPreview?: () => void
    onSummaryChange: (summary: string) => void
    onRemove: () => void
}

const KIND_ICONS = { pdf: FileText, video: Film, link: Link2, html: FileIcon, file: FileIcon, image: FileIcon }

type SummaryEditProps = { name: string; summary: string; onChange: (summary: string) => void }

function SummaryEdit({ name, summary, onChange }: SummaryEditProps) {
    const [draft, setDraft] = useState<string>()

    const commit = () => {
        if (draft !== undefined && draft.trim() !== summary) onChange(draft.trim())
        setDraft(undefined)
    }
    const onKeyDown = (event: KeyboardEvent) => {
        if (event.key === "Enter") commit()
        if (event.key === "Escape") {
            event.stopPropagation()
            setDraft(undefined)
        }
    }

    if (draft !== undefined)
        return (
            <input
                // biome-ignore lint/a11y/noAutofocus: the person just chose to edit the summary
                autoFocus
                aria-label={`Summary of ${name}`}
                value={draft}
                maxLength={1000}
                onChange={(event) => setDraft(event.target.value)}
                onBlur={commit}
                onKeyDown={onKeyDown}
                className="h-control w-full rounded-md border border-line-secondary bg-panel px-2 text-fg-primary text-ui outline-none focus:border-brand"
            />
        )
    return (
        <button
            type="button"
            title="Edit summary"
            onClick={() => setDraft(summary)}
            className="w-full break-words rounded-md text-left text-fg-tertiary text-ui hover:bg-hover"
        >
            {summary || "Add a summary"}
        </button>
    )
}

const TILE_CLASS =
    "grid h-10 w-14 shrink-0 place-items-center overflow-hidden rounded-md border border-line-secondary bg-band text-fg-tertiary"

export const ReferenceRow = memo(function ReferenceRow({
    name,
    kind,
    url,
    summary,
    onPreview,
    onSummaryChange,
    onRemove,
}: ReferenceRowProps) {
    const Icon = KIND_ICONS[kind]
    const link = safeUrl(url)
    const isPreviewed = kind === "image" && url !== undefined && onPreview !== undefined
    const thumb = (
        <span className={TILE_CLASS}>
            {kind === "image" && url ? (
                <img src={url} alt="" className="size-full object-cover" />
            ) : (
                <Icon className="size-4" />
            )}
        </span>
    )

    const getActions = (): RowMenuAction[] => {
        const actions: RowMenuAction[] = []
        if (isPreviewed || link)
            actions.push({
                id: "open",
                label: isPreviewed ? "Preview" : "Open",
                onSelect: () => (isPreviewed ? onPreview() : window.open(link, "_blank", "noopener")),
            })
        if (link && kind !== "link")
            actions.push({
                id: "download",
                label: "Download",
                onSelect: () => {
                    const anchor = document.createElement("a")
                    anchor.href = link
                    anchor.download = name
                    anchor.click()
                },
            })
        actions.push(
            { type: "separator", id: "separator" },
            { id: "remove", label: "Remove", destructive: true, onSelect: onRemove },
        )
        return actions
    }

    return (
        <li className="flex items-start gap-3 py-2">
            {isPreviewed ? (
                <button
                    type="button"
                    aria-label={`Preview ${name}`}
                    onClick={onPreview}
                    className="shrink-0 rounded-md"
                >
                    {thumb}
                </button>
            ) : link ? (
                <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${name}`}
                    className="shrink-0 rounded-md"
                >
                    {thumb}
                </a>
            ) : (
                thumb
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {isPreviewed ? (
                    <button
                        type="button"
                        onClick={onPreview}
                        className="h-5 max-w-full self-start truncate rounded-md text-left text-fg-primary text-ui outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        {name}
                    </button>
                ) : (
                    <span className="h-5 truncate text-fg-primary text-ui">{name}</span>
                )}
                <SummaryEdit name={name} summary={summary} onChange={onSummaryChange} />
            </div>
            <RowMenu getActions={getActions} label={`Actions for ${name}`} />
        </li>
    )
})
