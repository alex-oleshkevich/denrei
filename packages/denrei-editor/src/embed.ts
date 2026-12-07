export type Embed = { provider: string; src: string }

type Provider = { name: string; match: (url: URL) => string | undefined; src: (id: string) => string }

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/
const VIMEO_ID = /^\d{6,12}$/
const LOOM_ID = /^[0-9a-f]{32}$/
const FIGMA_KEY = /^[A-Za-z0-9]{10,40}$/
const YOUTUBE_HOSTS = ["youtube.com", "www.youtube.com", "m.youtube.com"]
const VIMEO_HOSTS = ["vimeo.com", "www.vimeo.com"]
const LOOM_HOSTS = ["loom.com", "www.loom.com"]
const FIGMA_HOSTS = ["figma.com", "www.figma.com"]
const SHORTS_PATH = /^\/shorts\/([^/]+)\/?$/
const VIMEO_PATH = /^\/(\d+)\/?$/
const LOOM_PATH = /^\/share\/([^/]+)\/?$/
const FIGMA_PATH = /^\/(?:file|design|proto|board)\/([^/]+)(?:\/|$)/

const firstSegment = (path: string) => /^\/([^/]+)\/?$/.exec(path)?.[1]

const PROVIDERS: Provider[] = [
    {
        name: "YouTube",
        match: ({ hostname, pathname, searchParams }) => {
            const id =
                hostname === "youtu.be"
                    ? firstSegment(pathname)
                    : YOUTUBE_HOSTS.includes(hostname)
                      ? pathname === "/watch"
                          ? searchParams.get("v")
                          : SHORTS_PATH.exec(pathname)?.[1]
                      : undefined
            return id && YOUTUBE_ID.test(id) ? id : undefined
        },
        src: (id) => `https://www.youtube-nocookie.com/embed/${id}`,
    },
    {
        name: "Vimeo",
        match: ({ hostname, pathname }) => {
            const id = VIMEO_HOSTS.includes(hostname) ? VIMEO_PATH.exec(pathname)?.[1] : undefined
            return id && VIMEO_ID.test(id) ? id : undefined
        },
        src: (id) => `https://player.vimeo.com/video/${id}`,
    },
    {
        name: "Loom",
        match: ({ hostname, pathname }) => {
            const id = LOOM_HOSTS.includes(hostname) ? LOOM_PATH.exec(pathname)?.[1] : undefined
            return id && LOOM_ID.test(id) ? id : undefined
        },
        src: (id) => `https://www.loom.com/embed/${id}`,
    },
    {
        name: "Figma",
        match: ({ hostname, pathname }) => {
            const key = FIGMA_HOSTS.includes(hostname) ? FIGMA_PATH.exec(pathname)?.[1] : undefined
            return key && FIGMA_KEY.test(key) ? key : undefined
        },
        src: (key) =>
            `https://www.figma.com/embed?embed_host=denrei&url=${encodeURIComponent(`https://www.figma.com/design/${key}`)}`,
    },
]

export const EMBED_HOSTS = ["www.youtube-nocookie.com", "player.vimeo.com", "www.loom.com", "www.figma.com"]

export function parseEmbed(text: string): Embed | undefined {
    let url: URL
    try {
        url = new URL(text)
    } catch {
        return undefined
    }
    if (url.protocol !== "https:" || url.username || url.password || url.port) return undefined

    for (const provider of PROVIDERS) {
        const id = provider.match(url)
        if (id) return { provider: provider.name, src: provider.src(id) }
    }
    return undefined
}
