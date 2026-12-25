import preview from "../../../.storybook/preview"
import { samplePictures } from "./overview-pictures"
import { PictureGrid } from "./work-blocks"

const meta = preview.meta({
    title: "Blocks/Overview/Pictures",
    component: PictureGrid,
    args: { heading: "The new screens", pictures: samplePictures },
})

export const Default = meta.story({})

export const OnePicture = meta.story({ args: { pictures: samplePictures.slice(0, 1) } })

export const LongCaption = meta.story({
    args: {
        pictures: samplePictures.map((picture) => ({
            ...picture,
            caption: `${picture.caption}, as a guest sees it on a small phone in dark light`,
        })),
    },
})

export const Dark = meta.story({ globals: { theme: "dark" } })
