import { fn } from "storybook/test"
import preview from "../../../.storybook/preview"
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    AlertDialogTrigger,
} from "./alert-dialog"
import { Button } from "./button"

const onAction = fn()

const meta = preview.meta({
    title: "Primitives/Alert dialog",
    tags: ["autodocs"],
    component: AlertDialog,
    render: (args) => (
        <AlertDialog {...args}>
            <AlertDialogTrigger render={<Button variant="outline">Disable member</Button>} />
            <AlertDialogContent>
                <AlertDialogHeader>
                    <AlertDialogTitle>Disable Avery Chen?</AlertDialogTitle>
                    <AlertDialogDescription>Avery loses access to this workspace.</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                    <AlertDialogCancel>Cancel</AlertDialogCancel>
                    <AlertDialogAction onClick={onAction}>Disable member</AlertDialogAction>
                </AlertDialogFooter>
            </AlertDialogContent>
        </AlertDialog>
    ),
})

export const Default = meta.story({})
