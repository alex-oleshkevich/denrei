import addonA11y from "@storybook/addon-a11y"
import { definePreview } from "@storybook/react-vite"

export default definePreview({
    addons: [addonA11y()],
    parameters: {
        // An accessibility violation fails the story's test, not just the panel.
        a11y: { test: "error" },
    },
})
