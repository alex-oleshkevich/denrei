import { File as FileIcon, FileText, Film, Link2 } from "lucide-react"
import { type KeyboardEvent, memo, useState } from "react"
import { safeUrl } from "../../lib/safe-url"
import { RowMenu, type RowMenuAction } from "./row-menu"

export type ReferenceRowKind = "image" | "pdf" | "video" | "html" | "link" | "file"

export type ReferenceRowActions = { rename?: () => void; remove?: () => void }

export type ReferenceRowProps = {
    name: string
    kind: ReferenceRowKind
    url?: string
    summary: string
    onPreview?: () => void
    /** Without a callback that part of the row is read-only. */
    onNameChange?: (name: string) => void
    onSummaryChange?: (summary: string) => void
    onRemove?: () => void
    /** The row has focus: a host offers its actions elsewhere too, such as in a command palette. */
    onActive?: (actions: ReferenceRowActions) => void
}

const KIND_ICONS = { pdf: FileText, video: Film, link: Link2, html: FileIcon, file: FileIcon, image: FileIcon }

const NAME_MAX_LENGTH = 255
const SUMMARY_MAX_LENGTH = 1000

type RowFieldProps = {
    label: string
    value: string
    maxLength: number
    onSave: (text: string) => void
    onClose: () => void
}

/** Blur and Enter save, Escape does not. */
function RowField({ label, value, maxLength, onSave, onClose }: RowFieldProps) {
    const onKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
        if (event.nativeEvent.isComposing || (event.key !== "Enter" && event.key !== "Escape")) return
        event.preventDefault()
        event.stopPropagation()
        if (event.key === "Escape") event.currentTarget.value = value
        const menu = event.currentTarget.closest("li")?.querySelector<HTMLElement>("[aria-haspopup=menu]")
        if (menu) menu.focus()
        else event.currentTarget.blur()
    }

    return (
        <input
            // biome-ignore lint/a11y/noAutofocus: the person just chose to edit this text
            autoFocus
            aria-label={label}
            defaultValue={value}
            maxLength={maxLength}
            onBlur={(event) => {
                const text = event.target.value.trim()
                if (text !== value) onSave(text)
                onClose()
            }}
            onKeyDown={onKeyDown}
            className="h-control w-full max-md:h-touch rounded-md border border-line-secondary bg-panel px-2 text-fg-primary text-ui outline-none focus:border-brand"
        />
    )
}

type SummaryProps = { name: string; summary: string; onChange?: (summary: string) => void }

function Summary({ name, summary, onChange }: SummaryProps) {
    const [isEditing, setEditing] = useState(false)
    if (!onChange) return summary && <p className="break-words text-fg-tertiary text-ui">{summary}</p>
    if (isEditing)
        return (
            <RowField
                label={`Summary of ${name}`}
                value={summary}
                maxLength={SUMMARY_MAX_LENGTH}
                onSave={onChange}
                onClose={() => setEditing(false)}
            />
        )
    return (
        <button
            type="button"
            title="Edit summary"
            onClick={() => setEditing(true)}
            className="press-row w-full break-words rounded-md text-left text-fg-tertiary text-ui hover:bg-hover max-md:min-h-touch"
        >
            {summary || "Add a summary"}
        </button>
    )
}

const TILE_CLASS =
    "grid h-10 w-14 max-md:h-control shrink-0 place-items-center overflow-hidden rounded-md border border-line-secondary bg-band text-fg-tertiary"

export const ReferenceRow = memo(function ReferenceRow({
    name,
    kind,
    url,
    summary,
    onPreview,
    onNameChange,
    onSummaryChange,
    onRemove,
    onActive,
}: ReferenceRowProps) {
    const [isRenaming, setRenaming] = useState(false)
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
        if (onNameChange)
            actions.push({ id: "rename", label: "Rename", movesFocus: true, onSelect: () => setRenaming(true) })
        if (onRemove)
            actions.push(
                { type: "separator", id: "separator" },
                { id: "remove", label: "Remove", destructive: true, movesFocus: true, onSelect: onRemove },
            )
        return actions
    }

    return (
        <li
            className="flex items-start gap-3 py-2"
            onFocus={
                onActive && (() => onActive({ rename: onNameChange && (() => setRenaming(true)), remove: onRemove }))
            }
        >
            {isPreviewed ? (
                <button
                    type="button"
                    aria-label={`Preview ${name}`}
                    onClick={onPreview}
                    className="press-shrink shrink-0 rounded-md"
                >
                    {thumb}
                </button>
            ) : link ? (
                <a
                    href={link}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`Open ${name}`}
                    className="press-shrink shrink-0 rounded-md"
                >
                    {thumb}
                </a>
            ) : (
                thumb
            )}
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                {isRenaming && onNameChange ? (
                    <RowField
                        label={`Name of ${name}`}
                        value={name}
                        maxLength={NAME_MAX_LENGTH}
                        onSave={(next) => next && onNameChange(next)}
                        onClose={() => setRenaming(false)}
                    />
                ) : isPreviewed ? (
                    <button
                        type="button"
                        onClick={onPreview}
                        className="press-row h-5 max-w-full self-start truncate rounded-md text-left text-fg-primary text-ui outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus"
                    >
                        {name}
                    </button>
                ) : (
                    <span className="h-5 truncate text-fg-primary text-ui">{name}</span>
                )}
                <Summary name={name} summary={summary} onChange={onSummaryChange} />
            </div>
            {(link || isPreviewed || onNameChange || onRemove) && (
                <RowMenu getActions={getActions} label={`Actions for ${name}`} />
            )}
        </li>
    )
})
