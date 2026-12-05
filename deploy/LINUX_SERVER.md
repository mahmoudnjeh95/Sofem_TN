# Moving SOFEM to your own Linux server

Until then the app stays on Render + Neon, with the nightly encrypted backup in
`.github/workflows/backup.yml`. This guide is for the day the server arrives.

## 1. The server
- **Recommended:** 4 vCPU, 8 GB RAM, 100 GB SSD, Ubuntu Server 24.04 LTS. A cloud VPS
  (OVH, Hetzner, Contabo…) or a machine in the factory. If it's in the factory, add a UPS
  (backup battery) and keep a copy of every backup *outside* the building.
- A domain name (e.g. `erp.sofem.tn`) with a DNS **A record** pointing to the server's public IP.
- Ports 80 and 443 open to the internet (HTTPS certificates are automatic).

## 2. Prepare it (once, as root)
```bash
apt update && apt upgrade -y
apt install -y ca-certificates curl git ufw unattended-upgrades
dpkg-reconfigure -plow unattended-upgrades        # automatic security updates
timedatectl set-timezone Africa/Tunis
ufw allow OpenSSH && ufw allow 80 && ufw allow 443 && ufw enable
curl -fsSL https://get.docker.com | sh            # Docker + docker compose
adduser sofem && usermod -aG docker sofem         # day-to-day user
```
Use SSH keys and turn off password login (`PasswordAuthentication no` in `/etc/ssh/sshd_config`).

## 3. Install the app (as `sofem`)
```bash
git clone https://github.com/mahmoudnjeh95/Sofem_TN.git && cd Sofem_TN/deploy
cp .env.server.example .env && nano .env
```
- Use the **same `SECRET_KEY` as on Render**: users stay signed in and the PIN index stays valid.
- `BACKUP_PASSPHRASE`: write it down somewhere safe outside the server.

```bash
docker compose up -d --build
docker compose ps                 # all "running"/"healthy"
curl -s https://$DOMAIN/api/health   # {"status":"ok","database":"ok",...}
```

## 4. Move the data from Neon (evening or weekend, ~15 min)
1. Tell users to stop working, then dump Neon (use the **direct** URL, not `-pooler`):
   ```bash
   docker run --rm -v "$PWD":/out postgres:17 \
     pg_dump --format=custom --no-owner --no-privileges -f /out/neon.dump "postgresql://…neon.tech/neondb?sslmode=require"
   ```
2. Load it into the server's database:
   ```bash
   docker compose stop app
   docker compose cp neon.dump db:/tmp/neon.dump
   docker compose exec db pg_restore --no-owner --no-privileges --clean --if-exists -U sofem -d sofem /tmp/neon.dump
   docker compose start app
   ```
3. Check: sign in, open the latest invoices, stock, and treasury balances; compare with Render.
4. Switch the domain, or tell users the new address. Keep Render and Neon (read-only) for a month, then delete them.

## 5. Backups
- Every night at 02:00 the `backup` container writes `deploy/backups/sofem_YYYYMMDD_HHMM.dump.gpg`
  (encrypted, kept 30 days). Run one now: `docker compose exec backup bash /backup.sh once`.
- **Off-site copy (required):** a server that burns or gets stolen takes its backups with it.
  Simplest: [rclone](https://rclone.org) to Google Drive / OneDrive / S3, from the server's crontab:
  ```
  30 3 * * * rclone copy /home/sofem/Sofem_TN/deploy/backups remote:sofem-backups --max-age 48h
  ```
  You can also keep the GitHub nightly backup running: point its `BACKUP_DATABASE_URL` secret at the
  server (that needs the database port opened to GitHub, so rclone is usually simpler).
- **Test a restore every 3 months** (into a throwaway database):
  ```bash
  gpg --batch --decrypt --passphrase "$BACKUP_PASSPHRASE" backups/sofem_….dump.gpg > /tmp/t.dump
  docker compose exec db createdb -U sofem restore_test
  docker compose cp /tmp/t.dump db:/tmp/t.dump
  docker compose exec db pg_restore --no-owner -U sofem -d restore_test /tmp/t.dump
  docker compose exec db psql -U sofem -d restore_test -c "select count(*) from factures"
  docker compose exec db dropdb -U sofem restore_test
  ```

## 6. Updates
```bash
cd ~/Sofem_TN && git pull && cd deploy && docker compose up -d --build
```
Database migrations run automatically at start-up. Take a backup first (`backup.sh once`).

## 7. Monitoring
- Uptime: a free [UptimeRobot](https://uptimerobot.com) or Better Stack check on `https://$DOMAIN/api/health`
  (it answers 503 when the database is down) sends an e-mail or SMS when the site stops.
- Errors: put a `SENTRY_DSN` in `.env` to get an e-mail for each server error.
- Logs: `docker compose logs -f app`.
