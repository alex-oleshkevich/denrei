import { isUploadingHere } from "@denrei/editor"
import { Awareness, applyAwarenessUpdate, encodeAwarenessUpdate, removeAwarenessStates } from "y-protocols/awareness"
import {
    applyUpdate,
    Doc,
    encodeStateAsUpdate,
    encodeStateVector,
    mergeUpdates,
    XmlElement,
    type XmlFragment,
    XmlText,
} from "yjs"
import type { TokenGetter } from "@/lib/api"
import { createOfflineTracker } from "./live/offline-tracker"
import { openLiveSocket } from "./live/socket"

const MESSAGE_SYNC = 0
const MESSAGE_AWARENESS = 1
const SYNC_STEP_1 = 0
const SYNC_STEP_2 = 1
const SYNC_UPDATE = 2
const VARINT_BITS = 0x7f
const VARINT_MORE = 0x80
const CLOSE_NO_PAGE = 4404
const RECONNECT_CODES = [1000, 1001, 1005, 1006, 1011, 1012, 1013, 4401]
const SHARED_FIELD = "default"
const SERVER = "server"
const PROBE_MS = 15_000

export type PageDocumentEnding = "no_access" | "failed"

export type PageDocumentState = {
    doc: Doc
    awareness: Awareness
    isSynced: boolean
    isOffline: boolean
    isTooLong: boolean
    hasUnsent: () => boolean
    ending?: PageDocumentEnding
    isBlank: () => boolean
    isUploading: () => boolean
    dropUploads: () => void
}

export type PageDocumentOptions = {
    url: string
    getToken: TokenGetter
    onSessionEnded: () => void
    onChange: (state: PageDocumentState) => void
}

// y-protocols frames: one-byte tags, then one payload prefixed with its length as an unsigned varint.
function frame(tags: number[], payload: Uint8Array): Uint8Array {
    const head = [...tags]
    let rest = payload.length
    while (rest > VARINT_BITS) {
        head.push((rest & VARINT_BITS) | VARINT_MORE)
        rest = Math.floor(rest / VARINT_MORE)
    }
    head.push(rest)
    const bytes = new Uint8Array(head.length + payload.length)
    bytes.set(head)
    bytes.set(payload, head.length)
    return bytes
}

function payloadAt(bytes: Uint8Array, offset: number) {
    let start = offset
    let length = 0
    let scale = 1
    let byte = VARINT_MORE
    while (byte & VARINT_MORE) {
        byte = bytes[start++] ?? 0
        length += (byte & VARINT_BITS) * scale
        scale *= VARINT_MORE
    }
    return bytes.subarray(start, start + length)
}

function isEmpty(doc: Doc) {
    const fragment = doc.getXmlFragment(SHARED_FIELD)
    const first = fragment.get(0)
    return (
        fragment.length === 0 ||
        (fragment.length === 1 &&
            first instanceof XmlElement &&
            first.nodeName === "paragraph" &&
            first.toArray().every((child) => child instanceof XmlText && child.length === 0))
    )
}

