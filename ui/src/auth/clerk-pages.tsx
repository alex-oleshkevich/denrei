import { SignIn, SignUp } from "@clerk/react"
import { FieldError } from "@denrei/kit/components/ui/field"
import logo from "@/assets/logo.svg"

// Clerk accepts CSS variables as values, so the prebuilt forms follow our theme, light or dark, as it switches.
const appearance = {
    variables: {
        colorBackground: "var(--card-surface)",
        colorForeground: "var(--fg-primary)",
        colorMuted: "var(--band)",
        colorMutedForeground: "var(--fg-tertiary)",
        colorPrimary: "var(--brand)",
        colorPrimaryForeground: "var(--brand-foreground)",
        colorDanger: "var(--error)",
        colorBorder: "var(--border)",
        colorInput: "var(--line-secondary)",
        colorRing: "var(--focus)",
        fontFamily: "inherit",
        borderRadius: "0.5rem",
    },
    options: { logoImageUrl: logo },
    elements: { logoImage: "size-16! [image-rendering:pixelated]" },
}

// Hash routing keeps Clerk's multi-step screens (factor, verify) inside our one /sign-in route.
type ClerkSignInProps = {
    refusal?: string
    redirect?: string
}

const pathWithRedirect = (path: string, redirect?: string) =>
    redirect ? `${path}?redirect=${encodeURIComponent(redirect)}` : path

export function ClerkSignIn({ refusal, redirect }: ClerkSignInProps) {
    return (
        <div className="grid min-h-svh place-items-center bg-frame p-card">
            <div className="flex flex-col items-center gap-3">
                {refusal && <FieldError>{refusal}</FieldError>}
                <SignIn
                    appearance={appearance}
                    routing="hash"
                    signUpUrl={pathWithRedirect("/sign-up", redirect)}
                    forceRedirectUrl={redirect ?? "/"}
                />
            </div>
        </div>
    )
}

export function ClerkSignUp({ redirect }: { redirect?: string }) {
    return (
        <div className="grid min-h-svh place-items-center bg-frame p-card">
            <SignUp
                appearance={appearance}
                routing="hash"
                signInUrl={pathWithRedirect("/sign-in", redirect)}
                forceRedirectUrl={redirect ?? "/"}
            />
        </div>
    )
}
