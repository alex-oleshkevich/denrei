import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleApps } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import type { AppData } from "./AppsSection"
import { AppDialog } from "./app-dialogs"

const web = sampleApps[0] as AppData
const duplicateName = "An app with this name already exists in this project."

/** Create an app or rename one. */
const meta = preview.meta({
    title: "Blocks/Apps/App dialog",
    component: AppDialog,
    parameters: { layout: "centered" },
    args: { onSubmit: fn(async () => undefined), onClose: fn() },
})

export const NewApp = meta.story({})

export const RenameApp = meta.story({ args: { app: web } })

/** The server refuses a duplicate name with 422; the message shows under the name and the dialog stays open. */
export const DuplicateName = meta.story({
    args: {
        onSubmit: async () => {
            throw new ApiError(422, "The given data was invalid.", { name: duplicateName })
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

export const Saving = meta.story({ args: { app: web, onSubmit: () => new Promise(() => undefined) } })

export const LongName = meta.story({
    args: {
        app: {
            ...web,
            name: "Customer portal for enterprise accounts with single sign-on, audit exports and billing pages",
        },
    },
})

export const Dark = meta.story({ args: { app: web }, globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { app: web },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
