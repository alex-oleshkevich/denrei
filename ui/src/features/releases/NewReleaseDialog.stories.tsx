import { fn } from "storybook/test"
import { ApiError } from "@/lib/api"
import { sampleApps, sampleProjects } from "@/test/sample-data"
import preview from "../../../.storybook/preview"
import { NewReleaseDialog } from "./NewReleaseDialog"
import { LONG_TEXT } from "./releases-sample"

const mobile = sampleProjects[1] as (typeof sampleProjects)[number]
const semverProjects = [{ ...mobile, version_scheme: "semver" as const }]
const suggestion = { version: "3.4.0", apps: sampleApps.map(({ app_id }) => ({ app_id, version: "3.4.0" })) }

const meta = preview.meta({
    title: "Blocks/Releases/New release dialog",
    component: NewReleaseDialog,
    args: {
        projects: sampleProjects,
        projectId: mobile.project_id,
        apps: sampleApps,
        onProjectChange: fn(),
        onBumpChange: fn(),
        onTargetDateChange: fn(),
        onSubmit: fn(),
        onClose: fn(),
    },
})

export const WithoutScheme = meta.story({})
export const SemVerSuggestion = meta.story({ args: { projects: semverProjects, suggestion } })
export const MajorPicked = meta.story({
    args: { projects: semverProjects, suggestion: { ...suggestion, version: "4.0.0" }, bump: "major" },
})
export const CalVerSuggestion = meta.story({
    args: {
        projects: [{ ...mobile, version_scheme: "calver" }],
        suggestion: { version: "20261220.1", apps: [] },
    },
})
export const Suggesting = meta.story({ args: { projects: semverProjects, isSuggesting: true } })
export const NoApps = meta.story({ args: { apps: [] } })
export const Creating = meta.story({ args: { suggestion, isPending: true } })
export const VersionTaken = meta.story({
    args: { suggestion, error: new ApiError(409, "Version 3.4.0 is already used by another release.") },
})
export const FieldRefused = meta.story({
    args: {
        error: new ApiError(422, "The given data was invalid.", {
            version: "Enter a version from 1 to 64 characters.",
        }),
    },
})
export const LongContent = meta.story({
    args: {
        projects: [{ ...mobile, name: LONG_TEXT }],
        apps: [{ app_id: "long", name: LONG_TEXT }, ...sampleApps],
        suggestion: { version: "2026.12.20-rc.12+build.4471", apps: [] },
    },
})
export const Dark = meta.story({ args: { projects: semverProjects, suggestion }, globals: { theme: "dark" } })
export const Mobile = meta.story({
    args: { projects: semverProjects, suggestion },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
