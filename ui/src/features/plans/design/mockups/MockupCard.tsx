import { RowTitleLink } from "@denrei/kit/components/app/list"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { cn } from "@denrei/kit/lib/utils"
import { Link } from "@tanstack/react-router"
import { ImageOff } from "lucide-react"
import { type ComponentProps, memo, useMemo } from "react"
import { withContextMenu } from "@/hoc/withContextMenu"
import { DEVICE_SIZE, type Device } from "../design-types"
import type { MockupSummary } from "./mockup-cache"
import { ApprovalMark, DeviceIcon } from "./mockup-parts"
import { useMockupPreview } from "./mockup-queries"
import { ScreenFrame } from "./ScreenFrame"
import { type MockupCommands, mockupMenuActions } from "./use-mockup-commands"

const THUMBNAIL_SCALE: Record<Device, number> = { phone: 0.5, tablet: 0.27, desktop: 0.185 }

export type MockupCardProps = Omit<ComponentProps<"div">, "children"> & {
    workspace: string
    mockup: MockupSummary
    /** Keyboard commands act on it. */
    isFocused: boolean
    getCommands: (mockup: MockupSummary) => MockupCommands
}

function MockupCardView({ workspace, mockup, isFocused, getCommands, className, ...props }: MockupCardProps) {
    const { key, name, device, project } = mockup
    if (!key) return null

    return (
        <div
            data-mockup-id={mockup.mockup_id}
            className={cn(
                "press-row group/card relative flex flex-col overflow-hidden rounded-card border border-line-secondary",
                isFocused ? "border-line-primary bg-hover" : "bg-panel",
                className,
            )}
            {...props}
        >
            <div className="flex min-h-0 flex-1 justify-center overflow-hidden bg-band px-3 pt-3">
                <Thumbnail
                    workspace={workspace}
                    mockup_id={mockup.mockup_id}
                    project_id={project?.project_id}
                    name={name}
                    device={device}
                />
            </div>
            <div className="flex shrink-0 flex-col gap-0.5 border-line-secondary border-t py-2 pr-1.5 pl-3">
                <div className="flex min-h-7 items-center gap-2">
                    <RowTitleLink
                        link={<Link to="/$workspace/mockups/$mockup_key" params={{ workspace, mockup_key: key }} />}
                        title={name}
                        className="min-w-0 flex-1 truncate font-medium text-fg-primary text-ui max-md:line-clamp-2 max-md:whitespace-normal"
                    >
                        {name}
                    </RowTitleLink>
                    <RowMenu
                        label={`Actions for ${name}`}
                        className="relative z-10"
                        getActions={() => mockupMenuActions(workspace, getCommands(mockup))}
                    />
                </div>
                <div className="flex h-5 items-center gap-2 pr-1.5 text-fg-tertiary text-meta">
                    <DeviceIcon device={device} />
                    <span className="shrink-0">{key}</span>
                    {project && <span className="min-w-0 truncate">{project.name}</span>}
                    <span className="ml-auto flex shrink-0">
                        <ApprovalMark mockup={mockup} />
                    </span>
                </div>
            </div>
        </div>
    )
}

export const MockupCard = withContextMenu(MockupCardView, ({ workspace, mockup, getCommands }) =>
    mockupMenuActions(workspace, getCommands(mockup)),
)

type ThumbnailProps = Pick<MockupSummary, "mockup_id" | "name" | "device"> & {
    workspace: string
    project_id: string | undefined
}

const Thumbnail = memo(function Thumbnail({ workspace, mockup_id, project_id, name, device }: ThumbnailProps) {
    const { preview, isError } = useMockupPreview(workspace, mockup_id)
    // One reply carries the components of every project on the page.
    const components = useMemo(
        () => preview?.components.filter(({ project }) => project?.project_id === project_id),
        [preview, project_id],
    )
    const scale = THUMBNAIL_SCALE[device]
    const { width, height } = DEVICE_SIZE[device]

    if (preview && components)
        return (
            <ScreenFrame content={preview.content} components={components} device={device} title={name} scale={scale} />
        )

    if (isError)
        return (
            <span className="flex items-center gap-1.5 self-center text-fg-tertiary text-meta">
                <ImageOff aria-hidden className="size-3.5" />
                No preview
            </span>
        )

    return (
        <Skeleton
            role="status"
            aria-label={`Loading ${name}`}
            className="shrink-0"
            style={{ width: width * scale, height: height * scale }}
        />
    )
})
