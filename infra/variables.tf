variable "region" {
  description = "AWS region. Mumbai is close to Pakistan and is enabled on every account."
  type        = string
  default     = "ap-south-1"
}

variable "instance_type" {
  description = "Server size. Must be an ARM (Graviton) type, because the image is arm64."
  type        = string
  default     = "t4g.small"
}

variable "ssh_cidr" {
  description = "The only address range allowed to SSH in, e.g. 203.0.113.7/32 for one address."
  type        = string

  validation {
    condition     = can(cidrhost(var.ssh_cidr, 0)) && !endswith(var.ssh_cidr, "/0")
    error_message = "Use your own address with /32 at the end, not the whole internet."
  }
}

variable "ssh_public_key_path" {
  description = "Public half of the SSH key that may log in."
  type        = string
  default     = "~/.ssh/id_ed25519.pub"
}

variable "domain" {
  description = "Domain that points at the server. Empty uses a free <ip>.sslip.io name, so HTTPS works without buying one."
  type        = string
  default     = ""
}
