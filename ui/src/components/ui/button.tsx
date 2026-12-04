import { Button as ButtonPrimitive } from "@base-ui/react/button"
import { cva, type VariantProps } from "class-variance-authority"
import { cn } from "@/lib/utils"

const buttonVariants = cva(
    "group/button inline-flex shrink-0 select-none items-center justify-center whitespace-nowrap rounded-lg border border-transparent bg-clip-padding font-medium text-ui outline-none transition-all focus-visible:border-focus focus-visible:ring-2 focus-visible:ring-focus active:not-aria-[haspopup]:translate-y-px disabled:cursor-not-allowed disabled:text-fg-tertiary disabled:shadow-none aria-invalid:border-error aria-invalid:ring-2 aria-invalid:ring-error [&_svg:not([class*='size-'])]:size-4 [&_svg]:pointer-events-none [&_svg]:shrink-0",
    {
        variants: {
            variant: {
                default: "bg-brand text-brand-foreground hover:bg-brand-hover disabled:bg-band disabled:hover:bg-band",
                outline:
                    "border-line-primary bg-level-0 hover:bg-hover hover:text-fg-primary disabled:bg-band disabled:hover:bg-band aria-expanded:bg-hover aria-expanded:text-fg-primary",
                secondary:
                    "bg-level-2 text-fg-primary hover:bg-selected disabled:bg-band disabled:hover:bg-band aria-expanded:bg-level-2 aria-expanded:text-fg-primary",
                ghost: "hover:bg-hover hover:text-fg-primary aria-expanded:bg-hover aria-expanded:text-fg-primary",
                destructive:
                    "bg-band text-error hover:bg-hover focus-visible:border-error focus-visible:ring-error disabled:bg-band disabled:hover:bg-band",
                link: "text-brand underline-offset-4 hover:underline",
            },
            size: {
                default: "h-control gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
                xs: "h-pill gap-1 in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),10px)] px-2 text-meta has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3",
                sm: "h-control gap-1.5 in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),12px)] px-2.5 text-ui has-data-[icon=inline-end]:pr-1.5 has-data-[icon=inline-start]:pl-1.5 [&_svg:not([class*='size-'])]:size-3.5",
                lg: "h-band gap-1.5 px-3 has-data-[icon=inline-end]:pr-2 has-data-[icon=inline-start]:pl-2",
                icon: "size-control",
                "icon-xs":
                    "size-pill in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),10px)] [&_svg:not([class*='size-'])]:size-3",
                "icon-sm": "size-control in-data-[slot=button-group]:rounded-lg rounded-[min(var(--radius-md),12px)]",
                "icon-lg": "size-band",
            },
        },
        defaultVariants: {
            variant: "default",
            size: "default",
        },
    },
)

function Button({
    className,
    variant = "default",
    size = "default",
    ...props
}: ButtonPrimitive.Props & VariantProps<typeof buttonVariants>) {
    return (
        <ButtonPrimitive data-slot="button" className={cn(buttonVariants({ variant, size, className }))} {...props} />
    )
}

export { Button, buttonVariants }
