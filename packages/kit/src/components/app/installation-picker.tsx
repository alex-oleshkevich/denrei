import { Radio } from "@base-ui/react/radio"
import { RadioGroup } from "@base-ui/react/radio-group"
import type { ReactNode } from "react"

export type InstallationPickerProps = {
    installations: readonly { installation_id: string; account_name: string }[]
    value: string
    onChange: (installation_id: string) => void
    emptyAction?: ReactNode
}

export function InstallationPicker({ installations, value, onChange, emptyAction }: InstallationPickerProps) {
    if (installations.length === 0) {
        return (
            <div className="flex flex-col items-start gap-3">
                <p className="text-fg-secondary text-ui">
                    No account to connect. Install the app on an account you manage, or ask an organization owner to
                    approve your request.
                </p>
                {emptyAction}
            </div>
        )
    }

    return (
        <RadioGroup aria-label="Account" className="flex flex-col gap-2" value={value} onValueChange={onChange}>
            {installations.map(({ installation_id, account_name }) => (
                <Radio.Root
                    key={installation_id}
                    value={installation_id}
                    className="flex min-h-11 items-center gap-2.5 rounded-card border border-line-secondary px-3 py-2 text-left text-fg-primary text-ui outline-none hover:bg-band focus-visible:ring-2 focus-visible:ring-focus data-checked:border-brand data-checked:bg-band"
                >
                    <span
                        aria-hidden
                        className="grid size-4 shrink-0 place-items-center rounded-full border border-fg-secondary"
                    >
                        <Radio.Indicator className="size-2 rounded-full bg-brand" />
                    </span>
                    <span className="min-w-0 wrap-anywhere">{account_name}</span>
                </Radio.Root>
            ))}
        </RadioGroup>
    )
}
