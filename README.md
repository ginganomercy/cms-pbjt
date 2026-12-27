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

### 2. Cloudflare Zero Trust Tunnel Route
Di dashboard **Cloudflare Zero Trust > Networks > Tunnels > Public Hostname**:
- **Subdomain:** `cms` | **Domain:** `pbjt.ac.id` (`cms.pbjt.ac.id`)
- **Service Type:** `HTTP`
- **Service URL:** `http://ingress_layer_nginx:80`

### 3. GitHub Repository Secrets (`.env` Tetap di Server + Tailscale CI/CD)
Masuk ke **GitHub Repo (`ginganomercy/cms-pbjt`) > Settings > Secrets and variables > Actions > New repository secret**, lalu isi **4 secret berikut** (rahasia `.env` Directus & PostgreSQL tetap tersimpan aman di `/opt/cms-pbjt/.env` pada server):

| Secret | Nilai / Keterangan untuk Server Anda |
|---|---|
| `TAILSCALE_AUTHKEY` | Reusable & Ephemeral Tailscale Auth Key agar runner GitHub terhubung ke Tailnet |
| `SSH_HOST` | IP Tailscale VPS `swarm-manager` (misal `100.123.78.121`) |
| `SSH_USER` | `root` (atau user dengan `sudo` NOPASSWD & akses Docker) |
| `SSH_PRIVATE_KEY` | Private SSH key untuk deploy (format OpenSSH) |

*(Opsional: `SSH_PORT` jika tidak memakai port `22`. Path `/opt/cms-pbjt`, `/opt/priv-ingress/conf.d`, dan reload `ingress_layer_nginx` sudah otomatis diatur di workflow).*

### 4. Verifikasi Pasca-Deploy
Setelah push ke `main` dan workflow **Deploy Directus CMS to Docker Swarm VPS** hijau:
Buka `https://cms.pbjt.ac.id/server/ping` (output: `pong`) atau langsung buka `https://cms.pbjt.ac.id` di browser untuk masuk ke Directus Data Studio *(catatan: `/server/health` memang sengaja mengembalikan `403` tanpa token, dan `curl` diblokir oleh rule WAF).*
