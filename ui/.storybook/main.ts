import { defineMain } from "@storybook/react-vite/node"

export default defineMain({
    framework: "@storybook/react-vite",
    stories: [
        "../src/**/*.mdx",
        "../src/**/*.stories.tsx",
        "../../packages/kit/src/**/*.stories.tsx",
        "../../packages/denrei-editor/src/**/*.stories.tsx",
    ],
    staticDirs: ["./public"],
    storySorts: [
        {
            order: [
                "Introduction",
                "Primitives",
                ["Overview"],
                "Layout",
                ["Overview"],
                "Components",
                ["Overview"],
                "Blocks",
                ["Overview"],
                "Pages",
                ["Overview"],
            ],
        },
    ],
    addons: [
        "@storybook/addon-a11y",
        "@storybook/addon-vitest",
        "@storybook/addon-docs",
        "@storybook/addon-themes",
        "storybook-addon-pseudo-states",
        "@storybook/addon-mcp",
        "msw-storybook-addon",
    ],
})
