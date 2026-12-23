const mongoose = require('mongoose');

const cvShortlistSchema = new mongoose.Schema(
    {
        applicationId: {
            type    : mongoose.Schema.Types.ObjectId,
            ref     : 'JobApplication',
            required: true,
            unique  : true, // prevents duplicate shortlist entries for the same application
        },
        positionId: {
            type    : mongoose.Schema.Types.ObjectId,
            ref     : 'JobPosition',
            required: true,
        },
        positionTitle   : { type: String, required: true },
        candidateName   : { type: String, required: true },
        candidateEmail  : { type: String, required: true },
        cvFileId        : { type: String, default: null },
        cvFileName      : { type: String, default: null },
        matchPercentage : { type: Number, required: true, min: 0, max: 100 },
        matchedSkills   : { type: [String], default: [] },
        screeningSummary: { type: String, default: '' },
    },
    { timestamps: true }
);

module.exports = mongoose.model('CvShortlist', cvShortlistSchema);
