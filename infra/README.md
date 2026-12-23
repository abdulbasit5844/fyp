# AWS server for the admin dashboard

Terraform config for one small EC2 server that runs `dashboard/server`: Caddy (HTTPS) in front of Node, with
MongoDB on the same machine. The camera, detection and `backend/` stay on the Pi, which syncs to this server.

Every command runs on the Mac, in this folder.

**This costs money** (roughly $14 a month in Mumbai, before any free credits) from `apply` until `destroy`.

## Sign in (once, and again when it expires)

```bash
aws login
```

It opens the browser. Choose the region `ap-south-1` if it asks.

## See what would be created (free, changes nothing)

```bash
terraform plan -var "ssh_cidr=$(curl -4s https://checkip.amazonaws.com)/32"
```

`ssh_cidr` is the only address that may SSH in. When your internet address changes, run `apply` again.

## Create it

```bash
terraform apply -var "ssh_cidr=$(curl -4s https://checkip.amazonaws.com)/32"
```

It prints the dashboard's `url` and the `ssh` command. The server then installs its software for a few minutes;
`sudo tail -f /var/log/dms-setup.log` on the server ends with `setup finished`. The URL answers with an error
until the dashboard's code is uploaded to `/opt/dms/dashboard/server`.

## Delete it (stops the cost)

```bash
terraform destroy -var "ssh_cidr=127.0.0.1/32"
```

**This also deletes the dashboard's database**, which is on the server's disk.

## Keep `terraform.tfstate`

It appears here after the first `apply` and is how Terraform knows what it created. It is not in git. If it is
lost, the server has to be deleted by hand in the AWS console.
