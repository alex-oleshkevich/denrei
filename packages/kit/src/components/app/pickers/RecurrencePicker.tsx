import { memo, useState } from "react"
import { fromRRule, type Recurrence, recurrencePresets, toRRule } from "../../../lib/recurrence"
import { RecurrenceDialog } from "../recurrence-dialog"
import { type PickerBaseProps, PickerList, PickerPopover, usePickerOpen } from "./PickerList"

type RecurrenceDraft = { value: Recurrence; startsOn: string }

export type RecurrencePickerProps = Omit<PickerBaseProps, "title"> & {
    value: Recurrence
    startsOn: string
    onChange: (value: Recurrence, startsOn: string) => void
    upcomingRuns?: Date[]
    isPreviewPending?: boolean
    previewError?: string
    onPreview: (draft?: RecurrenceDraft) => void
    timeZone: string
}

const CUSTOM = "custom"

const presetOptions = recurrencePresets.map((preset) => ({ value: toRRule(preset.recurrence), label: preset.label }))

export const RecurrencePicker = memo(function RecurrencePicker({
    value,
    startsOn,
    onChange,
    upcomingRuns,
    isPreviewPending,
    previewError,
    onPreview,
    timeZone,
    children,
    open,
    onOpenChange,
    align,
    side,
}: RecurrencePickerProps) {
    const [isOpen, setOpen] = usePickerOpen(open, onOpenChange)
    const [dialogOpen, setDialogOpen] = useState(false)
    const rule = toRRule(value)
    const current = presetOptions.some((option) => option.value === rule) ? rule : CUSTOM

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
                align={align}
                side={side}
                title="Repeat"
                className="w-72"
                trigger={children}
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
                isPreviewPending={isPreviewPending}
                previewError={previewError}
                onPreview={(draft, draftStartsOn) => onPreview({ value: draft, startsOn: draftStartsOn })}
                timeZone={timeZone}
            />
        </>
    )
})
