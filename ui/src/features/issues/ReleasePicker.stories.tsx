import { Button } from "@denrei/kit/components/ui/button"
import { useState } from "react"
import { fn } from "storybook/test"
import { releaseLabel } from "@/features/releases/release-parts"
import { sampleReleaseViews } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { ReleasePicker, type ReleasePickerProps } from "./ReleasePicker"

function Stateful(args: ReleasePickerProps) {
    const [value, setValue] = useState(args.value)
    const release = args.releases.find((candidate) => candidate.release_id === value)
    return (
        <ReleasePicker
            {...args}
            value={value}
            onChange={(next) => {
                args.onChange(next)
                setValue(next)
            }}
        >
            <Button variant="outline">{release ? releaseLabel(release) : "No release"}</Button>
        </ReleasePicker>
    )
}

const meta = preview.meta({
    title: "Blocks/Issues/Release picker",
    tags: ["autodocs"],
    component: ReleasePicker,
    args: {
        value: "r1",
        releases: sampleReleaseViews,
        onChange: fn(),
        children: <button type="button">Release</button>,
    },
    parameters: { layout: "padded" },
    render: (args) => <Stateful {...args} />,
})

const shownOpen = { docs: { story: { inline: false, iframeHeight: "420px" } } }

export const Default = meta.story({})

export const Open = meta.story({ args: { open: true }, parameters: shownOpen })

export const OpenDark = meta.story({ ...Open.input, globals: { theme: "dark" } })

export const NoReleaseSelected = meta.story({ args: { open: true, value: null }, parameters: shownOpen })

export const NothingChosenYet = meta.story({ args: { open: true, value: undefined }, parameters: shownOpen })

export const CurrentReleaseIsReleased = meta.story({ args: { open: true, value: "r4" }, parameters: shownOpen })

export const NoOpenReleases = meta.story({
    args: { open: true, value: null, releases: [] },
    parameters: shownOpen,
})

export const LongName = meta.story({
    args: {
        open: true,
        releases: sampleReleaseViews.map((release) => ({
            ...release,
            name: "The December release with a very long name that has to truncate",
        })),
    },
    parameters: shownOpen,
})
