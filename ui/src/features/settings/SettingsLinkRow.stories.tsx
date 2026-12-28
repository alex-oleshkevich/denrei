import { SettingsBox } from "@denrei/kit/components/app/settings/layout"
import { StatusLabel } from "@denrei/kit/components/app/status-label"
import { CheckCircle2, CircleX, Webhook } from "lucide-react"
import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { SettingsLinkRow } from "./SettingsLinkRow"

/** A settings list row that opens its item: name, host, status and a row menu. */
const meta = preview.meta({
    title: "Blocks/Settings/Settings link row",
    component: SettingsLinkRow,
    parameters: { layout: "padded" },
    args: {
        icon: <Webhook aria-hidden />,
        title: "Deploy bot",
        description: "hooks.acme.dev",
        status: <StatusLabel icon={CheckCircle2} label="On" iconClassName="text-hue-green-solid" />,
        // biome-ignore lint/a11y/useAnchorContent: the row renders the title inside the link
        link: <a href="#item" />,
        getActions: () => [{ id: "delete", label: "Delete", destructive: true, onSelect: fn() }],
    },
    decorators: [
        (Story) => (
            <div className="max-w-4xl">
                <SettingsBox>
                    <Story />
                </SettingsBox>
            </div>
        ),
    ],
})

export const Default = meta.story({})

export const LongContent = meta.story({
    args: {
        title: "Featherstonehaugh-Wolcott interplanetary logistics status relay for the night shift",
        description: "very-long-subdomain-for-the-freight-forwarding-cooperative.example-integrations.acme.dev",
        status: <StatusLabel icon={CircleX} label="Turned off" iconClassName="text-error" />,
    },
})
