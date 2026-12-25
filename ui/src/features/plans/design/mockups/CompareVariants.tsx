import { Button } from "@denrei/kit/components/ui/button"
import { Link } from "@tanstack/react-router"
import { DEVICE_SIZE, type Mockup } from "../design-types"
import { ApprovalMark } from "./mockup-parts"
import { ScreenFrame } from "./ScreenFrame"
import { useElementSize } from "./use-element-size"

const GAP_PX = 24
const MIN_COLUMN_PX = 260

export type CompareVariantsProps = {
    workspace: string
    /** The first screen, then its variants. */
    mockups: readonly Mockup[]
    components: readonly Mockup[]
    onChoose: (variant: Mockup) => void
}

export function CompareVariants({ workspace, mockups, components, onChoose }: CompareVariantsProps) {
    const [ref, areaWidth] = useElementSize()
    const columnWidth =
        areaWidth && Math.max(MIN_COLUMN_PX, (areaWidth - GAP_PX * (mockups.length + 1)) / mockups.length)

    return (
        <div ref={ref} className="flex-1 overflow-x-auto">
            <ul className="flex w-max min-w-full items-start justify-center gap-6 p-6">
                {columnWidth &&
                    mockups.map((mockup) => {
                        const { mockup_id, key, name, device, content, variant_of_id } = mockup
                        const { width } = DEVICE_SIZE[device]
                        const scale = Math.min(1, columnWidth / width)
                        return (
                            <li key={mockup_id} className="flex flex-col gap-3" style={{ width: width * scale }}>
                                <div className="flex h-control items-center gap-2 text-ui">
                                    <Link
                                        to="/$workspace/mockups/$mockup_key"
                                        params={{ workspace, mockup_key: key ?? "" }}
                                        title={name}
                                        className="min-w-0 flex-1 truncate rounded-sm font-medium text-fg-primary outline-none hover:underline focus-visible:ring-2 focus-visible:ring-focus max-md:leading-(--spacing-touch)"
                                    >
                                        {name}
                                    </Link>
                                    {variant_of_id ? (
                                        <Button variant="outline" size="sm" onClick={() => onChoose(mockup)}>
                                            Use this one
                                        </Button>
                                    ) : (
                                        <ApprovalMark mockup={mockup} />
                                    )}
                                </div>
                                <ScreenFrame
                                    content={content}
                                    components={components}
                                    device={device}
                                    title={name}
                                    scale={scale}
                                    isWhole
                                />
                            </li>
                        )
                    })}
            </ul>
        </div>
    )
}
