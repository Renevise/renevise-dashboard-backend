const mongoose = require('mongoose');

const YEARS_OF_EXPERIENCE_VALUES = ['Fresher', 'Less than 1 year', '1–2 years', '3–5 years', '5–8 years', '8+ years'];

const jobApplicationSchema = new mongoose.Schema({
    positionId: {
        type: mongoose.Schema.Types.ObjectId,
        ref: 'JobPosition',
        required: true,
    },
    positionTitle: {
        type: String,
        required: true,
    },
    firstName: {
        type: String,
        required: true,
        trim: true,
    },
    lastName: {
        type: String,
        required: true,
        trim: true,
    },
    email: {
        type: String,
        required: true,
        trim: true,
        lowercase: true,
    },
    phone: {
        type: String,
        required: true,
        trim: true,
    },
    linkedIn: {
        type: String,
        trim: true,
        default: '',
    },
    yearsOfExperience: {
        type: String,
        enum: [...YEARS_OF_EXPERIENCE_VALUES, null],
        default: null,
    },
    hearAboutUs: {
        type: String,
        enum: ['LinkedIn', 'Company Website', 'Referral', 'Job Board', 'Other'],
        required: true,
    },
    currentJobTitle: {
        type: String,
        trim: true,
        default: '',
    },
    status: {
        type: String,
        enum: ['New', 'Reviewing', 'Shortlisted', 'Rejected'],
        default: 'New',
    },
    cvFileId: {
        type: String,
        default: null,
    },
    cvFileName: {
        type: String,
        default: null,
    },
}, { timestamps: true });

const JobApplicationModel = mongoose.model('JobApplication', jobApplicationSchema);

JobApplicationModel.YEARS_OF_EXPERIENCE_VALUES = YEARS_OF_EXPERIENCE_VALUES;

module.exports = JobApplicationModel;
