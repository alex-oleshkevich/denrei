import { useState } from "react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { Button } from "../ui/button"
import { InstallationPicker } from "./installation-picker"

const meta = preview.meta({
    title: "Components/Installation Picker",
    component: InstallationPicker,
    tags: ["autodocs"],
    args: {
        installations: [
            { installation_id: "41", account_name: "northstar-labs" },
            { installation_id: "42", account_name: "jordan-lee" },
        ],
        value: "",
        onChange: fn(),
    },
})

export const ChooseAccount = meta.story({
    render: function ChooseAccount(args) {
        const [value, setValue] = useState(args.value)
        return <InstallationPicker {...args} value={value} onChange={setValue} />
    },
})

export const NoInstallation = meta.story({
    args: { installations: [], emptyAction: <Button variant="outline">Back to GitHub settings</Button> },
})