export function openPageDocument({ url, getToken, onSessionEnded, onChange }: PageDocumentOptions): () => void {
    let socket: WebSocket | undefined
    let documentId: string | undefined
    let isReady = false
    let hasTyped = false
    let updates: Uint8Array[] = []
    let cursors: Uint8Array[] = []
    let frameId: number | undefined
    let hasUnsent = false
    let isStoreFailing = false
    let editedSinceProbe = false
    let probeTimer: ReturnType<typeof setTimeout> | undefined
    let state = start(new Doc())
    const tracker = createOfflineTracker((isOffline) => update({ isOffline }))

    function start(doc: Doc): PageDocumentState {
        const awareness = new Awareness(doc)
        doc.on("update", (change: Uint8Array, origin: unknown) => {
            if (origin === SERVER || doc !== state.doc) return
            hasTyped ||= !isEmpty(doc)
            hasUnsent = true
            editedSinceProbe = true
            if (send(frame([MESSAGE_SYNC, SYNC_UPDATE], change))) probe()
        })
        awareness.on("update", (_: unknown, origin: unknown) => {
            if (origin === "local" && awareness === state.awareness) sendCursor()
        })
        doc.on("destroy", () => {
            if (doc === state.doc) stop("failed")
        })
        const isBlank = () => state.isSynced && !hasTyped && isEmpty(doc)
        const uploads = () => [
            ...doc
                .getXmlFragment(SHARED_FIELD)
                .createTreeWalker(
                    (node) =>
                        node instanceof XmlElement &&
                        node.nodeName === "media" &&
                        node.getAttribute("state") === "pending" &&
                        isUploadingHere(String(node.getAttribute("file_id"))),
                ),
        ]
        const isUploading = () => uploads().length > 0
        const dropUploads = () =>
            doc.transact(() => {
                for (const node of uploads()) {
                    const parent = node.parent as XmlElement | XmlFragment
                    parent.delete(parent.toArray().indexOf(node))
                }
            })
        return {
            doc,
            awareness,
            isSynced: false,
            isOffline: false,
            isTooLong: false,
            hasUnsent: () => hasUnsent || isStoreFailing,
            isBlank,
            isUploading,
            dropUploads,
        }
    }

    function update(change: Partial<PageDocumentState>) {
        const names = Object.keys(change) as (keyof PageDocumentState)[]
        if (names.every((name) => state[name] === change[name])) return
        state = { ...state, ...change }
        onChange(state)
    }

    function send(message: Uint8Array) {
        if (!isReady || socket?.readyState !== WebSocket.OPEN) return false
        socket.send(message)
        return true
    }

    function sendCursor() {
        send(frame([MESSAGE_AWARENESS], encodeAwarenessUpdate(state.awareness, [state.doc.clientID])))
    }

    function replaceDocument() {
        const old = state
        hasTyped = false
        updates = []
        cursors = []
        state = start(new Doc())
        old.awareness.destroy()
        old.doc.destroy()
    }

    function receiveText(text: string) {
        const message: { type?: string; document_id?: string; ok?: boolean } = JSON.parse(text)
        if (message.type === "saving") return update({ isTooLong: !message.ok })
        if (message.type === "stored") {
            isStoreFailing = !message.ok
            return
        }
        if (message.type !== "document") return

        // A new document starts from the saved text, so what this tab could not send would be lost.
        if (documentId !== undefined && message.document_id !== documentId) {
            if (state.hasUnsent()) return stop("failed")
            replaceDocument()
            onChange(state)
        }
        documentId = message.document_id
        // The answer to the next probe confirms that the server has all the text.
        hasUnsent ||= isStoreFailing
        isStoreFailing = false
        update({ isTooLong: false })
    }

    // Other people's changes land once per frame: one editor pass draws every letter that arrived meanwhile.
    function applyArrived() {
        if (frameId !== undefined) cancelAnimationFrame(frameId)
        frameId = undefined
        const arrived = updates
        updates = []
        if (arrived.length > 0) applyUpdate(state.doc, mergeUpdates(arrived), SERVER)
        for (const cursor of cursors.splice(0)) applyAwarenessUpdate(state.awareness, cursor, SERVER)
    }

    function receiveBinary(bytes: Uint8Array) {
        if (bytes[0] === MESSAGE_AWARENESS) cursors.push(payloadAt(bytes, 1))
        else {
            const step = bytes[1]
            const payload = payloadAt(bytes, 2)
            if (step === SYNC_STEP_1) {
                isReady = true
                tracker.update("open")
                send(frame([MESSAGE_SYNC, SYNC_STEP_2], encodeStateAsUpdate(state.doc, payload)))
                probe()
                sendCursor()
                return
            }
            updates.push(payload)
            if (step === SYNC_STEP_2) {
                clearTimeout(probeTimer)
                probeTimer = undefined
                applyArrived()
                if (editedSinceProbe) probe()
                else hasUnsent = false
                if (!state.isSynced) update({ isSynced: true })
                return
            }
        }
        if (document.hidden) applyArrived()
        else frameId ??= requestAnimationFrame(applyArrived)
    }

    function dropOthers() {
        const { doc, awareness } = state
        const others = [...awareness.getStates().keys()].filter((clientId) => clientId !== doc.clientID)
        removeAwarenessStates(awareness, others, SERVER)
        // Their cursors come back with the clocks they had, which the kept clocks would turn away.
        for (const clientId of others) awareness.meta.delete(clientId)
    }

    // The server answers a SyncStep1 after applying the updates sent before it.
    function probe() {
        if (probeTimer !== undefined || !send(frame([MESSAGE_SYNC, SYNC_STEP_1], encodeStateVector(state.doc)))) return
        editedSinceProbe = false
        probeTimer = setTimeout(() => reconnect(), PROBE_MS)
    }

    const { close, reconnect } = openLiveSocket({
        url,
        getToken,
        onSessionEnded,
        createSocket: (target) => {
            socket = new WebSocket(target)
            socket.binaryType = "arraybuffer"
            return socket
        },
        onMessage: (data) =>
            typeof data === "string" ? receiveText(data) : receiveBinary(new Uint8Array(data as ArrayBuffer)),
        onState: (socketState) => {
            if (socketState === "forbidden") return stop("no_access")
            if (socketState !== "closed") return
            isReady = false
            clearTimeout(probeTimer)
            probeTimer = undefined
            tracker.update("closed")
            dropOthers()
        },
        reconnects: (code, reason) => {
            // An undo may bring the page back at once. One that is still in the trash closes the next socket for good.
            if (code === CLOSE_NO_PAGE && reason === "page trashed") return true
            if (RECONNECT_CODES.includes(code)) return true
            stop("failed")
            return false
        },
    })

    function stop(ending?: PageDocumentEnding) {
        if (frameId !== undefined) cancelAnimationFrame(frameId)
        clearTimeout(probeTimer)
        close()
        tracker.stop()
        dropOthers()
        state.awareness.destroy()
        if (ending) update({ ending })
    }

    return () => stop()
}
