terraform {
  required_version = ">= 1.15"

  required_providers {
    cloudflare = {
      source  = "cloudflare/cloudflare"
      version = "~> 5.30"
    }
  }
}

provider "cloudflare" {}

locals {
  zone_id   = "19474fc925f21b1761cb9e0039975e40"
  server_ip = "89.167.14.128"
  automatic = 1
}

resource "cloudflare_dns_record" "dev" {
  zone_id = local.zone_id
  name    = "dev.denrei.dev"
  type    = "A"
  content = local.server_ip
  proxied = true
  ttl     = local.automatic
}

resource "cloudflare_dns_record" "prod" {
  zone_id = local.zone_id
  name    = "denrei.dev"
  type    = "A"
  content = local.server_ip
  proxied = true
  ttl     = local.automatic
}

# Clerk's production instance; Clerk verifies these, so Cloudflare must not proxy them.
resource "cloudflare_dns_record" "clerk" {
  for_each = {
    "clerk.denrei.dev"           = { type = "CNAME", content = "frontend-api.clerk.services" }
    "accounts.denrei.dev"        = { type = "CNAME", content = "accounts.clerk.services" }
    "clkmail.denrei.dev"         = { type = "CNAME", content = "mail.d2rsrj1dxl8l.clerk.services" }
    "clk._domainkey.denrei.dev"  = { type = "CNAME", content = "dkim1.d2rsrj1dxl8l.clerk.services" }
    "clk2._domainkey.denrei.dev" = { type = "CNAME", content = "dkim2.d2rsrj1dxl8l.clerk.services" }
    "_dmarc.denrei.dev"          = { type = "TXT", content = "\"v=DMARC1; p=none;\"" }
  }

  zone_id = local.zone_id
  name    = each.key
  type    = each.value.type
  content = each.value.content
  proxied = false
  ttl     = local.automatic
}

# Resend sends the app's email from denrei.dev; Resend verifies these, so Cloudflare must not proxy them.
resource "cloudflare_dns_record" "resend" {
  for_each = {
    dkim   = { name = "resend._domainkey.denrei.dev", type = "TXT", content = "\"p=MIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQCcDc7awugmwccFqcRyGcEsXU35H6llmleLkkCuUV2C48r7uLEybwS5oVSTavkSX0mKZbKi77D9phWBe+vMiVWlIkCGiSajkERnw6mQkNqd/zHjKggdtT5iTrrGTz6T7qhCYYdN779bYNqIeM8P/cAI9MW4nhbaXGJjed7cxh74mQIDAQAB\"" }
    spf    = { name = "send.denrei.dev", type = "TXT", content = "\"v=spf1 include:amazonses.com ~all\"" }
    bounce = { name = "send.denrei.dev", type = "MX", content = "feedback-smtp.eu-west-1.amazonses.com", priority = 10 }
    forge  = { name = "rsend.denrei.dev", type = "CNAME", content = "send.forge.rmta.net" }
  }

  zone_id  = local.zone_id
  name     = each.value.name
  type     = each.value.type
  content  = each.value.content
  priority = lookup(each.value, "priority", null)
  proxied  = false
  ttl      = local.automatic
}

# Google Search Console ownership proof, needed for OAuth brand verification.
resource "cloudflare_dns_record" "google_site_verification" {
  zone_id = local.zone_id
  name    = "denrei.dev"
  type    = "TXT"
  content = "\"google-site-verification=hgL1WqnTB4xKEtINwOt8VNgK551_u5hUq06ew29wlsM\""
  ttl     = local.automatic
}

# Caddy serves an internal certificate, so Cloudflare must not verify it (Full, not Strict).
resource "cloudflare_zone_setting" "ssl" {
  zone_id    = local.zone_id
  setting_id = "ssl"
  value      = "full"
}
