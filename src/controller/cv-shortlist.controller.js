const CvShortlistModel    = require('../model/cv-shortlist.model');
const JobApplicationModel = require('../model/job-application.model');
const JobPositionModel    = require('../model/job-position.model');
const { getFileMetadata, getFileStream } = require('../services/googleDrive.service');
const { extractTextFromBuffer }          = require('../services/cvParser.service');
const { analyzeCV, SHORTLIST_THRESHOLD } = require('../services/aiShortlisting.service');

// GET /api/career/shortlist — admin
const getShortlist = async (req, res) => {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;

    const filter = {};
    if (req.query.positionId) filter.positionId = req.query.positionId;

    const [shortlist, total] = await Promise.all([
        CvShortlistModel.find(filter)
            .sort({ matchPercentage: -1, createdAt: -1 })
            .skip(skip)
            .limit(limit)
            .lean(),
        CvShortlistModel.countDocuments(filter),
    ]);

    return res.json({ shortlist, total, page, pages: Math.ceil(total / limit) });
};

// GET /api/career/shortlist/:id/cv — admin
const downloadShortlistCV = async (req, res) => {
    const entry = await CvShortlistModel.findById(req.params.id).lean();
    if (!entry)          return res.status(404).json({ message: 'Shortlist entry not found.' });
    if (!entry.cvFileId) return res.status(404).json({ message: 'No CV available for this entry.' });

    const metadata = await getFileMetadata(entry.cvFileId);
    const stream   = await getFileStream(entry.cvFileId);

    res.setHeader('Content-Type', metadata.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${entry.cvFileName || 'cv'}"`);
    stream.pipe(res);
};

// ── Helpers ──────────────────────────────────────────────────────────────────

function streamToBuffer(stream) {
    return new Promise((resolve, reject) => {
        const chunks = [];
        stream.on('data', chunk => chunks.push(Buffer.from(chunk)));
        stream.on('end',  ()    => resolve(Buffer.concat(chunks)));
        stream.on('error', err  => reject(err));
    });
}

function mimeTypeFromFileName(fileName) {
    const ext = (fileName || '').split('.').pop().toLowerCase();
    if (ext === 'pdf')  return 'application/pdf';
    if (ext === 'docx') return 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
    if (ext === 'doc')  return 'application/msword';
    return 'application/pdf';
}

async function processOneApplication(app) {
    const position = await JobPositionModel.findById(app.positionId).lean();
    if (!position) {
        console.warn(`[AIShortlist] Position not found for application ${app._id}. Skipping.`);
        return;
    }

    // Download CV from Google Drive
    const stream = await getFileStream(app.cvFileId);
    const buffer = await streamToBuffer(stream);

    // Determine MIME type
    let mimeType;
    try {
        const meta = await getFileMetadata(app.cvFileId);
        mimeType = meta.mimeType || mimeTypeFromFileName(app.cvFileName);
    } catch {
        mimeType = mimeTypeFromFileName(app.cvFileName);
    }

    // Extract text from CV
    const cvText = await extractTextFromBuffer(buffer, mimeType);

    // Analyse with AI
    const result = await analyzeCV(cvText, position);

    if (!result) return;

    if (result.matchPercentage >= SHORTLIST_THRESHOLD) {
        await CvShortlistModel.create({
            applicationId   : app._id,
            positionId      : app.positionId,
            positionTitle   : app.positionTitle,
            candidateName   : `${app.firstName} ${app.lastName}`,
            candidateEmail  : app.email,
            cvFileId        : app.cvFileId,
            cvFileName      : app.cvFileName,
            matchPercentage : result.matchPercentage,
            matchedSkills   : result.matchedSkills,
            screeningSummary: result.screeningSummary,
        });
        console.log(`[AIShortlist] Shortlisted application ${app._id} — ${result.matchPercentage}% match.`);
    } else {
        console.log(`[AIShortlist] Application ${app._id} scored ${result.matchPercentage}% — below ${SHORTLIST_THRESHOLD}% threshold.`);
    }
}

// POST /api/career/shortlist/process-existing — admin
// Finds all applications with CVs that have no shortlist entry yet and processes them in the background.
const processExistingApplications = async (req, res) => {
    // Respond immediately so the HTTP request does not time out
    res.json({ message: 'Processing started. Existing applications with CVs are being analysed in the background. Check server logs for progress.' });

    // Run asynchronously after response
    (async () => {
        try {
            const applications = await JobApplicationModel.find({ cvFileId: { $ne: null } }).lean();

            const existing    = await CvShortlistModel.find({}, 'applicationId').lean();
            const existingIds = new Set(existing.map(e => String(e.applicationId)));

            const toProcess = applications.filter(app => !existingIds.has(String(app._id)));

            console.log(`[AIShortlist] process-existing: ${toProcess.length} application(s) to analyse (${applications.length} total with CVs, ${existingIds.size} already processed).`);

            for (const app of toProcess) {
                try {
                    await processOneApplication(app);
                } catch (err) {
                    // E11000 duplicate key — another concurrent process created the entry
                    if (err.code === 11000) {
                        console.log(`[AIShortlist] Duplicate entry skipped for application ${app._id}.`);
                    } else {
                        console.error(`[AIShortlist] Failed to process application ${app._id}:`, err.message);
                    }
                }

                // Brief pause to respect API rate limits
                await new Promise(resolve => setTimeout(resolve, 800));
            }

            console.log('[AIShortlist] process-existing: finished.');
        } catch (err) {
            console.error('[AIShortlist] process-existing background error:', err.message);
        }
    })();
};

module.exports = { getShortlist, downloadShortlistCV, processExistingApplications };
