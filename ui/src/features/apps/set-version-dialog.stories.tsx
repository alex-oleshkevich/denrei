import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { daysFromToday, sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import type { AppData } from "./AppsSection"
import { SetVersionDialog } from "./app-dialogs"

const web = sampleApps[0] as AppData

/** Records the live version of an app; the date defaults to today or the live date, whichever is later. */
const meta = preview.meta({
    title: "Blocks/Apps/Set version dialog",
    component: SetVersionDialog,
    args: { app: web, onSubmit: fn(), onClose: fn() },
})

export const Default = meta.story({})

export const NoVersionYet = meta.story({
    args: { app: { ...web, live_version: null, live_released_on: null } },
})

/** The live date is three days ahead, so the date field starts there and the new row wins. */
export const LiveDateAhead = meta.story({
    args: { app: { ...web, live_released_on: daysFromToday(3) } },
})

/** The server's message shows beside the field it refused. */
export const ServerError = meta.story({
    args: { error: new ApiError(422, "The given data was invalid.", { version: "The version cannot be empty." }) },
})

export const DateRefused = meta.story({
    args: {
        error: new ApiError(422, "The given data was invalid.", {
            released_on: "The release date can be at most one day after today.",
        }),
    },
})

export const NetworkError = meta.story({ args: { error: new TypeError("Failed to fetch") } })

export const Saving = meta.story({ args: { isPending: true } })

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
