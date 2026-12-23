const CorrectionModel   = require('../model/attendance-correction.model');
const AttendanceModel   = require('../model/attendance.model');
const UserModel         = require('../model/user.model');
const NotificationModel = require('../model/notification.model');
const { sendCorrectionStatusEmail, sendCorrectionRequestAdminEmail } = require('../services/email.service');
const {
    DEPT_CUTOFF_MINUTES,
    DEPT_MIN_HOURS_FULL_DAY,
    DEPT_MIN_HOURS_HALF_DAY,
    getShiftEndMs,
} = require('../config/shiftConfig');

function pktMinutes(ms) {
    return Math.floor(ms / 60000 + 5 * 60) % 1440;
}

function formatTime(tsMs) {
    return new Date(tsMs).toLocaleTimeString('en-US', {
        hour: '2-digit', minute: '2-digit', hour12: true,
        timeZone: 'Asia/Karachi',
    });
}

function parsePktToMs(dateStr, timeStr) {
    const [year, month, day] = dateStr.split('-').map(Number);
    const [hours, minutes]   = timeStr.split(':').map(Number);
    return Date.UTC(year, month - 1, day, hours - 5, minutes, 0, 0);
}

function determineStatus(clockInMs, actualClockOutMs, workedSec, department) {
    const dept       = department ?? 'ServiceNow';
    const cutoff     = DEPT_CUTOFF_MINUTES[dept] ?? DEPT_CUTOFF_MINUTES['ServiceNow'];
    const isLate     = pktMinutes(clockInMs) > cutoff;
    const shiftEndMs = getShiftEndMs(clockInMs, dept);
    const leftEarly  = actualClockOutMs < shiftEndMs;
    const minFullSec = (DEPT_MIN_HOURS_FULL_DAY[dept] ?? DEPT_MIN_HOURS_FULL_DAY['ServiceNow']) * 3600;
    const minHalfSec = (DEPT_MIN_HOURS_HALF_DAY[dept] ?? DEPT_MIN_HOURS_HALF_DAY['ServiceNow']) * 3600;
    if (workedSec >= minFullSec) return isLate ? 'Late' : 'Present';
    if (!leftEarly)              return isLate ? 'Late' : 'Present';
    if (workedSec >= minHalfSec) return 'Early Leave';
    return 'Half Day';
}

