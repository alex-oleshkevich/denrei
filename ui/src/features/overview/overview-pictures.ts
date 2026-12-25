import type { OverviewPicture } from "./overview-sample"

const screen = (title: string, body: string) =>
    `data:image/svg+xml,${encodeURIComponent(
        `<svg xmlns="http://www.w3.org/2000/svg" width="960" height="600" viewBox="0 0 320 200"><rect width="320" height="200" fill="#f4f4f5"/><rect width="320" height="28" fill="#fff"/><text x="14" y="19" font-family="sans-serif" font-size="11" font-weight="600" fill="#27272a">${title}</text>${body}</svg>`,
    )}`

const row = (y: number, width: number) =>
    `<rect x="14" y="${y}" width="292" height="30" rx="5" fill="#fff"/><rect x="24" y="${y + 11}" width="${width}" height="8" rx="4" fill="#d4d4d8"/>`

export const samplePictures: OverviewPicture[] = [
    {
        picture_id: "order-screen",
        project_key: "SHOP",
        caption: "The new order screen",
        url: screen(
            "Your order",
            `${row(40, 150)}${row(76, 120)}${row(112, 170)}<rect x="14" y="156" width="292" height="30" rx="6" fill="#4f46e5"/><text x="160" y="175" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#fff">Pay now</text>`,
        ),
    },
    {
        picture_id: "guest-checkout",
        project_key: "SHOP",
        caption: "Checkout without an account",
        url: screen(
            "Checkout",
            `${row(40, 90)}${row(76, 140)}<rect x="14" y="120" width="12" height="12" rx="3" fill="#4f46e5"/><text x="34" y="130" font-family="sans-serif" font-size="10" fill="#52525b">Save my card for next time</text><rect x="14" y="156" width="292" height="30" rx="6" fill="#4f46e5"/><text x="160" y="175" text-anchor="middle" font-family="sans-serif" font-size="11" fill="#fff">Continue as guest</text>`,
        ),
    },
    {
        picture_id: "search",
        project_key: "SHOP",
        caption: "Search results appear as you type",
        url: screen(
            "Search",
            `<rect x="14" y="40" width="292" height="26" rx="13" fill="#fff" stroke="#d4d4d8"/><text x="28" y="57" font-family="sans-serif" font-size="10" fill="#52525b">red sho</text>${row(76, 110)}${row(112, 140)}${row(148, 90)}`,
        ),
    },
]
