import { DateField } from "@denrei/kit/components/app/date-field"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { apiFormErrors } from "@denrei/kit/components/app/form"
import { RadioList } from "@denrei/kit/components/app/radio-list"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { FieldError } from "@denrei/kit/components/ui/field"
import { localToday } from "@denrei/kit/lib/dates"
import { useRef, useState } from "react"
import {
    type IssueRefData,
    type ReadinessReason,
    ReadinessReasons,
    type ReleaseData,
    ReleaseWarning,
    releaseLabel,
    UnfinishedIssues,
} from "./release-parts"

const DIALOG_WIDTH_PX = 480
const nameList = new Intl.ListFormat("en")

export type ReleaseDialogProps = {
    release: Pick<ReleaseData, "version" | "name">
    reasons: readonly ReadinessReason[]
    /** The issues of the release that are not finished. */
    unfinished: readonly IssueRefData[]
    /** The names of the apps that releasing marks live. */
    appsNotLive?: readonly string[]
    /** The next planned release; null when there is none to move to. */
    nextReleaseLabel: string | null
    isPending?: boolean
    /** The reasons are still loading, so a release now would skip the warning. */
    isChecking?: boolean
    /** The failed release request, if any. */
    error?: Error | null
    onOpenChange: (open: boolean) => void
    onRelease: (released_on: string, isMoving: boolean) => void
}

export function ReleaseDialog({
    release,
    reasons,
    unfinished,
    appsNotLive = [],
    nextReleaseLabel,
    isPending,
    isChecking,
    error,
    onOpenChange,
    onRelease,
}: ReleaseDialogProps) {
    const [releasedOn, setReleasedOn] = useState(localToday)
    const [choice, setChoice] = useState<"move" | "stay">("move")
    const releaseRef = useRef<HTMLButtonElement>(null)
    const errors = apiFormErrors(error, ["released_on", "move_unfinished_to"])
    const isMoving = choice === "move" && nextReleaseLabel !== null && unfinished.length > 0
    // The unfinished list below already names these.
    const warnings = unfinished.length > 0 ? reasons.filter((reason) => reason.kind !== "open_issue") : reasons

    return (
        <DialogShell
            open
            onOpenChange={onOpenChange}
            title={`Release ${releaseLabel(release)}`}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => !isChecking && onRelease(releasedOn, isMoving)}
            primary={{ label: isPending ? "Releasing…" : "Release", disabled: isPending, ref: releaseRef }}
            initialFocus={releaseRef}
        >
            <DateField
                label="Release date"
                value={releasedOn}
                onChange={(day) => setReleasedOn(day ?? localToday())}
                clearLabel="Reset to today"
                error={errors.fields.released_on}
            />
            {isChecking && (
                <p role="status" className="text-fg-tertiary text-meta">
                    Checking readiness…
                </p>
            )}
            {warnings.length > 0 && (
                <ReleaseWarning title="This release is not ready. You can still release it.">
                    <ReadinessReasons reasons={warnings} plain />
                </ReleaseWarning>
            )}
            {appsNotLive.length > 0 && (
                <ReleaseWarning title="Not live yet">
                    <p className="wrap-anywhere text-fg-secondary text-ui">
                        {nameList.format(appsNotLive)}. Releasing marks them live.
                    </p>
                </ReleaseWarning>
            )}
            {unfinished.length > 0 && (
                <Field group label="Unfinished issues">
                    <UnfinishedIssues issues={unfinished} />
                    {nextReleaseLabel ? (
                        <RadioList
                            label="Unfinished issues"
                            value={choice}
                            options={[
                                { value: "move", label: `Move to ${nextReleaseLabel}` },
                                { value: "stay", label: `Leave in ${releaseLabel(release)}` },
                            ]}
                            onChange={setChoice}
                        />
                    ) : (
                        <p className="text-fg-tertiary text-ui">
                            They stay in {releaseLabel(release)}, because no other release is planned.
                        </p>
                    )}
                    {errors.fields.move_unfinished_to && (
                        <FieldError className="text-meta">{errors.fields.move_unfinished_to}</FieldError>
                    )}
                </Field>
            )}
            {errors.form && <FieldError className="text-meta">{errors.form}</FieldError>}
        </DialogShell>
    )
}
