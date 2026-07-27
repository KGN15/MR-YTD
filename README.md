# 🎬 MR-YTD — High-Speed YouTube Downloader

**MR-YTD** is a sleek, responsive, and performance-driven web application built to stream and download YouTube videos smoothly in **720p**, **360p**, and **144p** resolutions with original audio intact.

Designed with a modern **Glassmorphism UI**, it ensures seamless media downloading across both mobile devices and desktops without missing audio streams or corrupting multibyte Unicode (e.g., Bangla) filenames.

---

## ✨ Features

- 🔊 **Guaranteed Audio Sync**
  - Uses native stream extraction to ensure video downloads never lose their original audio track.

- 🌐 **Full Unicode & Bengali Filename Support**
  - Handles native character encoding (UTF-8) smoothly so downloaded files retain their original titles without breaking or replacing characters with underscores.

- 🔗 **Universal Link Parsing**
  - Fully supports standard YouTube links (`https://youtube.com/watch?v=...`) as well as short links (`https://youtu.be/...`).

- 📱 **Mobile & Desktop Friendly**
  - Fully responsive UI crafted with Tailwind CSS for an app-like experience on smartphones and laptops alike.

- ⚡ **Modern UI/UX**
  - Clean, dark-mode glassmorphic interface with real-time feedback and dynamic quality selection.

- 🚀 **Fast Processing**
  - Lightweight Node.js backend powered by **yt-dlp-exec**.

---

## 🛠️ Tech Stack

### Frontend
- HTML5
- Tailwind CSS (via CDN)
- Google Fonts (Poppins & Hind Siliguri)

### Backend
- Node.js
- Express.js

### Media Handling
- yt-dlp-exec (Wrapper around yt-dlp)
- FFmpeg

---

# 🚀 Getting Started

## Prerequisites

Before you begin, make sure you have:

- Node.js installed on your machine.
- FFmpeg installed and added to your system's `PATH`.

---

## Installation

### 1. Clone the repository

```bash
git clone https://github.com/YOUR_USERNAME/mr-ytd.git
cd mr-ytd
```

### 2. Install dependencies

```bash
npm install
```

### 3. Start the development server

```bash
npm start

# Or for auto-reloading
npx nodemon server.js
```

### 4. Open the application

Visit:

```text
http://localhost:5000
```

---

# 📂 Project Structure

```text
mr-ytd/
├── public/
│   └── index.html      # Glassmorphic responsive frontend
├── server.js           # Express server & yt-dlp stream handler
├── package.json        # Dependencies & scripts
└── README.md           # Documentation
```

---

# ☁️ Deployment

This project is ready to be deployed on platforms like:

- Render
- Koyeb
- Railway

## Render Deployment

1. Push your repository to GitHub.
2. Create a new **Web Service** on Render.
3. Configure the following:

| Setting | Value |
|---------|-------|
| Build Command | `npm install` |
| Start Command | `node server.js` |

4. *(Optional)* Set up **UptimeRobot** to ping your public URL every **5 minutes** to prevent the free tier from entering sleep mode.

---

# 📝 License

This project is created for **personal educational purposes** and **local sharing**.

---

## ❤️ Author

Developed with ❤️ by **Mashudur Rahman (Mahir)**.