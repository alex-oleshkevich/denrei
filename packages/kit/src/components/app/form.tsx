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
    "label" | "type" | "autoComplete" | "autoFocus" | "placeholder" | "spellCheck" | "prefix" | "maxLength" | "ref"
> & {
    description?: string
}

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

type SubmittableForm = Pick<ReturnType<typeof useFormContext>, "setErrorMap" | "handleSubmit">

/** TanStack Form blocks a submit while a field holds an error, so a submit first clears the server's messages. */
export function submitApiForm(form: SubmittableForm) {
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

type FieldMeta = { errors: unknown[] }
type FieldServerErrorProps = { name: string }

function FieldServerError({ name }: FieldServerErrorProps) {
    const form = useFormContext()
    return (
        <form.Subscribe
            selector={(state) => (state.fieldMeta as Record<string, FieldMeta | undefined>)[name]?.errors[0]}
        >
            {(message) => message !== undefined && <FieldError>{String(message)}</FieldError>}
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
    formComponents: { Form, FormError, FieldServerError, SubmitButton },
})

export type ApiFormInitialState = { isSubmitting?: boolean; fieldErrors?: Record<string, string> }

type ApiFormOptions<Values extends Record<string, string>> = {
    defaultValues: Values
    submit: (values: Values) => Promise<unknown>
    /** A state to show from the first frame, such as a submit in flight or the server's field errors. */
    initialState?: ApiFormInitialState
}

function toFormErrors(error: unknown): { form?: string; fields: Record<string, string> } {
    if (!(error instanceof ApiError)) return { form: NETWORK_ERROR_MESSAGE, fields: {} }
    return Object.keys(error.fields).length > 0 ? { fields: error.fields } : { form: error.message, fields: {} }
}

export function useApiForm<Values extends Record<string, string>>({
    defaultValues,
    submit,
    initialState,
}: ApiFormOptions<Values>) {
    const fieldErrors = initialState?.fieldErrors
    return useAppForm({
        defaultValues,
        defaultState: { isSubmitting: initialState?.isSubmitting },
        validators: { onMount: () => fieldErrors && { fields: fieldErrors } },
        onSubmit: async ({ value, formApi }) => {
            try {
                await submit(value)
            } catch (error) {
                formApi.setErrorMap({ onSubmit: toFormErrors(error) })
            }
        },
    })
}
