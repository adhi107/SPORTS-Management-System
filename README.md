# Sportiva

Sportiva is a multi-tenant sports marketplace and venue management application. The current development build supports browsing venues, verified guest booking, owner approval, real availability, and at-venue billing. MongoDB is the system of record.

## Run locally on Windows

Install Python 3.12 through `uv`, Node.js 22, MongoDB 8.x, and Redis. The development script starts its own MongoDB replica set on loopback port 27028. It uses Redis database 11 and leaves any MongoDB service on port 27017 in place.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/dev.ps1
```

Open [Sportiva](http://localhost:3000) or [API documentation](http://localhost:8000/api/docs). The first run generates `JWT_SECRET` and `SEED_PASSWORD` in the ignored root `.env`. The password applies to the development accounts `admin@sportiva.test`, `green-arena@sportiva.test`, `smash-sports@sportiva.test`, `victory-academy@sportiva.test`, `elite-sports@sportiva.test`, and `player@sportiva.test`. Keep the generated password local. Guest verification shows the code in the UI when the development email provider is `mock`.

### Demo logins

The backend seeds these accounts on startup when `DEVELOPMENT_SEED=true`. Enter the username in the sign-in form.

| Username | Password | Access |
| --- | --- | --- |
| `admin` | `12345` | Green Arena owner dashboard |
| `guest` | `12345` | Customer bookings |
| `superadmin` | `12345` | Platform administration |

### Run the frontend and API in separate terminals

From the repository root, prepare the environment and start the local MongoDB replica set before starting FastAPI. Run this again after a Windows restart if MongoDB is no longer listening on port 27028.

```powershell
powershell.exe -NoProfile -ExecutionPolicy Bypass -File scripts/dev.ps1 -SetupOnly
```

Run the API from `backend`.

```powershell
Set-Location backend
uv run --locked uvicorn app.main:app --reload --reload-dir app --host 127.0.0.1 --port 8000
```

From the repository root in another terminal, run Next.js with Node.js 22.13+ or 24+. For the portable Windows copy used by the launcher, add it to the current terminal's PATH first.

```powershell
$portableNode = Get-ChildItem -LiteralPath .local -Directory -Filter 'node-v22*-win-x64' |
    Sort-Object Name -Descending | Select-Object -First 1
if ($portableNode) { $env:Path = "$($portableNode.FullName);$env:Path" }
node -v
Set-Location apps/web
npm.cmd run dev
```

Run `npm.cmd ci` from `apps/web` for the first install or after the lockfile changes. Stop the Sportiva frontend before installing, including any instance started in the background by `scripts/dev.ps1`. If a Windows file lock interrupts the install, stop that frontend and rerun `npm.cmd ci` before starting Next.js.

Green Arena uses owner approval. Smash Sports Club confirms immediately. Victory Tennis Academy holds the selected time pending approval. Booking currency is INR and the seed venues use Asia/Kolkata. Photos are illustrative.

### Business analytics

Open Analytics in the owner or platform workspace. Filter by dates, sport, and venue. Platform administrators can also filter by organization. Select an hourly, daily, or monthly view and export the selected period to CSV. Booking trends use scheduled start times. Money collected, refunds, and net collections use the recorded at-venue transaction time. The comparison uses the immediately preceding date range of the same length.

## Run with Docker Compose

Generate an ignored `.env` from `.env.example` and set `JWT_SECRET` and `SEED_PASSWORD` to separate randomly generated values. Leave `APP_ENV=development`. Then run `docker compose up --build` and open [Sportiva on port 8080](http://localhost:8080). The replica-set initializer waits for a writable primary. The Compose file is a local development topology.

## Verify

See [testing](TESTING.md), [architecture](ARCHITECTURE.md), [deployment](DEPLOYMENT.md), [Android builds](ANDROID_BUILD.md), and [current scope](PROJECT_STATUS.md). For local troubleshooting, inspect `.local/api-error.log`, `.local/worker-error.log`, and `.local/web-error.log`.
