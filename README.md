# FS Drilling and Construction Services — Website

Full-stack website with a public frontend, admin panel, and AI-ready chatbot.

## Stack

- **Backend:** Node.js + Express + SQLite (better-sqlite3)
- **Auth:** JWT (bcrypt-hashed passwords)
- **Frontend:** Static HTML/CSS/JS served by Express
- **Chatbot:** Rule-based by default; set `OPENAI_API_KEY` in `.env` to use GPT

## Setup

```powershell
npm install
npm start
```

Then open http://localhost:3000

## Admin Panel

- URL: http://localhost:3000/admin.html
- Default login: `admin` / `admin123` — 

From the admin panel you can:

- View and manage contact/chat messages
- Add, edit, and delete services shown on the homepage
- Edit business settings: phone, WhatsApp, email, hours, chatbot messages
- Enable/disable the chatbot

## Environment variables

Copy `.env.example` to `.env`:

| Variable | Purpose |
|---|---|
| `PORT` | Server port (default 3000) |
| `JWT_SECRET` | Token signing secret — must change in production |
| `OPENAI_API_KEY` | Optional — enables GPT-powered chatbot replies |
| `OPENAI_MODEL` | Optional — defaults to `gpt-4o-mini` |

## Media placeholders

Place files in `public/assets/` (create the folder):

- `logo.png` — header logo
- `promo-video.mp4` + `video-poster.jpg` — hero video
- `about.jpg` — about section image

## API overview

Public: `GET /api/config`, `GET /api/services`, `POST /api/contact`, `POST /api/chat`
Auth: `POST /api/auth/login`
Admin (JWT required): `/api/admin/stats`, `/api/admin/messages`, `/api/admin/services`, `/api/admin/settings`
