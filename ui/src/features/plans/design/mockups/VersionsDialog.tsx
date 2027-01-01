import { BlockState } from "@denrei/kit/components/app/block-state"
import { BottomSheet } from "@denrei/kit/components/app/bottom-sheet"
import { EmptyState } from "@denrei/kit/components/app/chrome"
import { DialogShell } from "@denrei/kit/components/app/dialog-shell"
import { Button } from "@denrei/kit/components/ui/button"
import { Skeleton } from "@denrei/kit/components/ui/skeleton"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { cn } from "@denrei/kit/lib/utils"
import { CircleCheck, History } from "lucide-react"
import { useState } from "react"
import { ago } from "@/lib/dates"
import { DEVICE_SIZE, type Mockup } from "../design-types"
import { useMockupVersion, useMockupVersions } from "./mockup-queries"
import { ScreenFrame } from "./ScreenFrame"
import { useElementSize } from "./use-element-size"

const DIALOG_WIDTH_PX = 760

export type VersionsDialogProps = {
    workspace: string
    mockup: Pick<Mockup, "mockup_id" | "name" | "device" | "approved_version">
    onSaveVersion: () => Promise<void>
    onRestore: (number: number) => void
    onClose: () => void
}

/** On a phone it is a sheet. */
export function VersionsDialog({ workspace, mockup, onSaveVersion, onRestore, onClose }: VersionsDialogProps) {
    const { mockup_id, name, device, approved_version } = mockup
    const { versions, error, retry } = useMockupVersions(workspace, mockup_id)
    const [chosen, setChosen] = useState<number>()
    const isMobile = useIsMobile()
    const shown = versions?.find(({ number }) => number === chosen) ?? versions?.[0]
    const closeWhen = (isOpen: boolean) => !isOpen && onClose()

    const save = (
        <Button variant="outline" onClick={() => void onSaveVersion().then(() => setChosen(undefined))}>
            Save version
        </Button>
    )
    const restore = shown && (
        <Button
            disabled={shown.is_current}
            onClick={() => {
                onRestore(shown.number)
                onClose()
            }}
        >
            Restore version {shown.number}
        </Button>
    )
    const content = (
        <BlockState
            isLoading={!versions}
            loadingLabel="Loading versions"
            error={error}
            errorTitle="Could not load versions"
            onRetry={retry}
            empty={
                versions?.length === 0 && (
                    <EmptyState
                        icon={<History />}
                        title="No versions yet"
                        description="Save one before you try something new."
                    />
                )
            }
        >
            <div className="@container">
                <div className="flex @lg:flex-row flex-col-reverse gap-5">
                    <ul aria-label="Versions" className="flex min-w-0 flex-1 flex-col gap-0.5">
                        {versions?.map((version) => (
                            <li key={version.number}>
                                <button
                                    type="button"
                                    aria-pressed={version === shown}
                                    onClick={() => setChosen(version.number)}
                                    className={cn(
                                        "press-row flex w-full flex-col gap-0.5 rounded-lg px-2.5 py-2 text-left text-ui outline-none hover:bg-hover focus-visible:ring-2 focus-visible:ring-focus",
                                        version === shown && "bg-selected hover:bg-selected",
                                    )}
                                >
                                    <span className="flex items-center gap-2">
                                        <span className="font-medium text-fg-primary">Version {version.number}</span>
                                        {version.number === approved_version && (
                                            <span className="flex items-center gap-1 text-meta">
                                                <CircleCheck aria-hidden className="size-3.5 text-hue-green-solid" />
                                                Approved
                                            </span>
                                        )}
                                        {version.is_current && (
                                            <span className="ml-auto text-fg-tertiary text-meta">Current</span>
                                        )}
                                    </span>
                                    {version.prompt && (
                                        <span className="line-clamp-2 text-fg-secondary">{version.prompt}</span>
                                    )}
                                    <span className="truncate text-fg-tertiary text-meta">
                                        {version.author.name} · {ago(version.created_at)}
                                    </span>
                                </button>
                            </li>
                        ))}
                    </ul>
                    <VersionPreview
                        workspace={workspace}
                        mockup_id={mockup_id}
                        device={device}
                        number={shown?.number}
                    />
                </div>
            </div>
        </BlockState>
    )

    if (isMobile)
        return (
            <BottomSheet open onOpenChange={closeWhen} title={`Versions of ${name}`}>
                <div className="px-2">{content}</div>
                <div className="sticky bottom-0 flex gap-2 bg-popover px-2 py-3 *:flex-1">
                    {save}
                    {restore}
                </div>
            </BottomSheet>
        )
    return (
        <DialogShell
            open
            onOpenChange={closeWhen}
            crumb={name}
            title="Versions"
            width={DIALOG_WIDTH_PX}
            footerStart={save}
            footer={
                <>
                    <Button variant="ghost" onClick={onClose}>
                        Close
                    </Button>
                    {restore}
                </>
            }
        >
            {content}
        </DialogShell>
    )
}

type VersionPreviewProps = Pick<Mockup, "mockup_id" | "device"> & { workspace: string; number: number | undefined }

function VersionPreview({ workspace, mockup_id, device, number }: VersionPreviewProps) {
    const { version, error, retry } = useMockupVersion(workspace, mockup_id, number)
    const [box, boxWidth = 0, boxHeight = 0] = useElementSize()
    const shownDevice = version?.device ?? device
    const { width, height } = DEVICE_SIZE[shownDevice]
    const scale = Math.min(boxWidth / width, boxHeight / height)

    return (
        <div
            ref={box}
            className="@lg:sticky top-0 flex @lg:h-[400px] h-[220px] @lg:w-[300px] w-full shrink-0 items-start justify-center"
        >
            {version ? (
                <ScreenFrame
                    content={version.content}
                    components={version.components}
                    device={shownDevice}
                    title={`Version ${version.number}`}
                    scale={scale}
                />
            ) : error ? (
                <BlockState
                    loadingLabel="Loading the version"
                    error={error}
                    errorTitle="Could not load this version"
                    onRetry={retry}
                />
            ) : (
                <Skeleton
                    role="status"
                    aria-label="Loading the version"
                    style={{ width: width * scale, height: height * scale }}
                />
            )}
        </div>
    )
}
