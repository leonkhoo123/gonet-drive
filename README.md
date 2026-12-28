# GoNet Drive

GoNet Drive is a high-performance, self-hosted file management and media streaming server. It combines a robust backend written in Go with a modern, responsive frontend built with React, Vite, and Tailwind CSS. The entire application is compiled into a single executable binary (which embeds the frontend), making deployment incredibly simple, whether running directly on the host or inside a Docker container.

## Features

- 📁 **File Management**: Upload (support Cloudflare Tunnel, upload chunk always smaller than 100mb), download, move, copy, rename, delete, and check for duplicate files.
- 🖼️ **Photo Viewer**: View your photos directly in the browser.
- 🎬 **Video Streaming**: Built-in video player with streaming support. *(Note: Some MP4 encodings may not play natively on iOS; these can be downloaded and played using a third-party player like VLC).*
- 🎵 **Music Player**: Listen to your music right in the browser.
- 📄 **Document Viewing**: View PDF files and plain text documents directly in the web UI without downloading them first.
- 🔗 **Secure File Sharing**: Create shareable links for files and folders. You can set optional passwords, expiration dates, and manage all your active shared links from an admin interface.
- 🔐 **Security & Access**:
  - Every critical endpoint is protected by secured JWTs using HTTP-only cookies.
  - Multi-Factor Authentication (eg.Google Authenticator) support.
  - API rate-limiting to prevent brute-force attacks (e.g., password or MFA guessing).
- 📱 **Modern UI**: Dark/Light mode, responsive design that works beautifully on desktop and mobile devices.
- 🌐 **Progressive Web App (PWA)**: Install GoNet Drive to your device for a native app-like experience. Tested and fully supported on Windows, macOS, Linux, Android, iOS, and Chromium browsers.
- 🚀 **Easy Deployment**: A multi-stage Dockerfile builds a single binary output with frontend fully embedded.

## Screenshots

| Desktop View - Home Page | Desktop View (Dark Mode) |
|:---:|:---:|
| <img src="./docs/assets/desktop-view-home-page.png" alt="Desktop View - Home Page" width="400"/> | <img src="./docs/assets/desktop-view-home-page-dark.png" alt="Desktop View - Dark Mode" width="400"/> |

| Text Viewer with Syntax Highlight | Manage Shares |
|:---:|:---:|
| <img src="./docs/assets/text-viewer-syntax-highlight.png" alt="Text Viewer with Syntax Highlight" width="400"/> | <img src="./docs/assets/manage-share-item.png" alt="Manage Shares" width="400"/> |

| Photo Viewer | Music Player |
|:---:|:---:|
| <img src="./docs/assets/photo-viewer.png" alt="Photo Viewer" width="400"/> | <img src="./docs/assets/music-player.png" alt="Music Player" width="400"/> |

| Mobile View | File List (List View) | File List (Grid View) |
|:---:|:---:|:---:|
| <img src="./docs/assets/mobile-view-home-page.png" alt="Mobile View - Home Page" width="250"/> | <img src="./docs/assets/file-list-list-view.png" alt="File List - List View" width="250"/> | <img src="./docs/assets/file-list-grid-view-with-bigger-thumbnail-area.png" alt="File List - Grid View" width="250"/> |

## Architecture

```mermaid
flowchart LR
    Browser["🖥️ Web Browser<br/><br/>- Media Streaming<br/>- File Management<br/>- Shared Links Viewing"]

    Cloudflare["☁️ Cloudflare Tunnel<br/>(HTTPS Termination)"]

    subgraph Env ["Docker Container / K8s (k3s)"]
        subgraph Binary ["GoNet Drive (Single Binary)"]
            Frontend["⚛️ Embedded Frontend<br/>(React/Vite/PWA)"]
            Backend["🐹 Go Backend<br/>(Gin / API)"]
        end
        
        Storage[/"📁 Mounted Volume<br/>(User Storage)<br/>/app/data"/]
        DB[("🗄️ SQLite DB<br/>(Users, Metadata)<br/>/app/db")]
    end

    Browser <-->|"HTTPS / WSS"| Cloudflare
    Cloudflare <-->|"HTTP / WS"| Frontend
    Frontend <--> Backend
    Backend --> Storage
    Backend --> DB

    style Env fill:none,stroke:#888,stroke-width:2px,stroke-dasharray: 5 5
    style Binary fill:none,stroke:#888,stroke-width:2px
```

## Tech Stack

- **Backend**: Go 1.24+, Gin Framework, SQLite (for metadata & users), Gorilla WebSockets.
- **Frontend**: React 18+, TypeScript, Vite, Tailwind CSS, shadcn/ui.

## Installation & Running

### Using Docker (Recommended)

The easiest way to get started is by using the pre-built Docker image from Docker Hub.

> **Note:** Building from source is not supported yet because the `gonet-auth`
> dependency is currently private. Use the published image instead.

> **⚠️ Environment settings for both Docker and Docker Compose:**
> For maximum security in production, set `APP_ENV=prod` and properly configure
> `ALLOWED_ORIGINS`. If you need to access the UI from a non-HTTPS URL
> (e.g. local network), remove `APP_ENV` and `ALLOWED_ORIGINS` to prevent blocking.

```bash
# Pull the image
docker pull docker.io/leonkhoo123/gonet-drive:latest

# Run the container
# This exposes the web UI on port 8080.
# Make sure to mount volumes for both your files (bind mount) and the database (docker volume) to persist them.
docker run -d \
  --name gonet-drive \
  -p 8080:8080 \
  -e APP_ENV="prod" \
  -e ALLOWED_ORIGINS="https://your-domain.com" \
  -e TRUSTED_PROXY_CIDRS="10.0.0.0/8" \
  -v /path/to/your/folder-you-wanted-to-serve:/app/data \
  -v gonet_db:/app/db \
  docker.io/leonkhoo123/gonet-drive:latest
```

