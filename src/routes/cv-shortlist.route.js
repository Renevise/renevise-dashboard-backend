const express    = require('express');
const router     = express.Router();
const { getShortlist, downloadShortlistCV, processExistingApplications } = require('../controller/cv-shortlist.controller');
const authenticate = require('../middleware/authenticate');
const authorize    = require('../middleware/authorize');

// GET  /api/career/shortlist                   — paginated shortlisted candidates
// GET  /api/career/shortlist/:id/cv            — stream CV file from Google Drive
// POST /api/career/shortlist/process-existing  — trigger background re-analysis of all existing CVs

router.get( '/shortlist',                   authenticate, authorize('admin'), getShortlist);
router.post('/shortlist/process-existing',  authenticate, authorize('admin'), processExistingApplications);
router.get( '/shortlist/:id/cv',            authenticate, authorize('admin'), downloadShortlistCV);

module.exports = router;
