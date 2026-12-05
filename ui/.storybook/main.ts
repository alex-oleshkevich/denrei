import { defineMain } from "@storybook/react-vite/node"

export default defineMain({
    framework: "@storybook/react-vite",
    stories: ["../src/**/*.mdx", "../src/**/*.stories.tsx"],
    staticDirs: ["../public"],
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
