import { Toolbar } from "@denrei/kit/components/app/chrome"
import { PropGroup } from "@denrei/kit/components/app/properties"
import { CollapsibleLabel, SplitView } from "@denrei/kit/components/app/responsive"
import { RowMenu } from "@denrei/kit/components/app/row-menu"
import { OptionSelect } from "@denrei/kit/components/app/settings/select"
import { Button } from "@denrei/kit/components/ui/button"
import { useIsMobile } from "@denrei/kit/hooks/use-is-mobile"
import { Link, useNavigate } from "@tanstack/react-router"
import { CircleCheck, Columns2, History, MessageSquarePlus } from "lucide-react"
import { useRef, useState } from "react"
import { usePageCommandContext } from "@/commands"
import { MOCKUP_ZOOMS, type MockupZoom } from "@/commands/plan-mockup-commands"
import { ShellHeader } from "@/layouts/PanelLayout"
import { DocumentTitle } from "@/lib/document-title"
import type { PlanEdits } from "../../plan-pane"
import type { PlanIssue } from "../../plans-data"
import { DEVICE_SIZE, type Mockup } from "../design-types"
import { CommentList } from "./CommentList"
import { CompareVariants } from "./CompareVariants"
import { MockupStage } from "./MockupStage"
import { MockupUses } from "./MockupUses"
import type { MockupView } from "./mockup-cache"
import { ApprovalMark, DeviceIcon } from "./mockup-parts"
import { useOpenMockup } from "./mockups-data"
import { approvalOf } from "./mockups-search"
import { useKeptFocus } from "./use-kept-focus"
import { mockupMenuActions, useMockupCommands } from "./use-mockup-commands"

const TOOL = "max-md:min-w-touch aria-pressed:bg-muted aria-pressed:text-foreground"
const ZOOM_OPTIONS = MOCKUP_ZOOMS.map((value) => ({ value, label: value === "fit" ? "Fit" : `${value}%` }))

export type MockupScreenProps = {
    workspace: string
    mockup: MockupView
    /** The issues of its plan, once they are here. */
    issues: readonly PlanIssue[] | undefined
    issuesError?: string
    onRetryIssues: () => void
    onChangeIssue: PlanEdits["onChange"]
}

