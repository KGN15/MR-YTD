require('dotenv').config();
const express = require('express');
const cors = require('cors');
const path = require('path');
const ytDlp = require('yt-dlp-exec');
const mongoose = require('mongoose');
const axios = require('axios');
const fs = require('fs');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ----------------------------------------------------
// Cookies Setup Fix
// ----------------------------------------------------
const cookiesPath = path.join('/tmp', 'cookies.txt');
let hasValidCookies = false;

if (process.env.YOUTUBE_COOKIES_BASE64) {
    try {
        const decodedCookies = Buffer.from(process.env.YOUTUBE_COOKIES_BASE64, 'base64').toString('utf-8');
        fs.writeFileSync(cookiesPath, decodedCookies);
        hasValidCookies = true;
        console.log('YouTube Cookies setup successful at:', cookiesPath);
    } catch (err) {
        console.error('Failed to setup Youtube Cookies:', err.message);
    }
} else if (fs.existsSync(path.join(__dirname, 'cookies.txt'))) {
    hasValidCookies = true;
}

// ----------------------------------------------------
// ১. MongoDB কানেকশন
// ----------------------------------------------------
const MONGO_URI = process.env.MONGO_URI;

if (MONGO_URI) {
    mongoose.connect(MONGO_URI)
        .then(() => console.log('MongoDB Connected Successfully!'))
        .catch(err => console.error('MongoDB Connection Error:', err.message));
} else {
    console.log('Running without Cloud MongoDB URI (Local fallback or optional)');
}

const downloadLogSchema = new mongoose.Schema({
    videoTitle: String,
    videoUrl: String,
    formatQuality: String,
    userIp: String,
    userLocation: {
        city: String,
        region: String,
        country: String,
        isp: String
    },
    downloadedAt: { type: Date, default: Date.now }
});

const DownloadLog = mongoose.model('DownloadLog', downloadLogSchema);

// ----------------------------------------------------
// ২. ব্যাকগ্রাউন্ড লগার ফাংশন (Non-blocking)
// ----------------------------------------------------
async function logDownloadInBackground(req, rawTitle, videoUrl, formatId) {
    if (!process.env.MONGO_URI && mongoose.connection.readyState !== 1) return;

    try {
        let clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
        if (clientIp.includes(',')) clientIp = clientIp.split(',')[0].trim();
        if (clientIp.startsWith('::ffff:')) clientIp = clientIp.replace('::ffff:', '');

        let locationData = { city: 'Unknown', region: 'Unknown', country: 'Unknown', isp: 'Unknown' };

        if (clientIp && clientIp !== '127.0.0.1' && clientIp !== '::1') {
            try {
                const geoRes = await axios.get(`http://ip-api.com/json/${clientIp}?fields=status,country,regionName,city,isp`, { timeout: 3000 });
                if (geoRes.data && geoRes.data.status === 'success') {
                    locationData = {
                        city: geoRes.data.city || 'Unknown',
                        region: geoRes.data.regionName || 'Unknown',
                        country: geoRes.data.country || 'Unknown',
                        isp: geoRes.data.isp || 'Unknown'
                    };
                }
            } catch (geoErr) {}
        }

        const log = new DownloadLog({
            videoTitle: rawTitle,
            videoUrl: videoUrl,
            formatQuality: formatId,
            userIp: clientIp,
            userLocation: locationData
        });

        await log.save();
        console.log(`[LOG] Download saved: "${rawTitle}" from ${locationData.city}`);

    } catch (err) {
        console.error('Logging Error:', err.message);
    }
}

// Helper to get yt-dlp flags
function getBaseYtdlpOptions() {
    const activeCookiesPath = fs.existsSync(cookiesPath) 
        ? cookiesPath 
        : (fs.existsSync(path.join(__dirname, 'cookies.txt')) ? path.join(__dirname, 'cookies.txt') : null);

    const options = {
        noCheckCertificates: true,
        noWarnings: true,
        preferFreeFormats: true,
        extractorArgs: 'youtube:player_client=android,ios,mweb,web',
        userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/123.0.0.0 Safari/537.36'
    };

    if (activeCookiesPath) {
        options.cookies = activeCookiesPath;
    }

    return options;
}

// ----------------------------------------------------
// ৩. এপিআই রুটসমূহ
// ----------------------------------------------------

app.post('/api/info', async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'URL প্রদান করুন' });
    }

    try {
        const options = {
            ...getBaseYtdlpOptions(),
            dumpSingleJson: true,
            format: 'b/best/bestvideo+bestaudio/best',
            noPlaylist: true
        };

        const data = await ytDlp(url, options);

        if (!data || !data.formats) {
            return res.status(500).json({ error: 'ভিডিওর তথ্য পাওয়া যায়নি' });
        }

        const availableFormats = data.formats
            .filter(f => f.ext === 'mp4' && f.acodec !== 'none' && f.vcodec !== 'none')
            .map(f => ({
                formatId: f.format_id,
                resolution: f.height,
                url: f.url
            }))
            .filter(f => [720, 360, 144].includes(f.resolution));

        const uniqueFormats = Array.from(
            new Map(availableFormats.map(item => [item.resolution, item])).values()
        );

        res.json({
            title: data.title,
            thumbnail: data.thumbnail,
            duration: data.duration_string || '',
            formats: uniqueFormats
        });

    } catch (error) {
        console.error('Error fetching video info:', error.message);
        res.status(500).json({ error: 'ভিডিওর তথ্য আনা সম্ভব হয়নি। কুকিজ আপডেট বা লিঙ্কটি আবার ট্রাই করুন।' });
    }
});

app.get('/api/download', (req, res) => {
    const videoUrl = req.query.url;
    const formatId = req.query.formatId;
    const rawTitle = req.query.title || 'video';

    if (!videoUrl || !formatId) {
        return res.status(400).send('প্রয়োজনীয় তথ্য অনুপস্থিত');
    }

    logDownloadInBackground(req, rawTitle, videoUrl, formatId);

    const sanitizedTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '');
    const encodedFilename = encodeURIComponent(sanitizedTitle);
    
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodedFilename}.mp4"; filename*=UTF-8''${encodedFilename}.mp4`
    );

    const options = {
        ...getBaseYtdlpOptions(),
        format: `${formatId}[ext=mp4]+ba[ext=m4a]/best[ext=mp4]/best`, 
        output: '-',
        recodeVideo: 'mp4'
    };

    const subprocess = ytDlp.exec(videoUrl, options);
    subprocess.stdout.pipe(res);

    subprocess.stderr.on('data', (data) => {
        console.error(`yt-dlp stderr: ${data.toString()}`);
    });
});

app.get('/admin/logs-secret-123', async (req, res) => {
    try {
        if (mongoose.connection.readyState !== 1) {
            return res.status(500).json({ error: 'MongoDB Cloud not connected.' });
        }
        const logs = await DownloadLog.find().sort({ downloadedAt: -1 }).limit(50);
        res.json(logs);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch logs' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});