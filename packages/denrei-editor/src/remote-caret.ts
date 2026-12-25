import type { Hue } from "@denrei/kit/components/app/initial-mark"

export type RemotePerson = { name: string; hue: Hue }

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
