# One small server for the admin dashboard: Caddy (HTTPS) -> Node :4000 -> MongoDB.
# Only 80 and 443 are public; MongoDB listens on localhost.

locals {
  site = var.domain != "" ? var.domain : "${replace(aws_eip.dashboard.public_ip, ".", "-")}.sslip.io"
}

# --- Network ---

resource "aws_vpc" "main" {
  cidr_block = "10.0.0.0/16"
  tags       = { Name = "dms" }
}

resource "aws_internet_gateway" "main" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "dms" }
}

resource "aws_subnet" "public" {
  vpc_id     = aws_vpc.main.id
  cidr_block = "10.0.1.0/24"
  tags       = { Name = "dms-public" }
}

resource "aws_route_table" "public" {
  vpc_id = aws_vpc.main.id
  tags   = { Name = "dms-public" }

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.main.id
  }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

resource "aws_security_group" "dashboard" {
  name        = "dms-dashboard"
  description = "Public web, SSH from one address"
  vpc_id      = aws_vpc.main.id
}

resource "aws_vpc_security_group_ingress_rule" "web" {
  for_each = toset(["80", "443"])

  security_group_id = aws_security_group.dashboard.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.key)
  to_port           = tonumber(each.key)
}

resource "aws_vpc_security_group_ingress_rule" "ssh" {
  security_group_id = aws_security_group.dashboard.id
  cidr_ipv4         = var.ssh_cidr
  ip_protocol       = "tcp"
  from_port         = 22
  to_port           = 22
}

resource "aws_vpc_security_group_egress_rule" "all" {
  security_group_id = aws_security_group.dashboard.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

# The address is attached to the network card before the server exists, so the
# server has internet (and its final address) from its first boot.
resource "aws_network_interface" "dashboard" {
  subnet_id       = aws_subnet.public.id
  security_groups = [aws_security_group.dashboard.id]
}

resource "aws_eip" "dashboard" {
  domain            = "vpc"
  network_interface = aws_network_interface.dashboard.id
  tags              = { Name = "dms-dashboard" }

  depends_on = [aws_internet_gateway.main]
}

# --- Server ---

data "aws_ssm_parameter" "ubuntu" {
  name = "/aws/service/canonical/ubuntu/server/24.04/stable/current/arm64/hvm/ebs-gp3/ami-id"
}

resource "aws_key_pair" "admin" {
  key_name   = "dms-admin"
  public_key = file(pathexpand(var.ssh_public_key_path))
}

resource "aws_instance" "dashboard" {
  ami           = data.aws_ssm_parameter.ubuntu.insecure_value
  instance_type = var.instance_type
  key_name      = aws_key_pair.admin.key_name
  user_data     = templatefile("${path.module}/setup.sh.tftpl", { site = local.site })
  tags          = { Name = "dms-dashboard" }

  primary_network_interface {
    network_interface_id = aws_network_interface.dashboard.id
  }

  root_block_device {
    volume_type = "gp3"
    volume_size = 20
    encrypted   = true
  }

  metadata_options {
    http_tokens = "required"
  }

  # Slow down when out of CPU credits instead of billing extra.
  credit_specification {
    cpu_credits = "standard"
  }

  # The database is on this server's disk. Without this, a newer Ubuntu image
  # would make the next apply replace the server and lose the data.
  lifecycle {
    ignore_changes = [ami, user_data]
  }

  depends_on = [aws_route_table_association.public, aws_vpc_security_group_egress_rule.all]
}
