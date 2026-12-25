import { use } from "react"
import { useBoard, useBoardUi } from "../board-ui"
import { ScreenLookContext } from "../ScreenNode"
import { linksFrom } from "./play-links"
import { ScreenPlay } from "./ScreenPlay"

/** Plays the screens of the board while a person asked for it. */
export function BoardPlay() {
    const { screens, allItems } = useBoard()
    const { theme, components } = use(ScreenLookContext)
    const playId = useBoardUi((ui) => ui.playId)
    if (!playId) return null
    return (
        <ScreenPlay
            screens={screens.inOrder()}
            components={components}
            startId={playId}
            linksFrom={(mockup_id) => linksFrom(allItems(), mockup_id)}
            theme={theme}
            onThemeToggle={screens.toggleTheme}
            onClose={screens.endPlay}
        />
    )
}
