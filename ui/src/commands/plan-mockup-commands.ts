import { copyToClipboard } from "@denrei/kit/lib/clipboard"
import type { Device } from "@/features/plans/design/design-types"
import { hasWorkspace } from "./navigation"
import { openOverlay } from "./overlay-store"
import type { Command } from "./registry"

export const MOCKUP_ZOOMS = ["fit", "50", "75", "100"] as const
export type MockupZoom = (typeof MOCKUP_ZOOMS)[number]

export type MockupContext = {
    mockup_id: string
    name: string
    /** An own component has no key, page, comments, variants or approval. */
    key: string | null
    device: Device
    isApproved: boolean
    /** Goes to its page, from anywhere else. */
    open?(): void
    rename(): void
    setDevice?(device: Device): void
    addComment?(): void
    applyComments?(): void
    saveVersion(): void
    showVersions(): void
    approve?(): void
    unapprove?(): void
    addVariant?(): void
    /** Only a screen with variants is shown beside them. */
    isComparing?: boolean
    toggleCompare?(): void
    chooseVariant?(): void
    zoom?: MockupZoom
    zoomTo?(zoom: MockupZoom): void
    duplicate?(): void
    remove?(): void
}

export type MockupCommentContext = {
    isResolved: boolean
    setResolved(is_resolved: boolean): void
    edit(): void
    remove(): void
}

export type MockupsPageContext = { moveCursor?(step: 1 | -1): void }

const deviceRows: readonly (readonly [device: Device, title: string])[] = [
    ["phone", "Change to phone"],
    ["tablet", "Change to tablet"],
    ["desktop", "Change to desktop"],
]

