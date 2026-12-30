import { TextField } from "@denrei/kit/components/app/auth-fields"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { FieldError } from "@denrei/kit/components/ui/field"
import { ApiError } from "@denrei/kit/lib/api-error"
import { type ReactNode, useRef, useState } from "react"
import { apiErrorMessage } from "@/lib/api"

const DIALOG_WIDTH_PX = 480

export type StatusNameDialogProps = {
    title: string
    submitLabel: string
    name?: string
    takenNames: readonly string[]
    /** A refused save to show when the dialog opens. */
    defaultFailure?: unknown
    onSubmit: (name: string) => Promise<unknown>
    onClose: () => void
}

export function StatusNameDialog({
    title,
    submitLabel,
    name: savedName = "",
    takenNames,
    defaultFailure,
    onSubmit,
    onClose,
}: StatusNameDialogProps) {
    const nameRef = useRef<HTMLInputElement>(null)
    const problemOf = (name: string) => {
        const wanted = name.trim().toLowerCase()
        if (!wanted) return "empty"
        return takenNames.some((taken) => taken !== savedName && taken.toLowerCase() === wanted) ? "taken" : undefined
    }
    const [problem, setProblem] = useState(() => problemOf(savedName))
    const [failure, setFailure] = useState(defaultFailure)
    const [isSaving, setSaving] = useState(false)

    const submit = async () => {
        setSaving(true)
        setFailure(undefined)
        try {
            await onSubmit(nameRef.current?.value.trim() ?? "")
            onClose()
        } catch (error) {
            setFailure(error)
            setSaving(false)
        }
    }

    let error: string | undefined
    if (failure) error = apiErrorMessage(failure, "name")
    else if (problem === "taken") error = "Another status already has this name."

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title={title}
            width={DIALOG_WIDTH_PX}
            onSubmit={() => void submit()}
            primary={{ label: submitLabel, disabled: problem !== undefined || isSaving }}
            initialFocus={nameRef}
        >
            <TextField
                ref={nameRef}
                label="Name"
                defaultValue={savedName}
                onChange={(event) => {
                    setProblem(problemOf(event.target.value))
                    setFailure(undefined)
                }}
                autoComplete="off"
                error={error}
                required
            />
        </DialogShell>
    )
}

export type DeleteStatusDialogProps = {
    name: string
    itemsName: string
    replacements: readonly { id: string; name: string; icon: ReactNode }[]
    /** A refused delete to show when the dialog opens. */
    defaultFailure?: unknown
    onDelete: (move_to?: string) => Promise<unknown>
    onClose: () => void
}

// The server alone knows if the status is in use: it then refuses on `move_to`.
const isInUseRefusal = (failure: unknown) => failure instanceof ApiError && failure.fields.move_to !== undefined

export function DeleteStatusDialog({
    name,
    itemsName,
    replacements,
    defaultFailure,
    onDelete,
    onClose,
}: DeleteStatusDialogProps) {
    const [failure, setFailure] = useState(defaultFailure)
    const [isInUse, setInUse] = useState(() => isInUseRefusal(defaultFailure))
    const [isSaving, setSaving] = useState(false)
    const [chosen, setChosen] = useState<string>()
    const target = replacements.find(({ id }) => id === chosen) ?? replacements[0]

    const submit = async () => {
        setSaving(true)
        setFailure(undefined)
        try {
            await onDelete(isInUse ? target?.id : undefined)
            onClose()
        } catch (error) {
            setFailure(error)
            if (isInUseRefusal(error)) setInUse(true)
            setSaving(false)
        }
    }

    return (
        <DialogShell
            open
            onOpenChange={(open) => !open && onClose()}
            title="Delete status"
            compact
            width={DIALOG_WIDTH_PX}
            onSubmit={() => void submit()}
            primary={{ label: "Delete status", tone: "danger", disabled: isSaving }}
        >
            <p className="wrap-anywhere">Delete “{name}”?</p>
            {isInUse && (
                <Field group label={`Move its ${itemsName} to`}>
                    <OptionSelect
                        label={`Move its ${itemsName} to`}
                        value={target?.id ?? ""}
                        options={replacements.map(({ id, name, icon }) => ({ value: id, label: name, icon }))}
                        onChange={setChosen}
                    />
                </Field>
            )}
            {failure !== undefined && <FieldError>{apiErrorMessage(failure, "move_to")}</FieldError>}
        </DialogShell>
    )
}
