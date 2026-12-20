import { Tag } from "lucide-react"
import preview from "../../../../.storybook/preview"
import { Button } from "../../ui/button"
import {
    SettingsBox,
    SettingsBoxSkeleton,
    SettingsGroup,
    SettingsRow,
    SettingsTableHeader,
    SettingsTitle,
} from "./layout"

const longTitle = "Bartholomew Featherstonehaugh-Wolcott the Third's personal notification preferences"

type SettingsPageProps = { title: string; description?: string; rows: { title: string; description?: string }[] }

function SettingsPageSample({ title, description, rows }: SettingsPageProps) {
    return (
        <div className="@container/panel max-w-3xl p-6">
            <SettingsTitle title={title} description={description} />
            <SettingsGroup title="Notifications" description="Where Denrei reaches you.">
                <SettingsBox>
                    {rows.map((row) => (
                        <SettingsRow
                            key={row.title}
                            title={row.title}
                            description={row.description}
                            control={<Button variant="outline">Edit</Button>}
                        />
                    ))}
                </SettingsBox>
            </SettingsGroup>
        </div>
    )
}

/** Page title, group and card with rows; below 28rem a row stacks its control under the label. */
const meta = preview.meta({
    component: SettingsPageSample,
    tags: ["autodocs"],
    title: "Layout/Settings",
    args: {
        title: "Profile",
        description: "Your name, email and password will be edited here.",
        rows: [
            { title: "Email", description: "alex@acme.dev" },
            { title: "Digest", description: "A daily summary of what your agents did" },
        ],
    },
})

export const Default = meta.story()

export const WithoutDescription = meta.story({ args: { description: undefined } })

export const Dark = meta.story({ globals: { theme: "dark" } })

export const LongContent = meta.story({
    args: { title: longTitle, rows: [{ title: longTitle, description: longTitle }] },
})

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })

/** Column captions above table-like rows; they hide below 28rem, where each row names its own values. */
export const TableHeader = meta.story({
    render: () => (
        <div className="@container/panel max-w-3xl p-6">
            <SettingsBox>
                <SettingsTableHeader label="Name">
                    <span className="w-20">Plan</span>
                </SettingsTableHeader>
                <SettingsRow
                    columns
                    title="Acme"
                    description="acme.denrei.dev"
                    control={<span className="w-20">Team</span>}
                />
            </SettingsBox>
        </div>
    ),
})

/** `render` turns the whole row into a link with a chevron. */
export const LinkRow = meta.story({
    render: () => (
        <div className="@container/panel max-w-3xl p-6">
            <SettingsBox>
                <SettingsRow
                    icon={<Tag />}
                    title="Labels"
                    description="Labels only this project's issues can use"
                    render={<a href="#labels" />}
                />
            </SettingsBox>
        </div>
    ),
})

/** Placeholder rows while a box's rows load. */
export const Loading = meta.story({
    render: () => (
        <div className="@container/panel max-w-3xl p-6">
            <SettingsBoxSkeleton />
        </div>
    ),
})
