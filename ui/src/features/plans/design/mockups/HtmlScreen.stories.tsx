import preview from "../../../../../.storybook/preview"
import { DEVICE_SIZE } from "../design-types"
import { HtmlScreen } from "./HtmlScreen"
import { htmlMockup } from "./mockups-sample"

const { width, height } = DEVICE_SIZE.phone

/** Everything in it that is red would show that something ran, loaded or opened. */
const hostileHtml = `<style>
@import url("https://hostile.example/style.css");
body { font: 16px system-ui; margin: 24px; background-image: url("https://hostile.example/background.png") }
a { display: block; padding: 12px 0 }
</style>
<meta http-equiv="refresh" content="1; url=https://hostile.example/refresh">
<base href="https://hostile.example/">
<h1>Nothing happens here</h1>
<p id="script">The script did not run.</p>
<img src="https://hostile.example/pixel.png" alt="The picture did not load." onerror="document.body.style.background = 'red'">
<a href="https://hostile.example/link" target="_top">A link to another site</a>
<a href="https://hostile.example/popup" target="_blank">A link to a new tab</a>
<form action="https://hostile.example/form"><button autofocus>Send a form</button></form>
<iframe src="https://hostile.example/frame"></iframe>
<script src="https://hostile.example/script.js"></script>
<script>
document.getElementById("script").textContent = "The script ran."
document.body.style.background = "red"
parent.document.title = "Taken over"
fetch("https://hostile.example/fetch")
</script>`

const meta = preview.meta({
    title: "Blocks/Plans/Mockups/HTML screen",
    component: HtmlScreen,
    args: { html: htmlMockup.content.html ?? "", title: "Route map", theme: "light", style: { width, height } },
})

export const Default = meta.story({})

/** It wants to run a script, load a picture and a style from the web, and open links. Nothing of that happens. */
export const Hostile = meta.story({ args: { html: hostileHtml, title: "A hostile screen" } })
