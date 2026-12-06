# Deploying Listi on the VPS

Run these as the operator. Nothing here is automated, and nothing touches other sites on the host.

## First time

1. Create the database and a login for it (choose your own password):
   ```bash
   sudo -u postgres psql -c "CREATE ROLE listi_app LOGIN PASSWORD 'CHOOSE_A_PASSWORD'"
   sudo -u postgres psql -c "CREATE DATABASE listi OWNER listi_app"
   ```
2. Create the service user and folders:
   ```bash
   sudo useradd --system --home /opt/listi --shell /usr/sbin/nologin listi
   sudo mkdir -p /opt/listi /var/lib/listi/uploads
   sudo chown -R listi:listi /var/lib/listi
   ```
3. Get the code and build it:
   ```bash
   sudo git clone https://github.com/Illustriober-Creatives/futureapp.git /opt/listi
   cd /opt/listi && sudo npm ci && sudo npm run build
   cd server && sudo npm ci && sudo npm run build
   ```
4. Create `/opt/listi/server/.env` from `server/.env.example`. Generate the secret with `openssl rand -hex 48`. Make it readable only by the service user: `sudo chown listi:listi .env && sudo chmod 600 .env`.
5. Apply the schema: `cd /opt/listi/server && sudo -u listi node --env-file=.env dist/migrate.js`
6. Install the service: `sudo cp /opt/listi/deploy/listi-api.service /etc/systemd/system/ && sudo systemctl daemon-reload && sudo systemctl enable --now listi-api`
7. Add the site: copy `deploy/nginx-listi.conf` to `/etc/nginx/sites-available/listi`, link it into `sites-enabled`, then `sudo nginx -t && sudo systemctl reload nginx`.
8. Test before switching DNS, while the domain still points elsewhere: `curl --resolve listi.illustriober.com:80:127.0.0.1 http://listi.illustriober.com/api/health` returns `{"ok":true}`.
9. In Cloudflare DNS for `illustriober.com`, replace the `listi` record with an `A` record to the server's IPv4 address and an `AAAA` record to its IPv6 address. Set both to DNS only (grey cloud) so the certificate can be issued. Once the page loads over HTTP, run `sudo certbot --nginx -d listi.illustriober.com`.
10. Check: `curl https://listi.illustriober.com/api/health` returns `{"ok":true}`. Then pause the old Vercel project once you are happy.

## Each release

```bash
cd /opt/listi && sudo git pull && sudo npm ci && sudo npm run build
cd server && sudo npm ci && sudo npm run build
sudo -u listi node --env-file=.env dist/migrate.js   # only when the release adds a migration
sudo systemctl restart listi-api
```

## Backups

The data is the `listi` database and `/var/lib/listi/uploads`. Back up both, for example `sudo -u postgres pg_dump listi > listi-$(date +%F).sql`.
