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

# Caddy serves an internal certificate, so Cloudflare must not verify it (Full, not Strict).
resource "cloudflare_zone_setting" "ssl" {
  zone_id    = local.zone_id
  setting_id = "ssl"
  value      = "full"
}
