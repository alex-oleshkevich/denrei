import { SearchIcon } from "lucide-react"
import preview from "../../../.storybook/preview"
import { InputGroup, InputGroupAddon, InputGroupInput } from "./input-group"

const meta = preview.meta({ component: InputGroup, title: "Primitives/Input group", tags: ["autodocs"] })

export const WithIcon = meta.story({
    render: () => (
        <InputGroup className="max-w-sm">
            <InputGroupInput aria-label="Search" placeholder="Search" />
            <InputGroupAddon>
                <SearchIcon />
            </InputGroupAddon>
        </InputGroup>
    ),
})
