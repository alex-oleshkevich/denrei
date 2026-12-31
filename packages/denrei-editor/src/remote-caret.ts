import type { Hue } from "@denrei/kit/components/app/initial-mark"

export type RemotePerson = { name: string; hue: Hue }

// A browser may round the start time that it keeps.
const START_TIME_ERROR_MS = 1

const hueStyle = (hue: Hue) => `--remote-hue: var(--hue-${hue}-solid)`

export function remoteCaret(person: RemotePerson): HTMLElement {
    const caret = document.createElement("span")
    caret.className = "remote-caret"
    caret.setAttribute("aria-hidden", "true")
    caret.setAttribute("style", hueStyle(person.hue))

    const label = document.createElement("span")
    label.className = "remote-caret-label"
    label.textContent = person.name
    caret.append(label)
    return caret
}

export function remoteSelection(person: RemotePerson) {
    return { class: "remote-selection", style: hueStyle(person.hue) }
}

/** Text that was just changed for this person: the tint fades, counted from `changedAt`. */
export function remoteChange(person: RemotePerson, changedAt: number) {
    return { class: "remote-change change-tint", style: hueStyle(person.hue), "data-changed-at": String(changedAt) }
}

// A redraw makes new elements, whose fade would start over, so each one is set to the change's own time.
export function resumeFades(root: Element) {
    for (const element of root.getElementsByClassName("remote-change")) {
        const changedAt = Number(element.getAttribute("data-changed-at"))
        for (const fade of element.getAnimations())
            if (Math.abs(Number(fade.startTime) - changedAt) > START_TIME_ERROR_MS) fade.startTime = changedAt
    }
}
