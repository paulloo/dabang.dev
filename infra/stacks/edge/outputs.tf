# Worker names for wrangler deploy
output "worker_api_name" {
  value       = module.worker_api.name
  description = "API worker name for wrangler deploy"
}

output "worker_app_name" {
  value       = module.worker_app.name
  description = "App worker name for wrangler deploy"
}

output "worker_web_name" {
  value       = module.worker_web.name
  description = "Web worker name for wrangler deploy"
}

output "worker_studio_name" {
  value       = one(module.worker_studio[*].name)
  description = "Studio worker name for wrangler deploy (null if not provisioned)"
}

# Hyperdrive ID for wrangler.jsonc
output "hyperdrive_id" {
  value       = module.hyperdrive.id
  description = "Hyperdrive configuration ID for wrangler.jsonc"
}

output "hyperdrive_name" {
  value       = module.hyperdrive.name
  description = "Hyperdrive configuration name"
}

output "hostname" {
  value       = var.hostname != "" ? var.hostname : null
  description = "Configured hostname (null if using workers.dev)"
}
