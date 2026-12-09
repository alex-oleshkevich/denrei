import { linkOptions } from "@tanstack/react-router"
import { slugify } from "./slug"

const PAGE_ID_CHARS = 36
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const WIKI_HOME = "wiki"

export type PageLinkTarget = { page_id: string; title: string; home: string; is_index: boolean }

export function pageRef(title: string, page_id: string): string {
    const slug = slugify(title)
    return slug ? `${slug}-${page_id}` : page_id
}

export function pageIdFromRef(page_ref: string): string | undefined {
    const page_id = page_ref.slice(-PAGE_ID_CHARS)
    const head = page_ref.slice(0, -PAGE_ID_CHARS)
    if (!UUID_PATTERN.test(page_id)) return undefined
    return head === "" || head.endsWith("-") ? page_id : undefined
}

export function pageLink(workspace: string, page: PageLinkTarget) {
    if (page.is_index && page.home === WIKI_HOME) return linkOptions({ to: "/$workspace/wiki", params: { workspace } })
    if (page.is_index) {
        return linkOptions({
            to: "/$workspace/projects/$key/$section",
            params: { workspace, key: page.home, section: "pages" },
        })
    }
    return linkOptions({
        to: "/$workspace/pages/$page_ref",
        params: { workspace, page_ref: pageRef(page.title, page.page_id) },
    })
}
