import type { useApiForm } from "@denrei/kit/components/app/form"
import { HuePicker } from "@denrei/kit/components/app/hue-picker"
import { InitialMark } from "@denrei/kit/components/app/initial-mark"
import { Field } from "@denrei/kit/components/app/settings/controls"
import { type RefObject, useRef } from "react"
import { KEY_PATTERN, MAX_KEY_LENGTH, MAX_NAME_LENGTH, sanitizeKey, suggestKey } from "./project-key"
import type { ProjectInput } from "./projects-data"

export type ProjectForm = ReturnType<typeof useApiForm<ProjectInput>>

export type ProjectFieldsProps = {
    form: ProjectForm
    keyHint: string
    deriveKeyFromName?: boolean
    nameRef?: RefObject<HTMLInputElement | null>
}

export function ProjectFields({ form, keyHint, deriveKeyFromName, nameRef }: ProjectFieldsProps) {
    const isKeyEdited = useRef(!deriveKeyFromName)

    return (
        <>
            <div className="flex items-end gap-3">
                <form.Subscribe selector={(state) => state.values}>
                    {({ name, hue }) => <InitialMark name={name || "?"} hue={hue} className="mb-2 size-6 text-ui" />}
                </form.Subscribe>
                <div className="min-w-0 flex-1">
                    <form.AppField
                        name="name"
                        validators={{ onChange: ({ value }) => (value.trim() ? undefined : "Enter a name") }}
                        listeners={{
                            onChange: ({ value }) => {
                                if (!isKeyEdited.current)
                                    form.setFieldValue("key", suggestKey(value), { dontRunListeners: true })
                            },
                        }}
                    >
                        {(field) => (
                            <field.TextField
                                label="Name"
                                placeholder="e.g. Payments"
                                maxLength={MAX_NAME_LENGTH}
                                ref={nameRef}
                            />
                        )}
                    </form.AppField>
                </div>
            </div>
            <form.AppField
                name="key"
                validators={{
                    onChange: ({ value }) =>
                        KEY_PATTERN.test(value) ? undefined : "2–5 letters or digits, starting with a letter",
                }}
                listeners={{
                    onChange: ({ value }) => {
                        isKeyEdited.current = true
                        form.setFieldValue("key", sanitizeKey(value), { dontRunListeners: true })
                    },
                }}
            >
                {(field) => (
                    <field.TextField
                        label="Key"
                        spellCheck={false}
                        description={`${keyHint} Up to ${MAX_KEY_LENGTH} letters or digits.`}
                    />
                )}
            </form.AppField>
            <form.AppField name="hue">
                {(field) => (
                    <Field label="Color" group>
                        <HuePicker value={field.state.value} onChange={field.handleChange} />
                    </Field>
                )}
            </form.AppField>
        </>
    )
}
