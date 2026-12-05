export class FakeSocket {
    static instances: FakeSocket[] = []

    readyState = 0
    sent: string[] = []
    closed = false
    onopen: (() => void | Promise<void>) | null = null
    onmessage: ((event: { data: unknown }) => void) | null = null
    onclose: ((event: { code: number }) => void) | null = null

    constructor(readonly url: string) {
        FakeSocket.instances.push(this)
    }

    send(data: string) {
        this.sent.push(data)
    }

    close() {
        this.closed = true
    }

    async open() {
        this.readyState = 1
        await this.onopen?.()
    }

    receive(frame: unknown) {
        this.onmessage?.({ data: typeof frame === "string" ? frame : JSON.stringify({ v: 1, ...(frame as object) }) })
    }

    drop(code: number) {
        this.onclose?.({ code })
    }

    static create = (url: string) => new FakeSocket(url) as unknown as WebSocket
}
