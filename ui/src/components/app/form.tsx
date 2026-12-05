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

/** TanStack Form blocks a submit while a field holds an error, so a submit first clears the server's messages. */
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

function SubmitButton({ children }: SubmitButtonProps) {
    const form = useFormContext()
    return (
        // Two subscriptions that select one value each: a selector returning a new array would re-render on every keystroke.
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
    submit: (values: Values) => Promise<unknown>
}

function toFormErrors(error: unknown): { form?: string; fields: Record<string, string> } {
    if (!(error instanceof ApiError)) return { form: NETWORK_ERROR_MESSAGE, fields: {} }
    return Object.keys(error.fields).length > 0 ? { fields: error.fields } : { form: error.message, fields: {} }
}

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
