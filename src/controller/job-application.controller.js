const JobApplicationModel = require('../model/job-application.model');
const JobPositionModel    = require('../model/job-position.model');
const UserModel           = require('../model/user.model');
const NotificationModel   = require('../model/notification.model');
const { sendCareerApplicationEmail } = require('../services/email.service');
const { uploadCV, getFileMetadata, getFileStream, deleteCV } = require('../services/googleDrive.service');
const { extractTextFromBuffer }          = require('../services/cvParser.service');
const { analyzeCV, SHORTLIST_THRESHOLD } = require('../services/aiShortlisting.service');
const CvShortlistModel = require('../model/cv-shortlist.model');

// Fire-and-forget: analyse the CV against the job requirements after submission.
// Runs entirely in the background — never affects the HTTP response.
function triggerShortlisting(application, position, fileBuffer, fileMimeType) {
    (async () => {
        try {
            const cvText = await extractTextFromBuffer(fileBuffer, fileMimeType);
            const result = await analyzeCV(cvText, position);

            if (!result) return;

            if (result.matchPercentage >= SHORTLIST_THRESHOLD) {
                await CvShortlistModel.create({
                    applicationId   : application._id,
                    positionId      : application.positionId,
                    positionTitle   : application.positionTitle,
                    candidateName   : `${application.firstName} ${application.lastName}`,
                    candidateEmail  : application.email,
                    cvFileId        : application.cvFileId,
                    cvFileName      : application.cvFileName,
                    matchPercentage : result.matchPercentage,
                    matchedSkills   : result.matchedSkills,
                    screeningSummary: result.screeningSummary,
                });
                console.log(`[AIShortlist] New application ${application._id} shortlisted — ${result.matchPercentage}% match.`);
            } else {
                console.log(`[AIShortlist] New application ${application._id} scored ${result.matchPercentage}% — below threshold.`);
            }
        } catch (err) {
            if (err.code === 11000) {
                console.log(`[AIShortlist] Duplicate shortlist entry skipped for application ${application._id}.`);
            } else {
                console.error(`[AIShortlist] Background shortlisting failed for application ${application._id}:`, err.message);
            }
        }
    })();
}

// POST /api/career/applications — public
const submitApplication = async (req, res) => {
    const {
        positionId, firstName, lastName, email, phone, linkedIn,
        yearsOfExperience, hearAboutUs, currentJobTitle,
    } = req.body;

    if (!positionId || !firstName?.trim() || !lastName?.trim() || !email?.trim() || !phone?.trim()) {
        return res.status(400).json({ message: 'Missing required fields.' });
    }

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!emailRegex.test(email.trim())) {
        return res.status(400).json({ message: 'Invalid email address.' });
    }

    if (!yearsOfExperience || !JobApplicationModel.YEARS_OF_EXPERIENCE_VALUES.includes(yearsOfExperience)) {
        return res.status(400).json({ message: 'Years of experience is required.' });
    }

    const validHearAboutUs = ['LinkedIn', 'Company Website', 'Referral', 'Job Board', 'Other'];
    if (!hearAboutUs || !validHearAboutUs.includes(hearAboutUs)) {
        return res.status(400).json({ message: 'Please select how you heard about this position.' });
    }

    const position = await JobPositionModel.findById(positionId);
    if (!position || position.status !== 'active') {
        return res.status(404).json({ message: 'Position not found or no longer available.' });
    }

    const existing = await JobApplicationModel.findOne({ positionId, email: email.trim().toLowerCase() });
    if (existing) {
        return res.status(409).json({ message: 'You have already applied for this position.' });
    }

    // Upload CV to Google Drive if one was attached
    let cvFileId   = null;
    let cvFileName = null;
    if (req.file) {
        try {
            const uploaded = await uploadCV(req.file.buffer, req.file.originalname, req.file.mimetype);
            cvFileId   = uploaded.id;
            cvFileName = uploaded.name;
        } catch (err) {
            console.error('[Career] Google Drive upload error:', err);
            return res.status(500).json({ message: 'Failed to upload CV. Please try again.' });
        }
    }

    const application = await JobApplicationModel.create({
        positionId,
        positionTitle          : position.title,
        firstName              : firstName.trim(),
        lastName               : lastName.trim(),
        email                  : email.trim().toLowerCase(),
        phone                  : phone.trim(),
        linkedIn               : linkedIn?.trim() || '',
        yearsOfExperience,
        hearAboutUs,
        currentJobTitle        : currentJobTitle?.trim() || '',
        cvFileId,
        cvFileName,
    });

    sendCareerApplicationEmail({ application, positionTitle: position.title }).catch(err =>
        console.error('[Career] Application email error:', err)
    );

    UserModel.find({ role: 'admin' }).select('_id').then(admins => {
        admins.forEach(admin => {
            NotificationModel.create({
                userId : admin._id,
                type   : 'career_application',
                title  : 'New Job Application',
                message: `${application.firstName} ${application.lastName} applied for ${position.title}`,
            }).catch(err => console.error('[Career] Notification error:', err));
        });
    }).catch(err => console.error('[Career] Admin fetch error:', err));

    res.status(201).json({ message: 'Application submitted successfully.', applicationId: application._id });

    // Background CV shortlisting — does not block or affect the response above
    if (req.file?.buffer) {
        triggerShortlisting(application, position, req.file.buffer, req.file.mimetype);
    }
};

