import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import type { AppData } from "./AppsSection"
import { SetVersionDialog } from "./app-dialogs"

const DAY_MS = 86_400_000
const web = sampleApps[0] as AppData

/** Records the live version of an app; the date defaults to today or the live date, whichever is later. */
const meta = preview.meta({
    title: "Blocks/Apps/Set version dialog",
    component: SetVersionDialog,
    parameters: { layout: "centered" },
    args: { app: web, onSubmit: fn(async () => undefined), onClose: fn() },
})

export const Default = meta.story({})

export const NoVersionYet = meta.story({
    args: { app: { ...web, live_version: null, live_released_on: null } },
})

/** The live date is three days ahead, so the date field starts there and the new row wins. */
export const LiveDateAhead = meta.story({
    args: {
        app: {
            ...web,
            live_released_on: new Date(Date.now() + 3 * DAY_MS).toLocaleDateString("en-CA"),
        },
    },
})

/** The server's message shows beside the field it refused, and the dialog stays open. */
export const ServerError = meta.story({
    args: {
        onSubmit: async () => {
            throw new ApiError(422, "The given data was invalid.", { version: "The version cannot be empty." })
        },
    },
})

export const DateRefused = meta.story({
    args: {
        onSubmit: async () => {
            throw new ApiError(422, "The given data was invalid.", {
                released_on: "The release date can be at most one day after today.",
            })
        },
    },
})

export const NetworkError = meta.story({
    args: {
        onSubmit: async () => {
            throw new TypeError("Failed to fetch")
        },
    },
})

export const Saving = meta.story({ args: { onSubmit: () => new Promise(() => undefined) } })

export const LongName = meta.story({
    args: {
        app: {
            ...web,
            name: "Customer portal for enterprise accounts with single sign-on, audit exports and billing pages",
        },
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })

export const Mobile = meta.story({ globals: { viewport: { value: "mobile1", isRotated: false } } })
