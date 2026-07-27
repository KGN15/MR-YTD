const express = require('express');
const cors = require('cors');
const path = require('path');
const ytDlp = require('yt-dlp-exec');

const app = express();
const PORT = process.env.PORT || 5000;

app.use(cors());
app.use(express.json());
app.use(express.static('public'));

// ইউটিউব ভিডিওর তথ্য আনার এন্ডপয়েন্ট
app.post('/api/info', async (req, res) => {
    const { url } = req.body;

    if (!url) {
        return res.status(400).json({ error: 'URL প্রদান করুন' });
    }

    try {
        // yt-dlp প্যাকেজ দিয়ে সরাসরি তথ্য মেচ করা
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

        // 720p, 360p, 144p এর জন্য অডিও+ভিডিও সহ ফরম্যাট ফিল্টার
        const availableFormats = data.formats
            .filter(f => f.ext === 'mp4' && f.acodec !== 'none' && f.vcodec !== 'none')
            .map(f => ({
                formatId: f.format_id,
                resolution: f.height,
                url: f.url
            }))
            .filter(f => [720, 360, 144].includes(f.resolution));

        // ডুপ্লিকেট রেজোলিউশন বাদ দেওয়া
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
        res.status(500).json({ error: 'ভিডিওর তথ্য আনা সম্ভব হয়নি। লিঙ্কটি সঠিক কিনা তা নিশ্চিত করুন।' });
    }
});

// সরাসরি ডাউনলোড করার এন্ডপয়েন্ট (বাংলা নাম সহ)
app.get('/api/download', (req, res) => {
    const videoUrl = req.query.url;
    const formatId = req.query.formatId;
    const rawTitle = req.query.title || 'video';

    if (!videoUrl || !formatId) {
        return res.status(400).send('প্রয়োজনীয় তথ্য অনুপস্থিত');
    }

    // ফাইলের নাম থেকে শুধু অবৈধ উইন্ডোজ ফাইল ক্যারেক্টার বাদ দেওয়া (\ / : * ? " < > |)
    const sanitizedTitle = rawTitle.replace(/[\\/:*?"<>|]/g, '');

    // UTF-8 এ এনকোড করে হেডার সেট করা যাতে সব ব্রাউজার বাংলা নাম ঠিকঠাক চেনে
    const encodedFilename = encodeURIComponent(sanitizedTitle);
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="${encodedFilename}.mp4"; filename*=UTF-8''${encodedFilename}.mp4`
    );

    // পাস-থ্রু স্ট্রিম হিসাবে ক্লায়েন্টে পাঠানো
    const subprocess = ytDlp.exec(videoUrl, {
        format: formatId,
        output: '-'
    });

    subprocess.stdout.pipe(res);

    subprocess.stderr.on('data', (data) => {
        console.error(`yt-dlp stderr: ${data.toString()}`);
    });
});

app.listen(PORT, () => {
    console.log(`Server running on http://localhost:${PORT}`);
});
const https = require('https');
setInterval(() => {
    https.get('https://YOUR-APP-NAME.onrender.com'); 
}, 14 * 60 * 1000);