// GET /api/career/applications — admin
const getApplications = async (req, res) => {
    const page  = Math.max(1, parseInt(req.query.page)  || 1);
    const limit = Math.min(100, parseInt(req.query.limit) || 20);
    const skip  = (page - 1) * limit;

    const filter = {};
    if (req.query.status)     filter.status     = req.query.status;
    if (req.query.positionId) filter.positionId = req.query.positionId;

    const [applications, total] = await Promise.all([
        JobApplicationModel.find(filter).sort({ createdAt: -1 }).skip(skip).limit(limit).lean(),
        JobApplicationModel.countDocuments(filter),
    ]);

    return res.json({ applications, total, page, pages: Math.ceil(total / limit) });
};

// GET /api/career/applications/:id — admin
const getApplicationById = async (req, res) => {
    const application = await JobApplicationModel.findById(req.params.id).lean();
    if (!application) return res.status(404).json({ message: 'Application not found.' });
    return res.json({ application });
};

// PATCH /api/career/applications/:id/status — admin
const updateApplicationStatus = async (req, res) => {
    const { status } = req.body;
    const allowed = ['New', 'Reviewing', 'Shortlisted', 'Rejected'];
    if (!allowed.includes(status)) {
        return res.status(400).json({ message: 'Invalid status value.' });
    }

    const application = await JobApplicationModel.findByIdAndUpdate(
        req.params.id,
        { status },
        { new: true }
    );
    if (!application) return res.status(404).json({ message: 'Application not found.' });

    return res.json({ message: 'Status updated.', application });
};

// GET /api/career/applications/:id/cv — admin
const downloadCV = async (req, res) => {
    const application = await JobApplicationModel.findById(req.params.id).lean();
    if (!application) return res.status(404).json({ message: 'Application not found.' });
    if (!application.cvFileId) return res.status(404).json({ message: 'No CV was submitted for this application.' });

    const metadata = await getFileMetadata(application.cvFileId);
    const stream   = await getFileStream(application.cvFileId);

    res.setHeader('Content-Type', metadata.mimeType || 'application/octet-stream');
    res.setHeader('Content-Disposition', `attachment; filename="${application.cvFileName || 'cv'}"`);
    stream.pipe(res);
};

// DELETE /api/career/applications/:id — admin
const deleteApplication = async (req, res) => {
    const application = await JobApplicationModel.findById(req.params.id);
    if (!application) return res.status(404).json({ message: 'Application not found.' });

    if (application.cvFileId) {
        try {
            await deleteCV(application.cvFileId);
        } catch (err) {
            const status = err.status ?? err.code;
            if (status !== 404) {
                console.error('[Career] Google Drive CV delete error:', err.message);
                return res.status(500).json({ message: 'Failed to delete CV from storage.' });
            }
        }
    }

    await CvShortlistModel.deleteMany({ applicationId: req.params.id });
    await JobApplicationModel.findByIdAndDelete(req.params.id);

    return res.json({ message: 'Application deleted successfully.' });
};

// DELETE /api/career/applications — admin
const deleteAllApplications = async (req, res) => {
    const applications = await JobApplicationModel.find({ cvFileId: { $ne: null } }).select('cvFileId').lean();

    await Promise.allSettled(
        applications.map(app => deleteCV(app.cvFileId).catch(() => {}))
    );

    await CvShortlistModel.deleteMany({});
    await JobApplicationModel.deleteMany({});

    return res.json({ message: 'All applications deleted successfully.' });
};

module.exports = { submitApplication, getApplications, getApplicationById, updateApplicationStatus, downloadCV, deleteApplication, deleteAllApplications };