async function submitCorrection(req, res) {
    try {
        const userId = req.user.userId;
        const { date, clockIn, clockOut, reason } = req.body;

        if (!date || !clockIn || !clockOut || !reason?.trim()) {
            return res.status(400).json({ message: 'All fields are required' });
        }
        if (clockIn === clockOut) {
            return res.status(400).json({ message: 'Clock out time cannot be the same as clock in time' });
        }

        const user = await UserModel.findById(userId).select('-password');
        if (!user) return res.status(404).json({ message: 'User not found' });

        const existing = await CorrectionModel.findOne({ userId, date, status: 'Pending' });
        if (existing) {
            return res.status(409).json({
                message: 'A pending correction request already exists for this date',
            });
        }

        const correction = await CorrectionModel.create({
            userId,
            employee: user.userName,
            email   : user.email,
            date,
            clockIn,
            clockOut,
            reason  : reason.trim(),
        });

        UserModel.find({ role: 'admin' }).select('email userName')
            .then(admins => {
                if (!admins.length) {
                    console.warn('[Email] No admins found for correction request notification');
                    return;
                }
                admins.forEach(admin => {
                    NotificationModel.create({
                        userId      : admin._id,
                        correctionId: correction._id,
                        type        : 'correction_submitted',
                        title       : 'New Correction Request',
                        message     : `${user.userName} submitted an attendance correction for ${date} (${clockIn} – ${clockOut}).`,
                    }).catch(err => console.error('[Notification] Admin correction notify failed:', err.message));
                });
                return Promise.all(
                    admins.map(admin =>
                        sendCorrectionRequestAdminEmail({
                            to           : admin.email,
                            adminName    : admin.userName,
                            employeeName : user.userName,
                            employeeEmail: user.email,
                            date,
                            clockIn,
                            clockOut,
                            reason       : reason.trim(),
                            adminId      : admin._id.toString(),
                            requestId    : correction._id.toString(),
                        }).catch(err => console.error('[Email] Correction admin notify failed:', err.message))
                    )
                );
            })
            .catch(err => console.error('[Email] Admin fetch for correction request notify failed:', err.message));

        return res.status(201).json({
            message   : 'Correction request submitted successfully',
            correction,
        });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getMyCorrections(req, res) {
    try {
        const userId     = req.user.userId;
        const corrections = await CorrectionModel.find({ userId }).sort({ createdAt: -1 });
        return res.status(200).json({ corrections });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function getAllCorrections(req, res) {
    try {
        const corrections = await CorrectionModel.find().sort({ createdAt: -1 });
        return res.status(200).json({ corrections });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

async function reviewCorrection(req, res) {
    try {
        const { id }     = req.params;
        const { status } = req.body;

        if (!['Approved', 'Rejected'].includes(status)) {
            return res.status(400).json({ message: 'Status must be Approved or Rejected' });
        }

        const correction = await CorrectionModel.findById(id);
        if (!correction) {
            return res.status(404).json({ message: 'Correction request not found' });
        }
        if (correction.status === 'Expired') {
            return res.status(410).json({ message: 'This request has expired and can no longer be reviewed' });
        }
        if (correction.status !== 'Pending') {
            return res.status(409).json({ message: 'This request has already been reviewed' });
        }

        const admin = await UserModel.findById(req.user.userId).select('userName');

        // Attendance upsert happens BEFORE the correction status is committed.
        // If the write fails the whole function throws, leaving the correction as Pending.
        if (status === 'Approved') {
            const empUser    = await UserModel.findById(correction.userId).select('department firstName lastName userName');
            const department = empUser?.department ?? 'ServiceNow';
            const empName    = empUser
                ? ((empUser.firstName && empUser.lastName)
                    ? `${empUser.firstName} ${empUser.lastName}`
                    : empUser.userName)
                : correction.employee;

            const clockInMs         = parsePktToMs(correction.date, correction.clockIn);
            const clockOutMs        = parsePktToMs(correction.date, correction.clockOut);
            const workedSec         = Math.max(0, Math.floor((clockOutMs - clockInMs) / 1000));
            const workedHours       = parseFloat((workedSec / 3600).toFixed(2));
            const shiftDurationMins = Math.floor((clockOutMs - clockInMs) / 60000);
            const isLate            = pktMinutes(clockInMs) > (DEPT_CUTOFF_MINUTES[department] ?? DEPT_CUTOFF_MINUTES['ServiceNow']);
            const attStatus         = determineStatus(clockInMs, clockOutMs, workedSec, department);

            await AttendanceModel.findOneAndUpdate(
                { userId: correction.userId, date: correction.date },
                {
                    $set: {
                        clockIn:             formatTime(clockInMs),
                        clockOut:            formatTime(clockOutMs),
                        clockInMs,
                        clockOutMs,
                        workedSeconds:       workedSec,
                        workedHours,
                        shiftDurationMins,
                        breakMinutes:        0,
                        activeBreakStartMs:  null,
                        accumulatedBreakSec: 0,
                        status:              attStatus,
                        isLate,
                        autoClockOut:        false,
                    },
                    $setOnInsert: {
                        userId:      correction.userId,
                        employee:    empName,
                        department,
                        date:        correction.date,
                        locationType: 'office',
                    },
                },
                { upsert: true, new: true }
            );
        }

        const updated = await CorrectionModel.findOneAndUpdate(
            { _id: id, status: 'Pending' },
            { status, reviewedBy: admin?.userName || 'Admin', reviewedAt: new Date() },
            { new: true }
        );
        if (!updated) {
            const current = await CorrectionModel.findById(id);
            if (current?.status === 'Expired') {
                return res.status(410).json({ message: 'This request has expired and can no longer be reviewed' });
            }
            return res.status(409).json({ message: 'This request was just actioned by another session. Please refresh.' });
        }

        NotificationModel.create({
            userId      : correction.userId,
            correctionId: correction._id,
            type        : status === 'Approved' ? 'correction_approved' : 'correction_rejected',
            title       : `Attendance Correction ${status}`,
            message     : `Your attendance correction for ${correction.date} (${correction.clockIn} – ${correction.clockOut}) has been ${status.toLowerCase()}.`,
        }).catch(err => console.error('Notification create failed:', err.message));

        sendCorrectionStatusEmail({
            to          : correction.email,
            employeeName: correction.employee,
            date        : correction.date,
            clockIn     : correction.clockIn,
            clockOut    : correction.clockOut,
            reason      : correction.reason,
            status,
        }).catch(err => console.error('[Email] Correction status email failed:', err.message));

        return res.status(200).json({
            message   : `Correction ${status.toLowerCase()} successfully`,
            correction: updated,
        });
    } catch (error) {
        return res.status(500).json({ message: 'Internal server error' });
    }
}

module.exports = { submitCorrection, getMyCorrections, getAllCorrections, reviewCorrection };
