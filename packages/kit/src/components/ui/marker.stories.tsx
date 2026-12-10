import { ClockIcon } from "lucide-react"
import preview from "../../../.storybook/preview"
import { Marker, MarkerContent, MarkerIcon } from "./marker"

const meta = preview.meta({ component: Marker, title: "Primitives/Marker", tags: ["autodocs"] })

export const Default = meta.story({
    render: () => (
        <Marker>
            <MarkerContent>Last updated 12 minutes ago</MarkerContent>
        </Marker>
    ),
})

export const WithIcon = meta.story({
    render: () => (
        <Marker>
            <MarkerIcon>
                <ClockIcon />
            </MarkerIcon>
            <MarkerContent>Session started 14:02</MarkerContent>
        </Marker>
    ),
})

export const Separator = meta.story({
    render: () => (
        <Marker variant="separator">
            <MarkerContent>Today</MarkerContent>
        </Marker>
    ),
})

export const Border = meta.story({
    render: () => (
        <Marker variant="border">
            <MarkerContent>Compacted at 84k tokens</MarkerContent>
        </Marker>
    ),
})

export const WithLink = meta.story({
    render: () => (
        <Marker>
            <MarkerContent>
                Resumed from <a href="#session-1">session 1</a>
            </MarkerContent>
        </Marker>
    ),
})
