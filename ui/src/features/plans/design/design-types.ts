import type { MemberRef } from "@/features/sessions"

export type Device = "phone" | "tablet" | "desktop"

export type PartValue = string | number | boolean | string[]

/** A part without a parent sits at the top of the screen. */
export type PartPlace = { parent: string | null; slot: string; order: number }

/** `type` names a component of the catalog, or `own:<mockup_id>` for one that the project made. */
export type Part = {
    type: string
    place: PartPlace
    props: Record<string, PartValue>
    /** The screen that a click on the part goes to in Play. */
    opens_id?: string
}

export type Parts = Record<string, Part>

/** Small changes by id, so a person and an agent can edit one screen at the same time. */
export type PartEdit =
    | { op: "add"; part_id: string; part: Part }
    | { op: "set"; part_id: string; props: Record<string, PartValue | null> }
    | { op: "link"; part_id: string; opens_id: string | null }
    | { op: "move"; part_id: string; place: PartPlace }
    /** With `if_empty` a part that holds something stays. */
    | { op: "remove"; part_id: string; if_empty?: boolean }

export type MockupComment = {
    comment_id: string
    /** Without a part the comment is on the screen itself. */
    part_id: string | null
    /** From 0 to 1, inside the part or the screen. */
    x: number
    y: number
    body: string
    author: MemberRef
    is_resolved: boolean
    created_at: string
}

/** The screen itself: parts, or HTML that is only shown. */
export type ScreenContent = { parts: Parts; html: null } | { parts: null; html: string }

export type MockupVersion = {
    number: number
    content: ScreenContent
    prompt: string | null
    author: MemberRef
    created_at: string
    approved_at: string | null
}

export type Mockup = {
    mockup_id: string
    kind: "screen" | "component"
    /** Such as MCK-12. A component has none. */
    key: string | null
    name: string
    device: Device
    /** Stands for the name, the device and the content. The board sends it back with Undo. */
    look?: string
    content: ScreenContent
    plan: { plan_id: string; title: string } | null
    project: { project_id: string; key: string; name: string } | null
    variant_of_id: string | null
    /** The code file that an agent recreated a component from. */
    source_path: string | null
    approved_version: number | null
    /** Agents build the approved version, so the newer changes wait for another approval. */
    is_changed_since_approval: boolean
    comments: MockupComment[]
    updated_at: string
}

export const DEVICE_SIZE: Record<Device, { label: string; width: number; height: number }> = {
    phone: { label: "Phone", width: 375, height: 812 },
    tablet: { label: "Tablet", width: 834, height: 1112 },
    desktop: { label: "Desktop", width: 1280, height: 800 },
}
