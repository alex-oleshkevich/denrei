const ID_PREFIX = "mermaid-"
const DARK_TEXT = "#ffffff"

type Mermaid = typeof import("mermaid").default

let loading: Promise<Mermaid> | undefined

export function renderDiagram(id: string, source: string, isDark: boolean) {
    loading ??= import("mermaid").then((module) => module.default)
    const elementId = `${ID_PREFIX}${id.replace(/\W/g, "")}`

    return loading.then(async (mermaid) => {
        const fontFamily = getComputedStyle(document.body).fontFamily
        mermaid.initialize({
            fontFamily,
            startOnLoad: false,
            securityLevel: "strict",
            theme: isDark ? "dark" : "default",
            themeVariables: isDark
                ? { fontFamily, primaryTextColor: DARK_TEXT, textColor: DARK_TEXT, nodeTextColor: DARK_TEXT }
                : { fontFamily },
            htmlLabels: false,
            flowchart: { htmlLabels: false },
        })
        try {
            return (await mermaid.render(elementId, source)).svg
        } finally {
            document.getElementById(`d${elementId}`)?.remove()
        }
    })
}
