# PBJT CMS Infrastructure (`cms.pbjt.ac.id`)

Repository infrastruktur terpisah untuk menjalankan **Directus 12.8.0 + PostgreSQL 16** di atas **Docker Swarm VPS**, diproxy melalui **NGINX Ingress (`front-tier`)** dan dilindungi oleh **Cloudflare**.

## Struktur Folder

```text
cms/
├── .github/workflows/deploy-cms.yml   # CI/CD otomatis ke Docker Swarm VPS
├── nginx/cms.pbjt.ac.id.conf          # Virtual host NGINX reverse proxy
├── .env.example                       # Template environment variables
├── .gitignore                         # Memastikan .env asli tidak ter-commit
├── docker-stack-directus.yml          # Definisi stack Docker Swarm (Postgres 16 + Directus 12.8.0)
└── README.md                          # Panduan setup & deploy
```

## Setup Awal (1 Kali Saja)

### 1. Inisialisasi Git & Push ke GitHub Private (`ginganomercy/cms-pbjt`)
Jalankan di dalam folder `cms/`:
```bash
cd cms
git init
git add .
git commit -m "chore(cms): setup Directus 12.8.0 stack, NGINX, dan CI/CD"
git branch -M main
git remote add origin https://github.com/ginganomercy/cms-pbjt.git
git push -u origin main
```

### 2. DNS Cloudflare
Di dashboard Cloudflare zone `pbjt.ac.id`:
- Tambahkan **A Record** (atau CNAME Tunnel jika `priv-ingress` lewat Cloudflare Tunnel): `cms` → `<IP_PUBLIC_VPS_ANDA>`
- **Proxy status:** Proxied (Orange Cloud)
- **SSL/TLS mode:** Full (atau Full Strict jika origin pakai sertifikat Cloudflare/Let's Encrypt).

### 3. GitHub Repository Secrets
Masuk ke **GitHub Repo (`ginganomercy/cms-pbjt`) > Settings > Secrets and variables > Actions > New repository secret**, lalu isi:

> **Catatan Jaringan SSH:** GitHub Actions runner publik tidak bisa terhubung ke IP private Tailscale (`100.123.78.121`). Gunakan **IP Publik VPS** pada `VPS_HOST` (atau gunakan Self-Hosted Runner / Tailscale GitHub Action jika port SSH hanya dibuka di Tailscale).

| Secret | Nilai / Keterangan untuk Server Anda |
|---|---|
| `VPS_HOST` | IP publik VPS `swarm-manager` |
| `VPS_PORT` | `22` (atau port SSH custom VPS Anda) |
| `VPS_USER` | User SSH dengan akses `docker` & `/opt/cms-pbjt` (misal `root` atau `syslinux` dengan sudoers) |
| `VPS_SSH_KEY` | Private SSH key untuk deploy (format PEM/OpenSSH) |
| `VPS_DEPLOY_DIR` | `/opt/cms-pbjt` *(sudah menjadi default workflow)* |
| `NGINX_CONF_DIR` | `/opt/priv-ingress/conf.d` *(sudah menjadi default workflow)* |
| `NGINX_RELOAD_CMD` | `docker exec <NAMA_CONTAINER_NGINX> nginx -t && docker exec <NAMA_CONTAINER_NGINX> nginx -s reload` |
| `DIRECTUS_DB_NAME` | `pbjt_directus` |
| `DIRECTUS_DB_USER` | `pbjt_cms_user` |
| `DIRECTUS_DB_PASSWORD` | Password random kuat (`openssl rand -hex 24`) |
| `DIRECTUS_SECRET` | String random acak 64 karakter (`openssl rand -hex 32`) |
| `DIRECTUS_ADMIN_EMAIL` | `admin@pbjt.ac.id` |
| `DIRECTUS_ADMIN_PASSWORD` | Password admin awal yang kuat |

### 4. Verifikasi Pasca-Deploy
Setelah push ke `main` dan workflow **Deploy Directus CMS to Docker Swarm VPS** hijau:
```bash
curl -I https://cms.pbjt.ac.id/server/health
```
Target output: `HTTP/2 200`. Lalu buka `https://cms.pbjt.ac.id` untuk masuk ke Directus Data Studio.
