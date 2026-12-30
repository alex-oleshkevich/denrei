import { useTheme } from "@denrei/kit/theme"
import preview from "../../../../../.storybook/preview"
import type { Parts } from "../design-types"
import { pieceOf } from "../editor/part-changes"
import { ScreenView } from "../ScreenView"
import { CATALOG } from "./catalog"
import { type CatalogEntry, GROUPS } from "./catalog-types"

const PHONE_PX = 319
/** Room for what lies over a screen. */
const OVERLAY_HEIGHT_PX = 240
const OVERLAYS = ["Dialog", "Sheet", "Menu", "Popover", "Tooltip", "Toast"]

type SampleProps = { entry: CatalogEntry }

/** A new part as it lands on a screen. */
function Sample({ entry }: SampleProps) {
    const { resolvedTheme } = useTheme()
    const parts: Parts = pieceOf(entry.type).parts
    return (
        <figure className="flex min-w-0 flex-col gap-2">
            <figcaption className="text-fg-tertiary text-meta">{entry.label}</figcaption>
            <div className="overflow-hidden rounded-lg bg-panel p-3 ring-1 ring-line-primary">
                <ScreenView
                    content={{ parts, html: null }}
                    components={[]}
                    title={entry.label}
                    width={PHONE_PX}
                    minHeight={OVERLAYS.includes(entry.type) ? OVERLAY_HEIGHT_PX : undefined}
                    theme={resolvedTheme}
                    isEditing
                />
            </div>
        </figure>
    )
}

function CatalogPage() {
    return (
        <div className="flex flex-col gap-8 bg-frame p-6">
            {GROUPS.map((group) => (
                <section key={group} className="flex flex-col gap-4">
                    <h2 className="font-medium text-fg-primary">{group}</h2>
                    <div className="grid grid-cols-[repeat(auto-fill,343px)] items-start gap-6">
                        {CATALOG.filter((entry) => entry.group === group).map((entry) => (
                            <Sample key={entry.type} entry={entry} />
                        ))}
                    </div>
                </section>
            ))}
        </div>
    )
}

/** Every component that a screen can be made of, with its example content. */
const meta = preview.meta({
    title: "Blocks/Plans/Design/Catalog",
    component: CatalogPage,
    parameters: { bare: true },
})

export const AllComponents = meta.story({})