export function MockupScreen({
    workspace,
    mockup,
    issues,
    issuesError,
    onRetryIssues,
    onChangeIssue,
}: MockupScreenProps) {
    const { mockup_id, key, name, device, variant_of_id } = mockup
    const approval = approvalOf(mockup)
    const navigate = useNavigate()
    const isMobile = useIsMobile()
    const [zoom, setZoom] = useState<MockupZoom>("fit")
    const [isPlacing, setPlacing] = useState(false)
    const [isComparing, setComparing] = useState(false)
    const stage = useRef<HTMLDivElement>(null)
    useKeptFocus(stage, "li")
    const [activeId, setActiveId] = useState<string>()

    const openMockup = useOpenMockup(workspace)
    const showCreated = (created: Mockup) => {
        if (created.variant_of_id) setComparing(true)
        else openMockup(created)
    }
    const { commandsFor, dialogs, actions } = useMockupCommands(workspace, {
        approval: issues && { issues, onChange: onChangeIssue },
        onCreated: showCreated,
    })

    const group = [mockup, ...mockup.variants].sort(
        (a, b) => Number(a.variant_of_id !== null) - Number(b.variant_of_id !== null),
    )
    const hasVariants = group.length > 1
    const isShowingAll = isComparing && hasVariants

    const chooseVariant = async (variant: Mockup) => {
        const root = await actions.chooseVariant(variant)
        if (!root) return
        setComparing(false)
        if (root.key !== key) openMockup(root)
    }
    // In a narrow panel the details lie below the screen, which can be out of view.
    const showStage = () => stage.current?.scrollIntoView({ block: "nearest" })
    const place = (isOn: boolean) => {
        if (isOn) showStage()
        setPlacing(isOn)
    }
    const toggleCompare = () => {
        showStage()
        setPlacing(false)
        setComparing(!isShowingAll)
    }
    const commands = commandsFor(mockup, {
        open: undefined,
        addComment: isShowingAll ? undefined : () => place(true),
        isComparing: isShowingAll,
        toggleCompare: hasVariants ? toggleCompare : undefined,
        chooseVariant: variant_of_id ? () => void chooseVariant(mockup) : undefined,
        zoom,
        zoomTo: isShowingAll ? undefined : setZoom,
        remove: () => {
            void navigate({ to: "/$workspace/mockups", params: { workspace } })
            void actions.remove(mockup)
        },
    })
    usePageCommandContext({ mockup: commands })

    const toolbar = (
        <Toolbar
            left={
                <>
                    <DeviceIcon device={device} />
                    <span className="whitespace-nowrap text-fg-tertiary text-ui">
                        {isMobile ? DEVICE_SIZE[device].label : key}
                    </span>
                    {(approval === "changed" || isMobile) && <ApprovalMark mockup={mockup} />}
                </>
            }
            right={
                <>
                    {!isShowingAll && (
                        <Button
                            variant="ghost"
                            aria-pressed={isPlacing}
                            className={TOOL}
                            onClick={() => place(!isPlacing)}
                        >
                            <MessageSquarePlus />
                            <CollapsibleLabel>Comment</CollapsibleLabel>
                        </Button>
                    )}
                    {hasVariants && (
                        <Button variant="ghost" aria-pressed={isShowingAll} className={TOOL} onClick={toggleCompare}>
                            <Columns2 />
                            <CollapsibleLabel>Compare variants</CollapsibleLabel>
                        </Button>
                    )}
                    <Button variant="ghost" className={TOOL} onClick={commands.showVersions}>
                        <History />
                        <CollapsibleLabel>Versions</CollapsibleLabel>
                    </Button>
                    {!isShowingAll && !isMobile && (
                        <OptionSelect label="Zoom" value={zoom} options={ZOOM_OPTIONS} onChange={setZoom} />
                    )}
                </>
            }
        />
    )
    const comments = <CommentList mockup={mockup} actions={actions} activeId={activeId} onActiveChange={setActiveId} />
    const uses = (
        <PropGroup title="Used in">
            <MockupUses
                workspace={workspace}
                mockup={mockup}
                issues={issues}
                error={issuesError}
                onRetry={onRetryIssues}
            />
        </PropGroup>
    )

    return (
        <>
            <DocumentTitle parts={[`${key} ${name}`, "Mockups"]} />
            <ShellHeader
                crumbs={[
                    {
                        id: "mockups",
                        label: "Mockups",
                        render: <Link to="/$workspace/mockups" params={{ workspace }} />,
                    },
                    { id: mockup_id, label: name },
                ]}
                phoneTitle={key}
                wideActions={
                    <Button
                        variant={approval === "approved" ? "outline" : "default"}
                        disabled={!commands.approve}
                        onClick={commands.approve}
                    >
                        {approval === "approved" && <CircleCheck className="text-hue-green-solid" />}
                        {approval === "approved" ? "Approved" : "Approve"}
                    </Button>
                }
                actions={
                    <RowMenu
                        label={`Actions for ${name}`}
                        className="size-8 max-md:size-touch"
                        getActions={() => mockupMenuActions(workspace, commands)}
                    />
                }
                toolbar={!isMobile && toolbar}
            />
            <h2 className="wrap-anywhere text-doc-h2 text-fg-primary max-md:px-4 max-md:pt-4 md:sr-only">{name}</h2>
            {isMobile && toolbar}
            <SplitView
                asideLabel={isMobile ? "Comments" : "Details"}
                storageKey="denrei.mockup.details"
                main={
                    <>
                        <div
                            ref={stage}
                            tabIndex={-1}
                            className="flex flex-col bg-band md:min-h-full outline-none @5xl/panel:h-full"
                        >
                            {isShowingAll ? (
                                <CompareVariants
                                    workspace={workspace}
                                    mockups={group}
                                    components={mockup.components}
                                    onChoose={(variant) => void chooseVariant(variant)}
                                />
                            ) : (
                                <MockupStage
                                    mockup={mockup}
                                    zoom={zoom}
                                    actions={actions}
                                    isPlacing={isPlacing}
                                    onPlacingEnd={() => setPlacing(false)}
                                    activeId={activeId}
                                />
                            )}
                        </div>
                        {isMobile && <div className="p-2">{uses}</div>}
                    </>
                }
                aside={
                    <div className="p-2">
                        {isMobile ? comments : <PropGroup title="Comments">{comments}</PropGroup>}
                        {!isMobile && uses}
                    </div>
                }
            />
            {dialogs}
        </>
    )
}
