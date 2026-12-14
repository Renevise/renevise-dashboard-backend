const mongoose = require('mongoose');

const jobPositionSchema = new mongoose.Schema(
    {
        title:        { type: String, required: true, trim: true },
        location:     { type: String, required: true, trim: true },
        workType:     { type: String, enum: ['Remote', 'On-site', 'Hybrid'], required: true },
        description:  { type: String, required: true, trim: true },
        requirements:  { type: String, required: true, trim: true },
        whatWeOffer:   { type: String, trim: true },
        qualifications: { type: String, trim: true },
        status:        { type: String, enum: ['active', 'inactive'], default: 'inactive' },
    },
    { timestamps: true }
);

module.exports = mongoose.model('JobPosition', jobPositionSchema);
