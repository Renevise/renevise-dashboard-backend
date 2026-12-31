const express     = require('express');
const careerRoute = express.Router();
const {
    getActivePositions,
    getAllPositions,
    getPositionById,
    createPosition,
    updatePosition,
    deletePosition,
    togglePositionStatus,
    getSettings,
    updateSettings,
} = require('../controller/career.controller');
const {
    submitApplication,
    getApplications,
    getApplicationById,
    updateApplicationStatus,
    downloadCV,
    deleteApplication,
    deleteAllApplications,
} = require('../controller/job-application.controller');
const { googleAuthHandler, googleCallbackHandler } = require('../controller/googleOAuth.temp');
const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');
const cvUpload     = require('../middleware/cvUpload');

// ─── TEMPORARY — Google OAuth (remove after refresh token is generated) ───────

careerRoute.get('/google/auth',     googleAuthHandler);
careerRoute.get('/google/callback', googleCallbackHandler);

// ─── Public — called by renevise.com ─────────────────────────────────────────

careerRoute.get('/positions', getActivePositions);
careerRoute.get('/settings',  getSettings);

careerRoute.post('/applications', (req, res, next) => {
    cvUpload.single('cv')(req, res, (err) => {
        if (err) return res.status(400).json({ message: err.message });
        next();
    });
}, submitApplication);

// ─── Admin — dashboard only ───────────────────────────────────────────────────

careerRoute.get('/positions/all',          authenticate, authorize('admin'), getAllPositions);
careerRoute.get('/positions/:id',          getPositionById);
careerRoute.post('/positions',             authenticate, authorize('admin'), createPosition);
careerRoute.put('/positions/:id',          authenticate, authorize('admin'), updatePosition);
careerRoute.delete('/positions/:id',       authenticate, authorize('admin'), deletePosition);
careerRoute.patch('/positions/:id/toggle', authenticate, authorize('admin'), togglePositionStatus);
careerRoute.put('/settings',               authenticate, authorize('admin'), updateSettings);

careerRoute.get('/applications',                  authenticate, authorize('admin'), getApplications);
careerRoute.delete('/applications',               authenticate, authorize('admin'), deleteAllApplications);
careerRoute.get('/applications/:id',              authenticate, authorize('admin'), getApplicationById);
careerRoute.patch('/applications/:id/status',     authenticate, authorize('admin'), updateApplicationStatus);
careerRoute.get('/applications/:id/cv',            authenticate, authorize('admin'), downloadCV);
careerRoute.delete('/applications/:id',            authenticate, authorize('admin'), deleteApplication);

module.exports = careerRoute;
