import { RadioList } from "@denrei/kit/components/app/radio-list"
import { Field } from "@denrei/kit/components/app/settings/controls"

export type DeliveryPreset = "web" | "store"

export type DeliveryPresetFieldProps = { value: DeliveryPreset; onChange: (preset: DeliveryPreset) => void }

export function DeliveryPresetField({ value, onChange }: DeliveryPresetFieldProps) {
    return (
        <Field group label="Delivery statuses" hint="You can change them later in the settings of the app.">
            <RadioList
                label="Delivery statuses"
                value={value}
                options={[
                    { value: "web", label: "Web or server", description: "Pending, Deploying, Deployed, Failed" },
                    {
                        value: "store",
                        label: "App store",
                        description: "Pending, Submitted, In review, Approved, Released, Rejected",
                    },
                ]}
                onChange={onChange}
            />
        </Field>
    )
}
