import { ChevronDown } from "lucide-react"
import { memo, type ReactElement, useState } from "react"
import {
    describeRecurrence,
    formatRunTime,
    fromRRule,
    type Recurrence,
    recurrencePresets,
    toRRule,
} from "../../../lib/recurrence"
import { cn } from "../../../lib/utils"
import { RecurrenceDialog } from "../recurrence-dialog"
import { selectTriggerClass } from "../settings/select"
import { PickerList, PickerPopover, usePickerOpen } from "./PickerList"

export type RecurrenceDraft = { value: Recurrence; startsOn: string }

export type RecurrencePickerProps = {
    value: Recurrence
    startsOn: string
    onChange: (value: Recurrence, startsOn: string) => void
    upcomingRuns?: Date[]
    previewError?: string
    showsNextRun?: boolean
    onPreview: (draft?: RecurrenceDraft) => void
    timeZone: string
    disabled?: boolean
    open?: boolean
    onOpenChange?: (open: boolean) => void
    /** Replaces the default select-style trigger. */
    children?: ReactElement
}

const CUSTOM = "custom"

const presetOptions = recurrencePresets.map((preset) => ({ value: toRRule(preset.recurrence), label: preset.label }))

export const RecurrencePicker = memo(function RecurrencePicker({
    value,
    startsOn,
    onChange,
    upcomingRuns,
    previewError,
    showsNextRun = true,
    onPreview,
    timeZone,
    disabled,
    open,
    onOpenChange,
    children,
}: RecurrencePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const [dialogOpen, setDialogOpen] = useState(false)
    const rule = toRRule(value)
    const summary = describeRecurrence(value)
    const current = presetOptions.some((option) => option.value === rule) ? rule : CUSTOM
    const nextRun = showsNextRun ? upcomingRuns?.[0] : undefined

    const select = (option: string) => {
        setOpen(false)
        if (option === CUSTOM) {
            setDialogOpen(true)
            if (!upcomingRuns) onPreview({ value, startsOn })
        } else if (option !== rule) onChange(fromRRule(option), startsOn)
    }
    const changeDialogOpen = (next: boolean) => {
        setDialogOpen(next)
        if (!next) onPreview()
    }
    const save = (next: Recurrence, nextStartsOn: string) => {
        changeDialogOpen(false)
        onChange(next, nextStartsOn)
    }

    return (
        <>
            <PickerPopover
                open={isOpen}
                onOpenChange={setOpen}
                className="w-72"
                trigger={
                    children ?? (
                        <button
                            type="button"
                            disabled={disabled}
                            title={summary}
                            className={cn(selectTriggerClass, "disabled:bg-transparent")}
                        >
                            <span className="sr-only">Repeat: </span>
                            <span className="truncate">{summary}</span>
                            {nextRun && (
                                <span className="@max-md/panel:hidden shrink-0 text-fg-tertiary text-meta tabular-nums">
                                    Next {formatRunTime(nextRun, timeZone)}
                                </span>
                            )}
                            {!disabled && (
                                <ChevronDown aria-hidden className="ml-auto size-3 shrink-0 text-fg-tertiary" />
                            )}
                        </button>
                    )
                }
            >
                <PickerList
                    searchable={false}
                    options={[...presetOptions, { value: CUSTOM, label: "Custom…" }]}
                    isSelected={(option) => option === current}
                    onSelect={select}
                    placeholder="Repeat"
                />
            </PickerPopover>
            <RecurrenceDialog
                open={dialogOpen}
                onOpenChange={changeDialogOpen}
                value={value}
                startsOn={startsOn}
                onSave={save}
                upcomingRuns={upcomingRuns}
                previewError={previewError}
                onPreview={(draft, draftStartsOn) => onPreview({ value: draft, startsOn: draftStartsOn })}
                timeZone={timeZone}
            />
        </>
    )
})
