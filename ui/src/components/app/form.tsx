import { createFormHook, createFormHookContexts } from "@tanstack/react-form"
import type { ReactNode } from "react"
import { Button } from "@/components/ui/button"
import { FieldError } from "@/components/ui/field"
import { ApiError } from "@/lib/api"
import { TextField as AuthTextField, type TextFieldProps as AuthTextFieldProps } from "./auth-fields"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."

const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts()

type TextFieldProps = Pick<
    AuthTextFieldProps,
    "label" | "type" | "autoComplete" | "autoFocus" | "placeholder" | "spellCheck" | "prefix"
> & {
    description?: string
}

/** A labelled input bound to the form field around it, with the field's error (client or server) below. */
function TextField({ description, ...inputProps }: TextFieldProps) {
    const field = useFieldContext<string>()
    const [firstError] = field.state.meta.errors

    return (
        <AuthTextField
            {...inputProps}
            name={field.name}
            required
            value={field.state.value}
            hint={description}
            error={field.state.meta.isTouched && firstError !== undefined ? String(firstError) : undefined}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value)}
        />
    )
}

type FormProps = { children: ReactNode }

/**
 * The form element: Enter and the submit button run the form's submit, not the browser's. A submit starts from a clean
 * slate: the server's messages from the last one are cleared first, because TanStack Form blocks a submit while any
 * field still holds an error, and a server error leaves its field only when that field is edited.
 */
function Form({ children }: FormProps) {
    const form = useFormContext()
    return (
        // noValidate: the browser's own bubble would hide the form's messages.
        <form
            noValidate
            className="flex flex-col gap-3"
            onSubmit={(event) => {
                event.preventDefault()
                form.setErrorMap({ onSubmit: { fields: {} } })
                form.handleSubmit()
            }}
        >
            {children}
        </form>
    )
}

type SubmitButtonProps = { children: string }

/** The form's submit button; it waits while the request is in flight, and any error not tied to a field shows above. */
function SubmitButton({ children }: SubmitButtonProps) {
    const form = useFormContext()
    return (
        // Two subscriptions that select one value each: a selector that returns a new array would re-render the
        // button on every keystroke, because the store compares what it selects with `===`.
        <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
            {(formError) => (
                <>
                    {typeof formError === "string" && <FieldError>{formError}</FieldError>}
                    <form.Subscribe selector={(state) => state.isSubmitting}>
                        {(isSubmitting) => (
                            <Button type="submit" disabled={isSubmitting} className="w-full">
                                {children}
                            </Button>
                        )}
                    </form.Subscribe>
                </>
            )}
        </form.Subscribe>
    )
}

const { useAppForm } = createFormHook({
    fieldContext,
    formContext,
    fieldComponents: { TextField },
    formComponents: { Form, SubmitButton },
})

type ApiFormOptions<Values extends Record<string, string>> = {
    defaultValues: Values
    /** Sends the values and does what follows (navigate, show a notice). A rejected `ApiError` shows its messages. */
    submit: (values: Values) => Promise<unknown>
}

/** What the form shows for a failed submit: a 422's messages on their fields, anything else above the button. */
function toFormErrors(error: unknown): { form?: string; fields: Record<string, string> } {
    if (!(error instanceof ApiError)) return { form: NETWORK_ERROR_MESSAGE, fields: {} }
    return Object.keys(error.fields).length > 0 ? { fields: error.fields } : { form: error.message, fields: {} }
}

/** A TanStack form whose submit runs a request; the server's answer, not a copy of its rules, decides what is invalid. */
export function useApiForm<Values extends Record<string, string>>({ defaultValues, submit }: ApiFormOptions<Values>) {
    return useAppForm({
        defaultValues,
        onSubmit: async ({ value, formApi }) => {
            try {
                await submit(value)
            } catch (error) {
                formApi.setErrorMap({ onSubmit: toFormErrors(error) })
            }
        },
    })
}
