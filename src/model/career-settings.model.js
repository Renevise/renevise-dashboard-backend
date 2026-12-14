const mongoose = require('mongoose');

const careerSettingsSchema = new mongoose.Schema(
    {
        key:   { type: String, required: true, unique: true },
        value: { type: String, required: true },
    },
    { timestamps: true }
);

module.exports = mongoose.model('CareerSettings', careerSettingsSchema);
