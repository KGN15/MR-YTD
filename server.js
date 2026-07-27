const express = require('express');
const cors = require('cors');
const path = require('path');
const ytDlp = require('yt-dlp-exec');
const mongoose = require('mongoose');
const axios = require('axios');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ----------------------------------------------------
// ১. MongoDB কানেকশন সেটআপ
// ----------------------------------------------------
const MONGO_URI = process.env.MONGO_URI || 'mongodb://127.0.0.1:27017/mr_ytd_db';

mongoose.connect(MONGO_URI)
    .then(() => console.log('MongoDB Connected Successfully!'))
    .catch(err => console.error('MongoDB Connection Error:', err));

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
    try {
        // ক্লায়েন্টের আসল IP বের করা (Proxy/Hosting হ্যান্ডেল করার জন্য)
        let clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
        if (clientIp.includes(',')) {
            clientIp = clientIp.split(',')[0].trim();
        }

        // IPv6 ম্যাপড IPv4 স্ট্রিপ করা (যেমন: ::ffff:103.x.x.x)
        if (clientIp.startsWith('::ffff:')) {
            clientIp = clientIp.replace('::ffff:', '');
        }

        let locationData = { city: 'Localhost', region: 'Local', country: 'Localhost', isp: 'Internal' };

        // পাবলিক IP হলে Geolocation API কল করা
        if (clientIp && clientIp !== '127.0.0.1' && clientIp !== '::1') {
            try {
                const geoRes = await axios.get(`http://ip-api.com/json/${clientIp}?fields=status,country,regionName,city,isp`, {
                    timeout: 3000 // ৩ সেকেন্ডের ভেতর সাড়া না পেলে স্কিপ করবে
                });
                
                if (geoRes.data && geoRes.data.status === 'success') {
                    locationData = {
                        city: geoRes.data.city || 'Unknown',
                        region: geoRes.data.regionName || 'Unknown',
                        country: geoRes.data.country || 'Unknown',
                        isp: geoRes.data.isp || 'Unknown'
                    };
                }
            } catch (geoErr) {
                console.error('Geo API failed:', geoErr.message);
            }
        }

        // DB-তে লগার সেভ করা
        const log = new DownloadLog({
            videoTitle: rawTitle,
            videoUrl: videoUrl,
            formatQuality: formatId,
            userIp: clientIp,
            userLocation: locationData
        });

        await log.save();
        console.log(`[LOG] Recorded download for "${rawTitle}" from ${locationData.city}, ${locationData.country}`);

    } catch (err) {
        console.error('Background Logging Error:', err.message);
    }
}


// ----------------------------------------------------
// ৩. এপিআই রুটসমূহ
// ----------------------------------------------------

// ভিডিওর তথ্য আনার এন্ডপয়েন্ট
app.post('/api/info', async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'URL প্রদান করুন' });
    }

    try {
        const data = await ytDlp(url, {
            dumpSingleJson: true,
            noCheckCertificates: true,
            noWarnings: true,
            preferFreeFormats: true,
            addHeader: ['referer:youtube.com', 'user-agent:googlebot']
        });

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
        res.status(500).json({ error: 'ভিডিওর তথ্য আনা সম্ভব হয়নি।' });
    }
});

// ভিডিও ডাউনলোড এন্ডপয়েন্ট (Fast Stream + Async Logger)
app.get('/api/download', (req, res) => {
    const videoUrl = req.query.url;
    const formatId = req.query.formatId;
    const rawTitle = req.query.title || 'video';

    if (!videoUrl || !formatId) {
        return res.status(400).send('প্রয়োজনীয় তথ্য অনুপস্থিত');
    }

    // ১. ডাটাবেজ লগারকে ব্যাকগ্রাউন্ডে ফায়ার করে দেওয়া হলো (await ছাড়া)
    logDownloadInBackground(req, rawTitle, videoUrl, formatId);

    // ২. ফাইলের নাম ক্লিন এবং UTF-8 এনকোড করা (বাংলা সাপোর্ট নিশ্চিত রাখতে)
    const sanitizedTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '');
    const encodedFilename = encodeURIComponent(sanitizedTitle);
    
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodedFilename}.mp4"; filename*=UTF-8''${encodedFilename}.mp4`
    );

    // ৩. স্ট্রিম শুরু
    const subprocess = ytDlp.exec(videoUrl, {
        format: formatId,
        output: '-'
    });

    subprocess.stdout.pipe(res);

    subprocess.stderr.on('data', (data) => {
        console.error(`yt-dlp stderr: ${data.toString()}`);
    });
});

// এডমিন সিক্রেট রুট (ডাটাবেজ চেক করার জন্য)
app.get('/admin/logs-secret-123', async (req, res) => {
    try {
        const logs = await DownloadLog.find().sort({ downloadedAt: -1 }).limit(50);
        res.json(logs);
    } catch (err) {
        res.status(500).json({ error: 'Failed to fetch logs' });
    }
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});