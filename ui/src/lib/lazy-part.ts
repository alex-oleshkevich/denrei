import { type AsyncRouteComponent, lazyRouteComponent } from "@tanstack/react-router"
import { queryClient } from "./query-client"

const IDLE_CHECK_MS = 2000

export function whenIdle(task: () => unknown) {
    setTimeout(() => (queryClient.isFetching() ? whenIdle(task) : task()), IDLE_CHECK_MS)
}

export function lazyPart<Name extends string, Props>(
    load: () => Promise<Record<Name, (props: Props) => unknown>>,
    name: Name,
) {
    const part = lazyRouteComponent(load, name) as AsyncRouteComponent<Props>
    // The part remembers a failed load and reloads the page when it renders, so it hears only of a load that worked.
    whenIdle(() =>
        load().then(
            () => part.preload?.(),
            () => {},
        ),
    )
    return part
}
