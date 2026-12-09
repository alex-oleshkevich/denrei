export class ApiError extends Error {
    constructor(
        readonly status: number,
        message: string,
        readonly fields: Record<string, string> = {},
        readonly body: unknown = null,
    ) {
        super(message)
    }
}
