import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { ConnectFlow } from "./connect-flow"
import { InstallationPicker } from "./installation-picker"

const meta = preview.meta({
    title: "Components/Installation Picker",
    component: InstallationPicker,
    tags: ["autodocs"],
    args: {
        installations: [
            { installation_id: "41", account: "northstar-labs" },
            { installation_id: "42", account: "jordan-lee" },
        ],
        value: "",
        onChange: fn(),
    },
})

export const ChooseAccount = meta.story({
    render: function ChooseAccount(args) {
        const [value, setValue] = useState(args.value)
        return (
            <ConnectFlow
                state="choose"
                title="Choose a GitHub account"
                description="Choose the account with the installation you want to connect."
                actions={<Button disabled={!value}>Connect account</Button>}
            >
                <InstallationPicker
                    {...args}
                    value={value}
                    onChange={(installation_id) => {
                        args.onChange(installation_id)
                        setValue(installation_id)
                    }}
                />
            </ConnectFlow>
        )
    },
})
