import type { ReactNode } from "react"
import { RadioList } from "./radio-list"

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
        <RadioList
            label="Account"
            value={value}
            options={installations.map(({ installation_id, account_name }) => ({
                value: installation_id,
                label: account_name,
            }))}
            onChange={onChange}
        />
    )
}
