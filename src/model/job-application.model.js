const mongoose = require('mongoose');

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

module.exports = mongoose.model('JobApplication', jobApplicationSchema);
