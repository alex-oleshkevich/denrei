import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import { VersionSchemeSettings } from "./VersionSchemeSettings"

const meta = preview.meta({
    title: "Blocks/Projects/Version scheme",
    component: VersionSchemeSettings,
    args: { scheme: "none", calverFormat: "YYYYMMDD.PATCH", versions: [], onSave: fn(async () => undefined) },
    decorators: [
        (Story) => (
            <div className="mx-auto w-full max-w-[688px]">
                <Story />
            </div>
        ),
    ],
})

export const None = meta.story({})

export const SemVer = meta.story({ args: { scheme: "semver" } })

export const CalVer = meta.story({ args: { scheme: "calver" } })

export const IncompleteFormat = meta.story({ args: { scheme: "calver", calverFormat: "release-PATCH" } })

export const LongFormat = meta.story({
    args: { scheme: "calver", calverFormat: "mobile-release-train-for-enterprise-YYYY-MM-DD-week-WW-build-PATCH" },
})

export const Dark = meta.story({ args: { scheme: "calver" }, globals: { theme: "dark" } })

export const Mobile = meta.story({
    args: { scheme: "calver" },
    globals: { viewport: { value: "mobile1", isRotated: false } },
})
