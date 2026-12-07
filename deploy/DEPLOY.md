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

`deploy/release.sh` does a release in one step. It fast-forwards `/opt/listi` to `origin/main`, runs `git` and `npm` as the owner of `/opt/listi` (never as root), restarts `listi-api` and checks `/api/health`. If a build or the health check fails, it goes back to the previous commit, rebuilds and restarts. It refuses a release that adds a file under `server/migrations/`; release those by hand (below).

Install it once, and again whenever `deploy/release.sh` changes. The installed copy is owned by root so nobody else can change what runs as root:

```bash
sudo install -o root -g root -m 0755 /opt/listi/deploy/release.sh /usr/local/sbin/listi-release
```

To let the `dev` agent user run releases, and nothing else as root, add a sudoers rule with `sudo visudo -f /etc/sudoers.d/listi-release`:

```
dev ALL=(root) NOPASSWD: /usr/local/sbin/listi-release "", /usr/local/sbin/listi-release --dry-run
```

Then:

```bash
sudo listi-release --dry-run   # list the commits that would go out; changes nothing
sudo listi-release             # release
```

### By hand, or when the release adds a migration

```bash
cd /opt/listi && git pull --ff-only && npm ci && npm run build
cd server && npm ci && npm run build
sudo -u listi node --env-file=.env dist/migrate.js   # only when the release adds a migration
sudo systemctl restart listi-api
```

Run the `git` and `npm` lines as the owner of `/opt/listi`, not with `sudo`.

## Backups

The data is the `listi` database and `/var/lib/listi/uploads`. Back up both, for example `sudo -u postgres pg_dump listi > listi-$(date +%F).sql`.
