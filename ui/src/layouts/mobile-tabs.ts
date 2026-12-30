/** The bottom bar tab a path belongs to. */
export function tabOf(pathname: string): string {
    const [, , first = "", , section] = pathname.split("/")
    if (first === "projects") return section && ["overview", "pages", "sessions"].includes(section) ? section : "issues"
    if (first === "issue") return "issues"
    if (first === "wiki" || first === "pages") return "pages"
    if (first === "") return "overview"
    if (["settings", "connect", "assistant", "loops", "plans", "mockups"].includes(first)) return "more"
    return first
}
