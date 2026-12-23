import { type PickerBaseProps, RecurrencePicker } from "@denrei/kit/components/app/pickers"
import { fromRRule, toRRule } from "@denrei/kit/lib/recurrence"
import { keepPreviousData, useQuery } from "@tanstack/react-query"
import { useMemo, useState } from "react"
import { useAuthAdapter } from "@/auth/adapter"
import { api, apiErrorMessage } from "@/lib/api"
import { useDebouncedValue } from "@/lib/use-debounced-value"

const PREVIEW_DEBOUNCE_MS = 250

type PreviewRequest = { recurrence: string; starts_on: string }

export type LoopRepeatPickerProps = PickerBaseProps & {
    workspace: string
    timeZone?: string
    recurrence: string
    startsOn: string
    savedRuns?: readonly string[]
    onChange: (change: PreviewRequest) => void
}

// Holds the preview state, so a change in the Repeat dialog re-renders only this picker.
export function LoopRepeatPicker({
    workspace,
    timeZone,
    recurrence,
    startsOn,
    savedRuns,
    onChange,
    ...picker
}: LoopRepeatPickerProps) {
    const { getToken } = useAuthAdapter()
    const [request, setRequest] = useState<PreviewRequest>()
    const debounced = useDebouncedValue(request, PREVIEW_DEBOUNCE_MS)
    const preview = useQuery({
        queryKey: ["loop-preview", workspace, timeZone, debounced],
        queryFn: () =>
            api<{ upcoming_runs: string[] }>(
                "POST",
                `/api/workspaces/${encodeURIComponent(workspace)}/loops/preview`,
                debounced,
                getToken,
            ),
        enabled: debounced !== undefined,
        placeholderData: keepPreviousData,
        retry: false,
    })
    const runs = (request && preview.data?.upcoming_runs) ?? savedRuns
    const isPreviewPending =
        request !== undefined && (request !== debounced || !preview.isSuccess || preview.isPlaceholderData)
    const upcomingRuns = useMemo(() => runs?.map((run) => new Date(run)), [runs])
    const value = useMemo(() => fromRRule(recurrence), [recurrence])

    if (!timeZone) return picker.children

    return (
        <RecurrencePicker
            {...picker}
            value={value}
            startsOn={startsOn}
            timeZone={timeZone}
            upcomingRuns={upcomingRuns}
            isPreviewPending={isPreviewPending}
            previewError={request && preview.error ? apiErrorMessage(preview.error) : undefined}
            onPreview={(draft) => setRequest(draft && { recurrence: toRRule(draft.value), starts_on: draft.startsOn })}
            onChange={(next, starts_on) => onChange({ recurrence: toRRule(next), starts_on })}
        />
    )
}
