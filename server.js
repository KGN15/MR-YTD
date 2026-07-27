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

const cookiesPath = path.join('/tmp', 'cookies.txt');

if (process.env.YOUTUBE_COOKIES_BASE64) {
    const decodedCookies = Buffer.from(process.env.YOUTUBE_COOKIES_BASE64, 'base64').toString('utf-8');
    fs.writeFileSync(cookiesPath, decodedCookies);
}

// ----------------------------------------------------
// ১. MongoDB কানেকশন
// ----------------------------------------------------
const MONGO_URI = process.env.MONGO_URI;

// MongoDB URL থাকলে কানেক্ট করবে, না থাকলে অ্যাপ ক্র্যাশ হবে না
if (process.env.MONGO_URI) {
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
// ২. ব্যাকগ্রাউন্ড লগার ফংশন (Non-blocking)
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

// ----------------------------------------------------
// ৩. এপিআই রুটসমূহ (With Bot Bypass Flags)
// ----------------------------------------------------

app.post('/api/info', async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'URL প্রদান করুন' });
    }

    try {
        // ইউটিউব বট ব্লক বাইপাস করার জন্য বিশেষ প্লেয়ার ইমিটেশন
        const options = {
            dumpSingleJson: true,
            noCheckCertificates: true,
            noWarnings: true,
            preferFreeFormats: true,
            format: '18/best',
            cookies: cookiesPath,
            noplaylist: true,
            // Android/iOS অ্যাপের মাধ্যমে ফাইল চাওয়া যাতে Bot না ভাবে
            extractorArgs: 'youtube:player_client=mweb,ios',
            userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 16_6 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/16.6 Mobile/15E148 Safari/604.1',
            extractorArgs: 'youtube:player_client=android,ios,web',
            userAgent: 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0.0.0 Mobile Safari/537.36'
        };

        // যদি cookies.txt ফাইল থাকে, তবে তা ব্যবহার করবে
        if (fs.existsSync(path.join(__dirname, 'cookies.txt'))) {
            options.cookies = path.join(__dirname, 'cookies.txt');
        }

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
        res.status(500).json({ error: 'ভিডিওর তথ্য আনা সম্ভব হয়নি। লিঙ্কটি আবার ট্রাই করুন।' });
    }
});

app.get('/api/download', (req, res) => {
    const videoUrl = req.query.url;
    const formatId = req.query.formatId;
    const rawTitle = req.query.title || 'video';

    if (!videoUrl || !formatId) {
        return res.status(400).send('প্রয়োজনীয় তথ্য অনুপস্থিত');
    }

    logDownloadInBackground(req, rawTitle, videoUrl, formatId);

    const sanitizedTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '');
    const encodedFilename = encodeURIComponent(sanitizedTitle);
    
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodedFilename}.mp4"; filename*=UTF-8''${encodedFilename}.mp4`
    );

    // 🔴 মূল সমাধান: formatId দিয়ে রিকুয়েস্ট করা ফাইলটাই সরাসরি প্রসেস ছাড়া নামানো (No Re-encoding)
    // format_sort ব্যবহার করলে এটি অহেতুক ফাইল সাইজ বাড়াবে না
    const options = {
        format: `${formatId}[ext=mp4]+ba[ext=m4a]/best[ext=mp4]/best`, 
        output: '-',
        recodeVideo: 'mp4', // প্রসেসিং ফাস্ট করার জন্য
        extractorArgs: 'youtube:player_client=android,ios,web'
    };

    if (fs.existsSync(path.join(__dirname, 'cookies.txt'))) {
        options.cookies = path.join(__dirname, 'cookies.txt');
    }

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