#### Using Docker Compose

If your system prefers Compose (e.g. Portainer, TrueNAS, or a Compose-only host),
save the following as `docker-compose.yml` and run `docker compose up -d`:

```yaml
services:
  gonet-drive:
    image: docker.io/leonkhoo123/gonet-drive:latest
    container_name: gonet-drive
    restart: unless-stopped
    ports:
      - "8080:8080"
    environment:
      APP_ENV: prod
      ALLOWED_ORIGINS: https://your-domain.com
      TRUSTED_PROXY_CIDRS: 10.0.0.0/8
    volumes:
      - /path/to/your/folder-you-wanted-to-serve:/app/data
      - gonet_db:/app/db

volumes:
  gonet_db:
```

Update the host path, origin, and trusted proxy CIDRs for your setup, then pull and
start it:

```bash
docker compose pull
docker compose up -d
```

> The first administrator is created at runtime through the setup flow
> (`GET /api/setup/status` → `POST /api/setup/admin`) — there is no
> `ADMIN_USER`/`ADMIN_PASS` env var. The JWT signing secret is generated and
> rotated automatically by the auth library, so `APP_JWTSECRET` is no longer used.

### Local Development (from source)

For day-to-day development, run the frontend on Vite and the backend with
`go run`. The production UI is embedded only for release/CI builds.

```bash
# Backend (reads .env; WORK_DIR must exist on disk)
cd backend && go run ./cmd/main.go

# Frontend hot-reload — separate terminal; Vite proxies /api to http://localhost:3333
cd frontend && npm run dev
```

> **`backend/ui/dist` must be non-empty to compile.** The Go binary embeds it at
> compile time (`//go:embed all:dist` in `backend/ui/embed.go`), and the directory
> is gitignored. If it is missing or empty, `go run` fails with
> `pattern all:dist: no matching files found`. It is a CI/Docker artifact holding
> the embedded UI and is **not used** in local dev (Vite serves the app), so any
> placeholder file is enough:
>
> ```bash
> mkdir -p backend/ui/dist && touch backend/ui/dist/.gitkeep
> ```

To produce the embedded UI locally (what CI/Docker do automatically):

```bash
# 1) Build the frontend
cd frontend && npm run build

# 2) Copy the build contents into the embed directory (no nesting)
cd .. && cp -r frontend/dist/. backend/ui/dist/

# 3) Build the Go binary (CGO required for SQLite)
cd backend && CGO_ENABLED=1 go build -o ../server ./cmd/main.go
```

Native prerequisites: a C toolchain with CGO, SQLite dev headers, **libvips**
(`vips-devel` on Fedora, `libvips-dev` on Debian/Ubuntu) for image thumbnails,
and `ffmpeg` at runtime.

> Note: `npm run build` writes to `frontend/dist` and does **not** populate
> `backend/ui/dist`; step 2 is required (CI/Docker do this for you).

## Environment Variables

The server can be configured using environment variables. You can set them directly in your environment or use a `.env` file in the directory where the binary is executed.

- `WORK_DIR`: The root directory for the files to serve and manage. *(Default: `/app/data`)*
- `DB_DIR`: The directory where the SQLite metadata database is stored. *(Default: `/app/db` in Docker, empty otherwise)*
- `LISTEN_ADDR`: The host and port for the server to listen on. *(Default: `:8080`)*
- `APP_JWT`: Set to `OFF` to disable JWT authentication middleware (enabled by default). Rejected in production; otherwise requires `ALLOW_UNSAFE_UNPROTECTED_MODE=true`.
- `APP_ENV`: Application environment. Set to `prod` for maximum security in production. *(Default: `local`)*
- `ALLOWED_ORIGINS`: Comma-separated list of allowed CORS origins. Wildcard `*` is rejected (unsafe with cookie auth). *(Default: `http://localhost:5173`)*
- `TRUSTED_PROXY_CIDRS`: Comma-separated proxy CIDRs trusted for `X-Forwarded-For` (required in production for rate limiting).
- `ALLOW_UNSAFE_UNPROTECTED_MODE`: Set to `true` (non-prod only) to permit `APP_JWT=OFF`.
- `VIDEO_HOSTNAME`: Optional public URL override to serve video streams.
- `DEFAULT_SERVICE_NAME`: The name of your cloud server displayed in the UI. *(Default: `My Cloud Server`)*
- `DEFAULT_UPLOAD_CHUNK_SIZE`: Default chunk size for file uploads in MB. *(Default: `5`)*
- `DEFAULT_STORAGE_LIMIT`: Default storage limit for new users in MB. *(Default: `20480`)*

> **Auth is fully managed by the `gonet-auth` library.** The JWT signing secret
> is auto-generated and rotated via the `SecretStore` (persisted in the
> database), and the first admin is provisioned through the setup flow. The
> retired `APP_JWTSECRET`, `ADMIN_USER`, `ADMIN_PASS`, `TOKEN_NAME`, `COOKIE_*`
> and `*_MAX_AGE` variables no longer have any effect.

## Project Structure

- `cmd/main.go`: The main entrypoint for the Go application.
- `internal/`: Contains the Go backend logic (controllers, services, repositories, database models, etc.).
- `database/migrations/`: SQL migration files for the SQLite database.
- `frontend/`: The React + Vite frontend source code.
- `ui/`: Holds the embedded frontend `dist/` folder after compilation, injected into the Go binary.

## License

This project is licensed under the MIT License. See the `LICENSE` file for details.
