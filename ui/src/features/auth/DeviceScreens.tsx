import { useApiForm } from "@denrei/kit/components/app/form"
import { Pill } from "@denrei/kit/components/app/pills"
import { buttonVariants } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { TriangleAlert } from "lucide-react"
import { AuthLayout } from "@/layouts/AuthLayout"

type DeviceCodeScreenProps = {
    onSubmit: (userCode: string) => Promise<unknown>
}

type DeviceDoneScreenProps = {
    allowed: boolean
}

export function DeviceCodeScreen({ onSubmit }: DeviceCodeScreenProps) {
    const form = useApiForm({ defaultValues: { user_code: "" }, submit: ({ user_code }) => onSubmit(user_code) })

    return (
        <AuthLayout title="Connect a device" description="Enter the code your terminal shows.">
            <Pill icon={<TriangleAlert className="text-hue-amber-solid" />}>
                Only enter a code you started yourself
            </Pill>
            <form.AppForm>
                <form.Form>
                    <form.AppField name="user_code">
                        {(field) => (
                            <field.TextField
                                label="Code"
                                placeholder="XXXX-XXXX"
                                autoComplete="off"
                                autoCapitalize="characters"
                                autoCorrect="off"
                                spellCheck={false}
                                autoFocus
                            />
                        )}
                    </form.AppField>
                    <form.SubmitButton>Continue</form.SubmitButton>
                </form.Form>
            </form.AppForm>
        </AuthLayout>
    )
}

export function DeviceDoneScreen({ allowed }: DeviceDoneScreenProps) {
    return (
        <AuthLayout
            title={allowed ? "Device connected" : "Request denied"}
            description={allowed ? "You can go back to your terminal." : "The device was not connected."}
        >
            <Link to="/" className={buttonVariants({ variant: "outline", size: "lg" })}>
                Go to Denrei
            </Link>
        </AuthLayout>
    )
}