export const planMockupCommands: readonly Command[] = [
    {
        id: "new-mockup",
        title: "New mockup",
        section: "General",
        keywords: ["create", "screen", "design", "html"],
        hotkey: "C",
        hotkeyWhen: ({ mockupsPage }) => mockupsPage !== undefined,
        scope: "global",
        when: hasWorkspace,
        run: () => openOverlay("createMockup"),
    },
    {
        id: "mockup-list-next",
        title: "Next mockup",
        section: "List",
        hotkey: "J",
        scope: "mockupsPage",
        when: ({ mockupsPage }) => mockupsPage?.moveCursor !== undefined,
        run: ({ mockupsPage }) => mockupsPage.moveCursor?.(1),
    },
    {
        id: "mockup-list-previous",
        title: "Previous mockup",
        section: "List",
        hotkey: "K",
        scope: "mockupsPage",
        when: ({ mockupsPage }) => mockupsPage?.moveCursor !== undefined,
        run: ({ mockupsPage }) => mockupsPage.moveCursor?.(-1),
    },
    {
        id: "mockup-open",
        title: "Open mockup",
        section: "Mockup",
        keywords: ["page", "large"],
        hotkey: "Enter",
        hotkeyWhen: ({ mockupsPage }) => mockupsPage !== undefined,
        scope: "mockup",
        when: ({ mockup }) => mockup?.open !== undefined,
        run: ({ mockup }) => mockup.open?.(),
    },
    {
        id: "mockup-add-comment",
        title: "Add comment",
        section: "Mockup",
        keywords: ["pin", "note", "feedback"],
        hotkey: "M",
        // Without a selected part the key belongs to a tool of the board.
        hotkeyWhen: ({ planBoard, planDesign }) => planBoard === undefined || planDesign?.part !== undefined,
        scope: "mockup",
        movesFocus: true,
        startsGroup: true,
        when: ({ mockup }) => mockup?.addComment !== undefined,
        run: ({ mockup }) => mockup.addComment?.(),
    },
    {
        id: "mockup-apply-comments",
        title: "Apply comments",
        section: "Mockup",
        keywords: ["agent", "chat", "ask"],
        scope: "mockup",
        movesFocus: true,
        when: ({ mockup }) => mockup?.applyComments !== undefined,
        run: ({ mockup }) => mockup.applyComments?.(),
    },
    {
        id: "mockup-approve",
        title: "Approve…",
        section: "Mockup",
        keywords: ["accept", "issues", "criteria"],
        scope: "mockup",
        startsGroup: true,
        when: ({ mockup }) => mockup?.approve !== undefined,
        run: ({ mockup }) => mockup.approve?.(),
    },
    {
        id: "mockup-unapprove",
        title: "Take approval back",
        section: "Mockup",
        keywords: ["unapprove"],
        scope: "mockup",
        when: ({ mockup }) => mockup?.unapprove !== undefined && mockup.isApproved,
        run: ({ mockup }) => mockup.unapprove?.(),
    },
    {
        id: "mockup-save-version",
        title: "Save version",
        section: "Mockup",
        keywords: ["snapshot"],
        scope: "mockup",
        startsGroup: true,
        run: ({ mockup }) => mockup.saveVersion(),
    },
    {
        id: "mockup-versions",
        title: "Versions…",
        section: "Mockup",
        keywords: ["history", "restore", "previous"],
        scope: "mockup",
        run: ({ mockup }) => mockup.showVersions(),
    },
    {
        id: "mockup-add-variant",
        title: "Add variant",
        section: "Mockup",
        keywords: ["alternative", "copy"],
        scope: "mockup",
        startsGroup: true,
        when: ({ mockup }) => mockup?.addVariant !== undefined,
        run: ({ mockup }) => mockup.addVariant?.(),
    },
    {
        id: "mockup-compare",
        title: "Show variants side by side",
        section: "Mockup",
        keywords: ["compare"],
        scope: "mockup",
        when: ({ mockup }) => mockup?.toggleCompare !== undefined,
        checked: ({ mockup }) => mockup?.isComparing === true,
        run: ({ mockup }) => mockup.toggleCompare?.(),
    },
    {
        id: "mockup-choose-variant",
        title: "Use this variant",
        section: "Mockup",
        keywords: ["choose", "pick"],
        scope: "mockup",
        when: ({ mockup }) => mockup?.chooseVariant !== undefined,
        run: ({ mockup }) => mockup.chooseVariant?.(),
    },
    ...MOCKUP_ZOOMS.map(
        (zoom): Command => ({
            id: `mockup-zoom-${zoom}`,
            title: zoom === "fit" ? "Zoom to fit" : `Zoom to ${zoom}%`,
            section: "Mockup",
            scope: "mockup",
            ...(zoom === "fit" && { startsGroup: true }),
            when: ({ mockup }) => mockup?.zoomTo !== undefined,
            checked: ({ mockup }) => mockup?.zoom === zoom,
            run: ({ mockup }) => mockup.zoomTo?.(zoom),
        }),
    ),
    {
        id: "mockup-rename",
        title: "Rename…",
        section: "Mockup",
        keywords: ["title", "name"],
        hotkey: "F2",
        scope: "mockup",
        startsGroup: true,
        run: ({ mockup }) => mockup.rename(),
    },
    ...deviceRows.map(
        ([device, title]): Command => ({
            id: `mockup-device-${device}`,
            title,
            section: "Mockup",
            keywords: ["size", "width"],
            scope: "mockup",
            when: ({ mockup }) => mockup?.setDevice !== undefined && mockup.device !== device,
            run: ({ mockup }) => mockup.setDevice?.(device),
        }),
    ),
    {
        id: "mockup-duplicate",
        title: "Duplicate",
        section: "Mockup",
        keywords: ["copy"],
        scope: "mockup",
        when: ({ mockup }) => mockup?.duplicate !== undefined,
        run: ({ mockup }) => mockup.duplicate?.(),
    },
    {
        id: "mockup-copy-link",
        title: "Copy link",
        section: "Mockup",
        keywords: ["url", "share"],
        scope: "mockup",
        when: ({ mockup }) => Boolean(mockup?.key),
        run: ({ mockup, workspace }) =>
            void copyToClipboard(`${location.origin}/${workspace}/mockups/${mockup.key}`, "mockup link"),
    },
    {
        id: "mockup-delete",
        title: "Delete",
        section: "Mockup",
        keywords: ["remove"],
        destructive: true,
        startsGroup: true,
        movesFocus: true,
        scope: "mockup",
        when: ({ mockup }) => mockup?.remove !== undefined,
        run: ({ mockup }) => mockup.remove?.(),
    },
    {
        id: "mockup-comment-resolve",
        title: "Resolve comment",
        section: "Mockup",
        keywords: ["done", "close"],
        scope: "mockupComment",
        when: ({ mockupComment }) => mockupComment?.isResolved === false,
        run: ({ mockupComment }) => mockupComment.setResolved(true),
    },
    {
        id: "mockup-comment-reopen",
        title: "Reopen comment",
        section: "Mockup",
        scope: "mockupComment",
        when: ({ mockupComment }) => mockupComment?.isResolved === true,
        run: ({ mockupComment }) => mockupComment.setResolved(false),
    },
    {
        id: "mockup-comment-edit",
        title: "Edit comment",
        section: "Mockup",
        scope: "mockupComment",
        movesFocus: true,
        run: ({ mockupComment }) => mockupComment.edit(),
    },
    {
        id: "mockup-comment-delete",
        title: "Delete comment",
        section: "Mockup",
        keywords: ["remove"],
        destructive: true,
        startsGroup: true,
        movesFocus: true,
        scope: "mockupComment",
        run: ({ mockupComment }) => mockupComment.remove(),
    },
]
