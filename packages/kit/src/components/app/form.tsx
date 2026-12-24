import { createFormHook, createFormHookContexts } from "@tanstack/react-form"
import type { ReactNode } from "react"
import { ApiError } from "../../lib/api-error"
import { Button } from "../ui/button"
import { FieldError } from "../ui/field"
import { TextField as AuthTextField, type TextFieldProps as AuthTextFieldProps } from "./auth-fields"

const NETWORK_ERROR_MESSAGE = "Could not reach the server. Try again."

const { fieldContext, formContext, useFieldContext, useFormContext } = createFormHookContexts()

type TextFieldProps = Pick<
    AuthTextFieldProps,
    | "label"
    | "type"
    | "autoComplete"
    | "autoFocus"
    | "placeholder"
    | "spellCheck"
    | "prefix"
    | "maxLength"
    | "ref"
    | "autoCapitalize"
    | "autoCorrect"
> & {
    description?: string
    required?: boolean
}

function TextField({ description, required = true, ...inputProps }: TextFieldProps) {
    const field = useFieldContext<string>()
    const [firstError] = field.state.meta.errors

    return (
        <AuthTextField
            spellCheck={inputProps.type === "email" ? false : undefined}
            {...inputProps}
            name={field.name}
            required={required}
            value={field.state.value}
            hint={description}
            error={field.state.meta.isTouched && firstError !== undefined ? String(firstError) : undefined}
            onBlur={field.handleBlur}
            onChange={(event) => field.handleChange(event.target.value)}
        />
    )
}

type SubmittableForm = Pick<ReturnType<typeof useFormContext>, "setErrorMap" | "handleSubmit"> & {
    state: { isSubmitting: boolean }
}

/** TanStack Form blocks a submit while a field holds an error, so a submit first clears the server's messages. */
export function submitApiForm(form: SubmittableForm) {
    // A second press can come before the button turns disabled.
    if (form.state.isSubmitting) return
    form.setErrorMap({ onSubmit: { fields: {} } })
    void form.handleSubmit()
}

type FormProps = { children: ReactNode }

function Form({ children }: FormProps) {
    const form = useFormContext()
    return (
        // noValidate: the browser's own bubble would hide the form's messages.
        <form
            noValidate
            className="flex flex-col gap-3"
            onSubmit={(event) => {
                event.preventDefault()
                submitApiForm(form)
            }}
        >
            {children}
        </form>
    )
}

function FormError() {
    const form = useFormContext()
    return (
        <form.Subscribe selector={(state) => state.errorMap.onSubmit}>
            {(formError) => typeof formError === "string" && <FieldError>{formError}</FieldError>}
        </form.Subscribe>
    )
}

type SubmitButtonProps = { children: string }

function SubmitButton({ children }: SubmitButtonProps) {
    const form = useFormContext()
    return (
        <>
            <FormError />
            <form.Subscribe selector={(state) => state.isSubmitting}>
                {(isSubmitting) => (
                    <Button type="submit" disabled={isSubmitting} className="w-full">
                        {children}
                    </Button>
                )}
            </form.Subscribe>
        </>
    )
}

const { useAppForm } = createFormHook({
    fieldContext,
    formContext,
    fieldComponents: { TextField },
    formComponents: { Form, FormError, SubmitButton },
})

type ApiFormOptions<Values extends Record<string, string>> = {
    defaultValues: Values
    submit: (values: Values) => Promise<unknown>
}

/**
 * Splits a failed request into the message for the whole form and the messages for its fields.
 * A message for a field outside `fieldNames` goes to the form, so no error is lost.
 */
export function apiFormErrors(
    error: unknown,
    fieldNames?: readonly string[],
): { form?: string; fields: Record<string, string> } {
    if (!error) return { fields: {} }
    if (!(error instanceof ApiError)) return { form: NETWORK_ERROR_MESSAGE, fields: {} }

    const fields: Record<string, string> = {}
    const formMessages: string[] = []
    for (const [name, message] of Object.entries(error.fields)) {
        if (!fieldNames || fieldNames.includes(name)) fields[name] = message
        else formMessages.push(message)
    }
    if (Object.keys(error.fields).length === 0) formMessages.push(error.message)
    return formMessages.length > 0 ? { form: formMessages.join(" "), fields } : { fields }
}

export function useApiForm<Values extends Record<string, string>>({ defaultValues, submit }: ApiFormOptions<Values>) {
    return useAppForm({
        defaultValues,
        onSubmit: async ({ value, formApi }) => {
            try {
                await submit(value)
            } catch (error) {
                formApi.setErrorMap({ onSubmit: apiFormErrors(error) })
            }
        },
    })
}

type ApiForm<Values extends Record<string, string>> = ReturnType<typeof useApiForm<Values>>

type FieldServerErrorProps<Values extends Record<string, string>> = {
    form: ApiForm<Values>
    name: keyof Values & string
}

export function FieldServerError<Values extends Record<string, string>>({ form, name }: FieldServerErrorProps<Values>) {
    return (
        <form.Subscribe selector={(state) => state.fieldMeta[name]?.errors[0]}>
            {(message) => message !== undefined && <FieldError>{String(message)}</FieldError>}
        </form.Subscribe>
    )
}
