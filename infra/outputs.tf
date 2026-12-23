output "url" {
  description = "Dashboard address, also the units' DASHBOARD_URL."
  value       = "https://${local.site}"
}

output "ssh" {
  description = "Command to log in to the server."
  value       = "ssh ubuntu@${aws_eip.dashboard.public_ip}"
}
